import { createHash } from 'node:crypto';

import type { PaymentsRepository } from '@carlinacms/module-payments/server/contracts';

import type { StripeCheckoutClient, StripeCheckoutMode } from './adapter';

const REQUEST_KEYS = [
  'attemptId',
  'obligationId',
  'providerAttemptReference',
  'idempotencyKey',
  'correlationId'
] as const;
const METADATA_KEYS = [
  'carlinacms_attempt_id',
  'carlinacms_correlation_id',
  'carlinacms_obligation_id'
] as const;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const CURRENCY = /^[A-Z]{3}$/u;
const INTENT_STATES = new Set([
  'canceled',
  'succeeded',
  'processing',
  'requires_capture',
  'requires_action',
  'requires_confirmation',
  'requires_payment_method'
]);
const PENDING_INTENT_STATES = new Set([
  'processing',
  'requires_capture',
  'requires_action',
  'requires_confirmation',
  'requires_payment_method'
]);

export interface StripeSessionClosureRequest {
  readonly attemptId: string;
  readonly obligationId: string;
  readonly providerAttemptReference: string;
  readonly idempotencyKey: string;
  readonly correlationId: string;
}

export interface StripeSessionClosureOptions {
  readonly stripe: StripeCheckoutClient;
  readonly mode: StripeCheckoutMode;
  readonly payments: Pick<
    PaymentsRepository,
    'findCollectionAttemptProviderEvidence'
  >;
}

export type StripeSessionClosureResult =
  | Readonly<{
      ok: false;
      error: Readonly<{
        code: 'invalid-input' | 'conflict' | 'unavailable';
        retryable: boolean;
      }>;
    }>
  | Readonly<{
      ok: true;
      outcome: 'closed' | 'settled';
      observation: Readonly<{
        attemptId: string;
        obligationId: string;
        providerAttemptReference: string;
        amountMinor: number;
        currency: string;
        paymentIntentId: string | null;
        sessionStatus: 'expired' | 'complete';
      }>;
    }>;

type ErrorCode = Extract<
  StripeSessionClosureResult,
  { ok: false }
>['error']['code'];
type LocalAttempt = Readonly<{
  id: string;
  obligationId: string;
  providerAttemptReference: string;
  idempotencyKey: string;
  amountMinor: number;
  currency: string;
  state: string;
  correlationId: string;
}>;
type SessionObservation = Readonly<{
  status: 'open' | 'complete' | 'expired';
  paymentStatus: 'paid' | 'unpaid';
  paymentIntentId: string | null;
}>;
type IntentObservation = Readonly<{
  status: string;
  amountReceived: number;
}>;
type RemoteObservation = Readonly<{
  session: SessionObservation;
  intent: IntentObservation | null;
}>;
type RemoteResult =
  | Readonly<{ ok: true; value: RemoteObservation }>
  | Readonly<{ ok: false; code: 'conflict' | 'unavailable' }>;

function refusal(code: ErrorCode): StripeSessionClosureResult {
  return Object.freeze({
    ok: false,
    error: Object.freeze({ code, retryable: code === 'unavailable' })
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownData(value: unknown, key: string): unknown {
  if (!record(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

function exactDataKeys(value: unknown, keys: readonly string[]): boolean {
  if (!record(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const ownKeys = Reflect.ownKeys(value);
  return (
    ownKeys.length === keys.length &&
    ownKeys.every((key) => {
      if (typeof key !== 'string' || !keys.includes(key)) return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor?.enumerable === true && 'value' in descriptor;
    })
  );
}

function token(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' && value.length <= maximum && TOKEN.test(value)
  );
}

function normalizeRequest(value: unknown): StripeSessionClosureRequest | null {
  try {
    if (!exactDataKeys(value, REQUEST_KEYS)) return null;
    const attemptId = ownData(value, 'attemptId');
    const obligationId = ownData(value, 'obligationId');
    const providerAttemptReference = ownData(value, 'providerAttemptReference');
    const idempotencyKey = ownData(value, 'idempotencyKey');
    const correlationId = ownData(value, 'correlationId');
    if (
      typeof attemptId !== 'string' ||
      !UUID_V4.test(attemptId) ||
      typeof obligationId !== 'string' ||
      !UUID_V4.test(obligationId) ||
      !token(providerAttemptReference, 191) ||
      !token(idempotencyKey, 128) ||
      !token(correlationId, 128)
    )
      return null;
    return Object.freeze({
      attemptId,
      obligationId,
      providerAttemptReference,
      idempotencyKey,
      correlationId
    });
  } catch {
    return null;
  }
}

function localAttempt(
  value: unknown,
  request: StripeSessionClosureRequest
): LocalAttempt | null {
  try {
    const attempt = ownData(value, 'attempt');
    const correlationId = ownData(value, 'correlationId');
    const id = ownData(attempt, 'id');
    const obligationId = ownData(attempt, 'obligationId');
    const providerAttemptReference = ownData(
      attempt,
      'providerAttemptReference'
    );
    const providerKey = ownData(attempt, 'providerKey');
    const idempotencyKey = ownData(attempt, 'idempotencyKey');
    const amountMinor = ownData(attempt, 'amountMinor');
    const currency = ownData(attempt, 'currency');
    const state = ownData(attempt, 'state');
    const lockVersion = ownData(attempt, 'lockVersion');
    if (
      id !== request.attemptId ||
      obligationId !== request.obligationId ||
      providerAttemptReference !== request.providerAttemptReference ||
      providerKey !== 'stripe' ||
      !token(idempotencyKey, 128) ||
      !Number.isSafeInteger(amountMinor) ||
      (amountMinor as number) <= 0 ||
      typeof currency !== 'string' ||
      !CURRENCY.test(currency) ||
      !Number.isSafeInteger(lockVersion) ||
      (lockVersion as number) <= 0 ||
      ![
        'created',
        'processing',
        'authorized',
        'settled',
        'failed',
        'cancelled'
      ].includes(state as string) ||
      !token(correlationId, 128)
    )
      return null;
    return Object.freeze({
      id: id as string,
      obligationId: obligationId as string,
      providerAttemptReference: providerAttemptReference as string,
      idempotencyKey,
      amountMinor: amountMinor as number,
      currency,
      state: state as string,
      correlationId
    });
  } catch {
    return null;
  }
}

function exactMetadata(value: unknown, local: LocalAttempt): boolean {
  if (!exactDataKeys(value, METADATA_KEYS)) return false;
  return (
    ownData(value, 'carlinacms_attempt_id') === local.id &&
    ownData(value, 'carlinacms_obligation_id') === local.obligationId &&
    ownData(value, 'carlinacms_correlation_id') === local.correlationId
  );
}

function clientReference(local: LocalAttempt): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-client-reference-v1',
        local.idempotencyKey,
        local.id
      ]),
      'utf8'
    )
    .digest('base64url');
  return `cc_${digest}`.slice(0, 96);
}

function expirationKey(
  mode: StripeCheckoutMode,
  request: StripeSessionClosureRequest
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-session-close-v1',
        mode,
        request.attemptId,
        request.obligationId,
        request.providerAttemptReference,
        request.idempotencyKey,
        request.correlationId
      ]),
      'utf8'
    )
    .digest('hex');
  return `stripe-close-${digest}`;
}

function intentId(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (token(value, 191)) return value;
  try {
    if (record(value)) {
      const id = ownData(value, 'id');
      if (token(id, 191)) return id;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function inspectSession(
  value: unknown,
  local: LocalAttempt,
  mode: StripeCheckoutMode
): SessionObservation | null {
  try {
    const status = ownData(value, 'status');
    const paymentStatus = ownData(value, 'payment_status');
    const paymentIntentId = intentId(ownData(value, 'payment_intent'));
    if (
      ownData(value, 'id') !== local.providerAttemptReference ||
      ownData(value, 'mode') !== 'payment' ||
      ownData(value, 'livemode') !== (mode === 'live') ||
      ownData(value, 'amount_total') !== local.amountMinor ||
      ownData(value, 'currency') !== local.currency.toLowerCase() ||
      ownData(value, 'client_reference_id') !== clientReference(local) ||
      !exactMetadata(ownData(value, 'metadata'), local) ||
      ownData(value, 'after_expiration') !== null ||
      ownData(value, 'recovered_from') !== null ||
      !['open', 'complete', 'expired'].includes(status as string) ||
      !['paid', 'unpaid'].includes(paymentStatus as string) ||
      paymentIntentId === undefined
    )
      return null;
    return Object.freeze({
      status: status as SessionObservation['status'],
      paymentStatus: paymentStatus as SessionObservation['paymentStatus'],
      paymentIntentId
    });
  } catch {
    return null;
  }
}

function inspectIntent(
  value: unknown,
  local: LocalAttempt,
  mode: StripeCheckoutMode,
  id: string
): IntentObservation | null {
  try {
    const status = ownData(value, 'status');
    const amountReceived = ownData(value, 'amount_received');
    if (
      ownData(value, 'id') !== id ||
      ownData(value, 'livemode') !== (mode === 'live') ||
      ownData(value, 'amount') !== local.amountMinor ||
      ownData(value, 'currency') !== local.currency.toLowerCase() ||
      !exactMetadata(ownData(value, 'metadata'), local) ||
      !INTENT_STATES.has(status as string) ||
      !Number.isSafeInteger(amountReceived) ||
      (amountReceived as number) < 0 ||
      (amountReceived as number) > local.amountMinor
    )
      return null;
    return Object.freeze({
      status: status as string,
      amountReceived: amountReceived as number
    });
  } catch {
    return null;
  }
}

async function observe(
  options: StripeSessionClosureOptions,
  local: LocalAttempt
): Promise<RemoteResult> {
  let sessionValue: unknown;
  try {
    sessionValue = await options.stripe.checkout.sessions.retrieve(
      local.providerAttemptReference
    );
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  const session = inspectSession(sessionValue, local, options.mode);
  if (!session) return { ok: false, code: 'conflict' };
  let intent: IntentObservation | null = null;
  if (session.paymentIntentId !== null) {
    let intentValue: unknown;
    try {
      if (typeof options.stripe.paymentIntents?.retrieve !== 'function')
        return { ok: false, code: 'unavailable' };
      intentValue = await options.stripe.paymentIntents.retrieve(
        session.paymentIntentId
      );
    } catch {
      return { ok: false, code: 'unavailable' };
    }
    intent = inspectIntent(
      intentValue,
      local,
      options.mode,
      session.paymentIntentId
    );
    if (!intent) return { ok: false, code: 'conflict' };
  }
  return { ok: true, value: Object.freeze({ session, intent }) };
}

function terminal(
  remote: RemoteObservation,
  local: LocalAttempt
): StripeSessionClosureResult {
  const { session, intent } = remote;
  if (session.status === 'open') return refusal('unavailable');
  if (session.status === 'expired') {
    if (local.state === 'settled' || session.paymentStatus !== 'unpaid')
      return refusal('conflict');
    if (intent !== null) {
      if (PENDING_INTENT_STATES.has(intent.status))
        return refusal('unavailable');
      if (intent.status !== 'canceled' || intent.amountReceived !== 0)
        return refusal('conflict');
    }
    return success('closed', remote, local);
  }
  if (
    session.paymentStatus === 'paid' &&
    intent?.status === 'succeeded' &&
    intent.amountReceived === local.amountMinor
  )
    return success('settled', remote, local);
  if (session.paymentStatus === 'unpaid' && intent === null)
    return refusal('unavailable');
  if (intent !== null && PENDING_INTENT_STATES.has(intent.status))
    return refusal('unavailable');
  return refusal('conflict');
}

function success(
  outcome: 'closed' | 'settled',
  remote: RemoteObservation,
  local: LocalAttempt
): StripeSessionClosureResult {
  const sessionStatus = remote.session.status;
  if (sessionStatus === 'open') return refusal('unavailable');
  return Object.freeze({
    ok: true,
    outcome,
    observation: Object.freeze({
      attemptId: local.id,
      obligationId: local.obligationId,
      providerAttemptReference: local.providerAttemptReference,
      amountMinor: local.amountMinor,
      currency: local.currency,
      paymentIntentId: remote.session.paymentIntentId,
      sessionStatus
    })
  });
}

/** Internal provider observation only. Composition validates the SDK client. */
export function createStripeSessionClosureService(
  options: StripeSessionClosureOptions
): Readonly<{
  closeSession(request: unknown): Promise<StripeSessionClosureResult>;
}> {
  return Object.freeze({
    async closeSession(value: unknown): Promise<StripeSessionClosureResult> {
      const request = normalizeRequest(value);
      if (!request) return refusal('invalid-input');
      let evidence: unknown;
      try {
        evidence = await options.payments.findCollectionAttemptProviderEvidence(
          'stripe',
          request.providerAttemptReference
        );
      } catch {
        return refusal('unavailable');
      }
      if (evidence === null || evidence === undefined)
        return refusal('unavailable');
      const local = localAttempt(evidence, request);
      if (!local) return refusal('conflict');
      const initial = await observe(options, local);
      if (!initial.ok) return refusal(initial.code);
      if (initial.value.session.status !== 'open')
        return terminal(initial.value, local);
      if (
        initial.value.session.paymentStatus !== 'unpaid' ||
        (initial.value.intent?.amountReceived ?? 0) !== 0 ||
        ['settled', 'failed', 'cancelled'].includes(local.state)
      )
        return refusal('conflict');
      try {
        const sessions = options.stripe.checkout.sessions;
        if (typeof sessions.expire !== 'function')
          return refusal('unavailable');
        await sessions.expire(
          local.providerAttemptReference,
          {},
          {
            idempotencyKey: expirationKey(options.mode, request)
          }
        );
      } catch {
        // The request may have reached Stripe. Re-read before deciding.
      }
      const fresh = await observe(options, local);
      if (!fresh.ok) return refusal(fresh.code);
      if (
        initial.value.session.paymentIntentId !== null &&
        fresh.value.session.paymentIntentId !==
          initial.value.session.paymentIntentId
      )
        return refusal('conflict');
      return terminal(fresh.value, local);
    }
  });
}
