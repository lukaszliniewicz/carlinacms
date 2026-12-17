import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import { privateDomainBounds } from './shared';
import type { PrivateDomainCorrelationId } from './shared';
import {
  validPaymentAmount,
  validPaymentCorrelation,
  validPaymentCurrency,
  validPaymentOpaque,
  validPaymentTimestamp
} from './payment-collection';
import type {
  PaymentCurrencyCode,
  PaymentMinorAmount
} from './payment-collection';

export type PaymentObligationKind = 'deposit' | 'balance' | 'custom';

export interface PaymentObligationProvisioningRequest {
  /** Opaque owner-domain reference; never a name, email, phone, or address. */
  readonly ownerReference: string;
  readonly kind: PaymentObligationKind;
  /** Positive safe integer in minor currency units. */
  readonly amountMinor: PaymentMinorAmount;
  /** Uppercase three-letter currency code. */
  readonly currency: PaymentCurrencyCode;
  /** Stable retry identity for this exact owner request. */
  readonly idempotencyKey: string;
  /** Lowercase SHA-256 commitment to the owner's canonical request evidence. */
  readonly ownerRequestHash: string;
  readonly correlationId: PrivateDomainCorrelationId;
  /**
   * Canonical UTC ISO-8601 provisioning deadline. A new obligation may be
   * created only strictly before this instant; it is not business expiry.
   */
  readonly provisioningDeadlineAt: string;
  /** Canonical UTC ISO-8601 due date, when the owner supplies one. */
  readonly dueAt?: string;
  /**
   * Canonical UTC ISO-8601 business expiry, when the owner supplies one.
   * No ordering relative to `provisioningDeadlineAt` is implied.
   */
  readonly expiresAt?: string;
}

/** The exact proof returned after one obligation was provisioned or replayed. */
export interface PaymentObligationProofV1 extends PaymentObligationProvisioningRequest {
  readonly proofVersion: 'payment-obligation-proof-v1';
  /** Opaque Payments-owned obligation identity; no provider semantics. */
  readonly obligationId: string;
}

export type PaymentObligationProvisioningOutcome = 'provisioned' | 'replayed';

export interface PaymentObligationProvisioningError {
  readonly code:
    | 'invalid-input'
    | 'conflict'
    | 'unavailable'
    | 'expired'
    | 'not-provisioned';
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentObligationProvisioningResult =
  | {
      readonly ok: true;
      readonly outcome: PaymentObligationProvisioningOutcome;
      readonly proof: PaymentObligationProofV1;
    }
  | {
      readonly ok: false;
      readonly error: PaymentObligationProvisioningError;
    };

/**
 * Installation-owned provider port for idempotent obligation provisioning.
 * An exact prior replay may succeed after `provisioningDeadlineAt`, but a new
 * create at or after that instant must return `expired`.
 */
export interface PaymentObligationProvisioningContract {
  provisionObligation(
    request: PaymentObligationProvisioningRequest
  ): Promise<PaymentObligationProvisioningResult>;
  /**
   * Replay-only recovery of a previously provisioned obligation. This method
   * must never create an obligation; absent prior proof returns
   * `not-provisioned`.
   */
  recoverObligation(
    request: PaymentObligationProvisioningRequest
  ): Promise<PaymentObligationProvisioningResult>;
}

const paymentObligationProvisioningProofRequiredKeys = Object.freeze([
  'amountMinor',
  'correlationId',
  'currency',
  'idempotencyKey',
  'kind',
  'obligationId',
  'ownerReference',
  'ownerRequestHash',
  'provisioningDeadlineAt',
  'proofVersion'
] as const);
const paymentObligationProvisioningErrorCodes: readonly PaymentObligationProvisioningError['code'][] =
  Object.freeze([
    'invalid-input',
    'conflict',
    'unavailable',
    'expired',
    'not-provisioned'
  ]);
const paymentObligationProvisioningKinds: readonly PaymentObligationKind[] =
  Object.freeze(['deposit', 'balance', 'custom']);
const paymentObligationProvisioningOutcomes: readonly PaymentObligationProvisioningOutcome[] =
  Object.freeze(['provisioned', 'replayed']);
const paymentObligationProofVersion = 'payment-obligation-proof-v1' as const;
const paymentObligationHashPattern = /^[a-f0-9]{64}$/u;

function exactPaymentObligationShape(
  value: object,
  keys: readonly string[]
): boolean {
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string')
    ) {
      return false;
    }
    const expected = [...keys].sort();
    const actual = (ownKeys as string[]).sort();
    return (
      actual.every((key, index) => key === expected[index]) &&
      actual.every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor?.enumerable === true &&
          descriptor.get === undefined &&
          descriptor.set === undefined
        );
      })
    );
  } catch {
    return false;
  }
}

function paymentObligationKeys(
  value: object,
  required: readonly string[]
): readonly string[] | null {
  const hasDueAt = Object.hasOwn(value, 'dueAt');
  const hasExpiresAt = Object.hasOwn(value, 'expiresAt');
  const keys = [
    ...required,
    ...(hasDueAt ? ['dueAt'] : []),
    ...(hasExpiresAt ? ['expiresAt'] : [])
  ];
  return keys;
}

function validPaymentObligationOwnerReference(value: unknown): value is string {
  return validPaymentOpaque(
    value,
    privateDomainBounds.paymentOwnerReferenceCharacters
  );
}

function validPaymentObligationRequestValues(
  value: unknown
): value is PaymentObligationProvisioningRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<PaymentObligationProvisioningRequest>;
  if (
    !paymentObligationProvisioningKinds.includes(
      candidate.kind as PaymentObligationKind
    ) ||
    !validPaymentObligationOwnerReference(candidate.ownerReference) ||
    !validPaymentAmount(candidate.amountMinor) ||
    !validPaymentCurrency(candidate.currency) ||
    !validPaymentOpaque(
      candidate.idempotencyKey,
      privateDomainBounds.paymentIdempotencyKeyCharacters
    ) ||
    typeof candidate.ownerRequestHash !== 'string' ||
    candidate.ownerRequestHash.length !==
      privateDomainBounds.paymentOwnerRequestHashCharacters ||
    !paymentObligationHashPattern.test(candidate.ownerRequestHash) ||
    !validPaymentCorrelation(candidate.correlationId) ||
    !validPaymentTimestamp(candidate.provisioningDeadlineAt) ||
    (candidate.dueAt !== undefined &&
      !validPaymentTimestamp(candidate.dueAt)) ||
    (candidate.expiresAt !== undefined &&
      !validPaymentTimestamp(candidate.expiresAt))
  ) {
    return false;
  }
  if (candidate.dueAt !== undefined && candidate.expiresAt !== undefined) {
    return Date.parse(candidate.dueAt) <= Date.parse(candidate.expiresAt);
  }
  return true;
}

function validPaymentObligationProvisioningRequestShape(
  value: unknown
): value is PaymentObligationProvisioningRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    const keys = paymentObligationKeys(value, [
      'amountMinor',
      'correlationId',
      'currency',
      'idempotencyKey',
      'kind',
      'ownerReference',
      'ownerRequestHash',
      'provisioningDeadlineAt'
    ]);
    return (
      keys !== null &&
      exactPaymentObligationShape(value, keys) &&
      validPaymentObligationRequestValues(value)
    );
  } catch {
    return false;
  }
}

/** Validate the exact provider-neutral obligation provisioning request. */
export function isValidPaymentObligationProvisioningRequest(
  value: unknown
): value is PaymentObligationProvisioningRequest {
  return validPaymentObligationProvisioningRequestShape(value);
}

/** Return a fresh, deeply frozen request containing no caller accessors. */
export function freezePaymentObligationProvisioningRequest(
  value: unknown
): PaymentObligationProvisioningRequest {
  if (!isValidPaymentObligationProvisioningRequest(value)) {
    throw new TypeError('Payment obligation provisioning request is invalid.');
  }
  return Object.freeze({
    ownerReference: value.ownerReference,
    kind: value.kind,
    amountMinor: value.amountMinor,
    currency: value.currency,
    idempotencyKey: value.idempotencyKey,
    ownerRequestHash: value.ownerRequestHash,
    correlationId: value.correlationId,
    provisioningDeadlineAt: value.provisioningDeadlineAt,
    ...(value.dueAt === undefined ? {} : { dueAt: value.dueAt }),
    ...(value.expiresAt === undefined ? {} : { expiresAt: value.expiresAt })
  });
}

function validPaymentObligationProof(
  value: unknown
): value is PaymentObligationProofV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    const keys = paymentObligationKeys(value, [
      ...paymentObligationProvisioningProofRequiredKeys
    ]);
    return (
      keys !== null &&
      exactPaymentObligationShape(value, keys) &&
      (value as Partial<PaymentObligationProofV1>).proofVersion ===
        paymentObligationProofVersion &&
      validPaymentOpaque(
        (value as Partial<PaymentObligationProofV1>).obligationId,
        privateDomainBounds.paymentIdCharacters
      ) &&
      validPaymentObligationRequestValues(value)
    );
  } catch {
    return false;
  }
}

function freezePaymentObligationProof(
  value: PaymentObligationProofV1
): PaymentObligationProofV1 {
  return Object.freeze({
    proofVersion: paymentObligationProofVersion,
    obligationId: value.obligationId,
    ownerReference: value.ownerReference,
    kind: value.kind,
    amountMinor: value.amountMinor,
    currency: value.currency,
    idempotencyKey: value.idempotencyKey,
    ownerRequestHash: value.ownerRequestHash,
    correlationId: value.correlationId,
    provisioningDeadlineAt: value.provisioningDeadlineAt,
    ...(value.dueAt === undefined ? {} : { dueAt: value.dueAt }),
    ...(value.expiresAt === undefined ? {} : { expiresAt: value.expiresAt })
  });
}

function validPaymentObligationProvisioningError(
  value: unknown
): value is PaymentObligationProvisioningError {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentObligationShape(value, ['code', 'correlationId', 'retryable'])
  )
    return false;
  const candidate = value as Partial<PaymentObligationProvisioningError>;
  return (
    typeof candidate.code === 'string' &&
    paymentObligationProvisioningErrorCodes.includes(
      candidate.code as PaymentObligationProvisioningError['code']
    ) &&
    typeof candidate.retryable === 'boolean' &&
    ((candidate.code !== 'expired' && candidate.code !== 'not-provisioned') ||
      candidate.retryable === false) &&
    validPaymentCorrelation(candidate.correlationId)
  );
}

export function isValidPaymentObligationProvisioningResult(
  value: unknown
): value is PaymentObligationProvisioningResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    if (Object.hasOwn(value, 'proof')) {
      const candidate = value as Partial<
        Extract<PaymentObligationProvisioningResult, { readonly ok: true }>
      >;
      return (
        exactPaymentObligationShape(value, ['ok', 'outcome', 'proof']) &&
        candidate.ok === true &&
        typeof candidate.outcome === 'string' &&
        paymentObligationProvisioningOutcomes.includes(
          candidate.outcome as PaymentObligationProvisioningOutcome
        ) &&
        validPaymentObligationProof(candidate.proof)
      );
    }
    if (!exactPaymentObligationShape(value, ['error', 'ok'])) return false;
    const candidate = value as Partial<
      Extract<PaymentObligationProvisioningResult, { readonly ok: false }>
    >;
    return (
      candidate.ok === false &&
      validPaymentObligationProvisioningError(candidate.error)
    );
  } catch {
    return false;
  }
}

/** Normalize a result into an exact frozen envelope and proof/error DTO. */
export function normalizePaymentObligationProvisioningResult(
  value: unknown
): PaymentObligationProvisioningResult {
  if (!isValidPaymentObligationProvisioningResult(value)) {
    throw new TypeError('Payment obligation provisioning result is invalid.');
  }
  if (value.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: value.outcome,
      proof: freezePaymentObligationProof(value.proof)
    });
  }
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code: value.error.code,
      retryable: value.error.retryable,
      correlationId: value.error.correlationId
    })
  });
}

export const paymentObligationProvisioningCapability =
  defineCapability<PaymentObligationProvisioningContract>({
    id: 'payments.obligation-provisioning',
    version: 1,
    description:
      'Provision and replay provider-neutral payment obligations before a canonical provisioning deadline.'
  });

export type PaymentObligationProvisioningCapability =
  CapabilityContract<PaymentObligationProvisioningContract>;
