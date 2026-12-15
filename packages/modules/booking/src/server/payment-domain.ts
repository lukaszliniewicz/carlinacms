import { createHash } from 'node:crypto';
import {
  freezePaymentObligationProvisioningRequest,
  freezePaymentSettlementEvidence,
  freezePaymentSettlementConsumerResult,
  type PaymentObligationProvisioningRequest,
  type PaymentSettlementConsumerContract,
  type PaymentSettlementConsumerResult,
  type PaymentSettlementEvidence
} from '@carlinacms/core/private-domain-capabilities';
import {
  isBookingPaymentScheduleSnapshot,
  serializeBookingPaymentScheduleSnapshot,
  type BookingPaymentScheduleItem,
  type BookingPaymentScheduleSnapshot
} from './payment-schedule';
import type {
  BookingPublicReservationPaymentStatus,
  BookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import type {
  BookingGuestSnapshot,
  BookingLegalReceiptSnapshot
} from './reservation-intake';
import {
  BOOKING_PAYMENT_COLLECTION_HOLD_MAXIMUM_SECONDS,
  BOOKING_PAYMENT_COLLECTION_HOLD_MINIMUM_SECONDS
} from './payment-collection';
import type {
  BookingPaymentCollectionEvidence,
  BookingPaymentCollectionSelection
} from './payment-collection';

/** The availability authority duration for a payment-required preparation. */
export const BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS =
  BOOKING_PAYMENT_COLLECTION_HOLD_MINIMUM_SECONDS;
/** Capacity-bearing collection holds are deliberately bounded to one week. */
export const BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS =
  BOOKING_PAYMENT_COLLECTION_HOLD_MAXIMUM_SECONDS;

export type BookingPaymentScheduleItemState =
  | 'pending-binding'
  | 'provisioning'
  | 'bound'
  | 'bound-expired'
  | 'expired-unprovisioned'
  | 'partial'
  | 'settled';
export type BookingPaymentScheduleState =
  'pending-binding' | 'collectable' | 'confirmed' | 'expired' | 'reconciled';

export interface BookingPaymentScheduleItemBindingInstruction {
  readonly id: string;
  readonly position: number;
  readonly ownerReference: string;
  readonly kind: BookingPaymentScheduleItem['kind'];
  readonly obligationCreateRequestId: string;
  readonly obligationCreateRequestHash: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly requiredToConfirm: boolean;
  readonly due: BookingPaymentScheduleItem['due'];
}

/**
 * The only payment-provisioning surface Booking exposes to an installation.
 * It is reconstructed from immutable Booking rows, never supplied by a
 * caller, and can therefore be sent directly to the Core capability port.
 */
export interface BookingPaymentProvisioningInstruction {
  readonly itemId: string;
  readonly request: PaymentObligationProvisioningRequest;
}

export interface BookingPreparedPaymentSchedule {
  readonly scheduleId: string;
  readonly paymentHoldId: string;
  readonly paymentHoldExpiresAt: string;
  readonly items: readonly BookingPaymentProvisioningInstruction[];
}

/**
 * Persist this plan in the same transaction that releases the offer hold and
 * creates the payment hold.  Payments receives the item instruction later;
 * the obligation binding is intentionally not a distributed transaction.
 */
export interface BookingPaymentPreparationPlan {
  readonly scheduleId: string;
  readonly paymentHoldId: string;
  readonly minimumHoldSeconds: number;
  readonly snapshotJson: string;
  readonly snapshotHash: string;
  readonly items: readonly BookingPaymentScheduleItemBindingInstruction[];
}

export interface BookingPaymentPreparationIds {
  readonly scheduleId: string;
  readonly paymentHoldId: string;
  readonly itemIds: readonly string[];
}

/** Server-only continuation input. All aggregate identities come from its brand. */
export interface BookingPublicPaymentPreparationRequest {
  readonly carrier: BookingPublicReservationResumeCarrier;
  /** Guard-owned payment operation claim; it is never browser form data. */
  readonly paymentCorrelationId: string;
  readonly collection: BookingPaymentCollectionSelection;
}

/** Server-only proof input accepted by the shared public-protocol guard. */
export interface BookingPublicPaymentHandoffVerificationInput {
  readonly proofId: unknown;
  readonly proofKind: unknown;
  readonly protocolId: unknown;
  readonly correlationId: unknown;
}

/** Server-composed details only. Browser values and provider data never enter it. */
export interface BookingPublicPaymentDetailsPreparationRequest {
  readonly carrier: BookingPublicReservationResumeCarrier;
  /** Guard-owned correlation for prepare-payment-details, distinct from payment. */
  readonly detailsCorrelationId: string;
  readonly partyId: string;
  readonly partyVersion: number;
  readonly guestSnapshot: BookingGuestSnapshot;
  readonly legalReceipts: readonly BookingLegalReceiptSnapshot[];
  readonly specialWishes?: string;
}

export interface BookingPublicPaymentDetailsHandoffVerificationInput {
  readonly proofId: unknown;
  readonly proofKind: unknown;
  readonly protocolId: unknown;
  readonly correlationId: unknown;
}

export type BookingPublicPaymentDetailsPreparationOutcome =
  | { readonly kind: 'created' | 'replayed' }
  | { readonly kind: 'conflict' | 'not-found' | 'unavailable' };

/** Deliberately opaque public status; it contains no Booking or provider identity. */
export interface BookingPublicPaymentResolution {
  readonly status: BookingPublicReservationPaymentStatus;
  readonly collection: BookingPaymentCollectionEvidence | null;
  readonly collectable: BookingPublicPaymentCollectionInstruction | null;
}

/**
 * Server-only token recovery. The carrier and collection instruction remain
 * installation transport; only `status` is eligible for a public projection.
 */
export interface BookingPublicPaymentTokenResolution extends BookingPublicPaymentResolution {
  readonly carrier: BookingPublicReservationResumeCarrier | null;
}

/** Installation-only data for a collection adapter; never serialize this to a browser. */
export interface BookingPublicPaymentCollectionInstruction {
  readonly obligationId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly deadlineAt: string;
  readonly correlationId: string;
  readonly idempotencyKey: string;
}

/**
 * Immutable Booking evidence that Payments must echo when it binds an
 * obligation.  These are Booking-owned facts, not provider identifiers: the
 * repository compares every member against the locked schedule/hold rows
 * before it mutates either row.
 */
export interface BookingPaymentSettlementItem {
  readonly id: string;
  readonly obligationId: string | null;
  readonly amountMinor: number;
  readonly settledAmountMinor: number;
  readonly currency: string;
  readonly requiredToConfirm: boolean;
  readonly state: BookingPaymentScheduleItemState;
}

export interface BookingAppliedPaymentSettlement {
  readonly item: BookingPaymentSettlementItem;
  readonly requiredConditionMet: boolean;
}

export type BookingPaymentSettlementRepositoryOutcome =
  | { readonly kind: 'recorded' }
  | { readonly kind: 'replayed' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'unavailable' };

/**
 * The repository must lock resource -> payment hold -> schedule -> item ->
 * receipt, persist exact evidence replay, and return `recorded` even when it
 * has durably opened a late/inactive/availability reconciliation case.
 */
export interface BookingPaymentSettlementRepository {
  consumeVerifiedPaymentSettlement(
    evidence: PaymentSettlementEvidence
  ): Promise<BookingPaymentSettlementRepositoryOutcome>;
}

// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function opaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}

function safePositiveMinor(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function canonicalBindingRequest(input: {
  readonly ownerReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly requiredToConfirm: boolean;
  readonly due: BookingPaymentScheduleItem['due'];
}): string {
  return JSON.stringify({
    amountMinor: input.amountMinor,
    currency: input.currency,
    due: input.due,
    ownerReference: input.ownerReference,
    requiredToConfirm: input.requiredToConfirm
  });
}

function freezeItem<T extends BookingPaymentScheduleItem>(item: T): T {
  const due =
    item.due.kind === 'local-date'
      ? Object.freeze({ ...item.due })
      : Object.freeze({ ...item.due });
  return Object.freeze({ ...item, due }) as T;
}

function paymentCorrelationId(scheduleId: string): string {
  return `booking-payment:${sha256(`schedule:${scheduleId}`).slice(0, 64)}`;
}

function paymentKind(
  kind: BookingPaymentScheduleItem['kind']
): PaymentObligationProvisioningRequest['kind'] {
  return kind === 'full' ? 'custom' : kind;
}

function paymentDueAt(
  due: BookingPaymentScheduleItem['due'],
  scheduleCreatedAt: Date
): string {
  if (
    !(scheduleCreatedAt instanceof Date) ||
    !Number.isFinite(scheduleCreatedAt.getTime())
  ) {
    throw new TypeError('Booking payment schedule creation time is invalid.');
  }
  if (due.kind === 'immediate') return scheduleCreatedAt.toISOString();
  if (due.kind === 'after-creation') {
    const value = new Date(
      scheduleCreatedAt.getTime() + due.hours * 60 * 60 * 1_000
    );
    if (!Number.isFinite(value.getTime()))
      throw new TypeError('Booking payment due time is invalid.');
    return value.toISOString();
  }
  return due.dueAt;
}

/**
 * Create one exact Core request from immutable Booking item evidence.  The
 * caller supplies database times only; identity, hash and kind are all
 * durable Booking facts.
 */
export function createBookingPaymentProvisioningInstruction(input: {
  readonly scheduleId: string;
  readonly item: BookingPaymentScheduleItemBindingInstruction;
  readonly scheduleCreatedAt: Date;
  readonly paymentHoldExpiresAt: Date;
}): BookingPaymentProvisioningInstruction {
  const dueAt = paymentDueAt(input.item.due, input.scheduleCreatedAt);
  if (
    !(input.paymentHoldExpiresAt instanceof Date) ||
    !Number.isFinite(input.paymentHoldExpiresAt.getTime())
  ) {
    throw new TypeError('Booking payment hold expiry is invalid.');
  }
  const request = freezePaymentObligationProvisioningRequest({
    ownerReference: input.item.ownerReference,
    kind: paymentKind(input.item.kind),
    amountMinor: input.item.amountMinor,
    currency: input.item.currency,
    idempotencyKey: input.item.obligationCreateRequestId,
    ownerRequestHash: input.item.obligationCreateRequestHash,
    correlationId: paymentCorrelationId(input.scheduleId),
    // This is the creation fence, not the business due/expiry policy.  It is
    // deliberately present for every item, including a balance whose business
    // due date can be long after the reservation payment hold.
    provisioningDeadlineAt: input.paymentHoldExpiresAt.toISOString(),
    dueAt,
    ...(input.item.requiredToConfirm
      ? { expiresAt: input.paymentHoldExpiresAt.toISOString() }
      : {})
  });
  return Object.freeze({ itemId: input.item.id, request });
}

/** Freeze the public preparation result and reject impossible confirmation deadlines. */
export function createBookingPreparedPaymentSchedule(input: {
  readonly scheduleId: string;
  readonly paymentHoldId: string;
  readonly paymentHoldExpiresAt: Date;
  readonly scheduleCreatedAt: Date;
  readonly items: readonly BookingPaymentScheduleItemBindingInstruction[];
}): BookingPreparedPaymentSchedule {
  if (!UUID_V4.test(input.scheduleId) || !UUID_V4.test(input.paymentHoldId)) {
    throw new TypeError('Booking payment preparation identity is invalid.');
  }
  if (
    !(input.paymentHoldExpiresAt instanceof Date) ||
    !Number.isFinite(input.paymentHoldExpiresAt.getTime())
  ) {
    throw new TypeError('Booking payment hold expiry is invalid.');
  }
  if (
    input.items.some(
      (item) =>
        item.requiredToConfirm &&
        Date.parse(paymentDueAt(item.due, input.scheduleCreatedAt)) >
          input.paymentHoldExpiresAt.getTime()
    )
  ) {
    throw new TypeError(
      'A confirmation-required Booking payment is due after its hold expires.'
    );
  }
  const instructions = input.items.map((item) =>
    createBookingPaymentProvisioningInstruction({
      scheduleId: input.scheduleId,
      item,
      scheduleCreatedAt: input.scheduleCreatedAt,
      paymentHoldExpiresAt: input.paymentHoldExpiresAt
    })
  );
  if (
    instructions.length < 1 ||
    new Set(instructions.map((item) => item.itemId)).size !==
      instructions.length
  ) {
    throw new TypeError('Booking payment preparation items are invalid.');
  }
  const expiry = input.paymentHoldExpiresAt.toISOString();
  return Object.freeze({
    scheduleId: input.scheduleId,
    paymentHoldId: input.paymentHoldId,
    paymentHoldExpiresAt: expiry,
    items: Object.freeze(instructions)
  });
}

/** Build deterministic opaque obligation-create instructions from v1 evidence. */
export function createBookingPaymentPreparationPlan(
  schedule: BookingPaymentScheduleSnapshot,
  durationSeconds: number,
  ids: BookingPaymentPreparationIds
): BookingPaymentPreparationPlan {
  if (!isBookingPaymentScheduleSnapshot(schedule))
    throw new TypeError('Booking payment schedule is invalid.');
  if (
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds < BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS ||
    durationSeconds > BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS
  ) {
    throw new TypeError('Booking payment hold duration is invalid.');
  }
  const durableIds = [ids.scheduleId, ids.paymentHoldId, ...ids.itemIds];
  if (
    !UUID_V4.test(ids.scheduleId) ||
    !UUID_V4.test(ids.paymentHoldId) ||
    ids.itemIds.length !== schedule.items.length ||
    new Set(durableIds).size !== durableIds.length ||
    !ids.itemIds.every((id) => UUID_V4.test(id))
  ) {
    throw new TypeError('Booking payment preparation identities are invalid.');
  }
  const snapshot = serializeBookingPaymentScheduleSnapshot(schedule);
  const items = schedule.items.map((item, position) => {
    const id = ids.itemIds[position];
    if (!id)
      throw new TypeError('Booking payment schedule item identity is missing.');
    const ownerReference = `booking:${ids.scheduleId}:${position}`;
    const requestId = `booking-obligation:${ids.scheduleId}:${position}`;
    const requestHash = sha256(
      canonicalBindingRequest({
        ownerReference,
        amountMinor: item.amountMinor,
        currency: schedule.currency,
        requiredToConfirm: item.requiredToConfirm,
        due: item.due
      })
    );
    return Object.freeze({
      id,
      position,
      ownerReference,
      kind: item.kind,
      obligationCreateRequestId: requestId,
      obligationCreateRequestHash: requestHash,
      amountMinor: item.amountMinor,
      currency: schedule.currency,
      requiredToConfirm: item.requiredToConfirm,
      due: freezeItem(item).due
    });
  });
  return Object.freeze({
    scheduleId: ids.scheduleId,
    paymentHoldId: ids.paymentHoldId,
    minimumHoldSeconds: durationSeconds,
    snapshotJson: snapshot.json,
    snapshotHash: snapshot.hash,
    items: Object.freeze(items)
  });
}

/** Hash the complete, already-validated core evidence tuple for exact replay. */
export function bookingPaymentSettlementEvidenceHash(
  evidence: PaymentSettlementEvidence
): string {
  const value = freezePaymentSettlementEvidence(evidence);
  return sha256(
    JSON.stringify({
      amountMinor: value.amountMinor,
      correlationId: value.correlationId,
      currency: value.currency,
      idempotencyKey: value.idempotencyKey,
      obligationId: value.obligationId,
      settledAt: value.settledAt,
      settlementId: value.settlementId
    })
  );
}

/**
 * Applies one settlement amount to one bound item.  The database repository
 * additionally uses the evidence hash receipt for exact replay and applies
 * this result under its aggregate locks.
 */
export function applyBookingPaymentSettlement(
  item: BookingPaymentSettlementItem,
  evidence: PaymentSettlementEvidence,
  allItems: readonly BookingPaymentSettlementItem[]
): BookingAppliedPaymentSettlement {
  const value = freezePaymentSettlementEvidence(evidence);
  if (
    !opaque(item.id, 36) ||
    !opaque(item.currency, 3) ||
    !safePositiveMinor(item.amountMinor) ||
    !Number.isSafeInteger(item.settledAmountMinor) ||
    item.settledAmountMinor < 0 ||
    item.settledAmountMinor > item.amountMinor ||
    item.obligationId === null ||
    !opaque(item.obligationId, 128) ||
    item.obligationId !== value.obligationId ||
    item.currency !== value.currency ||
    item.state === 'pending-binding' ||
    item.state === 'provisioning' ||
    item.state === 'bound-expired' ||
    item.state === 'expired-unprovisioned' ||
    item.state === 'settled'
  ) {
    throw new TypeError(
      'Booking settlement does not match a collectable payment schedule item.'
    );
  }
  if (value.amountMinor > item.amountMinor - item.settledAmountMinor) {
    throw new TypeError(
      'Booking settlement exceeds the remaining scheduled amount.'
    );
  }
  const settledAmountMinor = item.settledAmountMinor + value.amountMinor;
  const next = Object.freeze({
    ...item,
    settledAmountMinor,
    state:
      settledAmountMinor === item.amountMinor
        ? ('settled' as const)
        : ('partial' as const)
  });
  const aggregate = allItems.map((candidate) =>
    candidate.id === item.id ? next : candidate
  );
  const requiredConditionMet = aggregate
    .filter((candidate) => candidate.requiredToConfirm)
    .every(
      (candidate) =>
        candidate.state === 'settled' &&
        candidate.settledAmountMinor === candidate.amountMinor
    );
  return Object.freeze({ item: next, requiredConditionMet });
}

/** Factory installed at the core `payments.settlement-consumer@1` boundary. */
export function createBookingPaymentSettlementConsumer(
  repository: BookingPaymentSettlementRepository
): PaymentSettlementConsumerContract {
  if (
    !repository ||
    typeof repository.consumeVerifiedPaymentSettlement !== 'function'
  ) {
    throw new TypeError('Booking payment settlement repository is invalid.');
  }
  return Object.freeze({
    async consumeSettlement(
      input: PaymentSettlementEvidence
    ): Promise<PaymentSettlementConsumerResult> {
      let evidence: PaymentSettlementEvidence;
      try {
        evidence = freezePaymentSettlementEvidence(input);
      } catch {
        const correlationId =
          typeof input === 'object' &&
          input !== null &&
          'correlationId' in input &&
          opaque((input as { correlationId?: unknown }).correlationId, 120)
            ? (input as { correlationId: string }).correlationId
            : 'booking-invalid-settlement';
        return freezePaymentSettlementConsumerResult({
          ok: false,
          error: { code: 'invalid-input', retryable: false, correlationId }
        });
      }
      const outcome =
        await repository.consumeVerifiedPaymentSettlement(evidence);
      if (outcome.kind === 'recorded' || outcome.kind === 'replayed') {
        return freezePaymentSettlementConsumerResult({
          ok: true,
          outcome: outcome.kind,
          value: evidence
        });
      }
      return freezePaymentSettlementConsumerResult({
        ok: false,
        error: {
          code: outcome.kind,
          retryable: outcome.kind === 'unavailable',
          correlationId: evidence.correlationId
        }
      });
    }
  });
}

export function isBookingPaymentEvidenceHash(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}
