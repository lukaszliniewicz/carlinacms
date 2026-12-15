import { createHash } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import { isGuardedPublicProtocolContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import {
  DurableWorkCollisionError,
  durablePayloadHash,
  recordInboundEventInTransaction,
  type DrizzleTransactionLike,
  type DurableJson
} from '@carlinacms/sveltekit/server/durable-work';
import {
  durableInboxReceipts,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  planPaymentsReconciliationDelivery,
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
  PAYMENTS_RECONCILIATION_DURABLE_OWNER,
  PAYMENTS_RECONCILIATION_DURABLE_TOPIC,
  type PaymentsReconciliationDeliveryPayload
} from '@carlinacms/module-payments/server/reconciliation-delivery';
import type {
  PaymentsCollectionAttemptProviderEvidence,
  PaymentsRepository
} from '@carlinacms/module-payments/server/contracts';

import {
  STRIPE_PROVIDER_KEY,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  isVerifiedStripeWebhookResult,
  normalizeStripeCheckoutEvent,
  stripeVerifiedWebhookIdentity,
  type StripeCheckoutClient,
  type StripeCheckoutMode,
  type StripeWebhookVerificationResult
} from './adapter';
import {
  STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC,
  planStripeDeferredCheckoutDelivery,
  type StripeDeferredCheckoutDeliveryPayload
} from './deferred-delivery';
import { STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID } from './definition';

export const STRIPE_WEBHOOK_DURABLE_PROOF_KIND =
  'stripe-checkout-webhook-inbox-v1' as const;
export const STRIPE_WEBHOOK_MIN_RETENTION_SECONDS = 60 * 60;
export const STRIPE_WEBHOOK_MAX_RETENTION_SECONDS = 30 * 24 * 60 * 60;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const HASH = /^[0-9a-f]{64}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const SUPPORTED_EVENT_TYPES = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired'
]);
const RECONCILIATION_COMMON_PAYLOAD_KEYS = Object.freeze([
  'contractVersion',
  'providerKey',
  'providerAttemptReference',
  'providerEventReference',
  'eventKind',
  'payloadHash',
  'occurredAt',
  'outcome',
  'amountMinor',
  'currency'
] as const);
const RECONCILIATION_SETTLED_PAYLOAD_KEYS = Object.freeze([
  ...RECONCILIATION_COMMON_PAYLOAD_KEYS,
  'providerSettlementReference'
] as const);
const DEFERRED_PAYLOAD_KEYS = Object.freeze([
  'contractVersion',
  'providerAttemptReference',
  'providerEventReference',
  'eventKind',
  'payloadHash',
  'occurredAt',
  'reason'
] as const);
const webhookTransientFailures = new WeakSet<object>();

export class StripeWebhookTransientFailure extends Error {
  constructor() {
    super('Stripe webhook ingress is temporarily unavailable.');
    this.name = 'StripeWebhookTransientFailure';
    webhookTransientFailures.add(this);
  }
}

export function isStripeWebhookTransientFailure(
  value: unknown
): value is StripeWebhookTransientFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    webhookTransientFailures.has(value)
  );
}

export type StripeWebhookRawBodyResult =
  | { readonly ok: true; readonly body: Uint8Array }
  | { readonly ok: false; readonly code: 'invalid-body' | 'oversized' };

/**
 * Consume a request stream exactly once without trusting Content-Length.
 * Callers must reconstruct the guard request from `body`, and must not parse
 * it before Stripe signature verification.
 */
export async function readStripeWebhookRawBody(
  request: Request,
  maxBodyBytes: number = STRIPE_WEBHOOK_MAX_BODY_BYTES
): Promise<StripeWebhookRawBodyResult> {
  if (
    !Number.isSafeInteger(maxBodyBytes) ||
    maxBodyBytes < 1 ||
    maxBodyBytes > 1024 * 1024 ||
    !request.body
  ) {
    return Object.freeze({ ok: false, code: 'invalid-body' });
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (
        !(next.value instanceof Uint8Array) ||
        next.value.byteLength > maxBodyBytes - total
      ) {
        await reader.cancel();
        return Object.freeze({ ok: false, code: 'oversized' });
      }
      chunks.push(next.value);
      total += next.value.byteLength;
    }
  } catch {
    return Object.freeze({ ok: false, code: 'invalid-body' });
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return Object.freeze({ ok: true, body });
}

export interface StripeWebhookIngressDatabase {
  transaction<T>(
    callback: (transaction: DrizzleTransactionLike) => Promise<T>
  ): Promise<T>;
  select(...args: never[]): any;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Preserve an interface so installation-specific repositories can declaration-merge additional members.
export interface StripeWebhookIngressPaymentsRepository extends Pick<
  PaymentsRepository,
  'findCollectionAttemptProviderEvidence'
> {}

export interface StripeWebhookIngressDependencies {
  readonly database: StripeWebhookIngressDatabase;
  readonly payments: StripeWebhookIngressPaymentsRepository;
  readonly stripe: Pick<StripeCheckoutClient, 'checkout' | 'paymentIntents'>;
  readonly mode: StripeCheckoutMode;
  /** Bounded restricted normalized-evidence retention, never raw provider data. */
  readonly retentionSeconds: number;
  readonly now?: () => Date;
}

export interface StripeWebhookReceiveInput {
  readonly verification: Extract<
    StripeWebhookVerificationResult,
    { readonly ok: true }
  >;
}

export interface StripeWebhookReceiveResult {
  readonly code: 'webhook_received';
  readonly proof: {
    readonly id: string;
    readonly kind: typeof STRIPE_WEBHOOK_DURABLE_PROOF_KIND;
  };
}

function exactInput(value: unknown): value is StripeWebhookReceiveInput {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === 1 &&
    Object.hasOwn(value, 'verification')
  );
}

function validContext(
  context: OperationContext
): context is Extract<
  OperationContext,
  { readonly surface: 'public-protocol' }
> {
  return (
    context.surface === 'public-protocol' &&
    context.principal.kind === 'public-protocol' &&
    context.principal.protocolId === STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID &&
    isGuardedPublicProtocolContext(context)
  );
}

function validRetention(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= STRIPE_WEBHOOK_MIN_RETENTION_SECONDS &&
    value <= STRIPE_WEBHOOK_MAX_RETENTION_SECONDS
  );
}

function nowOf(dependencies: StripeWebhookIngressDependencies): Date {
  try {
    const now = (dependencies.now ?? (() => new Date()))();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime()))
      throw new Error();
    return new Date(now.getTime());
  } catch {
    throw new StripeWebhookTransientFailure();
  }
}

function opaqueClientReference(
  attempt: PaymentsCollectionAttemptProviderEvidence['attempt']
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-client-reference-v1',
        attempt.idempotencyKey,
        attempt.id
      ]),
      'utf8'
    )
    .digest('base64url');
  return `cc_${digest}`.slice(0, 96);
}

function expectedMetadata(evidence: PaymentsCollectionAttemptProviderEvidence) {
  return Object.freeze({
    carlinacms_attempt_id: evidence.attempt.id,
    carlinacms_correlation_id: evidence.correlationId,
    carlinacms_obligation_id: evidence.attempt.obligationId
  });
}

function normalizedPayload(
  value:
    | PaymentsReconciliationDeliveryPayload
    | StripeDeferredCheckoutDeliveryPayload
): DurableJson {
  return value as unknown as DurableJson;
}

function expectedWorkForPayload(
  value: DurableJson | null
): 'reconciliation' | 'deferred' | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const contractVersion = (value as Record<string, unknown>).contractVersion;
  if (contractVersion === PAYMENTS_RECONCILIATION_CONTRACT_VERSION)
    return 'reconciliation';
  if (contractVersion === STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION)
    return 'deferred';
  return null;
}

function exactPayloadKeys(
  payload: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const keys = Object.keys(payload);
  return (
    keys.length === expected.length &&
    keys.every((key) => expected.includes(key))
  );
}

function canonicalInstant(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 20 || value.length > 40)
    return false;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value;
}

function payloadReferencesReceipt(
  value: DurableJson | null,
  externalEventId: unknown
): boolean {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    typeof externalEventId !== 'string' ||
    !TOKEN.test(externalEventId)
  )
    return false;
  const payload = value as Record<string, unknown>;
  const commonEvidence =
    payload.providerEventReference === externalEventId &&
    typeof payload.providerAttemptReference === 'string' &&
    payload.providerAttemptReference.length <= 191 &&
    TOKEN.test(payload.providerAttemptReference) &&
    typeof payload.payloadHash === 'string' &&
    HASH.test(payload.payloadHash) &&
    canonicalInstant(payload.occurredAt);
  if (!commonEvidence) return false;
  if (payload.contractVersion === PAYMENTS_RECONCILIATION_CONTRACT_VERSION) {
    const expectedKeys =
      payload.outcome === 'settled'
        ? RECONCILIATION_SETTLED_PAYLOAD_KEYS
        : payload.outcome === 'failed'
          ? RECONCILIATION_COMMON_PAYLOAD_KEYS
          : null;
    return (
      expectedKeys !== null &&
      exactPayloadKeys(payload, expectedKeys) &&
      payload.providerKey === STRIPE_PROVIDER_KEY
    );
  }
  return (
    payload.contractVersion === STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION &&
    exactPayloadKeys(payload, DEFERRED_PAYLOAD_KEYS) &&
    payload.eventKind === 'checkout.session.completed' &&
    payload.reason === 'processing'
  );
}

async function evidenceFor(
  dependencies: StripeWebhookIngressDependencies,
  providerReference: string
): Promise<PaymentsCollectionAttemptProviderEvidence> {
  let evidence: PaymentsCollectionAttemptProviderEvidence | null;
  try {
    evidence =
      await dependencies.payments.findCollectionAttemptProviderEvidence(
        STRIPE_PROVIDER_KEY,
        providerReference
      );
  } catch {
    throw new StripeWebhookTransientFailure();
  }
  // The local attach can lag a provider-created Session after a crash. Leave
  // the event unacknowledged so Stripe can redeliver once the attach commits.
  if (!evidence) throw new StripeWebhookTransientFailure();
  const attempt = evidence.attempt;
  if (
    !attempt ||
    attempt.providerKey !== STRIPE_PROVIDER_KEY ||
    attempt.providerAttemptReference !== providerReference ||
    !TOKEN.test(evidence.correlationId) ||
    evidence.correlationId.length > 128
  ) {
    throw new Error('Invalid local provider evidence.');
  }
  return evidence;
}

/**
 * Register the sole provider protocol operation. Only a WeakSet-branded
 * verification result can reach the provider retrieval and durable handoff.
 */
export function createStripeWebhookOperationRegistrations(
  dependencies: StripeWebhookIngressDependencies
): readonly OperationRegistration[] {
  return Object.freeze([
    {
      id: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      handler: async (
        input: unknown,
        context: OperationContext
      ): Promise<StripeWebhookReceiveResult> => {
        if (
          !validContext(context) ||
          !exactInput(input) ||
          !isVerifiedStripeWebhookResult(input.verification)
        ) {
          throw new Error(
            'A verified Stripe webhook operation context is required.'
          );
        }
        if (!validRetention(dependencies.retentionSeconds))
          throw new Error('Stripe webhook retention is invalid.');
        const identity = stripeVerifiedWebhookIdentity(input.verification);
        if (
          !identity ||
          identity.eventType === undefined ||
          identity.eventId.length > 191
        ) {
          throw new Error('A verified Stripe webhook identity is required.');
        }
        const providerReference = (input.verification.event as any)?.data
          ?.object?.id;
        if (
          typeof providerReference !== 'string' ||
          !TOKEN.test(providerReference) ||
          providerReference.length > 191
        ) {
          throw new Error(
            'A verified Stripe Checkout Session reference is required.'
          );
        }
        const evidence = await evidenceFor(dependencies, providerReference);
        const normalized = await normalizeStripeCheckoutEvent(
          input.verification.event,
          {
            stripe: dependencies.stripe,
            mode: dependencies.mode,
            payloadHash: input.verification.payloadHash,
            expected: {
              amountMinor: evidence.attempt.amountMinor,
              currency: evidence.attempt.currency,
              clientReferenceId: opaqueClientReference(evidence.attempt),
              metadata: expectedMetadata(evidence)
            }
          }
        );
        if (!normalized.ok) {
          if (normalized.error.retryable)
            throw new StripeWebhookTransientFailure();
          throw new Error(
            'Stripe webhook evidence conflicts with local payment evidence.'
          );
        }
        const now = nowOf(dependencies);
        const retentionExpiresAt = new Date(
          now.getTime() + dependencies.retentionSeconds * 1_000
        );
        const correlationId = context.principal.correlationId;
        let inbound;
        try {
          if (normalized.outcome === 'deferred') {
            const planned = planStripeDeferredCheckoutDelivery({
              payload: normalized.value,
              correlationId,
              retentionExpiresAt
            });
            inbound = await dependencies.database.transaction((transaction) =>
              recordInboundEventInTransaction(transaction, planned)
            );
          } else {
            const work = planPaymentsReconciliationDelivery({
              payload: normalized.payload,
              correlationId,
              retentionExpiresAt
            });
            inbound = await dependencies.database.transaction((transaction) =>
              recordInboundEventInTransaction(transaction, {
                source: STRIPE_PROVIDER_KEY,
                externalEventId: identity.eventId,
                eventType: identity.eventType,
                payload: normalizedPayload(normalized.payload),
                payloadClassification: 'restricted',
                retentionExpiresAt,
                work
              })
            );
          }
        } catch (error) {
          if (error instanceof DurableWorkCollisionError) {
            throw new Error(
              'Stripe webhook evidence conflicts with prior ingress evidence.',
              { cause: error }
            );
          }
          throw new StripeWebhookTransientFailure();
        }
        return Object.freeze({
          code: 'webhook_received' as const,
          proof: Object.freeze({
            id: inbound.receipt.id,
            kind: STRIPE_WEBHOOK_DURABLE_PROOF_KIND
          })
        });
      }
    }
  ] satisfies readonly OperationRegistration[]);
}

/**
 * Verify only durable receipt/job linkage. It accepts a completed worker job
 * and processed inbox receipt, so a fast worker cannot invalidate a success.
 */
export function createStripeWebhookDurableHandoffVerifier(
  database: StripeWebhookIngressDatabase
) {
  return async (input: {
    readonly proof: { readonly id: string; readonly kind: string };
    readonly protocolId: string;
    readonly correlationId: string;
  }): Promise<boolean> => {
    try {
      if (
        input.proof.kind !== STRIPE_WEBHOOK_DURABLE_PROOF_KIND ||
        !UUID_V4.test(input.proof.id) ||
        input.protocolId !== STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID ||
        !TOKEN.test(input.correlationId)
      )
        return false;
      const receipts = await database
        .select()
        .from(durableInboxReceipts)
        .where(eq(durableInboxReceipts.id, input.proof.id))
        .limit(2);
      if (receipts.length !== 1) return false;
      const receipt = receipts[0];
      if (
        receipt.source !== STRIPE_PROVIDER_KEY ||
        receipt.payloadClassification !== 'restricted' ||
        (receipt.status !== 'accepted' && receipt.status !== 'processed') ||
        typeof receipt.eventType !== 'string' ||
        !SUPPORTED_EVENT_TYPES.has(receipt.eventType) ||
        !HASH.test(receipt.payloadHash) ||
        receipt.payload === null ||
        durablePayloadHash(receipt.payload as DurableJson) !==
          receipt.payloadHash ||
        !payloadReferencesReceipt(
          receipt.payload as DurableJson,
          receipt.externalEventId
        )
      )
        return false;
      const jobs = await database
        .select()
        .from(durableOutboxJobs)
        .where(
          and(
            eq(durableOutboxJobs.inboxReceiptId, receipt.id),
            eq(durableOutboxJobs.correlationId, input.correlationId)
          )
        )
        .limit(2);
      if (jobs.length !== 1) return false;
      const job = jobs[0];
      const reconciliation =
        job.owner === PAYMENTS_RECONCILIATION_DURABLE_OWNER &&
        job.topic === PAYMENTS_RECONCILIATION_DURABLE_TOPIC;
      const deferred =
        job.owner === STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER &&
        job.topic === STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC;
      const expectedWork = expectedWorkForPayload(
        receipt.payload as DurableJson | null
      );
      return (
        ((expectedWork === 'reconciliation' && reconciliation) ||
          (expectedWork === 'deferred' && deferred)) &&
        job.payloadClassification === 'restricted' &&
        job.payloadHash === receipt.payloadHash &&
        job.payload !== null &&
        durablePayloadHash(job.payload as DurableJson) === job.payloadHash &&
        (job.status === 'queued' ||
          job.status === 'processing' ||
          job.status === 'completed')
      );
    } catch {
      return false;
    }
  };
}

export {
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
  STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION
};
