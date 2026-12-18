import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';

export interface PaymentObligationCancellationRequest {
  readonly obligationId: string;
  readonly ownerReference: string;
  readonly lockVersion: number;
  readonly idempotencyKey: string;
  readonly correlationId: string;
}

/**
 * Structural evidence that one payment obligation was cancelled. A trusted
 * server provider is required; this DTO is not authorization and does not
 * prove an owner-wide collection fence or a refund workflow.
 */
export interface PaymentObligationCancellationProofV1 extends PaymentObligationCancellationRequest {
  readonly proofVersion: 'payment-obligation-cancellation-proof-v1';
  readonly state: 'cancelled';
  readonly cancelledLockVersion: number;
}

export type PaymentObligationCancellationErrorCode =
  'invalid-input' | 'conflict' | 'not-found' | 'unavailable';

export interface PaymentObligationCancellationError {
  readonly code: PaymentObligationCancellationErrorCode;
  readonly retryable: boolean;
  readonly correlationId: string;
}

export type PaymentObligationCancellationResult =
  | {
      readonly ok: true;
      readonly outcome: 'cancelled' | 'replayed';
      readonly proof: PaymentObligationCancellationProofV1;
    }
  | {
      readonly ok: false;
      readonly error: PaymentObligationCancellationError;
    };

/**
 * Installation-owned provider port for cancelling one payment obligation.
 * It does not establish an owner-wide collection fence or perform refunds.
 * Consumers must compare every echoed request field against the persisted
 * command before relying on the returned proof.
 */
export interface PaymentObligationCancellationContract {
  cancelObligation(
    request: PaymentObligationCancellationRequest
  ): Promise<PaymentObligationCancellationResult>;
}

const requestKeys = Object.freeze([
  'correlationId',
  'idempotencyKey',
  'lockVersion',
  'obligationId',
  'ownerReference'
] as const);

const proofKeys = Object.freeze([
  ...requestKeys,
  'cancelledLockVersion',
  'proofVersion',
  'state'
] as const);

const successKeys = Object.freeze(['ok', 'outcome', 'proof'] as const);
const errorKeys = Object.freeze(['error', 'ok'] as const);
const cancellationErrorKeys = Object.freeze([
  'code',
  'correlationId',
  'retryable'
] as const);

const tokenPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const obligationIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/**
 * Read an exact plain data record without invoking caller getters. The fresh
 * null-prototype snapshot also prevents later caller mutation from changing
 * values while the contract is being validated or normalized.
 */
function readExactRecord(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object') return null;

  try {
    if (Array.isArray(value)) return null;
    if (Object.getPrototypeOf(value) !== Object.prototype) return null;

    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string')
    ) {
      return null;
    }

    const actual = (ownKeys as string[]).sort();
    const expected = [...keys].sort();
    if (!actual.every((key, index) => key === expected[index])) return null;

    const snapshot: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        !descriptor ||
        descriptor.enumerable !== true ||
        !Object.hasOwn(descriptor, 'value') ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
      ) {
        return null;
      }
      snapshot[key] = descriptor.value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function isToken(value: unknown, maximumLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximumLength &&
    value.trim() === value &&
    tokenPattern.test(value)
  );
}

function hasValidRequestValues(value: Record<string, unknown>): boolean {
  return (
    typeof value.obligationId === 'string' &&
    value.obligationId.length === 36 &&
    obligationIdPattern.test(value.obligationId) &&
    isToken(value.ownerReference, 120) &&
    typeof value.lockVersion === 'number' &&
    Number.isSafeInteger(value.lockVersion) &&
    value.lockVersion >= 1 &&
    value.lockVersion <= 2_147_483_646 &&
    isToken(value.idempotencyKey, 128) &&
    isToken(value.correlationId, 128)
  );
}

function copyRequest(
  value: Record<string, unknown>
): PaymentObligationCancellationRequest {
  return {
    obligationId: value.obligationId as string,
    ownerReference: value.ownerReference as string,
    lockVersion: value.lockVersion as number,
    idempotencyKey: value.idempotencyKey as string,
    correlationId: value.correlationId as string
  };
}

function readRequest(
  value: unknown
): PaymentObligationCancellationRequest | null {
  const record = readExactRecord(value, requestKeys);
  if (!record || !hasValidRequestValues(record)) return null;
  return copyRequest(record);
}

/** Validate the exact provider-neutral single-obligation cancellation request. */
export function isValidPaymentObligationCancellationRequest(
  value: unknown
): value is PaymentObligationCancellationRequest {
  return readRequest(value) !== null;
}

/** Return a detached, frozen copy of a valid cancellation request. */
export function freezePaymentObligationCancellationRequest(
  value: unknown
): PaymentObligationCancellationRequest {
  const request = readRequest(value);
  if (!request) {
    throw new TypeError('Payment obligation cancellation request is invalid.');
  }
  return Object.freeze(request);
}

export function normalizePaymentObligationCancellationRequest(
  value: unknown
): PaymentObligationCancellationRequest {
  return freezePaymentObligationCancellationRequest(value);
}

function readProof(
  value: unknown
): PaymentObligationCancellationProofV1 | null {
  const record = readExactRecord(value, proofKeys);
  if (
    !record ||
    !hasValidRequestValues(record) ||
    record.proofVersion !== 'payment-obligation-cancellation-proof-v1' ||
    record.state !== 'cancelled' ||
    record.cancelledLockVersion !== (record.lockVersion as number) + 1
  ) {
    return null;
  }

  return {
    ...copyRequest(record),
    proofVersion: 'payment-obligation-cancellation-proof-v1',
    state: 'cancelled',
    cancelledLockVersion: record.cancelledLockVersion as number
  };
}

function readCancellationError(
  value: unknown
): PaymentObligationCancellationError | null {
  const record = readExactRecord(value, cancellationErrorKeys);
  if (
    !record ||
    !['invalid-input', 'conflict', 'not-found', 'unavailable'].includes(
      record.code as PaymentObligationCancellationErrorCode
    ) ||
    typeof record.retryable !== 'boolean' ||
    record.retryable !== (record.code === 'unavailable') ||
    !isToken(record.correlationId, 128)
  ) {
    return null;
  }

  return {
    code: record.code as PaymentObligationCancellationErrorCode,
    retryable: record.retryable,
    correlationId: record.correlationId
  };
}

function readResult(
  value: unknown
): PaymentObligationCancellationResult | null {
  const success = readExactRecord(value, successKeys);
  if (success) {
    const proof = readProof(success.proof);
    if (
      success.ok !== true ||
      (success.outcome !== 'cancelled' && success.outcome !== 'replayed') ||
      !proof
    ) {
      return null;
    }
    return {
      ok: true,
      outcome: success.outcome,
      proof
    };
  }

  const failure = readExactRecord(value, errorKeys);
  if (!failure || failure.ok !== false) return null;
  const error = readCancellationError(failure.error);
  if (!error) return null;
  return { ok: false, error };
}

/** Validate a complete cancellation result and its nested proof or error. */
export function isValidPaymentObligationCancellationResult(
  value: unknown
): value is PaymentObligationCancellationResult {
  return readResult(value) !== null;
}

function freezeProof(
  value: PaymentObligationCancellationProofV1
): PaymentObligationCancellationProofV1 {
  return Object.freeze({
    obligationId: value.obligationId,
    ownerReference: value.ownerReference,
    lockVersion: value.lockVersion,
    idempotencyKey: value.idempotencyKey,
    correlationId: value.correlationId,
    proofVersion: value.proofVersion,
    state: value.state,
    cancelledLockVersion: value.cancelledLockVersion
  });
}

/** Normalize a result into detached frozen envelopes and nested DTOs. */
export function normalizePaymentObligationCancellationResult(
  value: unknown
): PaymentObligationCancellationResult {
  const result = readResult(value);
  if (!result) {
    throw new TypeError('Payment obligation cancellation result is invalid.');
  }
  if (result.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: result.outcome,
      proof: freezeProof(result.proof)
    });
  }
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code: result.error.code,
      retryable: result.error.retryable,
      correlationId: result.error.correlationId
    })
  });
}

export function freezePaymentObligationCancellationResult(
  value: unknown
): PaymentObligationCancellationResult {
  return normalizePaymentObligationCancellationResult(value);
}

export const paymentObligationCancellationCapability =
  defineCapability<PaymentObligationCancellationContract>({
    id: 'payments.obligation-cancellation',
    version: 1,
    description:
      'Cancel one payment obligation; this does not provide an owner-wide collection fence or a refund workflow.'
  });

export type PaymentObligationCancellationCapability =
  CapabilityContract<PaymentObligationCancellationContract>;
