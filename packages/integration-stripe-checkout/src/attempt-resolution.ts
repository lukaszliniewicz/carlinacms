import {
  normalizePaymentAttemptResolutionProof,
  normalizePaymentAttemptResolutionRequest,
  type PaymentAttemptResolutionContract,
  type PaymentAttemptResolutionRequest,
  type PaymentAttemptResolutionResult
} from '@carlinacms/core/private-domain-capabilities';

import type { StripeSessionClosureResult } from './session-closure';

type StripeSessionClosure = Readonly<{
  closeSession(request: unknown): Promise<StripeSessionClosureResult>;
}>;

type ClosureObservation = Readonly<{
  attemptId: unknown;
  obligationId: unknown;
  providerAttemptReference: unknown;
  amountMinor: unknown;
  currency: unknown;
  paymentIntentId: unknown;
  sessionStatus: unknown;
}>;

const observationKeys = [
  'attemptId',
  'obligationId',
  'providerAttemptReference',
  'amountMinor',
  'currency',
  'paymentIntentId',
  'sessionStatus'
] as const;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;

function ownDataRecord(
  value: unknown,
  expectedKeys: readonly string[]
): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== expectedKeys.length ||
    !ownKeys.every(
      (key) => typeof key === 'string' && expectedKeys.includes(key)
    )
  )
    return null;
  const record: Record<string, unknown> = {};
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
      return null;
    record[key] = descriptor.value;
  }
  return record;
}

function unavailable(): PaymentAttemptResolutionResult {
  return Object.freeze({ ok: false, code: 'unavailable' });
}

function refusal(
  code: Extract<PaymentAttemptResolutionResult, { ok: false }>['code']
): PaymentAttemptResolutionResult {
  return Object.freeze({ ok: false, code });
}

function closureFailure(value: unknown): PaymentAttemptResolutionResult {
  try {
    const result = ownDataRecord(value, ['ok', 'error']);
    const error = ownDataRecord(result?.error, ['code', 'retryable']);
    if (
      !result ||
      result.ok !== false ||
      !error ||
      (error.code !== 'invalid-input' &&
        error.code !== 'conflict' &&
        error.code !== 'unavailable') ||
      error.retryable !== (error.code === 'unavailable')
    )
      return unavailable();
    return refusal(error.code);
  } catch {
    return unavailable();
  }
}

function observation(
  value: unknown,
  request: PaymentAttemptResolutionRequest,
  outcome: 'closed' | 'settled'
): ClosureObservation | null {
  try {
    const row = ownDataRecord(value, observationKeys);
    if (
      !row ||
      row.attemptId !== request.attemptId ||
      row.obligationId !== request.obligationId ||
      row.providerAttemptReference !== request.providerAttemptReference ||
      row.amountMinor !== request.amountMinor ||
      row.currency !== request.currency ||
      (outcome === 'settled'
        ? row.sessionStatus !== 'complete' ||
          typeof row.paymentIntentId !== 'string' ||
          row.paymentIntentId.length > 191 ||
          !TOKEN.test(row.paymentIntentId)
        : row.sessionStatus !== 'expired' ||
          (row.paymentIntentId !== null &&
            (typeof row.paymentIntentId !== 'string' ||
              row.paymentIntentId.length > 191 ||
              !TOKEN.test(row.paymentIntentId))))
    )
      return null;
    return row as ClosureObservation;
  } catch {
    return null;
  }
}

function closureProof(
  value: unknown,
  request: PaymentAttemptResolutionRequest
): PaymentAttemptResolutionResult {
  try {
    const result = ownDataRecord(value, ['ok', 'outcome', 'observation']);
    if (
      !result ||
      result.ok !== true ||
      (result.outcome !== 'closed' && result.outcome !== 'settled')
    )
      return unavailable();
    const normalized = observation(result.observation, request, result.outcome);
    if (!normalized) return unavailable();
    const proof = normalizePaymentAttemptResolutionProof(
      {
        ...request,
        outcome: result.outcome,
        providerSettlementReference:
          result.outcome === 'settled' ? normalized.paymentIntentId : null
      },
      request
    );
    if (!proof) return unavailable();
    return Object.freeze({ ok: true, proof });
  } catch {
    return unavailable();
  }
}

function closureRequest(request: PaymentAttemptResolutionRequest): Readonly<{
  attemptId: string;
  obligationId: string;
  providerAttemptReference: string;
  idempotencyKey: string;
  correlationId: string;
}> {
  return Object.freeze({
    attemptId: request.attemptId,
    obligationId: request.obligationId,
    providerAttemptReference: request.providerAttemptReference,
    idempotencyKey: request.idempotencyKey,
    correlationId: request.correlationId
  });
}

/** Translate Stripe's bounded terminal observation into the neutral Core proof. */
export function createStripeAttemptResolutionService(
  closure: StripeSessionClosure
): PaymentAttemptResolutionContract {
  return Object.freeze({
    async resolveAttempt(
      value: unknown
    ): Promise<PaymentAttemptResolutionResult> {
      const request = normalizePaymentAttemptResolutionRequest(value);
      if (!request) return refusal('invalid-input');
      if (request.providerKey !== 'stripe') return unavailable();

      try {
        const result = await closure.closeSession(closureRequest(request));
        if (!result || typeof result !== 'object' || Array.isArray(result))
          return unavailable();
        const prototype = Object.getPrototypeOf(result);
        const status = Object.getOwnPropertyDescriptor(result, 'ok');
        if (
          (prototype !== Object.prototype && prototype !== null) ||
          !status?.enumerable ||
          !Object.hasOwn(status, 'value')
        )
          return unavailable();
        return status.value === false
          ? closureFailure(result)
          : status.value === true
            ? closureProof(result, request)
            : unavailable();
      } catch {
        return unavailable();
      }
    }
  });
}
