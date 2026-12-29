import { createHash } from 'node:crypto';

import { createPaymentsRefundSuspensionService } from '@carlinacms/module-payments/server/refund-suspension';
import { createPaymentsRefundFailureService } from '@carlinacms/module-payments/server/refund-failure';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import { createPaymentsRefundDispatchService } from '@carlinacms/module-payments/server/refund-dispatch';
import type { PaymentsRepository } from '@carlinacms/module-payments/server/contracts';

import type { StripeCheckoutClient, StripeCheckoutMode } from './adapter';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const CURRENCY = /^[A-Z]{3}$/u;
const REQUEST_KEYS = ['refundId', 'settlementId', 'correlationId'] as const;
const REFUND_METADATA_KEYS = [
  'carlinacms_refund_id',
  'carlinacms_settlement_id',
  'carlinacms_correlation_id',
  'carlinacms_execution_key'
] as const;
const INTENT_METADATA_KEYS = [
  'carlinacms_attempt_id',
  'carlinacms_obligation_id',
  'carlinacms_correlation_id'
] as const;

export interface StripeRefundExecutionOptions {
  readonly stripe: StripeCheckoutClient;
  readonly mode: StripeCheckoutMode;
  readonly repository: PaymentsRepository;
  readonly systemActorId: string;
}

export type StripeRefundExecutionResult =
  | Readonly<{
      ok: true;
      /**
       * Only `succeeded` means the customer was paid. `pending` is a refund
       * Stripe accepted and has not finished; `suspended` one it had reported
       * as paid and reopened.
       */
      outcome: 'succeeded' | 'pending' | 'failed' | 'cancelled' | 'suspended';
      refundId: string;
      providerRefundReference: string;
      replayed: boolean;
    }>
  | Readonly<{
      ok: false;
      error: Readonly<{
        /**
         * `not-found`: the refund was sent once before, and Stripe, having
         * listed every refund of the payment, does not have it.
         */
        code: 'invalid-input' | 'conflict' | 'unavailable' | 'not-found';
        retryable: boolean;
      }>;
    }>;

type ErrorCode = Extract<
  StripeRefundExecutionResult,
  { ok: false }
>['error']['code'];
type Request = Readonly<{
  refundId: string;
  settlementId: string;
  correlationId: string;
}>;
type Tuple = Readonly<{
  refundId: string;
  settlementId: string;
  attemptId: string;
  obligationId: string;
  providerAttemptReference: string;
  attemptIdempotencyKey: string;
  paymentIntentId: string;
  amountMinor: number;
  settlementAmountMinor: number;
  currency: string;
  persistedReference?: string;
  freshGrant: boolean;
  /** Ended as failed on a person's word; only a refund at Stripe reopens it. */
  absenceAttested: boolean;
}>;
type Lookup =
  | Readonly<{ ok: true; id: string | null }>
  | Readonly<{ ok: false; code: ErrorCode }>;

function failure(code: ErrorCode): StripeRefundExecutionResult {
  return Object.freeze({
    ok: false,
    error: Object.freeze({ code, retryable: code === 'unavailable' })
  });
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function read(value: unknown, key: string): unknown {
  return object(value) ? value[key] : undefined;
}

function token(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' && value.length <= maximum && TOKEN.test(value)
  );
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4.test(value);
}

function money(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function exactMetadata(
  value: unknown,
  expected: Readonly<Record<string, string>>,
  keys: readonly string[]
): boolean {
  if (!object(value)) return false;
  const actual = Object.keys(value);
  return (
    actual.length === keys.length &&
    keys.every(
      (key) => actual.includes(key) && read(value, key) === expected[key]
    )
  );
}

function normalizeRequest(value: unknown): Request | null {
  try {
    if (!object(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== REQUEST_KEYS.length) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (
      keys.some(
        (key) =>
          typeof key !== 'string' ||
          !REQUEST_KEYS.includes(key as (typeof REQUEST_KEYS)[number])
      ) ||
      REQUEST_KEYS.some(
        (key) => !descriptors[key]?.enumerable || !('value' in descriptors[key])
      )
    )
      return null;
    const refundId = descriptors.refundId!.value;
    const settlementId = descriptors.settlementId!.value;
    const correlationId = descriptors.correlationId!.value;
    if (!uuid(refundId) || !uuid(settlementId) || !token(correlationId, 128))
      return null;
    return Object.freeze({ refundId, settlementId, correlationId });
  } catch {
    return null;
  }
}

function hash(parts: readonly unknown[]): string {
  return createHash('sha256')
    .update(JSON.stringify(parts), 'utf8')
    .digest('hex');
}

function localTuple(data: unknown, request: Request): Tuple | null {
  const refund = read(data, 'refund');
  const settlement = read(data, 'settlement');
  const attempt = read(data, 'attempt');
  const kind = read(data, 'kind');
  const persistedReference = read(refund, 'providerRefundReference');
  const refundAmount = read(refund, 'amountMinor');
  const settlementAmount = read(settlement, 'amountMinor');
  const currency = read(refund, 'currency');
  const attemptId = read(attempt, 'id');
  const obligationId = read(attempt, 'obligationId');
  const providerAttemptReference = read(attempt, 'providerAttemptReference');
  const attemptIdempotencyKey = read(attempt, 'idempotencyKey');
  const paymentIntentId = read(settlement, 'providerSettlementReference');
  const providerEventId = read(settlement, 'providerEventId');
  const settledAt = read(settlement, 'settledAt');
  const claimedAt = read(data, 'claimedAt');
  const absenceAttested = read(data, 'absenceAttested') === true;
  if (
    (kind !== 'claimed' && kind !== 'replay') ||
    read(refund, 'id') !== request.refundId ||
    read(refund, 'settlementId') !== request.settlementId ||
    read(refund, 'providerKey') !== 'stripe' ||
    (kind === 'claimed'
      ? read(refund, 'state') !== 'processing'
      : !['processing', 'succeeded', 'failed', 'cancelled'].includes(
          read(refund, 'state') as string
        )) ||
    !money(refundAmount) ||
    !money(settlementAmount) ||
    refundAmount > settlementAmount ||
    typeof currency !== 'string' ||
    !CURRENCY.test(currency) ||
    (persistedReference !== undefined && !token(persistedReference, 191)) ||
    read(settlement, 'id') !== request.settlementId ||
    read(settlement, 'providerKey') !== 'stripe' ||
    read(settlement, 'state') !== 'settled' ||
    read(settlement, 'currency') !== currency ||
    read(settlement, 'attemptId') !== attemptId ||
    read(settlement, 'obligationId') !== obligationId ||
    !uuid(providerEventId) ||
    !token(paymentIntentId, 191) ||
    !uuid(attemptId) ||
    !uuid(obligationId) ||
    read(attempt, 'providerKey') !== 'stripe' ||
    read(attempt, 'state') !== 'settled' ||
    read(attempt, 'obligationId') !== obligationId ||
    read(attempt, 'amountMinor') !== settlementAmount ||
    read(attempt, 'currency') !== currency ||
    !token(providerAttemptReference, 191) ||
    !token(attemptIdempotencyKey, 128) ||
    !Number.isSafeInteger(read(attempt, 'lockVersion')) ||
    (read(attempt, 'lockVersion') as number) <= 0 ||
    !(settledAt instanceof Date) ||
    !Number.isFinite(settledAt.getTime()) ||
    !(claimedAt instanceof Date) ||
    !Number.isFinite(claimedAt.getTime()) ||
    claimedAt < settledAt ||
    (absenceAttested &&
      (kind !== 'replay' ||
        read(refund, 'state') !== 'failed' ||
        persistedReference !== undefined))
  )
    return null;
  return Object.freeze({
    refundId: request.refundId,
    settlementId: request.settlementId,
    attemptId,
    obligationId,
    providerAttemptReference,
    attemptIdempotencyKey,
    paymentIntentId,
    amountMinor: refundAmount,
    settlementAmountMinor: settlementAmount,
    currency,
    ...(persistedReference === undefined ? {} : { persistedReference }),
    freshGrant: kind === 'claimed' && persistedReference === undefined,
    absenceAttested
  });
}

async function findMatchingRefund(
  stripe: StripeCheckoutClient,
  tuple: Tuple,
  metadata: Readonly<Record<string, string>>
): Promise<Lookup> {
  const refunds = stripe.refunds;
  if (!refunds) return { ok: false, code: 'unavailable' };
  let cursor: string | undefined;
  let match: string | null = null;
  const seen = new Set<string>();
  for (let page = 0; page < 20; page += 1) {
    let result: unknown;
    try {
      result = await refunds.list({
        payment_intent: tuple.paymentIntentId,
        limit: 100,
        ...(cursor === undefined ? {} : { starting_after: cursor })
      });
    } catch {
      return { ok: false, code: 'unavailable' };
    }
    const data = read(result, 'data');
    const hasMore = read(result, 'has_more');
    if (
      read(result, 'object') !== 'list' ||
      !Array.isArray(data) ||
      data.length > 100 ||
      typeof hasMore !== 'boolean'
    )
      return { ok: false, code: 'conflict' };
    for (const item of data) {
      const id = read(item, 'id');
      if (read(item, 'object') !== 'refund' || !token(id, 191) || seen.has(id))
        return { ok: false, code: 'conflict' };
      seen.add(id);
      const listedMetadata = read(item, 'metadata');
      if (read(listedMetadata, 'carlinacms_refund_id') === tuple.refundId) {
        if (
          !exactMetadata(listedMetadata, metadata, REFUND_METADATA_KEYS) ||
          (read(item, 'payment_intent') !== tuple.paymentIntentId &&
            read(read(item, 'payment_intent'), 'id') !==
              tuple.paymentIntentId) ||
          read(item, 'amount') !== tuple.amountMinor ||
          read(item, 'currency') !== tuple.currency.toLowerCase() ||
          match !== null
        )
          return { ok: false, code: 'conflict' };
        match = id;
      }
    }
    if (!hasMore) return { ok: true, id: match };
    if (page === 19) return { ok: false, code: 'unavailable' };
    const last = data.at(-1);
    const next = read(last, 'id');
    if (!token(next, 191) || next === cursor)
      return { ok: false, code: 'conflict' };
    cursor = next;
  }
  return { ok: false, code: 'unavailable' };
}

function validateRefund(
  value: unknown,
  id: string,
  tuple: Tuple,
  metadata: Readonly<Record<string, string>>
): 'succeeded' | 'pending' | 'action-required' | 'failed' | 'cancelled' | null {
  const paymentIntent = read(value, 'payment_intent');
  if (
    read(value, 'object') !== 'refund' ||
    read(value, 'id') !== id ||
    (paymentIntent !== tuple.paymentIntentId &&
      read(paymentIntent, 'id') !== tuple.paymentIntentId) ||
    read(value, 'amount') !== tuple.amountMinor ||
    read(value, 'currency') !== tuple.currency.toLowerCase() ||
    !exactMetadata(read(value, 'metadata'), metadata, REFUND_METADATA_KEYS)
  )
    return null;
  const status = read(value, 'status');
  if (status === 'succeeded') return 'succeeded';
  if (status === 'pending') return 'pending';
  if (status === 'requires_action') return 'action-required';
  if (status === 'failed') return 'failed';
  if (status === 'canceled') return 'cancelled';
  return null;
}

/**
 * At-most-once provider dispatch; replay only observes provider state. That
 * holds for a refund a person attested absent as well: finding it at Stripe
 * reopens it, and not finding it changes nothing.
 */
export function createStripeRefundExecutionService(
  options: StripeRefundExecutionOptions
) {
  const dispatch = createPaymentsRefundDispatchService({
    repository: options.repository,
    systemActorId: options.systemActorId
  });
  const suspension = createPaymentsRefundSuspensionService({
    repository: options.repository,
    systemActorId: options.systemActorId
  });
  const terminal = createPaymentsRefundFailureService({
    repository: options.repository,
    systemActorId: options.systemActorId
  });
  const completion = createPaymentsRefundCompletionService({
    repository: options.repository,
    systemActorId: options.systemActorId
  });
  return Object.freeze({
    async executeRefund(input: unknown): Promise<StripeRefundExecutionResult> {
      const request = normalizeRequest(input);
      if (!request) return failure('invalid-input');
      let claimed;
      try {
        claimed = await dispatch.claimRefundDispatch({
          refundId: request.refundId,
          settlementId: request.settlementId,
          providerKey: 'stripe',
          executionScope: `stripe-${options.mode}-v1`,
          requestId: `stripe-refund-dispatch:${request.refundId}`,
          correlationId: request.correlationId
        });
      } catch {
        return failure('unavailable');
      }
      if (!claimed.ok)
        return failure(
          claimed.code === 'invalid-input'
            ? 'invalid-input'
            : claimed.code === 'unavailable'
              ? 'unavailable'
              : 'conflict'
        );
      let tuple: Tuple | null;
      try {
        tuple = localTuple(claimed.data, request);
      } catch {
        tuple = null;
      }
      if (!tuple) return failure('conflict');
      let originalCorrelation: string;
      try {
        const evidence =
          await options.repository.findCollectionAttemptProviderEvidence(
            'stripe',
            tuple.providerAttemptReference
          );
        const attempt = read(evidence, 'attempt');
        const correlation = read(evidence, 'correlationId');
        if (
          read(attempt, 'id') !== tuple.attemptId ||
          read(attempt, 'obligationId') !== tuple.obligationId ||
          read(attempt, 'providerKey') !== 'stripe' ||
          read(attempt, 'providerAttemptReference') !==
            tuple.providerAttemptReference ||
          read(attempt, 'state') !== 'settled' ||
          read(attempt, 'amountMinor') !== tuple.settlementAmountMinor ||
          read(attempt, 'currency') !== tuple.currency ||
          read(attempt, 'idempotencyKey') !== tuple.attemptIdempotencyKey ||
          !Number.isSafeInteger(read(attempt, 'lockVersion')) ||
          (read(attempt, 'lockVersion') as number) <= 0 ||
          !token(correlation, 128)
        )
          return failure('conflict');
        originalCorrelation = correlation;
      } catch {
        return failure('unavailable');
      }
      const stripe = options.stripe;
      const refunds = stripe.refunds;
      if (!stripe.paymentIntents || !refunds) return failure('unavailable');
      let intent: unknown;
      try {
        intent = await stripe.paymentIntents.retrieve(tuple.paymentIntentId);
      } catch {
        return failure('unavailable');
      }
      const intentMetadata = {
        carlinacms_attempt_id: tuple.attemptId,
        carlinacms_obligation_id: tuple.obligationId,
        carlinacms_correlation_id: originalCorrelation
      };
      try {
        if (
          read(intent, 'object') !== 'payment_intent' ||
          read(intent, 'id') !== tuple.paymentIntentId ||
          read(intent, 'livemode') !== (options.mode === 'live') ||
          read(intent, 'amount') !== tuple.settlementAmountMinor ||
          read(intent, 'amount_received') !== tuple.settlementAmountMinor ||
          read(intent, 'currency') !== tuple.currency.toLowerCase() ||
          read(intent, 'status') !== 'succeeded' ||
          !exactMetadata(
            read(intent, 'metadata'),
            intentMetadata,
            INTENT_METADATA_KEYS
          )
        )
          return failure('conflict');
      } catch {
        return failure('conflict');
      }
      const key = `stripe-refund-${hash(['stripe-refund-execute-v1', options.mode, tuple.refundId, tuple.settlementId, tuple.paymentIntentId, tuple.amountMinor, tuple.currency])}`;
      const metadata = {
        carlinacms_refund_id: tuple.refundId,
        carlinacms_settlement_id: tuple.settlementId,
        carlinacms_correlation_id: request.correlationId,
        carlinacms_execution_key: key
      };
      let lookup: Lookup;
      try {
        lookup = await findMatchingRefund(stripe, tuple, metadata);
      } catch {
        return failure('conflict');
      }
      if (!lookup.ok) return failure(lookup.code);
      if (
        tuple.persistedReference !== undefined &&
        lookup.id !== tuple.persistedReference
      )
        return failure(lookup.id === null ? 'unavailable' : 'conflict');
      let id = lookup.id;
      if (id === null) {
        if (!tuple.freshGrant) return failure('not-found');
        try {
          const created = await refunds.create(
            {
              payment_intent: tuple.paymentIntentId,
              amount: tuple.amountMinor,
              metadata
            },
            { idempotencyKey: key, maxNetworkRetries: 0 }
          );
          const createdId = read(created, 'id');
          if (!token(createdId, 191)) return failure('conflict');
          id = createdId;
        } catch {
          try {
            lookup = await findMatchingRefund(stripe, tuple, metadata);
          } catch {
            return failure('conflict');
          }
          if (!lookup.ok) return failure(lookup.code);
          if (lookup.id === null) return failure('unavailable');
          id = lookup.id;
        }
      }
      let observed: unknown;
      try {
        observed = await refunds.retrieve(id);
      } catch {
        return failure('unavailable');
      }
      let status: ReturnType<typeof validateRefund>;
      try {
        status = validateRefund(observed, id, tuple, metadata);
      } catch {
        status = null;
      }
      if (status === null) return failure('conflict');
      if (tuple.absenceAttested) {
        let reopened: string | undefined;
        try {
          reopened = (
            await options.repository.reopenRefund?.({
              refundId: tuple.refundId,
              settlementId: tuple.settlementId,
              providerKey: 'stripe',
              providerRefundReference: id,
              amountMinor: tuple.amountMinor,
              currency: tuple.currency,
              evidenceHash: hash([
                'stripe-refund-found-v1',
                options.mode,
                tuple.refundId,
                tuple.settlementId,
                tuple.paymentIntentId,
                id,
                tuple.amountMinor,
                tuple.currency,
                key
              ]),
              correlationId: request.correlationId,
              systemActorId: options.systemActorId
            })
          )?.kind;
        } catch {
          return failure('unavailable');
        }
        if (reopened === undefined) return failure('unavailable');
        if (reopened !== 'applied' && reopened !== 'replay')
          return failure('conflict');
      }
      const evidenceHash = hash([
        'stripe-refund-success-v1',
        options.mode,
        tuple.refundId,
        tuple.settlementId,
        tuple.paymentIntentId,
        id,
        tuple.amountMinor,
        tuple.currency,
        key,
        'succeeded'
      ]);
      if (status === 'pending' || status === 'action-required') {
        const suspended = await suspension.suspendRefund({
          refundId: tuple.refundId,
          settlementId: tuple.settlementId,
          providerKey: 'stripe',
          providerRefundReference: id,
          amountMinor: tuple.amountMinor,
          currency: tuple.currency,
          observedState: status,
          evidenceHash: hash([
            'stripe-refund-suspension-v1',
            options.mode,
            tuple.refundId,
            tuple.settlementId,
            tuple.paymentIntentId,
            id,
            tuple.amountMinor,
            tuple.currency,
            key,
            status
          ]),
          completionRequestId: `stripe-refund-complete:${tuple.refundId}`,
          completionEvidenceHash: evidenceHash,
          requestId: `stripe-refund-suspend:${tuple.refundId}`,
          correlationId: request.correlationId
        });
        if (!suspended.ok)
          return failure(
            suspended.code === 'unavailable' ? 'unavailable' : 'conflict'
          );
        return Object.freeze({
          ok: true,
          outcome:
            suspended.data.kind === 'unchanged' ? 'pending' : 'suspended',
          refundId: tuple.refundId,
          providerRefundReference: id,
          replayed:
            suspended.data.kind === 'unchanged'
              ? claimed.data.kind === 'replay'
              : suspended.data.kind === 'replay'
        });
      }
      if (status === 'failed' || status === 'cancelled') {
        const resolved = await terminal.failRefund({
          refundId: tuple.refundId,
          settlementId: tuple.settlementId,
          providerKey: 'stripe',
          providerRefundReference: id,
          amountMinor: tuple.amountMinor,
          currency: tuple.currency,
          outcome: status,
          evidenceHash: hash([
            'stripe-refund-terminal-v1',
            options.mode,
            tuple.refundId,
            tuple.settlementId,
            tuple.paymentIntentId,
            id,
            tuple.amountMinor,
            tuple.currency,
            key,
            status
          ]),
          completionRequestId: `stripe-refund-complete:${tuple.refundId}`,
          completionEvidenceHash: evidenceHash,
          requestId: `stripe-refund-terminal:${tuple.refundId}`,
          correlationId: request.correlationId
        });
        if (!resolved.ok)
          return failure(
            resolved.code === 'unavailable' ? 'unavailable' : 'conflict'
          );
        return Object.freeze({
          ok: true,
          outcome: status,
          refundId: tuple.refundId,
          providerRefundReference: id,
          replayed: resolved.data.kind === 'replay'
        });
      }
      let completed;
      try {
        completed = await completion.completeRefund({
          refundId: tuple.refundId,
          settlementId: tuple.settlementId,
          providerKey: 'stripe',
          providerRefundReference: id,
          amountMinor: tuple.amountMinor,
          currency: tuple.currency,
          evidenceHash,
          requestId: `stripe-refund-complete:${tuple.refundId}`,
          correlationId: request.correlationId
        });
      } catch {
        return failure('unavailable');
      }
      if (!completed.ok)
        return failure(
          completed.code === 'unavailable' ? 'unavailable' : 'conflict'
        );
      const completedRefund = read(completed.data, 'refund');
      if (
        !['applied', 'replay'].includes(
          read(completed.data, 'kind') as string
        ) ||
        read(completedRefund, 'id') !== tuple.refundId ||
        read(completedRefund, 'settlementId') !== tuple.settlementId ||
        read(completedRefund, 'providerKey') !== 'stripe' ||
        read(completedRefund, 'providerRefundReference') !== id ||
        read(completedRefund, 'amountMinor') !== tuple.amountMinor ||
        read(completedRefund, 'currency') !== tuple.currency ||
        read(completedRefund, 'state') !== 'succeeded'
      )
        return failure('conflict');
      return Object.freeze({
        ok: true,
        outcome: 'succeeded',
        refundId: tuple.refundId,
        providerRefundReference: id,
        replayed:
          claimed.data.kind === 'replay' || completed.data.kind === 'replay'
      });
    }
  });
}
