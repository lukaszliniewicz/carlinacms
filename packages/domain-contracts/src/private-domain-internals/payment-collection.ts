import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import {
  hasPrivateDomainControlCharacter,
  privateDomainBounds
} from './shared';
import type { PrivateDomainCorrelationId, PrivateDomainId } from './shared';

/**
 * Provider-neutral payment collection and settlement ports. These contracts
 * carry only the minimum immutable payment evidence needed by an installation
 * to compose a payment provider with its own booking or commerce domain.
 *
 * The payment module owns obligations, attempts, and settlement evidence;
 * the domain that created an obligation owns its meaning. In particular, a
 * hosted browser return is never a settlement signal and these ports contain
 * no provider SDK, credential, card, customer, or raw payload fields.
 */
export type PaymentMinorAmount = number;
export type PaymentCurrencyCode = string;

export type PaymentCollectionOutcome = 'initiated' | 'replayed';

export interface PaymentHostedAction {
  /** A provider-neutral browser action; no provider session or token identity. */
  readonly kind: 'redirect';
  /** Short-lived HTTPS location supplied for the hosted action. */
  readonly url: string;
  /** Optional action expiry; this does not create or extend a domain hold. */
  readonly expiresAt?: string;
}

export interface PaymentCollectionRequest {
  /** Opaque Payments-owned obligation identity supplied by installation orchestration. */
  readonly obligationId: PrivateDomainId;
  /** Positive safe integer amount in the explicitly supplied currency. */
  readonly amountMinor: PaymentMinorAmount;
  /** Uppercase three-letter ISO-4217-like code, e.g. `PLN`. */
  readonly currency: PaymentCurrencyCode;
  /** Stable retry identity for this collection initiation. */
  readonly idempotencyKey: string;
  /** Non-secret workflow correlation, not a party or provider identity. */
  readonly correlationId: PrivateDomainCorrelationId;
}

export interface PaymentCollectionReceipt {
  /** Opaque Payments-owned attempt identity. */
  readonly attemptId: PrivateDomainId;
  readonly obligationId: PrivateDomainId;
  readonly amountMinor: PaymentMinorAmount;
  readonly currency: PaymentCurrencyCode;
  readonly hostedAction: PaymentHostedAction;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentCollectionErrorCode =
  'invalid-input' | 'not-found' | 'conflict' | 'unavailable';

export interface PaymentCollectionError {
  readonly code: PaymentCollectionErrorCode;
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentCollectionResult =
  | {
      readonly ok: true;
      readonly outcome: PaymentCollectionOutcome;
      readonly value: PaymentCollectionReceipt;
    }
  | {
      readonly ok: false;
      readonly error: PaymentCollectionError;
    };

/**
 * Evidence delivered to the owning domain after a verified settlement. The
 * consumer must make delivery idempotent on `idempotencyKey` and reject a
 * changed evidence tuple under the same key.
 */
export interface PaymentSettlementEvidence {
  /** Opaque Payments-owned settlement identity. */
  readonly settlementId: PrivateDomainId;
  /** Opaque identity of the obligation settled by this evidence. */
  readonly obligationId: PrivateDomainId;
  readonly amountMinor: PaymentMinorAmount;
  readonly currency: PaymentCurrencyCode;
  /** Canonical UTC ISO-8601 time at which settlement was accepted. */
  readonly settledAt: string;
  /** Stable retry/deduplication identity for evidence delivery. */
  readonly idempotencyKey: string;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentSettlementConsumerOutcome = 'recorded' | 'replayed';

export type PaymentSettlementConsumerErrorCode =
  'invalid-input' | 'not-found' | 'conflict' | 'unavailable';

export interface PaymentSettlementConsumerError {
  readonly code: PaymentSettlementConsumerErrorCode;
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentSettlementConsumerResult =
  | {
      readonly ok: true;
      readonly outcome: PaymentSettlementConsumerOutcome;
      readonly value: PaymentSettlementEvidence;
    }
  | {
      readonly ok: false;
      readonly error: PaymentSettlementConsumerError;
    };

/** Initiates collection but never treats a browser return as settlement. */
export interface PaymentCollectionContract {
  initiateCollection(
    request: PaymentCollectionRequest
  ): Promise<PaymentCollectionResult>;
}

/**
 * Version-2 collection request with an owning-domain authority deadline.
 * Providers must echo this exact canonical timestamp in the receipt.
 */
export interface PaymentCollectionRequestV2 {
  /** Opaque Payments-owned obligation identity supplied by installation orchestration. */
  readonly obligationId: PrivateDomainId;
  /** Positive safe integer amount in the explicitly supplied currency. */
  readonly amountMinor: PaymentMinorAmount;
  /** Uppercase three-letter ISO-4217-like code, e.g. `PLN`. */
  readonly currency: PaymentCurrencyCode;
  /** Stable retry identity for this collection initiation. */
  readonly idempotencyKey: string;
  /** Owning-domain authority deadline; provider actions may not extend it. */
  readonly collectionDeadlineAt: string;
  /** Non-secret workflow correlation, not a party or provider identity. */
  readonly correlationId: PrivateDomainCorrelationId;
}

export interface PaymentCollectionReceiptV2 {
  /** Opaque Payments-owned attempt identity. */
  readonly attemptId: PrivateDomainId;
  readonly obligationId: PrivateDomainId;
  readonly amountMinor: PaymentMinorAmount;
  readonly currency: PaymentCurrencyCode;
  /** Exact owning-domain deadline echoed from the accepted request. */
  readonly collectionDeadlineAt: string;
  readonly hostedAction: PaymentHostedAction;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PaymentCollectionResultV2 =
  | {
      readonly ok: true;
      readonly outcome: PaymentCollectionOutcome;
      readonly value: PaymentCollectionReceiptV2;
    }
  | {
      readonly ok: false;
      readonly error: PaymentCollectionError;
    };

/** Initiates deadline-aware collection without treating a browser return as settlement. */
export interface PaymentCollectionContractV2 {
  initiateCollection(
    request: PaymentCollectionRequestV2
  ): Promise<PaymentCollectionResultV2>;
}

/**
 * Installation-owned consumer for verified settlement evidence. Payments
 * adapters call this through the installation composition root; the contract
 * does not import Booking or any other optional module.
 */
export interface PaymentSettlementConsumerContract {
  consumeSettlement(
    evidence: PaymentSettlementEvidence
  ): Promise<PaymentSettlementConsumerResult>;
}

const paymentCollectionRequestKeys = Object.freeze([
  'amountMinor',
  'correlationId',
  'currency',
  'idempotencyKey',
  'obligationId'
] as const);
const paymentCollectionReceiptKeys = Object.freeze([
  'amountMinor',
  'attemptId',
  'correlationId',
  'currency',
  'hostedAction',
  'obligationId'
] as const);
const paymentCollectionRequestV2Keys = Object.freeze([
  ...paymentCollectionRequestKeys,
  'collectionDeadlineAt'
] as const);
const paymentCollectionReceiptV2Keys = Object.freeze([
  ...paymentCollectionReceiptKeys,
  'collectionDeadlineAt'
] as const);
const paymentSettlementEvidenceKeys = Object.freeze([
  'amountMinor',
  'correlationId',
  'currency',
  'idempotencyKey',
  'obligationId',
  'settledAt',
  'settlementId'
] as const);
const paymentCollectionErrorCodes: readonly PaymentCollectionErrorCode[] =
  Object.freeze(['invalid-input', 'not-found', 'conflict', 'unavailable']);
const paymentSettlementErrorCodes: readonly PaymentSettlementConsumerErrorCode[] =
  Object.freeze(['invalid-input', 'not-found', 'conflict', 'unavailable']);
const paymentCollectionOutcomes: readonly PaymentCollectionOutcome[] =
  Object.freeze(['initiated', 'replayed']);
const paymentSettlementOutcomes: readonly PaymentSettlementConsumerOutcome[] =
  Object.freeze(['recorded', 'replayed']);
const paymentIdentifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const paymentCorrelationPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const paymentCurrencyPattern = /^[A-Z]{3}$/u;

function exactPaymentShape(value: object, keys: readonly string[]): boolean {
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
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

export function validPaymentOpaque(
  value: unknown,
  maximum: number
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !hasPrivateDomainControlCharacter(value) &&
    paymentIdentifierPattern.test(value)
  );
}

export function validPaymentCorrelation(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= privateDomainBounds.correlationIdCharacters &&
    value.trim() === value &&
    !hasPrivateDomainControlCharacter(value) &&
    paymentCorrelationPattern.test(value)
  );
}

export function validPaymentAmount(
  value: unknown
): value is PaymentMinorAmount {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function validPaymentCurrency(
  value: unknown
): value is PaymentCurrencyCode {
  return (
    typeof value === 'string' &&
    value.length === privateDomainBounds.paymentCurrencyCharacters &&
    paymentCurrencyPattern.test(value)
  );
}

export function validPaymentTimestamp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > privateDomainBounds.paymentTimestampCharacters
  )
    return false;
  try {
    return value === new Date(value).toISOString();
  } catch {
    return false;
  }
}

function validPaymentHostedAction(
  value: unknown
): value is PaymentHostedAction {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(
      value,
      Object.hasOwn(value, 'expiresAt')
        ? ['kind', 'url', 'expiresAt']
        : ['kind', 'url']
    )
  )
    return false;
  const candidate = value as Partial<PaymentHostedAction>;
  if (
    candidate.kind !== 'redirect' ||
    typeof candidate.url !== 'string' ||
    candidate.url.length === 0 ||
    candidate.url.length > privateDomainBounds.paymentHostedActionUrlCharacters
  ) {
    return false;
  }
  try {
    const url = new URL(candidate.url);
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      return false;
    }
  } catch {
    return false;
  }
  return (
    candidate.expiresAt === undefined ||
    validPaymentTimestamp(candidate.expiresAt)
  );
}

type PaymentCollectionRequestFields = Pick<
  PaymentCollectionRequest,
  | 'obligationId'
  | 'amountMinor'
  | 'currency'
  | 'idempotencyKey'
  | 'correlationId'
>;

function validPaymentCollectionRequestFields(
  candidate: Partial<PaymentCollectionRequestFields>
): boolean {
  return (
    validPaymentOpaque(
      candidate.obligationId,
      privateDomainBounds.paymentIdCharacters
    ) &&
    validPaymentAmount(candidate.amountMinor) &&
    validPaymentCurrency(candidate.currency) &&
    validPaymentOpaque(
      candidate.idempotencyKey,
      privateDomainBounds.paymentIdempotencyKeyCharacters
    ) &&
    validPaymentCorrelation(candidate.correlationId)
  );
}

function validPaymentCollectionRequestShape(
  value: unknown
): value is PaymentCollectionRequest {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, paymentCollectionRequestKeys)
  )
    return false;
  const candidate = value as Partial<PaymentCollectionRequest>;
  return validPaymentCollectionRequestFields(candidate);
}

export function isValidPaymentCollectionRequest(
  value: unknown
): value is PaymentCollectionRequest {
  try {
    return validPaymentCollectionRequestShape(value);
  } catch {
    return false;
  }
}

export function freezePaymentCollectionRequest(
  value: unknown
): PaymentCollectionRequest {
  if (!isValidPaymentCollectionRequest(value)) {
    throw new TypeError('Payment collection request is invalid.');
  }
  return Object.freeze({
    obligationId: value.obligationId,
    amountMinor: value.amountMinor,
    currency: value.currency,
    idempotencyKey: value.idempotencyKey,
    correlationId: value.correlationId
  });
}

function validPaymentCollectionRequestV2Shape(
  value: unknown
): value is PaymentCollectionRequestV2 {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, paymentCollectionRequestV2Keys)
  )
    return false;
  const candidate = value as Partial<PaymentCollectionRequestV2>;
  return (
    validPaymentCollectionRequestFields(candidate) &&
    validPaymentTimestamp(candidate.collectionDeadlineAt)
  );
}

export function isValidPaymentCollectionRequestV2(
  value: unknown
): value is PaymentCollectionRequestV2 {
  try {
    return validPaymentCollectionRequestV2Shape(value);
  } catch {
    return false;
  }
}

export function freezePaymentCollectionRequestV2(
  value: unknown
): PaymentCollectionRequestV2 {
  if (!isValidPaymentCollectionRequestV2(value)) {
    throw new TypeError('Payment collection request v2 is invalid.');
  }
  return Object.freeze({
    obligationId: value.obligationId,
    amountMinor: value.amountMinor,
    currency: value.currency,
    idempotencyKey: value.idempotencyKey,
    collectionDeadlineAt: value.collectionDeadlineAt,
    correlationId: value.correlationId
  });
}

type PaymentCollectionReceiptFields = Pick<
  PaymentCollectionReceipt,
  | 'attemptId'
  | 'obligationId'
  | 'amountMinor'
  | 'currency'
  | 'hostedAction'
  | 'correlationId'
>;

function validPaymentCollectionReceiptFields(
  candidate: Partial<PaymentCollectionReceiptFields>
): boolean {
  return (
    validPaymentOpaque(
      candidate.attemptId,
      privateDomainBounds.paymentIdCharacters
    ) &&
    validPaymentOpaque(
      candidate.obligationId,
      privateDomainBounds.paymentIdCharacters
    ) &&
    validPaymentAmount(candidate.amountMinor) &&
    validPaymentCurrency(candidate.currency) &&
    validPaymentHostedAction(candidate.hostedAction) &&
    validPaymentCorrelation(candidate.correlationId)
  );
}

function validPaymentCollectionReceipt(
  value: unknown
): value is PaymentCollectionReceipt {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, paymentCollectionReceiptKeys)
  )
    return false;
  const candidate = value as Partial<PaymentCollectionReceipt>;
  return validPaymentCollectionReceiptFields(candidate);
}

function validPaymentCollectionReceiptV2(
  value: unknown
): value is PaymentCollectionReceiptV2 {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, paymentCollectionReceiptV2Keys)
  )
    return false;
  const candidate = value as Partial<PaymentCollectionReceiptV2>;
  return (
    validPaymentCollectionReceiptFields(candidate) &&
    validPaymentTimestamp(candidate.collectionDeadlineAt)
  );
}

function freezePaymentHostedAction(
  value: PaymentHostedAction
): PaymentHostedAction {
  return Object.freeze({
    kind: value.kind,
    url: value.url,
    ...(value.expiresAt === undefined ? {} : { expiresAt: value.expiresAt })
  });
}

function freezePaymentCollectionReceipt(
  value: PaymentCollectionReceipt
): PaymentCollectionReceipt {
  return Object.freeze({
    attemptId: value.attemptId,
    obligationId: value.obligationId,
    amountMinor: value.amountMinor,
    currency: value.currency,
    hostedAction: freezePaymentHostedAction(value.hostedAction),
    correlationId: value.correlationId
  });
}

export function isValidPaymentCollectionReceiptV2(
  value: unknown
): value is PaymentCollectionReceiptV2 {
  try {
    return validPaymentCollectionReceiptV2(value);
  } catch {
    return false;
  }
}

export function freezePaymentCollectionReceiptV2(
  value: unknown
): PaymentCollectionReceiptV2 {
  if (!isValidPaymentCollectionReceiptV2(value)) {
    throw new TypeError('Payment collection receipt v2 is invalid.');
  }
  return Object.freeze({
    attemptId: value.attemptId,
    obligationId: value.obligationId,
    amountMinor: value.amountMinor,
    currency: value.currency,
    collectionDeadlineAt: value.collectionDeadlineAt,
    hostedAction: freezePaymentHostedAction(value.hostedAction),
    correlationId: value.correlationId
  });
}

function validPaymentCollectionError(
  value: unknown
): value is PaymentCollectionError {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, ['code', 'correlationId', 'retryable'])
  )
    return false;
  const candidate = value as Partial<PaymentCollectionError>;
  return (
    typeof candidate.code === 'string' &&
    paymentCollectionErrorCodes.includes(
      candidate.code as PaymentCollectionErrorCode
    ) &&
    typeof candidate.retryable === 'boolean' &&
    validPaymentCorrelation(candidate.correlationId)
  );
}

function validPaymentCollectionResultShape(
  value: unknown,
  receiptValidator: (value: unknown) => boolean
): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    if (Object.hasOwn(value, 'value')) {
      if (!exactPaymentShape(value, ['ok', 'outcome', 'value'])) return false;
      const candidate = value as {
        readonly ok?: unknown;
        readonly outcome?: unknown;
        readonly value?: unknown;
      };
      return (
        candidate.ok === true &&
        typeof candidate.outcome === 'string' &&
        paymentCollectionOutcomes.includes(
          candidate.outcome as PaymentCollectionOutcome
        ) &&
        receiptValidator(candidate.value)
      );
    }
    if (!exactPaymentShape(value, ['error', 'ok'])) return false;
    const candidate = value as {
      readonly ok?: unknown;
      readonly error?: unknown;
    };
    return (
      candidate.ok === false && validPaymentCollectionError(candidate.error)
    );
  } catch {
    return false;
  }
}

function freezePaymentCollectionError(
  value: PaymentCollectionError
): PaymentCollectionError {
  return Object.freeze({
    code: value.code,
    retryable: value.retryable,
    correlationId: value.correlationId
  });
}

export function isValidPaymentCollectionResult(
  value: unknown
): value is PaymentCollectionResult {
  return validPaymentCollectionResultShape(
    value,
    validPaymentCollectionReceipt
  );
}

export function normalizePaymentCollectionResult(
  value: unknown
): PaymentCollectionResult {
  if (!isValidPaymentCollectionResult(value)) {
    throw new TypeError('Payment collection result is invalid.');
  }
  if (value.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: value.outcome,
      value: freezePaymentCollectionReceipt(value.value)
    });
  }
  return Object.freeze({
    ok: false as const,
    error: freezePaymentCollectionError(value.error)
  });
}

export function isValidPaymentCollectionResultV2(
  value: unknown
): value is PaymentCollectionResultV2 {
  return validPaymentCollectionResultShape(
    value,
    validPaymentCollectionReceiptV2
  );
}

export function normalizePaymentCollectionResultV2(
  value: unknown
): PaymentCollectionResultV2 {
  if (!isValidPaymentCollectionResultV2(value)) {
    throw new TypeError('Payment collection result v2 is invalid.');
  }
  if (value.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: value.outcome,
      value: freezePaymentCollectionReceiptV2(value.value)
    });
  }
  return Object.freeze({
    ok: false as const,
    error: freezePaymentCollectionError(value.error)
  });
}

export function isValidPaymentSettlementEvidence(
  value: unknown
): value is PaymentSettlementEvidence {
  try {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !exactPaymentShape(value, paymentSettlementEvidenceKeys)
    )
      return false;
    const candidate = value as Partial<PaymentSettlementEvidence>;
    return (
      validPaymentOpaque(
        candidate.settlementId,
        privateDomainBounds.paymentIdCharacters
      ) &&
      validPaymentOpaque(
        candidate.obligationId,
        privateDomainBounds.paymentIdCharacters
      ) &&
      validPaymentAmount(candidate.amountMinor) &&
      validPaymentCurrency(candidate.currency) &&
      validPaymentTimestamp(candidate.settledAt) &&
      validPaymentOpaque(
        candidate.idempotencyKey,
        privateDomainBounds.paymentIdempotencyKeyCharacters
      ) &&
      validPaymentCorrelation(candidate.correlationId)
    );
  } catch {
    return false;
  }
}

export function freezePaymentSettlementEvidence(
  value: unknown
): PaymentSettlementEvidence {
  if (!isValidPaymentSettlementEvidence(value)) {
    throw new TypeError('Payment settlement evidence is invalid.');
  }
  return Object.freeze({
    settlementId: value.settlementId,
    obligationId: value.obligationId,
    amountMinor: value.amountMinor,
    currency: value.currency,
    settledAt: value.settledAt,
    idempotencyKey: value.idempotencyKey,
    correlationId: value.correlationId
  });
}

function validPaymentSettlementConsumerError(
  value: unknown
): value is PaymentSettlementConsumerError {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactPaymentShape(value, ['code', 'correlationId', 'retryable'])
  )
    return false;
  const candidate = value as Partial<PaymentSettlementConsumerError>;
  return (
    typeof candidate.code === 'string' &&
    paymentSettlementErrorCodes.includes(
      candidate.code as PaymentSettlementConsumerErrorCode
    ) &&
    typeof candidate.retryable === 'boolean' &&
    validPaymentCorrelation(candidate.correlationId)
  );
}

export function isValidPaymentSettlementConsumerResult(
  value: unknown
): value is PaymentSettlementConsumerResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    if (Object.hasOwn(value, 'value')) {
      if (!exactPaymentShape(value, ['ok', 'outcome', 'value'])) return false;
      const candidate = value as Partial<
        Extract<PaymentSettlementConsumerResult, { readonly ok: true }>
      >;
      return (
        candidate.ok === true &&
        typeof candidate.outcome === 'string' &&
        paymentSettlementOutcomes.includes(
          candidate.outcome as PaymentSettlementConsumerOutcome
        ) &&
        isValidPaymentSettlementEvidence(candidate.value)
      );
    }
    if (!exactPaymentShape(value, ['error', 'ok'])) return false;
    const candidate = value as Partial<
      Extract<PaymentSettlementConsumerResult, { readonly ok: false }>
    >;
    return (
      candidate.ok === false &&
      validPaymentSettlementConsumerError(candidate.error)
    );
  } catch {
    return false;
  }
}

export function normalizePaymentSettlementConsumerResult(
  value: unknown
): PaymentSettlementConsumerResult {
  if (!isValidPaymentSettlementConsumerResult(value)) {
    throw new TypeError('Payment settlement consumer result is invalid.');
  }
  if (value.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: value.outcome,
      value: freezePaymentSettlementEvidence(value.value)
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

/**
 * Provider-neutral obligation provisioning for an installation-owned domain.
 *
 * `ownerReference` is an opaque, non-PII correlation value chosen by the
 * owning domain. It is deliberately not a person, customer, address, email,
 * phone number, provider identifier, or display label. The owner binds the
 * request to its own canonical business evidence through `ownerRequestHash`;
 * the Payments provider must persist and replay the exact normalized tuple.
 */

export const paymentCollectionCapability =
  defineCapability<PaymentCollectionContract>({
    id: 'payments.collection',
    version: 1,
    description:
      'Initiate provider-neutral hosted payment collection without treating browser return as settlement.'
  });

export const paymentCollectionCapabilityV2 =
  defineCapability<PaymentCollectionContractV2>({
    id: 'payments.collection',
    version: 2,
    description:
      'Initiate provider-neutral hosted payment collection with an owning-domain authority deadline echoed exactly, without treating browser return as settlement.'
  });

export const paymentSettlementConsumerCapability =
  defineCapability<PaymentSettlementConsumerContract>({
    id: 'payments.settlement-consumer',
    version: 1,
    description:
      'Consume idempotent provider-neutral settlement evidence without importing a domain module.'
  });

export type PaymentCollectionCapability =
  CapabilityContract<PaymentCollectionContract>;
export type PaymentCollectionCapabilityV2 =
  CapabilityContract<PaymentCollectionContractV2>;
export type PaymentSettlementConsumerCapability =
  CapabilityContract<PaymentSettlementConsumerContract>;
