import type { BookingCommunicationPresentationFactory } from './communication-presentation';
import { projectBookingQuoteCommercialTermsForDisplay } from './quote-commercial-terms';
import {
  confirmingAmountSettled,
  paymentItemInstruction,
  rehydratePaymentScheduleEvidence
} from './repository-internals/payment-schedule-evidence';
import {
  adoptBookingPriceAdjustments,
  unfinishedBookingPriceIncrease
} from './repository-internals/price-adjustment-evidence';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { enqueueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import {
  bookingHolds,
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingCommandReceipts,
  bookingQuotes,
  bookingReservationIntakes,
  bookingReservationGuestSnapshots,
  bookingReservationLegalReceiptSnapshots,
  bookingReservationSpecialWishes,
  bookingReservations,
  bookingResources,
  bookingPublicReservationResumeFlows
} from './db-schema';
import type { BookingDatabase } from './database';
import { retryBookingTransaction } from './repository';
import { selectDatabaseUtcNow } from '@carlinacms/sveltekit/server/db/database-time';
import {
  BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS,
  BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS,
  applyBookingPaymentSettlement,
  bookingPaymentSettlementEvidenceHash,
  createBookingPreparedPaymentSchedule,
  createBookingPaymentPreparationPlan,
  type BookingPaymentPreparationIds,
  type BookingPreparedPaymentSchedule,
  type BookingPublicPaymentHandoffVerificationInput,
  type BookingPublicPaymentDetailsHandoffVerificationInput,
  type BookingPublicPaymentDetailsPreparationOutcome,
  type BookingPublicPaymentDetailsPreparationRequest,
  type BookingPublicPaymentPreparationRequest,
  type BookingPublicPaymentResolution,
  type BookingPublicPaymentTokenResolution,
  type BookingPaymentSettlementRepository,
  type BookingPaymentSettlementRepositoryOutcome
} from './payment-domain';
import {
  isBookingPublicReservationResumeCarrier,
  issueBookingPublicReservationResumeCarrier,
  normalizeBookingPublicReservationResumeLocale,
  normalizeBookingPublicReservationResumeTokenMaterial,
  type BookingPublicReservationPaymentStatus
} from './public-reservation-resume';
import {
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '../public/contracts';
import { deriveBookingPaymentSchedule } from './payment-schedule';
import {
  bookingPaymentCollectionEvidenceFromSelection,
  isBookingPaymentCollectionSelection,
  type BookingPaymentCollectionEvidence,
  type BookingPaymentCollectionSelection
} from './payment-collection';
import { rehydrateBookingQuoteSnapshotV2 } from './quote-snapshot';
import {
  BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
  createBookingReservationIntakeBundle,
  rehydrateBookingGuestSnapshot,
  rehydrateBookingLegalReceiptSnapshot,
  rehydrateBookingReservationIntakeSnapshot,
  serializeBookingSpecialWishes,
  type BookingGuestSnapshot
} from './reservation-intake';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  persistBookingCommunicationDispatches,
  planBookingCommunicationDispatches,
  type BookingCommunicationDispatchConfiguration
} from './communication-dispatch';
import {
  normalizePaymentObligationProvisioningResult,
  type PaymentObligationProofV1,
  type PaymentObligationProvisioningContract,
  type PaymentObligationProvisioningRequest,
  type PaymentSettlementEvidence
} from '@carlinacms/domain-contracts';
import {
  BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER,
  BOOKING_PAYMENT_PROVISIONING_TOPIC,
  bookingPaymentProvisioningDeduplicationKey,
  bookingPaymentProvisioningPayload,
  bookingPaymentProvisioningRetentionExpiresAt
} from './payment-provisioning-delivery';
import { persistScheduledPaymentNotices } from './scheduled-communication-repository';
import type { BookingPaymentCommunicationConfiguration } from './scheduled-communication-contracts';

type Tx = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];

const PAYMENT_AUDIT_ACTOR = 'booking-payment-worker';
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const PAYMENT_CONTROL = /[\u0000-\u001f\u007f]/u;
type PaymentReceiptOutcome = 'created' | 'updated' | 'released';
type PaymentAuditEvidence = Readonly<
  Record<string, string | number | boolean | null>
>;
const PUBLIC_CORRELATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

interface PaymentCommand {
  readonly operationId: string;
  readonly requestId: string;
  readonly requestHash: string;
}

function paymentHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

function boundedPaymentRequestId(value: string): string {
  if (
    value.length < 1 ||
    value.length > 128 ||
    value.trim() !== value ||
    PAYMENT_CONTROL.test(value)
  ) {
    throw new TypeError('Booking payment request identity is invalid.');
  }
  return value;
}

function paymentCommand(
  operationId: string,
  requestId: string,
  value: unknown
): PaymentCommand {
  if (
    operationId.length < 1 ||
    operationId.length > 80 ||
    operationId.trim() !== operationId ||
    PAYMENT_CONTROL.test(operationId)
  ) {
    throw new TypeError('Booking payment operation identity is invalid.');
  }
  return Object.freeze({
    operationId,
    requestId: boundedPaymentRequestId(requestId),
    requestHash: paymentHash(value)
  });
}

function paymentReceiptId(): string {
  return randomUUID();
}

/** Derive a bounded, domain-separated identifier from the complete key. */
function paymentDerivedId(
  kind: 'settlement-receipt' | 'reconciliation-case',
  key: string
): string {
  const domain = `carlinacms.booking.payment.${kind}.v1\u0000`;
  const prefix = kind === 'settlement-receipt' ? 'r' : 'c';
  return `${prefix}-${createHash('sha256').update(domain, 'utf8').update(key, 'utf8').digest('hex').slice(0, 34)}`;
}

async function paymentReceipt(
  tx: Tx,
  command: PaymentCommand
): Promise<typeof bookingCommandReceipts.$inferSelect | undefined> {
  return (
    await tx
      .select()
      .from(bookingCommandReceipts)
      .where(
        and(
          eq(bookingCommandReceipts.operationId, command.operationId),
          eq(bookingCommandReceipts.requestId, command.requestId)
        )
      )
      .limit(1)
      .for('update')
  )[0];
}

async function writePaymentReceipt(
  tx: Tx,
  command: PaymentCommand,
  entityType: string,
  entityId: string,
  outcome: PaymentReceiptOutcome,
  now: Date
): Promise<void> {
  await tx.insert(bookingCommandReceipts).values({
    id: paymentReceiptId(),
    operationId: command.operationId,
    requestId: command.requestId,
    requestHash: command.requestHash,
    entityType,
    entityId,
    outcome,
    createdAt: now,
    updatedAt: now
  });
}

async function paymentAudit(
  tx: Tx,
  command: PaymentCommand,
  action: string,
  entityType: string,
  entityId: string,
  outcome: string,
  version: number,
  now: Date,
  evidence: PaymentAuditEvidence = {}
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    actorId: PAYMENT_AUDIT_ACTOR,
    action,
    entityType,
    entityId,
    ipAddress: null,
    createdAt: now,
    payload: {
      ...evidence,
      operationId: command.operationId,
      requestId: command.requestId,
      requestHash: command.requestHash,
      surface: 'system',
      outcome,
      version
    }
  });
}

function paymentReceiptMatches(
  prior: typeof bookingCommandReceipts.$inferSelect | undefined,
  command: PaymentCommand,
  entityType: string,
  entityId: string
): 'none' | 'replayed' | 'conflict' {
  if (!prior) return 'none';
  return prior.requestHash === command.requestHash &&
    prior.entityType === entityType &&
    prior.entityId === entityId
    ? 'replayed'
    : 'conflict';
}

function sameStoredSettlementEvidence(
  row: typeof bookingPaymentSettlementReceipts.$inferSelect,
  evidence: PaymentSettlementEvidence,
  hash: string
): boolean {
  const settledAt = new Date(evidence.settledAt);
  return (
    row.evidenceHash === hash &&
    row.settlementId === evidence.settlementId &&
    row.obligationId === evidence.obligationId &&
    row.amountMinor === evidence.amountMinor &&
    row.currency === evidence.currency &&
    row.idempotencyKey === evidence.idempotencyKey &&
    Number.isFinite(settledAt.getTime()) &&
    row.settledAt.getTime() === settledAt.getTime()
  );
}

async function recordReconciledSettlement(
  tx: Tx,
  command: PaymentCommand,
  evidence: PaymentSettlementEvidence,
  evidenceHash: string,
  now: Date,
  item: typeof bookingPaymentScheduleItems.$inferSelect,
  hold: typeof bookingPaymentHolds.$inferSelect,
  schedule: typeof bookingPaymentSchedules.$inferSelect,
  caseCode: BookingPaymentReconciliationCode
): Promise<void> {
  const receiptId = paymentDerivedId(
    'settlement-receipt',
    evidence.idempotencyKey
  );
  const caseId = paymentDerivedId(
    'reconciliation-case',
    evidence.idempotencyKey
  );
  await tx.insert(bookingPaymentSettlementReceipts).values({
    id: receiptId,
    scheduleItemId: item.id,
    paymentHoldId: hold.id,
    settlementId: evidence.settlementId,
    obligationId: evidence.obligationId,
    idempotencyKey: evidence.idempotencyKey,
    evidenceHash,
    amountMinor: evidence.amountMinor,
    currency: evidence.currency,
    settledAt: new Date(evidence.settledAt),
    outcome: 'reconciled',
    createdAt: now
  });
  await tx.insert(bookingPaymentReconciliationCases).values({
    id: caseId,
    receiptId,
    scheduleId: schedule.id,
    paymentHoldId: hold.id,
    caseCode,
    state: 'open',
    createdAt: now,
    closedAt: null
  });
  await writePaymentReceipt(
    tx,
    command,
    'booking_payment_settlement_receipt',
    receiptId,
    'updated',
    now
  );
  await paymentAudit(
    tx,
    command,
    'booking.payment.settlement.reconcile',
    'booking_payment_reconciliation_case',
    caseId,
    'created',
    1,
    now,
    {
      amountMinor: evidence.amountMinor,
      caseCode,
      currency: evidence.currency,
      paymentHoldId: hold.id,
      scheduleId: schedule.id,
      settlementReceiptId: receiptId
    }
  );
  await paymentAudit(
    tx,
    command,
    'booking.payment.settlement.receipt',
    'booking_payment_settlement_receipt',
    receiptId,
    'created',
    1,
    now,
    {
      amountMinor: evidence.amountMinor,
      currency: evidence.currency,
      evidenceHash,
      paymentHoldId: hold.id,
      scheduleItemId: item.id
    }
  );
}

function settlementReconciliationCode(
  hold: typeof bookingPaymentHolds.$inferSelect,
  schedule: typeof bookingPaymentSchedules.$inferSelect,
  item: typeof bookingPaymentScheduleItems.$inferSelect,
  evidence: PaymentSettlementEvidence,
  now: Date
): BookingPaymentReconciliationCode | null {
  const confirmedReservation =
    hold.state === 'confirmed' && schedule.state === 'confirmed';
  if (
    !confirmedReservation &&
    (hold.state !== 'active' ||
      hold.expiresAt <= now ||
      schedule.state !== 'collectable')
  ) {
    return hold.state !== 'active' && hold.expiresAt > now
      ? 'inactive-hold'
      : 'late-settlement';
  }
  // A price adjustment released this payment, so nothing was due any more.
  if (item.state === 'bound-expired') return 'late-settlement';
  const remaining = item.amountMinor - item.settledAmountMinor;
  if (
    !Number.isSafeInteger(remaining) ||
    remaining < 0 ||
    evidence.amountMinor > remaining ||
    item.state === 'settled'
  ) {
    return 'excess-settlement';
  }
  return null;
}

export interface BookingPaymentPreparationRequest {
  readonly intakeId: string;
  readonly expectedIntakeVersion: number;
  readonly durationSeconds: number;
  readonly ids: BookingPaymentPreparationIds;
}

/** Internal-only shape used to route the opaque public continuation through
 * the same payment preparation transaction without browser-generated IDs. */
interface BookingPublicPaymentPreparationInternalRequest {
  readonly kind: 'public-resume';
  readonly carrier: import('./public-reservation-resume').BookingPublicReservationResumeCarrier;
  readonly paymentCorrelationId: string;
  readonly collection: BookingPaymentCollectionSelection;
}

type PaymentPreparationRequest =
  | BookingPaymentPreparationRequest
  | BookingPublicPaymentPreparationInternalRequest;

export type BookingPaymentPreparationOutcome =
  | {
      readonly kind: 'created' | 'replayed';
      readonly value: BookingPreparedPaymentSchedule;
    }
  | { readonly kind: 'conflict' | 'not-found' | 'unavailable' };

export type BookingPaymentObligationProvisionOutcome =
  | {
      readonly kind:
        'bound' | 'bound-expired' | 'expired-unprovisioned' | 'replayed';
    }
  | { readonly kind: 'conflict' | 'not-found' | 'unavailable' };

function nowValue(value: unknown): Date {
  if (value instanceof Date && Number.isFinite(value.getTime()))
    return new Date(value.getTime());
  if (typeof value === 'string') {
    const parsed = new Date(
      value.endsWith('Z') ? value : `${value.replace(' ', 'T')}Z`
    );
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  throw new Error('Booking payment database time is invalid.');
}

async function dbNow(tx: Tx): Promise<Date> {
  return nowValue(await selectDatabaseUtcNow(tx));
}

function opaque(value: unknown, maximum = 128): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    Array.from(value).every(
      (character) =>
        character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127
    )
  );
}

type BookingPaymentReconciliationCode =
  | 'late-settlement'
  | 'inactive-hold'
  | 'excess-settlement'
  | 'availability-conflict'
  | 'confirmation-unavailable';

function paymentScheduleEvidenceMatches(
  schedule: typeof bookingPaymentSchedules.$inferSelect,
  items: readonly (typeof bookingPaymentScheduleItems.$inferSelect)[]
): boolean {
  return rehydratePaymentScheduleEvidence(schedule, items) !== null;
}

function paymentCollectionEvidenceMatches(
  stored: BookingPaymentCollectionEvidence,
  expected: BookingPaymentCollectionEvidence
): boolean {
  return (
    stored.method === expected.method &&
    stored.policyId === expected.policyId &&
    stored.policyVersion === expected.policyVersion &&
    stored.policyHash === expected.policyHash &&
    stored.paymentHoldDurationSeconds === expected.paymentHoldDurationSeconds
  );
}

function preparedPaymentSchedule(
  schedule: typeof bookingPaymentSchedules.$inferSelect,
  hold: typeof bookingPaymentHolds.$inferSelect,
  items: readonly (typeof bookingPaymentScheduleItems.$inferSelect)[]
): BookingPreparedPaymentSchedule {
  if (
    schedule.id === '' ||
    schedule.paymentHoldId !== hold.id ||
    schedule.currency.length !== 3 ||
    !Number.isFinite(schedule.createdAt.getTime()) ||
    !Number.isFinite(hold.expiresAt.getTime())
  ) {
    throw new TypeError('Booking payment schedule evidence is invalid.');
  }
  if (!rehydratePaymentScheduleEvidence(schedule, items)) {
    throw new TypeError(
      'Booking payment schedule snapshot evidence is invalid.'
    );
  }
  const instructions = [...items]
    .sort(
      (left, right) =>
        left.position - right.position || left.id.localeCompare(right.id)
    )
    .map((item) => ({
      ...paymentItemInstruction(item),
      currency: schedule.currency
    }));
  return createBookingPreparedPaymentSchedule({
    scheduleId: schedule.id,
    paymentHoldId: hold.id,
    paymentHoldExpiresAt: hold.expiresAt,
    scheduleCreatedAt: schedule.createdAt,
    items: instructions
  });
}

type ProvisioningLockedAggregate = {
  readonly resource: typeof bookingResources.$inferSelect;
  readonly intake: typeof bookingReservationIntakes.$inferSelect;
  readonly hold: typeof bookingPaymentHolds.$inferSelect;
  readonly schedule: typeof bookingPaymentSchedules.$inferSelect;
  readonly item: typeof bookingPaymentScheduleItems.$inferSelect;
  readonly request: PaymentObligationProvisioningRequest;
  readonly now: Date;
};

type ProvisioningLockOutcome =
  | ProvisioningLockedAggregate
  | Extract<
      BookingPaymentObligationProvisionOutcome,
      {
        readonly kind: 'conflict' | 'not-found' | 'unavailable';
      }
    >;

type ProvisioningAttempt = {
  readonly aggregate: ProvisioningLockedAggregate;
  readonly mode: 'provision' | 'recover';
};

function isProvisioningLockOutcome(
  value: ProvisioningLockOutcome
): value is Extract<
  BookingPaymentObligationProvisionOutcome,
  {
    readonly kind: 'conflict' | 'not-found' | 'unavailable';
  }
> {
  return 'kind' in value;
}

/**
 * Lock the Booking aggregate in its globally documented order and reconstruct
 * the one Core request from durable schedule evidence.  This helper is used
 * before the remote call and after it; the latter closes the inevitable
 * distributed-system race without holding database locks during I/O.  This
 * helper intentionally does not reject expired/restricted aggregates: those
 * states are recovery-only, not a reason to lose an already-created payment.
 */
async function lockProvisioningAggregate(
  tx: Tx,
  itemId: string
): Promise<ProvisioningLockOutcome> {
  const itemProbe = (
    await tx
      .select({ scheduleId: bookingPaymentScheduleItems.scheduleId })
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.id, itemId))
      .limit(1)
  )[0];
  if (!itemProbe) return { kind: 'not-found' };
  const scheduleProbe = (
    await tx
      .select({
        resourceId: bookingPaymentSchedules.resourceId,
        intakeId: bookingPaymentSchedules.intakeId,
        paymentHoldId: bookingPaymentSchedules.paymentHoldId
      })
      .from(bookingPaymentSchedules)
      .where(eq(bookingPaymentSchedules.id, itemProbe.scheduleId))
      .limit(1)
  )[0];
  if (!scheduleProbe) return { kind: 'not-found' };
  const resource = (
    await tx
      .select()
      .from(bookingResources)
      .where(eq(bookingResources.id, scheduleProbe.resourceId))
      .limit(1)
      .for('update')
  )[0];
  if (!resource) return { kind: 'not-found' };
  const intake = (
    await tx
      .select()
      .from(bookingReservationIntakes)
      .where(eq(bookingReservationIntakes.id, scheduleProbe.intakeId))
      .limit(1)
      .for('update')
  )[0];
  const hold = (
    await tx
      .select()
      .from(bookingPaymentHolds)
      .where(eq(bookingPaymentHolds.id, scheduleProbe.paymentHoldId))
      .limit(1)
      .for('update')
  )[0];
  const schedule = (
    await tx
      .select()
      .from(bookingPaymentSchedules)
      .where(eq(bookingPaymentSchedules.id, itemProbe.scheduleId))
      .limit(1)
      .for('update')
  )[0];
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, itemProbe.scheduleId))
    .orderBy(
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .for('update');
  const item = items.find((candidate) => candidate.id === itemId);
  if (!intake || !hold || !schedule || !item) return { kind: 'not-found' };
  const now = await dbNow(tx);
  if (
    intake.resourceId !== resource.id ||
    intake.paymentHoldId !== hold.id ||
    hold.resourceId !== resource.id ||
    schedule.resourceId !== resource.id ||
    schedule.intakeId !== intake.id ||
    schedule.paymentHoldId !== hold.id ||
    item.scheduleId !== schedule.id ||
    item.ownerReference !== `booking:${schedule.id}:${item.position}` ||
    item.obligationCreateRequestId !==
      `booking-obligation:${schedule.id}:${item.position}`
  ) {
    return { kind: 'conflict' };
  }
  try {
    const instruction = preparedPaymentSchedule(
      schedule,
      hold,
      items
    ).items.find((candidate) => candidate.itemId === item.id);
    if (!instruction) return { kind: 'conflict' };
    return Object.freeze({
      resource,
      intake,
      hold,
      schedule,
      item,
      request: instruction.request,
      now
    });
  } catch {
    return { kind: 'conflict' };
  }
}

function proofForBoundItem(
  request: PaymentObligationProvisioningRequest,
  obligationId: string
): PaymentObligationProofV1 {
  return Object.freeze({
    proofVersion: 'payment-obligation-proof-v1',
    obligationId,
    ...request
  });
}

function bindingCommand(
  itemId: string,
  request: PaymentObligationProvisioningRequest,
  proof: PaymentObligationProofV1
): PaymentCommand {
  return paymentCommand(
    'booking.payment.obligation.bind',
    request.idempotencyKey,
    { itemId, proof, request }
  );
}

function intentCommand(
  itemId: string,
  request: PaymentObligationProvisioningRequest
): PaymentCommand {
  return paymentCommand(
    'booking.payment.obligation.provision-intent',
    request.idempotencyKey,
    { itemId, request }
  );
}

function notProvisionedCommand(
  itemId: string,
  request: PaymentObligationProvisioningRequest
): PaymentCommand {
  return paymentCommand(
    'booking.payment.obligation.recover-not-provisioned',
    request.idempotencyKey,
    { itemId, request }
  );
}

function activeProvisioningWindow(
  aggregate: ProvisioningLockedAggregate
): boolean {
  const { resource, intake, hold, schedule, now } = aggregate;
  return (
    resource.state === 'active' &&
    intake.privacyState === 'active' &&
    hold.state === 'active' &&
    hold.expiresAt > now &&
    schedule.state === 'pending-binding' &&
    schedule.closedAt === null
  );
}

/**
 * Persist the one-way I/O fence before the provider is touched.  Subsequent
 * calls see `provisioning` and are forced through replay-only recovery.
 */
async function beginProvisioningAttempt(
  tx: Tx,
  itemId: string
): Promise<ProvisioningAttempt | BookingPaymentObligationProvisionOutcome> {
  const locked = await lockProvisioningAggregate(tx, itemId);
  if (isProvisioningLockOutcome(locked)) return locked;
  const item = locked.item;
  let command: PaymentCommand;
  try {
    command = intentCommand(item.id, locked.request);
  } catch {
    return { kind: 'conflict' };
  }

  if (
    item.state === 'bound' ||
    item.state === 'bound-expired' ||
    item.state === 'partial' ||
    item.state === 'settled'
  ) {
    if (!item.obligationId) return { kind: 'conflict' };
    let binding: PaymentCommand;
    try {
      binding = bindingCommand(
        item.id,
        locked.request,
        proofForBoundItem(locked.request, item.obligationId)
      );
    } catch {
      return { kind: 'conflict' };
    }
    const receipt = await paymentReceipt(tx, binding);
    return paymentReceiptMatches(
      receipt,
      binding,
      'booking_payment_schedule_item',
      item.id
    ) === 'replayed'
      ? { kind: 'replayed' }
      : { kind: 'conflict' };
  }
  if (item.state === 'expired-unprovisioned') {
    // The expiry worker may terminalize a never-started item before its queued
    // job is claimed.  A null fence plus the closed expired aggregate is the
    // authoritative proof that no provider I/O was ever authorized; complete
    // that stale job locally instead of dead-lettering it forever.
    if (
      item.provisioningStartedAt === null &&
      locked.hold.state === 'expired' &&
      locked.schedule.state === 'expired' &&
      locked.schedule.closedAt !== null
    ) {
      return { kind: 'replayed' };
    }
    let recovery: PaymentCommand;
    try {
      recovery = notProvisionedCommand(item.id, locked.request);
    } catch {
      return { kind: 'conflict' };
    }
    const receipt = await paymentReceipt(tx, recovery);
    return paymentReceiptMatches(
      receipt,
      recovery,
      'booking_payment_schedule_item',
      item.id
    ) === 'replayed'
      ? { kind: 'replayed' }
      : { kind: 'conflict' };
  }
  if (item.state === 'provisioning') {
    if (
      !(item.provisioningStartedAt instanceof Date) ||
      !Number.isFinite(item.provisioningStartedAt.getTime())
    ) {
      return { kind: 'conflict' };
    }
    const receipt = await paymentReceipt(tx, command);
    if (
      paymentReceiptMatches(
        receipt,
        command,
        'booking_payment_schedule_item',
        item.id
      ) !== 'replayed'
    ) {
      return { kind: 'conflict' };
    }
    return Object.freeze({ aggregate: locked, mode: 'recover' });
  }
  if (
    item.state !== 'pending-binding' ||
    item.obligationId !== null ||
    (item.provisioningStartedAt !== null &&
      item.provisioningStartedAt !== undefined)
  )
    return { kind: 'conflict' };

  // A restriction, expiry, or inactive aggregate may still have an ambiguous
  // prior request only if this transition races with a crashed worker.  Mark
  // it first and use recovery; do not make normal creation available there.
  const prior = await paymentReceipt(tx, command);
  const priorMatch = paymentReceiptMatches(
    prior,
    command,
    'booking_payment_schedule_item',
    item.id
  );
  if (priorMatch === 'conflict') return { kind: 'conflict' };
  if (priorMatch === 'none')
    await writePaymentReceipt(
      tx,
      command,
      'booking_payment_schedule_item',
      item.id,
      'created',
      locked.now
    );
  // The schedule creation already enqueues this exact job.  Reassert it in
  // the same transaction as the provider-I/O fence so an adopted/legacy row
  // cannot become `provisioning` without durable replay work.  Stable item
  // deduplication turns the normal path into a verified no-op.
  await enqueueDurableWorkInTransaction(
    tx,
    {
      owner: BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER,
      topic: BOOKING_PAYMENT_PROVISIONING_TOPIC,
      payload: bookingPaymentProvisioningPayload(item.id),
      payloadClassification: 'internal',
      deduplicationKey: bookingPaymentProvisioningDeduplicationKey(item.id),
      correlationId: `booking-payment:${locked.schedule.id}`,
      availableAt: locked.now,
      retentionExpiresAt: bookingPaymentProvisioningRetentionExpiresAt(
        locked.hold.expiresAt
      )
    },
    { now: () => locked.now }
  );
  const updated = await tx
    .update(bookingPaymentScheduleItems)
    .set({
      state: 'provisioning',
      provisioningStartedAt: locked.now,
      lockVersion: item.lockVersion + 1
    })
    .where(
      and(
        eq(bookingPaymentScheduleItems.id, item.id),
        eq(bookingPaymentScheduleItems.lockVersion, item.lockVersion),
        eq(bookingPaymentScheduleItems.state, 'pending-binding'),
        sql`${bookingPaymentScheduleItems.provisioningStartedAt} IS NULL`
      )
    );
  if (affectedRowCount(updated) !== 1) {
    // The receipt/job and this durable I/O fence are one transaction.  Never
    // leave an apparently accepted intent without its recovery-only state.
    throw new Error(
      'Booking payment provisioning intent compare-and-set invariant failed.'
    );
  }
  await paymentAudit(
    tx,
    command,
    'booking.payment.obligation.provision-intent',
    'booking_payment_schedule_item',
    item.id,
    'updated',
    item.lockVersion + 1,
    locked.now,
    {
      mode: activeProvisioningWindow(locked) ? 'provision' : 'recover',
      scheduleId: item.scheduleId
    }
  );
  return Object.freeze({
    aggregate: Object.freeze({
      ...locked,
      item: Object.freeze({
        ...item,
        state: 'provisioning',
        provisioningStartedAt: locked.now,
        lockVersion: item.lockVersion + 1
      })
    }),
    mode: activeProvisioningWindow(locked) ? 'provision' : 'recover'
  });
}

function proofEchoesRequest(
  proof: PaymentObligationProofV1,
  request: PaymentObligationProvisioningRequest
): boolean {
  return (
    proof.ownerReference === request.ownerReference &&
    proof.kind === request.kind &&
    proof.amountMinor === request.amountMinor &&
    proof.currency === request.currency &&
    proof.idempotencyKey === request.idempotencyKey &&
    proof.ownerRequestHash === request.ownerRequestHash &&
    proof.correlationId === request.correlationId &&
    proof.provisioningDeadlineAt === request.provisioningDeadlineAt &&
    proof.dueAt === request.dueAt &&
    proof.expiresAt === request.expiresAt
  );
}

async function finalizeProvisionedObligation(
  tx: Tx,
  itemId: string,
  proof: PaymentObligationProofV1,
  paymentCommunication?: BookingPaymentCommunicationConfiguration
): Promise<BookingPaymentObligationProvisionOutcome> {
  const locked = await lockProvisioningAggregate(tx, itemId);
  if (isProvisioningLockOutcome(locked)) return locked;
  if (
    locked.item.state !== 'provisioning' ||
    locked.item.obligationId !== null ||
    !(locked.item.provisioningStartedAt instanceof Date) ||
    !proofEchoesRequest(proof, locked.request)
  )
    return { kind: 'conflict' };
  let command: PaymentCommand;
  try {
    command = bindingCommand(locked.item.id, locked.request, proof);
  } catch {
    return { kind: 'conflict' };
  }
  const prior = await paymentReceipt(tx, command);
  const priorMatch = paymentReceiptMatches(
    prior,
    command,
    'booking_payment_schedule_item',
    locked.item.id
  );
  if (priorMatch === 'conflict') return { kind: 'conflict' };
  if (priorMatch === 'replayed') return { kind: 'conflict' };
  const existingObligation = (
    await tx
      .select({ id: bookingPaymentScheduleItems.id })
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.obligationId, proof.obligationId))
      .limit(1)
  )[0];
  if (existingObligation && existingObligation.id !== locked.item.id)
    return { kind: 'conflict' };
  const active = activeProvisioningWindow(locked);
  const nextState = active ? ('bound' as const) : ('bound-expired' as const);
  const updated = await tx
    .update(bookingPaymentScheduleItems)
    .set({
      obligationId: proof.obligationId,
      state: nextState,
      boundAt: locked.now,
      lockVersion: locked.item.lockVersion + 1
    })
    .where(
      and(
        eq(bookingPaymentScheduleItems.id, locked.item.id),
        eq(bookingPaymentScheduleItems.lockVersion, locked.item.lockVersion),
        eq(bookingPaymentScheduleItems.state, 'provisioning')
      )
    );
  if (affectedRowCount(updated) !== 1) {
    throw new Error(
      'Booking payment obligation bind compare-and-set invariant failed.'
    );
  }
  const items = await tx
    .select({ state: bookingPaymentScheduleItems.state })
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, locked.item.scheduleId))
    .orderBy(
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .for('update');
  if (
    active &&
    items.length > 0 &&
    items.every((candidate) => candidate.state === 'bound')
  ) {
    const collectable = await tx
      .update(bookingPaymentSchedules)
      .set({
        state: 'collectable',
        lockVersion: locked.schedule.lockVersion + 1
      })
      .where(
        and(
          eq(bookingPaymentSchedules.id, locked.item.scheduleId),
          eq(bookingPaymentSchedules.state, 'pending-binding'),
          eq(bookingPaymentSchedules.lockVersion, locked.schedule.lockVersion),
          sql`${bookingPaymentSchedules.closedAt} IS NULL`
        )
      );
    if (affectedRowCount(collectable) !== 1) {
      throw new Error(
        'Booking payment schedule collectable compare-and-set invariant failed.'
      );
    }
    await paymentAudit(
      tx,
      command,
      'booking.payment-schedule.collectable',
      'booking_payment_schedule',
      locked.item.scheduleId,
      'updated',
      locked.schedule.lockVersion + 1,
      locked.now,
      {
        itemCount: items.length
      }
    );
  }
  if (paymentCommunication) {
    await persistScheduledPaymentNotices(tx, {
      resource: locked.resource,
      intake: locked.intake,
      hold: locked.hold,
      schedule: locked.schedule,
      boundItemId: locked.item.id,
      now: locked.now,
      configuration: paymentCommunication
    });
  }
  await writePaymentReceipt(
    tx,
    command,
    'booking_payment_schedule_item',
    locked.item.id,
    'updated',
    locked.now
  );
  await paymentAudit(
    tx,
    command,
    'booking.payment.obligation.bind',
    'booking_payment_schedule_item',
    locked.item.id,
    'updated',
    locked.item.lockVersion + 1,
    locked.now,
    {
      obligationId: proof.obligationId,
      scheduleId: locked.item.scheduleId,
      state: nextState
    }
  );
  return { kind: nextState === 'bound' ? 'bound' : 'bound-expired' };
}

async function finalizeUnprovisionedObligation(
  tx: Tx,
  itemId: string
): Promise<BookingPaymentObligationProvisionOutcome> {
  const locked = await lockProvisioningAggregate(tx, itemId);
  if (isProvisioningLockOutcome(locked)) return locked;
  if (
    locked.item.state !== 'provisioning' ||
    locked.item.obligationId !== null ||
    !(locked.item.provisioningStartedAt instanceof Date)
  )
    return { kind: 'conflict' };
  let command: PaymentCommand;
  try {
    command = notProvisionedCommand(locked.item.id, locked.request);
  } catch {
    return { kind: 'conflict' };
  }
  const prior = await paymentReceipt(tx, command);
  const priorMatch = paymentReceiptMatches(
    prior,
    command,
    'booking_payment_schedule_item',
    locked.item.id
  );
  if (priorMatch === 'conflict') return { kind: 'conflict' };
  if (priorMatch === 'replayed') return { kind: 'replayed' };
  const updated = await tx
    .update(bookingPaymentScheduleItems)
    .set({
      state: 'expired-unprovisioned',
      lockVersion: locked.item.lockVersion + 1
    })
    .where(
      and(
        eq(bookingPaymentScheduleItems.id, locked.item.id),
        eq(bookingPaymentScheduleItems.lockVersion, locked.item.lockVersion),
        eq(bookingPaymentScheduleItems.state, 'provisioning')
      )
    );
  if (affectedRowCount(updated) !== 1) {
    throw new Error(
      'Booking payment recovery terminalization compare-and-set invariant failed.'
    );
  }
  await writePaymentReceipt(
    tx,
    command,
    'booking_payment_schedule_item',
    locked.item.id,
    'released',
    locked.now
  );
  await paymentAudit(
    tx,
    command,
    'booking.payment.obligation.recover-not-provisioned',
    'booking_payment_schedule_item',
    locked.item.id,
    'released',
    locked.item.lockVersion + 1,
    locked.now,
    {
      scheduleId: locked.item.scheduleId
    }
  );
  return { kind: 'expired-unprovisioned' };
}

function nextExpiry(now: Date, seconds: number): Date {
  if (
    !Number.isSafeInteger(seconds) ||
    seconds < BOOKING_PAYMENT_HOLD_MINIMUM_SECONDS ||
    seconds > BOOKING_PAYMENT_HOLD_MAXIMUM_SECONDS
  ) {
    throw new TypeError('Booking payment hold duration is invalid.');
  }
  const expiry = new Date(now.getTime() + seconds * 1_000);
  if (!Number.isFinite(expiry.getTime()) || expiry <= now)
    throw new TypeError('Booking payment hold expiry is invalid.');
  return expiry;
}

function quoteDetail(row: typeof bookingQuotes.$inferSelect, now: Date) {
  const offered = row.offerExpiresAt === null || row.offerExpiresAt > now;
  if (
    !offered ||
    row.snapshotVersion !== 'booking-quote-snapshot-v2' ||
    !row.reservationPolicyId ||
    row.reservationPolicyVersion === null ||
    !row.reservationPolicyHash
  )
    return null;
  const snapshot = rehydrateBookingQuoteSnapshotV2(row.snapshot, {
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    resourceCode: row.resourceCode,
    resourceLabel: row.resourceLabel,
    resourceTimezone: row.resourceTimezone,
    resourceCurrency: row.resourceCurrency,
    pricingPlanId: row.pricingPlanId,
    pricingPlanVersion: row.pricingPlanVersion,
    evaluatorVersion: row.evaluatorVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    payment: row.payment as 'deposit' | 'full',
    accommodationTotalMinor: row.accommodationTotalMinor,
    mandatoryFeesTotalMinor: row.mandatoryFeesTotalMinor,
    discountTotalMinor: row.discountTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    reservationPolicyId: row.reservationPolicyId,
    reservationPolicyVersion: row.reservationPolicyVersion,
    reservationPolicyHash: row.reservationPolicyHash
  });
  return {
    id: row.id,
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    resourceCode: row.resourceCode,
    resourceLabel: row.resourceLabel,
    resourceTimezone: row.resourceTimezone,
    resourceCurrency: row.resourceCurrency,
    pricingPlanId: row.pricingPlanId,
    pricingPlanVersion: row.pricingPlanVersion,
    reservationPolicyId: row.reservationPolicyId,
    reservationPolicyVersion: row.reservationPolicyVersion,
    reservationPolicyHash: row.reservationPolicyHash,
    evaluatorVersion: row.evaluatorVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    payment: row.payment as 'deposit' | 'full',
    accommodationTotalMinor: row.accommodationTotalMinor,
    mandatoryFeesTotalMinor: row.mandatoryFeesTotalMinor,
    discountTotalMinor: row.discountTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    issuedAt: row.issuedAt.toISOString(),
    ...(row.offerExpiresAt
      ? { offerExpiresAt: row.offerExpiresAt.toISOString() }
      : {}),
    status: 'offered' as const,
    snapshot
  };
}

/**
 * Rehydrate the immutable quote projection for confirmation communications.
 * Unlike `quoteDetail`, this intentionally does not inspect `offerExpiresAt`:
 * a confirmed payment may arrive after the short quote-offer window, while
 * the stored quote snapshot remains the pricing/resource authority.
 */
function paymentQuoteSnapshot(row: typeof bookingQuotes.$inferSelect) {
  if (
    row.snapshotVersion !== 'booking-quote-snapshot-v2' ||
    !row.reservationPolicyId ||
    row.reservationPolicyVersion === null ||
    !row.reservationPolicyHash
  ) {
    throw new Error('Booking payment quote snapshot is not a v2 quote.');
  }
  return rehydrateBookingQuoteSnapshotV2(row.snapshot, {
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    resourceCode: row.resourceCode,
    resourceLabel: row.resourceLabel,
    resourceTimezone: row.resourceTimezone,
    resourceCurrency: row.resourceCurrency,
    pricingPlanId: row.pricingPlanId,
    pricingPlanVersion: row.pricingPlanVersion,
    evaluatorVersion: row.evaluatorVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    payment: row.payment as 'deposit' | 'full',
    accommodationTotalMinor: row.accommodationTotalMinor,
    mandatoryFeesTotalMinor: row.mandatoryFeesTotalMinor,
    discountTotalMinor: row.discountTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    reservationPolicyId: row.reservationPolicyId,
    reservationPolicyVersion: row.reservationPolicyVersion,
    reservationPolicyHash: row.reservationPolicyHash
  });
}

function validPreparedEvidence(
  intake: typeof bookingReservationIntakes.$inferSelect,
  guestRow: typeof bookingReservationGuestSnapshots.$inferSelect | undefined,
  legalRows:
    | readonly (typeof bookingReservationLegalReceiptSnapshots.$inferSelect)[]
    | undefined
): BookingGuestSnapshot | null {
  if (
    !intake.partyId ||
    !intake.partyVersion ||
    !intake.snapshotHash ||
    !intake.snapshot ||
    !guestRow ||
    !legalRows ||
    legalRows.length < 1 ||
    legalRows.length > 8
  )
    return null;
  try {
    const root = rehydrateBookingReservationIntakeSnapshot(
      intake.snapshot,
      intake.snapshotHash
    );
    const guest = rehydrateBookingGuestSnapshot(
      guestRow.snapshot,
      guestRow.snapshotHash
    );
    const legal = legalRows.map((row) =>
      rehydrateBookingLegalReceiptSnapshot(row.snapshot, row.snapshotHash)
    );
    if (
      intake.snapshotVersion !== BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
      root.snapshotVersion !== BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
      root.id !== intake.id ||
      root.resourceId !== intake.resourceId ||
      root.holdId !== intake.holdId ||
      root.quoteId !== intake.quoteId ||
      root.quoteSnapshotHash !== intake.quoteSnapshotHash ||
      root.arrival !== intake.arrival ||
      root.departure !== intake.departure ||
      root.partyId !== intake.partyId ||
      root.partyVersion !== intake.partyVersion ||
      guest.partyId !== intake.partyId ||
      guest.partyVersion !== intake.partyVersion ||
      root.guestSnapshotHash !== guestRow.snapshotHash ||
      guestRow.snapshotId !== guest.snapshotId ||
      guestRow.partyId !== guest.partyId ||
      guestRow.partyVersion !== guest.partyVersion ||
      guestRow.preferredLocale !== guest.preferredLocale ||
      guestRow.givenName !== guest.givenName ||
      guestRow.familyName !== guest.familyName ||
      guestRow.email !== guest.email ||
      guestRow.phone !== guest.phone ||
      guestRow.streetAddress !== guest.address.streetAddress ||
      guestRow.postalCode !== guest.address.postalCode ||
      guestRow.locality !== guest.address.locality ||
      guestRow.region !== (guest.address.region ?? null) ||
      guestRow.countryCode !== guest.address.countryCode ||
      guestRow.snapshotVersion !== guest.snapshotVersion ||
      root.legalReceiptReferences.length !== legal.length
    )
      return null;
    return legal.every((item, index) => {
      const row = legalRows[index];
      const reference = root.legalReceiptReferences.find(
        (candidate) => candidate.requirementCode === item.requirementCode
      );
      if (!row || !reference) return false;
      return (
        row.requirementCode === item.requirementCode &&
        row.receiptId === item.receipt.receiptId &&
        row.subjectId === item.receipt.subjectId &&
        row.partyId === item.receipt.partyId &&
        row.documentCode === item.receipt.documentCode &&
        row.versionLabel === item.receipt.versionLabel &&
        row.locale === item.receipt.locale &&
        row.contentHash === item.receipt.contentHash &&
        row.kind === item.receipt.kind &&
        row.channel === item.receipt.channel &&
        row.requestId === item.receipt.requestId &&
        row.correlationId === item.receipt.correlationId &&
        row.occurredAt.toISOString() === item.receipt.occurredAt &&
        row.recordedAt.toISOString() === item.receipt.recordedAt &&
        row.snapshotVersion === item.snapshotVersion &&
        reference.snapshotHash === row.snapshotHash &&
        reference.receiptId === item.receipt.receiptId &&
        reference.requestId === item.receipt.requestId &&
        item.receipt.subjectId === intake.id &&
        item.receipt.partyId === intake.partyId
      );
    })
      ? guest
      : null;
  } catch {
    return null;
  }
}

/**
 * Booking-only persistence for payment schedule preparation, binding and
 * settlement. Payments never appears in this module's imports or schema.
 */
export function createBookingPaymentRepository(
  database: BookingDatabase,
  options: {
    readonly nextId?: () => string;
    readonly communication?: BookingCommunicationDispatchConfiguration;
    readonly communicationPresentation?: BookingCommunicationPresentationFactory;
    readonly paymentCommunication?: BookingPaymentCommunicationConfiguration;
    readonly obligationProvisioning?: PaymentObligationProvisioningContract;
  } = {}
): BookingPaymentSettlementRepository & {
  preparePaymentSchedule(
    request: BookingPaymentPreparationRequest
  ): Promise<BookingPaymentPreparationOutcome>;
  preparePublicPaymentResume(
    request: BookingPublicPaymentPreparationRequest
  ): Promise<BookingPaymentPreparationOutcome>;
  preparePublicPaymentDetails(
    request: BookingPublicPaymentDetailsPreparationRequest
  ): Promise<BookingPublicPaymentDetailsPreparationOutcome>;
  resolvePublicPaymentResume(
    carrier: unknown
  ): Promise<BookingPublicPaymentResolution | null>;
  resolvePublicPaymentResumeToken(
    token: unknown,
    locale: unknown
  ): Promise<BookingPublicPaymentTokenResolution | null>;
  verifyPublicPaymentResumeHandoff(
    input: BookingPublicPaymentHandoffVerificationInput
  ): Promise<boolean>;
  verifyPublicPaymentDetailsHandoff(
    input: BookingPublicPaymentDetailsHandoffVerificationInput
  ): Promise<boolean>;
  provisionAndBindObligation(
    itemId: string
  ): Promise<BookingPaymentObligationProvisionOutcome>;
  materializeExpiredPaymentHolds(limit: number): Promise<number>;
} {
  const communication = normalizeBookingCommunicationDispatchConfiguration(
    options.communication
  );
  const preparePaymentSchedule = async (
    request: PaymentPreparationRequest
  ): Promise<BookingPaymentPreparationOutcome> => {
    let isPublic = false;
    let carrier:
      | import('./public-reservation-resume').BookingPublicReservationResumeCarrier
      | undefined;
    let paymentCorrelationId: string | undefined;
    let collection: BookingPaymentCollectionEvidence | undefined;
    let durationSeconds: number;
    let intakeId: string;
    let expectedIntakeVersion: number | undefined;
    let providedIds: BookingPaymentPreparationIds | undefined;
    if ('kind' in request && request.kind === 'public-resume') {
      isPublic = true;
      carrier = request.carrier;
      paymentCorrelationId = request.paymentCorrelationId;
      try {
        collection = bookingPaymentCollectionEvidenceFromSelection(
          request.collection
        );
      } catch {
        return { kind: 'conflict' };
      }
      durationSeconds = collection.paymentHoldDurationSeconds;
      intakeId = carrier.intakeId;
    } else {
      const privateRequest = request as BookingPaymentPreparationRequest;
      carrier = undefined;
      intakeId = privateRequest.intakeId;
      expectedIntakeVersion = privateRequest.expectedIntakeVersion;
      providedIds = privateRequest.ids;
      durationSeconds = privateRequest.durationSeconds;
    }
    if (
      !opaque(intakeId, 36) ||
      (!isPublic &&
        (expectedIntakeVersion === undefined ||
          !Number.isSafeInteger(expectedIntakeVersion) ||
          expectedIntakeVersion < 1))
    )
      return { kind: 'conflict' };
    if (
      !isPublic &&
      (!providedIds ||
        !opaque(providedIds.scheduleId, 36) ||
        !opaque(providedIds.paymentHoldId, 36) ||
        providedIds.itemIds.length < 1 ||
        providedIds.itemIds.length > 16 ||
        new Set(providedIds.itemIds).size !== providedIds.itemIds.length ||
        !providedIds.itemIds.every((id) => opaque(id, 36)))
    )
      return { kind: 'conflict' };
    if (
      carrier !== undefined &&
      !isBookingPublicReservationResumeCarrier(carrier)
    )
      return { kind: 'conflict' };
    if (
      isPublic &&
      (typeof paymentCorrelationId !== 'string' ||
        !PUBLIC_CORRELATION_ID.test(paymentCorrelationId))
    ) {
      return { kind: 'conflict' };
    }
    let command: PaymentCommand;
    try {
      command = paymentCommand(
        carrier
          ? 'booking.public-reservation.payment.prepare'
          : 'booking.payment.schedule.prepare',
        carrier
          ? `booking-public-payment:${carrier.flowId}`
          : `booking-payment-schedule:${intakeId}`,
        {
          durationSeconds,
          ...(carrier
            ? {
                collection,
                flowId: carrier.flowId,
                flowLockVersion: carrier.lockVersion,
                paymentCorrelationId
              }
            : {
                expectedIntakeVersion,
                intakeId,
                itemIds: providedIds!.itemIds,
                paymentHoldId: providedIds!.paymentHoldId,
                scheduleId: providedIds!.scheduleId
              })
        }
      );
    } catch {
      return { kind: 'conflict' };
    }
    // A deadlock/timeout aborts the complete SQL transaction. This command
    // has no provider I/O and is receipt-authoritative, so retrying the
    // whole aggregate is safe; every other failure remains terminal.
    return retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        // The bearer flow is a child lock. Keep its lookup deferred until the
        // resource/intake/hold aggregate is locked, matching settlement and
        // expiry rather than creating a flow -> resource inversion.
        const lockResumeFlow = async () =>
          carrier
            ? (
                await tx
                  .select()
                  .from(bookingPublicReservationResumeFlows)
                  .where(
                    eq(bookingPublicReservationResumeFlows.id, carrier.flowId)
                  )
                  .limit(1)
                  .for('update')
              )[0]
            : undefined;
        const observed = await tx
          .select({ resourceId: bookingReservationIntakes.resourceId })
          .from(bookingReservationIntakes)
          .where(eq(bookingReservationIntakes.id, intakeId))
          .limit(1);
        if (!observed[0]) return { kind: 'not-found' };
        if (carrier && carrier.resourceId !== observed[0].resourceId)
          return { kind: 'conflict' };
        const resource = (
          await tx
            .select()
            .from(bookingResources)
            .where(eq(bookingResources.id, observed[0].resourceId))
            .limit(1)
            .for('update')
        )[0];
        if (!resource) return { kind: 'unavailable' };
        const now = await dbNow(tx);
        const intake = (
          await tx
            .select()
            .from(bookingReservationIntakes)
            .where(eq(bookingReservationIntakes.id, intakeId))
            .limit(1)
            .for('update')
        )[0];
        if (!intake || intake.resourceId !== resource.id)
          return { kind: 'not-found' };
        // The schedule probe is intentionally unlocked: payment aggregates
        // acquire the payment hold before the schedule so settlement/binding
        // cannot form a schedule -> hold lock inversion.
        const existingProbe = (
          await tx
            .select({
              id: bookingPaymentSchedules.id,
              paymentHoldId: bookingPaymentSchedules.paymentHoldId
            })
            .from(bookingPaymentSchedules)
            .where(eq(bookingPaymentSchedules.intakeId, intake.id))
            .limit(1)
        )[0];
        let existing: typeof bookingPaymentSchedules.$inferSelect | undefined;
        let existingHold: typeof bookingPaymentHolds.$inferSelect | undefined;
        if (existingProbe) {
          existingHold = (
            await tx
              .select()
              .from(bookingPaymentHolds)
              .where(eq(bookingPaymentHolds.id, existingProbe.paymentHoldId))
              .limit(1)
              .for('update')
          )[0];
          existing = (
            await tx
              .select()
              .from(bookingPaymentSchedules)
              .where(eq(bookingPaymentSchedules.id, existingProbe.id))
              .limit(1)
              .for('update')
          )[0];
          if (!existing) return { kind: 'conflict' };
        }
        if (existing) {
          // Receipt lookup follows the payment hold and schedule locks. This
          // keeps preparation compatible with the resource -> intake -> hold
          // -> schedule -> receipt order used by settlement and binding.
          const resumeFlow = await lockResumeFlow();
          if (
            carrier &&
            (!resumeFlow ||
              resumeFlow.resourceId !== carrier.resourceId ||
              resumeFlow.quoteId !== carrier.quoteId ||
              resumeFlow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
              resumeFlow.holdId !== carrier.holdId ||
              resumeFlow.intakeId !== carrier.intakeId ||
              resumeFlow.locale !== carrier.locale ||
              resumeFlow.publicProtocolCorrelationId !== carrier.correlationId)
          )
            return { kind: 'conflict' };
          const prior = await paymentReceipt(tx, command);
          const priorMatch = paymentReceiptMatches(
            prior,
            command,
            'booking_payment_schedule',
            isPublic ? existing.id : providedIds!.scheduleId
          );
          if (priorMatch === 'conflict') return { kind: 'conflict' };
          if (resource.state !== 'active') return { kind: 'conflict' };
          const sameDuration =
            existingHold !== undefined &&
            (existingHold.expiresAt.getTime() -
              existingHold.createdAt.getTime()) /
              1_000 ===
              durationSeconds;
          if (
            (!isPublic &&
              existing.paymentHoldId !== providedIds!.paymentHoldId) ||
            !sameDuration
          )
            return { kind: 'conflict' };
          if (!existingHold) return { kind: 'conflict' };
          // A lost response may replay only while the exact post-transition
          // aggregate remains live. An old bearer becomes unusable after any
          // terminal transition or linkage/deadline drift.
          if (
            carrier &&
            (!resumeFlow ||
              resumeFlow.state !== 'active' ||
              resumeFlow.stage !== 'payment-pending' ||
              resumeFlow.lockVersion !== carrier.lockVersion + 1 ||
              resumeFlow.paymentHoldId !== existing.paymentHoldId ||
              resumeFlow.detailsPublicProtocolCorrelationId === null ||
              resumeFlow.paymentPublicProtocolCorrelationId !==
                paymentCorrelationId ||
              resumeFlow.expiresAt.getTime() !==
                existingHold.expiresAt.getTime() ||
              existingHold.state !== 'active' ||
              existingHold.expiresAt <= now ||
              intake.paymentHoldId !== existingHold.id ||
              existing.intakeId !== intake.id ||
              existing.resourceId !== carrier.resourceId ||
              existing.quoteId !== carrier.quoteId ||
              existing.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
              existingHold.resourceId !== carrier.resourceId ||
              existingHold.offerHoldId !== carrier.holdId ||
              existingHold.quoteId !== carrier.quoteId ||
              existingHold.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
              existing.closedAt !== null ||
              (existing.state !== 'pending-binding' &&
                existing.state !== 'collectable'))
          )
            return { kind: 'conflict' };
          const existingItems = await tx
            .select()
            .from(bookingPaymentScheduleItems)
            .where(eq(bookingPaymentScheduleItems.scheduleId, existing.id))
            .orderBy(
              asc(bookingPaymentScheduleItems.position),
              asc(bookingPaymentScheduleItems.id)
            )
            .for('update');
          const snapshot = rehydratePaymentScheduleEvidence(
            existing,
            existingItems
          );
          if (
            !snapshot ||
            (isPublic &&
              (!collection ||
                snapshot.snapshotVersion !== 'booking-payment-schedule-v2' ||
                !paymentCollectionEvidenceMatches(
                  snapshot.collection,
                  collection
                )))
          ) {
            return { kind: 'conflict' };
          }
          let value: BookingPreparedPaymentSchedule;
          try {
            value = preparedPaymentSchedule(
              existing,
              existingHold,
              existingItems
            );
          } catch {
            return { kind: 'conflict' };
          }
          if (priorMatch === 'replayed') return { kind: 'replayed', value };
          // A new carrier belongs to an already-advanced continuation. It
          // may resolve payment status, but it never creates an extra command
          // receipt or rewrites a public preparation aggregate.
          if (carrier) return { kind: 'conflict' };
          await writePaymentReceipt(
            tx,
            command,
            'booking_payment_schedule',
            existing.id,
            'created',
            now
          );
          await paymentAudit(
            tx,
            command,
            'booking.payment.schedule.replay-adopted',
            'booking_payment_schedule',
            existing.id,
            'replayed',
            existing.lockVersion,
            now,
            {
              paymentHoldId: existing.paymentHoldId,
              snapshotHash: existing.snapshotHash
            }
          );
          return { kind: 'replayed', value };
        }
        const hold = (
          await tx
            .select()
            .from(bookingHolds)
            .where(eq(bookingHolds.id, intake.holdId))
            .limit(1)
            .for('update')
        )[0];
        const quote = (
          await tx
            .select()
            .from(bookingQuotes)
            .where(eq(bookingQuotes.id, intake.quoteId))
            .limit(1)
            .for('update')
        )[0];
        if (resource.state !== 'active') return { kind: 'unavailable' };
        if (
          !hold ||
          !quote ||
          intake.state !== 'prepared' ||
          intake.privacyState !== 'active' ||
          (!carrier && intake.lockVersion !== expectedIntakeVersion) ||
          intake.paymentHoldId !== null ||
          hold.state !== 'active' ||
          hold.expiresAt <= now ||
          hold.resourceId !== resource.id ||
          hold.quoteId !== quote.id ||
          hold.quoteSnapshotHash !== quote.snapshotHash
        )
          return { kind: 'conflict' };
        // A private call must never release an offer hold whose bearer flow is
        // still active.  Public continuations additionally require the exact
        // current branded carrier and its offer-review stage.
        const activeFlow = carrier
          ? await lockResumeFlow()
          : (
              await tx
                .select()
                .from(bookingPublicReservationResumeFlows)
                .where(
                  and(
                    eq(bookingPublicReservationResumeFlows.intakeId, intake.id),
                    eq(bookingPublicReservationResumeFlows.state, 'active')
                  )
                )
                .limit(1)
                .for('update')
            )[0];
        if (carrier) {
          if (
            !activeFlow ||
            activeFlow.resourceId !== carrier.resourceId ||
            activeFlow.quoteId !== carrier.quoteId ||
            activeFlow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
            activeFlow.holdId !== carrier.holdId ||
            activeFlow.intakeId !== carrier.intakeId ||
            activeFlow.locale !== carrier.locale ||
            activeFlow.publicProtocolCorrelationId !== carrier.correlationId ||
            activeFlow.lockVersion !== carrier.lockVersion ||
            activeFlow.stage !== 'offer-review' ||
            activeFlow.paymentHoldId !== null ||
            activeFlow.paymentPublicProtocolCorrelationId !== null ||
            activeFlow.detailsPublicProtocolCorrelationId === null ||
            activeFlow.expiresAt <= now
          )
            return { kind: 'conflict' };
        } else if (activeFlow) return { kind: 'conflict' };
        // The complete mutable aggregate, including its child flow, is now
        // locked before the command receipt or any irreversible write.
        const prior = await paymentReceipt(tx, command);
        if (prior) return { kind: 'conflict' };
        let detail;
        try {
          detail = quoteDetail(quote, now);
        } catch {
          return { kind: 'unavailable' };
        }
        if (!detail) return { kind: 'conflict' };
        let schedule;
        let plan;
        try {
          schedule =
            collection === undefined
              ? deriveBookingPaymentSchedule(detail, now)
              : deriveBookingPaymentSchedule(detail, now, collection);
          const ids = isPublic
            ? Object.freeze({
                scheduleId: (options.nextId ?? randomUUID)(),
                paymentHoldId: (options.nextId ?? randomUUID)(),
                itemIds: Object.freeze(
                  schedule.items.map(() => (options.nextId ?? randomUUID)())
                )
              })
            : providedIds!;
          plan = createBookingPaymentPreparationPlan(
            schedule,
            durationSeconds,
            ids
          );
        } catch {
          return { kind: 'conflict' };
        }
        const expiry = nextExpiry(now, durationSeconds);
        let value: BookingPreparedPaymentSchedule;
        try {
          value = createBookingPreparedPaymentSchedule({
            scheduleId: plan.scheduleId,
            paymentHoldId: plan.paymentHoldId,
            paymentHoldExpiresAt: expiry,
            scheduleCreatedAt: now,
            items: plan.items
          });
        } catch {
          return { kind: 'conflict' };
        }
        await tx.insert(bookingPaymentHolds).values({
          id: plan.paymentHoldId,
          resourceId: resource.id,
          offerHoldId: hold.id,
          quoteId: quote.id,
          quoteSnapshotHash: quote.snapshotHash,
          arrival: hold.arrival,
          departure: hold.departure,
          currency: quote.resourceCurrency,
          state: 'active',
          expiresAt: expiry,
          lockVersion: 1,
          createdAt: now,
          updatedAt: now,
          releasedAt: null,
          confirmedAt: null
        });
        await tx.insert(bookingPaymentSchedules).values({
          id: plan.scheduleId,
          resourceId: resource.id,
          intakeId: intake.id,
          paymentHoldId: plan.paymentHoldId,
          quoteId: quote.id,
          quoteSnapshotVersion: detail.snapshotVersion,
          quoteSnapshotHash: quote.snapshotHash,
          resourceVersion: detail.resourceVersion,
          resourceTimezone: detail.resourceTimezone,
          pricingPlanId: detail.pricingPlanId,
          pricingPlanVersion: detail.pricingPlanVersion,
          reservationPolicyId: detail.reservationPolicyId!,
          reservationPolicyVersion: detail.reservationPolicyVersion!,
          reservationPolicyHash: detail.reservationPolicyHash!,
          currency: detail.resourceCurrency,
          arrival: detail.arrival,
          departure: detail.departure,
          scheduleMode: detail.payment,
          totalMinor: detail.grandTotalMinor,
          rounding: 'half-up',
          snapshotVersion: schedule.snapshotVersion,
          snapshotHash: plan.snapshotHash,
          snapshot: JSON.parse(plan.snapshotJson),
          state: 'pending-binding',
          lockVersion: 1,
          createdAt: now,
          closedAt: null
        });
        await tx.insert(bookingPaymentScheduleItems).values(
          plan.items.map((item) => ({
            id: item.id,
            scheduleId: plan.scheduleId,
            position: item.position,
            ownerReference: item.ownerReference,
            kind: schedule.items[item.position]?.kind ?? 'deposit',
            obligationCreateRequestId: item.obligationCreateRequestId,
            obligationCreateRequestHash: item.obligationCreateRequestHash,
            obligationId: null,
            dueKind: item.due.kind,
            dueRule: item.due.kind === 'local-date' ? item.due.rule : null,
            dueAt:
              item.due.kind === 'local-date' ? new Date(item.due.dueAt) : null,
            dueOffsetHours:
              item.due.kind === 'after-creation' ? item.due.hours : null,
            dueTimezone:
              item.due.kind === 'local-date' ? item.due.timezone : null,
            dueLocalDate: item.due.kind === 'local-date' ? item.due.date : null,
            dueUtcOffsetSeconds:
              item.due.kind === 'local-date' ? item.due.utcOffsetSeconds : null,
            amountMinor: item.amountMinor,
            settledAmountMinor: 0,
            requiredToConfirm: item.requiredToConfirm,
            state: 'pending-binding',
            lockVersion: 1,
            createdAt: now,
            provisioningStartedAt: null,
            boundAt: null,
            settledAt: null
          }))
        );
        // The payload is only a versioned item identity.  Its durable work is
        // created with the schedule intent, so a process crash cannot strand a
        // payment hold with no recovery path.  Retention deliberately extends
        // after the hold deadline because recovery is replay-only.
        for (const item of plan.items) {
          const queued = await enqueueDurableWorkInTransaction(
            tx,
            {
              owner: BOOKING_PAYMENT_PROVISIONING_DURABLE_OWNER,
              topic: BOOKING_PAYMENT_PROVISIONING_TOPIC,
              payload: bookingPaymentProvisioningPayload(item.id),
              payloadClassification: 'internal',
              deduplicationKey: bookingPaymentProvisioningDeduplicationKey(
                item.id
              ),
              correlationId: `booking-payment:${plan.scheduleId}`,
              availableAt: now,
              retentionExpiresAt:
                bookingPaymentProvisioningRetentionExpiresAt(expiry)
            },
            { now: () => now }
          );
          if (queued.duplicate)
            throw new Error(
              'Booking payment provisioning durable work unexpectedly duplicated.'
            );
        }
        const releasedOfferHold = await tx
          .update(bookingHolds)
          .set({
            state: 'released',
            releasedAt: now,
            updatedAt: now,
            lockVersion: hold.lockVersion + 1
          })
          .where(
            and(
              eq(bookingHolds.id, hold.id),
              eq(bookingHolds.lockVersion, hold.lockVersion),
              eq(bookingHolds.state, 'active')
            )
          );
        if (affectedRowCount(releasedOfferHold) !== 1) {
          throw new Error(
            'Booking payment offer-hold release compare-and-set invariant failed.'
          );
        }
        const boundIntake = await tx
          .update(bookingReservationIntakes)
          .set({
            paymentHoldId: plan.paymentHoldId,
            updatedAt: now,
            lockVersion: intake.lockVersion + 1
          })
          .where(
            and(
              eq(bookingReservationIntakes.id, intake.id),
              eq(bookingReservationIntakes.lockVersion, intake.lockVersion),
              sql`${bookingReservationIntakes.paymentHoldId} IS NULL`
            )
          );
        if (affectedRowCount(boundIntake) !== 1) {
          throw new Error(
            'Booking payment intake binding compare-and-set invariant failed.'
          );
        }
        if (carrier) {
          const advanced = await tx
            .update(bookingPublicReservationResumeFlows)
            .set({
              stage: 'payment-pending',
              paymentHoldId: plan.paymentHoldId,
              paymentPublicProtocolCorrelationId: paymentCorrelationId,
              expiresAt: expiry,
              lockVersion: carrier.lockVersion + 1,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingPublicReservationResumeFlows.id, carrier.flowId),
                eq(
                  bookingPublicReservationResumeFlows.lockVersion,
                  carrier.lockVersion
                ),
                eq(bookingPublicReservationResumeFlows.state, 'active'),
                eq(bookingPublicReservationResumeFlows.stage, 'offer-review'),
                sql`${bookingPublicReservationResumeFlows.paymentHoldId} IS NULL`
              )
            );
          if (affectedRowCount(advanced) !== 1)
            throw new Error(
              'Booking public payment flow compare-and-set invariant failed.'
            );
        }
        await writePaymentReceipt(
          tx,
          command,
          'booking_payment_schedule',
          plan.scheduleId,
          'created',
          now
        );
        await paymentAudit(
          tx,
          command,
          'booking.payment-hold.create',
          'booking_payment_hold',
          plan.paymentHoldId,
          'created',
          1,
          now,
          {
            arrival: hold.arrival,
            currency: quote.resourceCurrency,
            departure: hold.departure,
            expiresAt: expiry.toISOString(),
            offerHoldId: hold.id,
            quoteId: quote.id
          }
        );
        await paymentAudit(
          tx,
          command,
          'booking.payment-schedule.create',
          'booking_payment_schedule',
          plan.scheduleId,
          'created',
          1,
          now,
          {
            currency: detail.resourceCurrency,
            itemCount: plan.items.length,
            paymentHoldId: plan.paymentHoldId,
            quoteId: quote.id,
            snapshotHash: plan.snapshotHash,
            totalMinor: detail.grandTotalMinor
          }
        );
        await paymentAudit(
          tx,
          command,
          'booking.payment.offer-hold.release',
          'booking_hold',
          hold.id,
          'released',
          hold.lockVersion + 1,
          now,
          {
            paymentHoldId: plan.paymentHoldId,
            quoteId: hold.quoteId
          }
        );
        await paymentAudit(
          tx,
          command,
          'booking.payment.intake-bind',
          'booking_reservation_intake',
          intake.id,
          'updated',
          intake.lockVersion + 1,
          now,
          {
            paymentHoldId: plan.paymentHoldId,
            quoteId: intake.quoteId
          }
        );
        if (carrier)
          await paymentAudit(
            tx,
            command,
            'booking.public-reservation.payment.transition',
            'booking_public_reservation_resume_flow',
            carrier.flowId,
            'updated',
            carrier.lockVersion + 1,
            now,
            {
              paymentHoldId: plan.paymentHoldId,
              scheduleId: plan.scheduleId
            }
          );
        return { kind: 'created', value };
      })
    );
  };
  const repository = {
    preparePaymentSchedule,
    async preparePublicPaymentResume(
      request: BookingPublicPaymentPreparationRequest
    ): Promise<BookingPaymentPreparationOutcome> {
      if (
        !request ||
        !isBookingPublicReservationResumeCarrier(request.carrier) ||
        typeof request.paymentCorrelationId !== 'string' ||
        !PUBLIC_CORRELATION_ID.test(request.paymentCorrelationId) ||
        !isBookingPaymentCollectionSelection(request.collection)
      )
        return { kind: 'conflict' };
      return preparePaymentSchedule({
        kind: 'public-resume',
        carrier: request.carrier,
        paymentCorrelationId: request.paymentCorrelationId,
        collection: request.collection
      });
    },
    async preparePublicPaymentDetails(
      request: BookingPublicPaymentDetailsPreparationRequest
    ): Promise<BookingPublicPaymentDetailsPreparationOutcome> {
      if (
        !request ||
        !isBookingPublicReservationResumeCarrier(request.carrier) ||
        typeof request.detailsCorrelationId !== 'string' ||
        !PUBLIC_CORRELATION_ID.test(request.detailsCorrelationId) ||
        !opaque(request.partyId, 120) ||
        !Number.isSafeInteger(request.partyVersion) ||
        request.partyVersion < 1 ||
        !Array.isArray(request.legalReceipts) ||
        request.legalReceipts.length < 1 ||
        request.legalReceipts.length > 8
      ) {
        return { kind: 'conflict' };
      }
      const carrier = request.carrier;
      let command: PaymentCommand;
      try {
        // The durable command receipt deliberately fingerprints only opaque
        // aggregate/correlation data. Guest and legal snapshots remain only
        // in their Booking-owned immutable evidence tables.
        command = paymentCommand(
          'booking.public-reservation.payment-details.prepare',
          `booking-public-payment-details:${carrier.flowId}`,
          {
            flowId: carrier.flowId,
            flowLockVersion: carrier.lockVersion,
            detailsCorrelationId: request.detailsCorrelationId
          }
        );
      } catch {
        return { kind: 'conflict' };
      }
      return retryBookingTransaction(() =>
        database.transaction(async (tx) => {
          const observed = (
            await tx
              .select({ resourceId: bookingReservationIntakes.resourceId })
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, carrier.intakeId))
              .limit(1)
          )[0];
          if (!observed || observed.resourceId !== carrier.resourceId)
            return { kind: 'not-found' };
          const resource = (
            await tx
              .select()
              .from(bookingResources)
              .where(eq(bookingResources.id, observed.resourceId))
              .limit(1)
              .for('update')
          )[0];
          if (!resource) return { kind: 'unavailable' };
          const now = await dbNow(tx);
          const intake = (
            await tx
              .select()
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, carrier.intakeId))
              .limit(1)
              .for('update')
          )[0];
          if (!intake || intake.resourceId !== resource.id)
            return { kind: 'not-found' };
          const hold = (
            await tx
              .select()
              .from(bookingHolds)
              .where(eq(bookingHolds.id, intake.holdId))
              .limit(1)
              .for('update')
          )[0];
          const quote = (
            await tx
              .select()
              .from(bookingQuotes)
              .where(eq(bookingQuotes.id, intake.quoteId))
              .limit(1)
              .for('update')
          )[0];
          const flow = (
            await tx
              .select()
              .from(bookingPublicReservationResumeFlows)
              .where(eq(bookingPublicReservationResumeFlows.id, carrier.flowId))
              .limit(1)
              .for('update')
          )[0];
          if (
            !hold ||
            !quote ||
            !flow ||
            resource.state !== 'active' ||
            flow.resourceId !== carrier.resourceId ||
            flow.quoteId !== carrier.quoteId ||
            flow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
            flow.holdId !== carrier.holdId ||
            flow.intakeId !== carrier.intakeId ||
            flow.locale !== carrier.locale ||
            flow.publicProtocolCorrelationId !== carrier.correlationId ||
            intake.holdId !== hold.id ||
            intake.quoteId !== quote.id ||
            intake.quoteSnapshotHash !== quote.snapshotHash ||
            hold.resourceId !== resource.id ||
            hold.quoteId !== quote.id ||
            hold.quoteSnapshotHash !== quote.snapshotHash ||
            quote.resourceId !== resource.id ||
            flow.state !== 'active' ||
            flow.stage !== 'offer-review' ||
            flow.paymentHoldId !== null ||
            flow.paymentPublicProtocolCorrelationId !== null ||
            hold.state !== 'active' ||
            hold.expiresAt <= now ||
            flow.expiresAt <= now ||
            intake.privacyState !== 'active' ||
            intake.paymentHoldId !== null
          )
            return { kind: 'conflict' };
          let quoteDetailValue;
          try {
            quoteDetailValue = quoteDetail(quote, now);
          } catch {
            return { kind: 'unavailable' };
          }
          // The persisted immutable policy says whether this continuation needs
          // payment. Do not infer it from the route or caller.
          if (
            !quoteDetailValue ||
            quoteDetailValue.status !== 'offered' ||
            (quoteDetailValue.payment !== 'deposit' &&
              quoteDetailValue.payment !== 'full')
          )
            return { kind: 'conflict' };
          const prior = await paymentReceipt(tx, command);
          const priorMatch = paymentReceiptMatches(
            prior,
            command,
            'booking_public_reservation_resume_flow',
            flow.id
          );
          if (priorMatch === 'conflict') return { kind: 'conflict' };
          if (priorMatch === 'replayed') {
            if (
              flow.lockVersion !== carrier.lockVersion + 1 ||
              flow.detailsPublicProtocolCorrelationId !==
                request.detailsCorrelationId ||
              intake.state !== 'prepared' ||
              intake.snapshotHash === null ||
              intake.snapshot === null ||
              intake.partyId === null ||
              intake.partyVersion === null ||
              intake.preparedAt === null
            )
              return { kind: 'conflict' };
            let bundle;
            try {
              // Rebuild the same immutable bundle as the created path. The
              // receipt intentionally omits these values, so replay must prove
              // them against Booking-owned evidence instead.
              bundle = createBookingReservationIntakeBundle({
                id: intake.id,
                resourceId: intake.resourceId,
                holdId: intake.holdId,
                quoteId: intake.quoteId,
                quoteSnapshotHash: intake.quoteSnapshotHash,
                arrival: intake.arrival,
                departure: intake.departure,
                partyId: request.partyId,
                partyVersion: request.partyVersion,
                guestSnapshot: request.guestSnapshot,
                legalReceipts: request.legalReceipts
              });
            } catch {
              return { kind: 'conflict' };
            }
            const guestRows = await tx
              .select()
              .from(bookingReservationGuestSnapshots)
              .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
              .limit(2);
            const legalRows = await tx
              .select()
              .from(bookingReservationLegalReceiptSnapshots)
              .where(
                eq(bookingReservationLegalReceiptSnapshots.intakeId, intake.id)
              )
              .orderBy(
                asc(bookingReservationLegalReceiptSnapshots.requirementCode)
              )
              .limit(9);
            // Validate both the persisted rows and their links to the stored
            // intake root before accepting a retried request.
            if (
              validPreparedEvidence(intake, guestRows[0], legalRows) === null ||
              bundle.serializations.root.hash !== intake.snapshotHash ||
              bundle.serializations.guest.hash !== guestRows[0]?.snapshotHash ||
              bundle.legalReceipts.length !== legalRows.length ||
              bundle.legalReceipts.some((legal, index) => {
                const row = legalRows.find(
                  (candidate) =>
                    candidate.requirementCode === legal.requirementCode
                );
                return (
                  row === undefined ||
                  row.snapshotHash !==
                    bundle.serializations.legalReceipts[index]?.hash
                );
              })
            )
              return { kind: 'conflict' };

            const persistedWishes = (
              await tx
                .select()
                .from(bookingReservationSpecialWishes)
                .where(eq(bookingReservationSpecialWishes.intakeId, intake.id))
                .limit(1)
            )[0];
            if (
              (request.specialWishes !== undefined) !==
              (persistedWishes !== undefined)
            )
              return { kind: 'conflict' };
            if (request.specialWishes !== undefined) {
              try {
                const retryWishes = serializeBookingSpecialWishes(
                  request.specialWishes
                );
                const persistedWishesHash = persistedWishes
                  ? serializeBookingSpecialWishes(persistedWishes.content).hash
                  : null;
                if (
                  !persistedWishes ||
                  retryWishes.hash !== persistedWishes.contentHash ||
                  persistedWishesHash !== persistedWishes.contentHash
                )
                  return { kind: 'conflict' };
              } catch {
                return { kind: 'conflict' };
              }
            }
            return { kind: 'replayed' };
          }
          if (
            flow.lockVersion !== carrier.lockVersion ||
            flow.detailsPublicProtocolCorrelationId !== null ||
            intake.state !== 'draft'
          )
            return { kind: 'conflict' };
          let bundle;
          try {
            bundle = createBookingReservationIntakeBundle({
              id: intake.id,
              resourceId: intake.resourceId,
              holdId: intake.holdId,
              quoteId: intake.quoteId,
              quoteSnapshotHash: intake.quoteSnapshotHash,
              arrival: intake.arrival,
              departure: intake.departure,
              partyId: request.partyId,
              partyVersion: request.partyVersion,
              guestSnapshot: request.guestSnapshot,
              legalReceipts: request.legalReceipts
            });
          } catch {
            return { kind: 'conflict' };
          }
          const updatedIntake = await tx
            .update(bookingReservationIntakes)
            .set({
              state: 'prepared',
              partyId: request.partyId,
              partyVersion: request.partyVersion,
              snapshotVersion: BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
              snapshotHash: bundle.serializations.root.hash,
              snapshot: JSON.parse(bundle.serializations.root.json) as unknown,
              preparedAt: now,
              lockVersion: intake.lockVersion + 1,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingReservationIntakes.id, intake.id),
                eq(bookingReservationIntakes.lockVersion, intake.lockVersion),
                eq(bookingReservationIntakes.state, 'draft')
              )
            );
          if (affectedRowCount(updatedIntake) !== 1)
            throw new Error(
              'Booking public payment-details intake compare-and-set invariant failed.'
            );
          const guest = bundle.guest;
          await tx.insert(bookingReservationGuestSnapshots).values({
            intakeId: intake.id,
            snapshotId: guest.snapshotId,
            partyId: guest.partyId,
            partyVersion: guest.partyVersion,
            preferredLocale: guest.preferredLocale,
            givenName: guest.givenName,
            familyName: guest.familyName,
            email: guest.email,
            phone: guest.phone,
            streetAddress: guest.address.streetAddress,
            postalCode: guest.address.postalCode,
            locality: guest.address.locality,
            region: guest.address.region,
            countryCode: guest.address.countryCode,
            snapshotVersion: guest.snapshotVersion,
            snapshotHash: bundle.serializations.guest.hash,
            snapshot: JSON.parse(bundle.serializations.guest.json) as unknown,
            createdAt: now
          });
          await tx.insert(bookingReservationLegalReceiptSnapshots).values(
            bundle.legalReceipts.map((legal, index) => ({
              intakeId: intake.id,
              requirementCode: legal.requirementCode,
              receiptId: legal.receipt.receiptId,
              subjectId: legal.receipt.subjectId,
              partyId: legal.receipt.partyId,
              documentCode: legal.receipt.documentCode,
              versionLabel: legal.receipt.versionLabel,
              locale: legal.receipt.locale,
              contentHash: legal.receipt.contentHash,
              kind: legal.receipt.kind,
              channel: legal.receipt.channel,
              requestId: legal.receipt.requestId,
              occurredAt: new Date(legal.receipt.occurredAt),
              recordedAt: new Date(legal.receipt.recordedAt),
              correlationId: legal.receipt.correlationId,
              snapshotVersion: legal.snapshotVersion,
              snapshotHash: bundle.serializations.legalReceipts[index].hash,
              snapshot: JSON.parse(
                bundle.serializations.legalReceipts[index].json
              ) as unknown,
              createdAt: now
            }))
          );
          if (request.specialWishes !== undefined) {
            const wishes = serializeBookingSpecialWishes(request.specialWishes);
            await tx.insert(bookingReservationSpecialWishes).values({
              intakeId: intake.id,
              content: request.specialWishes,
              contentHash: wishes.hash,
              createdAt: now,
              updatedAt: now
            });
          }
          const advanced = await tx
            .update(bookingPublicReservationResumeFlows)
            .set({
              detailsPublicProtocolCorrelationId: request.detailsCorrelationId,
              lockVersion: carrier.lockVersion + 1,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingPublicReservationResumeFlows.id, flow.id),
                eq(
                  bookingPublicReservationResumeFlows.lockVersion,
                  carrier.lockVersion
                ),
                eq(bookingPublicReservationResumeFlows.state, 'active'),
                eq(bookingPublicReservationResumeFlows.stage, 'offer-review'),
                sql`${bookingPublicReservationResumeFlows.detailsPublicProtocolCorrelationId} IS NULL`
              )
            );
          if (affectedRowCount(advanced) !== 1)
            throw new Error(
              'Booking public payment-details flow compare-and-set invariant failed.'
            );
          await writePaymentReceipt(
            tx,
            command,
            'booking_public_reservation_resume_flow',
            flow.id,
            'updated',
            now
          );
          await paymentAudit(
            tx,
            command,
            'booking.public-reservation.payment-details.prepare',
            'booking_public_reservation_resume_flow',
            flow.id,
            'updated',
            carrier.lockVersion + 1,
            now,
            {
              intakeSnapshotHash: bundle.serializations.root.hash,
              legalReceiptCount: bundle.legalReceipts.length
            }
          );
          return { kind: 'created' };
        })
      );
    },
    async verifyPublicPaymentResumeHandoff(
      input: BookingPublicPaymentHandoffVerificationInput
    ) {
      const proofId = input?.proofId;
      const correlationId = input?.correlationId;
      if (
        !input ||
        input.proofKind !==
          BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND ||
        input.protocolId !== BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID ||
        typeof proofId !== 'string' ||
        !UUID_V4.test(proofId) ||
        typeof correlationId !== 'string' ||
        !PUBLIC_CORRELATION_ID.test(correlationId)
      )
        return false;
      return database.transaction(async (tx) => {
        const flow = (
          await tx
            .select()
            .from(bookingPublicReservationResumeFlows)
            .where(eq(bookingPublicReservationResumeFlows.id, proofId))
            .limit(1)
        )[0];
        if (
          !flow ||
          flow.stage !== 'payment-pending' ||
          !flow.paymentHoldId ||
          flow.paymentPublicProtocolCorrelationId !== correlationId ||
          flow.detailsPublicProtocolCorrelationId === null ||
          !['active', 'completed', 'expired'].includes(flow.state)
        )
          return false;
        const [intake] = await tx
          .select()
          .from(bookingReservationIntakes)
          .where(eq(bookingReservationIntakes.id, flow.intakeId))
          .limit(1);
        const [hold] = await tx
          .select()
          .from(bookingPaymentHolds)
          .where(eq(bookingPaymentHolds.id, flow.paymentHoldId))
          .limit(1);
        const [schedule] = await tx
          .select()
          .from(bookingPaymentSchedules)
          .where(eq(bookingPaymentSchedules.paymentHoldId, flow.paymentHoldId))
          .limit(1);
        if (
          !intake ||
          !hold ||
          !schedule ||
          flow.paymentHoldId !== hold.id ||
          intake.resourceId !== flow.resourceId ||
          intake.quoteId !== flow.quoteId ||
          intake.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          intake.holdId !== flow.holdId ||
          intake.paymentHoldId !== hold.id ||
          hold.resourceId !== flow.resourceId ||
          hold.offerHoldId !== flow.holdId ||
          hold.quoteId !== flow.quoteId ||
          hold.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          hold.expiresAt.getTime() !== flow.expiresAt.getTime() ||
          schedule.intakeId !== intake.id ||
          schedule.paymentHoldId !== hold.id ||
          schedule.resourceId !== flow.resourceId ||
          schedule.quoteId !== flow.quoteId ||
          schedule.quoteSnapshotHash !== flow.quoteSnapshotHash
        )
          return false;
        const items = await tx
          .select()
          .from(bookingPaymentScheduleItems)
          .where(eq(bookingPaymentScheduleItems.scheduleId, schedule.id))
          .orderBy(asc(bookingPaymentScheduleItems.position));
        if (!paymentScheduleEvidenceMatches(schedule, items)) return false;
        if (flow.state === 'active')
          return (
            intake.state === 'prepared' &&
            intake.privacyState === 'active' &&
            hold.state === 'active' &&
            (schedule.state === 'pending-binding' ||
              schedule.state === 'collectable') &&
            schedule.closedAt === null
          );
        if (flow.state === 'completed')
          return (
            intake.state === 'confirmed' &&
            intake.privacyState === 'active' &&
            hold.state === 'confirmed' &&
            schedule.state === 'confirmed' &&
            schedule.closedAt !== null
          );
        return (
          hold.state === 'expired' &&
          schedule.state === 'expired' &&
          schedule.closedAt !== null
        );
      });
    },
    async verifyPublicPaymentDetailsHandoff(
      input: BookingPublicPaymentDetailsHandoffVerificationInput
    ) {
      const proofId = input?.proofId;
      const correlationId = input?.correlationId;
      if (
        !input ||
        input.proofKind !==
          BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND ||
        input.protocolId !==
          BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID ||
        typeof proofId !== 'string' ||
        !UUID_V4.test(proofId) ||
        typeof correlationId !== 'string' ||
        !PUBLIC_CORRELATION_ID.test(correlationId)
      )
        return false;
      return database.transaction(async (tx) => {
        const flow = (
          await tx
            .select()
            .from(bookingPublicReservationResumeFlows)
            .where(eq(bookingPublicReservationResumeFlows.id, proofId))
            .limit(1)
        )[0];
        if (
          !flow ||
          flow.detailsPublicProtocolCorrelationId !== correlationId ||
          !['offer-review', 'payment-pending'].includes(flow.stage) ||
          !['active', 'completed', 'expired', 'revoked'].includes(flow.state) ||
          (flow.stage === 'offer-review' &&
            (flow.paymentHoldId !== null ||
              flow.paymentPublicProtocolCorrelationId !== null)) ||
          (flow.stage === 'payment-pending' &&
            (flow.paymentHoldId === null ||
              flow.paymentPublicProtocolCorrelationId === null))
        )
          return false;
        const [intake] = await tx
          .select()
          .from(bookingReservationIntakes)
          .where(eq(bookingReservationIntakes.id, flow.intakeId))
          .limit(1);
        const [hold] = await tx
          .select()
          .from(bookingHolds)
          .where(eq(bookingHolds.id, flow.holdId))
          .limit(1);
        const [quote] = await tx
          .select()
          .from(bookingQuotes)
          .where(eq(bookingQuotes.id, flow.quoteId))
          .limit(1);
        if (
          !intake ||
          !hold ||
          !quote ||
          intake.resourceId !== flow.resourceId ||
          intake.holdId !== flow.holdId ||
          intake.quoteId !== flow.quoteId ||
          intake.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          hold.resourceId !== flow.resourceId ||
          hold.quoteId !== flow.quoteId ||
          hold.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          quote.resourceId !== flow.resourceId ||
          quote.snapshotHash !== flow.quoteSnapshotHash ||
          (flow.stage === 'offer-review' && intake.paymentHoldId !== null) ||
          (flow.stage === 'payment-pending' &&
            intake.paymentHoldId !== flow.paymentHoldId) ||
          (intake.state !== 'prepared' && intake.state !== 'confirmed') ||
          intake.privacyState !== 'active' ||
          intake.partyId === null ||
          intake.partyVersion === null ||
          intake.snapshotVersion !==
            BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
          intake.snapshotHash === null ||
          intake.snapshot === null ||
          intake.preparedAt === null
        )
          return false;
        const guestRows = await tx
          .select()
          .from(bookingReservationGuestSnapshots)
          .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
          .limit(2);
        const legalRows = await tx
          .select()
          .from(bookingReservationLegalReceiptSnapshots)
          .where(
            eq(bookingReservationLegalReceiptSnapshots.intakeId, intake.id)
          )
          .limit(9);
        // Rehydration proves only exact snapshot linkage; no PII leaves this
        // verifier or its proof.
        return validPreparedEvidence(intake, guestRows[0], legalRows) !== null;
      });
    },
    async resolvePublicPaymentResume(
      carrier: unknown
    ): Promise<BookingPublicPaymentResolution | null> {
      if (!isBookingPublicReservationResumeCarrier(carrier)) return null;
      return database.transaction(async (tx) => {
        const now = await dbNow(tx);
        const flow = (
          await tx
            .select()
            .from(bookingPublicReservationResumeFlows)
            .where(eq(bookingPublicReservationResumeFlows.id, carrier.flowId))
            .limit(1)
        )[0];
        if (
          !flow ||
          flow.stage !== 'payment-pending' ||
          !flow.paymentHoldId ||
          flow.resourceId !== carrier.resourceId ||
          flow.quoteId !== carrier.quoteId ||
          flow.quoteSnapshotHash !== carrier.quoteSnapshotHash ||
          flow.holdId !== carrier.holdId ||
          flow.intakeId !== carrier.intakeId ||
          flow.locale !== carrier.locale ||
          flow.publicProtocolCorrelationId !== carrier.correlationId ||
          flow.detailsPublicProtocolCorrelationId === null
        )
          return null;
        const terminalVersion = flow.lockVersion === carrier.lockVersion + 1;
        if (
          (flow.state === 'active' &&
            flow.lockVersion !== carrier.lockVersion) ||
          (flow.state !== 'active' && !terminalVersion)
        )
          return null;
        const [intake] = await tx
          .select()
          .from(bookingReservationIntakes)
          .where(eq(bookingReservationIntakes.id, flow.intakeId))
          .limit(1);
        const [hold] = await tx
          .select()
          .from(bookingPaymentHolds)
          .where(eq(bookingPaymentHolds.id, flow.paymentHoldId))
          .limit(1);
        const [schedule] = await tx
          .select()
          .from(bookingPaymentSchedules)
          .where(eq(bookingPaymentSchedules.paymentHoldId, flow.paymentHoldId))
          .limit(1);
        if (
          !intake ||
          !hold ||
          !schedule ||
          flow.paymentHoldId !== hold.id ||
          intake.privacyState !== 'active' ||
          intake.resourceId !== flow.resourceId ||
          intake.quoteId !== flow.quoteId ||
          intake.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          intake.holdId !== flow.holdId ||
          intake.paymentHoldId !== hold.id ||
          hold.offerHoldId !== flow.holdId ||
          hold.quoteId !== flow.quoteId ||
          hold.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          hold.expiresAt.getTime() !== flow.expiresAt.getTime() ||
          schedule.intakeId !== intake.id ||
          schedule.paymentHoldId !== hold.id ||
          schedule.resourceId !== flow.resourceId ||
          schedule.quoteId !== flow.quoteId ||
          schedule.quoteSnapshotHash !== flow.quoteSnapshotHash ||
          hold.resourceId !== flow.resourceId
        )
          return null;
        const items = await tx
          .select()
          .from(bookingPaymentScheduleItems)
          .where(eq(bookingPaymentScheduleItems.scheduleId, schedule.id))
          .orderBy(asc(bookingPaymentScheduleItems.position));
        const snapshot = rehydratePaymentScheduleEvidence(schedule, items);
        if (!snapshot) return null;
        const collection =
          snapshot.snapshotVersion === 'booking-payment-schedule-v2'
            ? snapshot.collection
            : null;
        const reconciliation = await tx
          .select()
          .from(bookingPaymentReconciliationCases)
          .where(
            and(
              eq(bookingPaymentReconciliationCases.scheduleId, schedule.id),
              eq(bookingPaymentReconciliationCases.paymentHoldId, hold.id),
              eq(bookingPaymentReconciliationCases.state, 'open')
            )
          )
          .limit(1);
        if (reconciliation.length > 0) {
          return Object.freeze({
            status: Object.freeze({ state: 'needs-assistance' }),
            collection,
            collectable: null
          });
        }
        if (flow.state === 'completed') {
          const receipts = await tx
            .select()
            .from(bookingPaymentSettlementReceipts)
            .where(eq(bookingPaymentSettlementReceipts.paymentHoldId, hold.id))
            .limit(16);
          const confirmed = items.some(
            (item) =>
              item.requiredToConfirm &&
              ['settled', 'partial'].includes(item.state) &&
              confirmingAmountSettled(item) &&
              receipts.some(
                (receipt) =>
                  receipt.scheduleItemId === item.id &&
                  receipt.outcome === 'confirmed'
              )
          );
          return intake.state === 'confirmed' &&
            hold.state === 'confirmed' &&
            schedule.state === 'confirmed' &&
            schedule.closedAt !== null &&
            confirmed
            ? Object.freeze({
                status: Object.freeze({ state: 'confirmed' }),
                collection,
                collectable: null
              })
            : null;
        }
        if (flow.state === 'expired') {
          return hold.state === 'expired' &&
            schedule.state === 'expired' &&
            schedule.closedAt !== null
            ? Object.freeze({
                status: Object.freeze({ state: 'expired' }),
                collection,
                collectable: null
              })
            : null;
        }
        if (
          flow.state !== 'active' ||
          intake.state !== 'prepared' ||
          hold.state !== 'active' ||
          flow.expiresAt <= now ||
          hold.expiresAt <= now ||
          schedule.closedAt !== null ||
          (schedule.state !== 'pending-binding' &&
            schedule.state !== 'collectable')
        )
          return null;
        const required = items.filter((item) => item.requiredToConfirm);
        if (required.length === 0) return null;
        const processing = required.some(
          (item) =>
            item.state === 'pending-binding' || item.state === 'provisioning'
        );
        if (processing) {
          const status: BookingPublicReservationPaymentStatus = Object.freeze({
            state: 'processing',
            expiresAt: hold.expiresAt.toISOString()
          });
          return Object.freeze({ status, collection, collectable: null });
        }
        // This public continuation is an explicit guest-initiated early
        // payment. `due` is the pay-by business date, not an embargo on
        // accepting the required deposit before that date. Optional/future
        // balance items remain outside this required-to-confirm projection.
        const item = required.find(
          (candidate) =>
            candidate.obligationId !== null &&
            candidate.state === 'bound' &&
            candidate.settledAmountMinor === 0
        );
        if (
          !item &&
          required.some(
            (candidate) =>
              candidate.state !== 'bound' || candidate.settledAmountMinor !== 0
          )
        ) {
          return Object.freeze({
            status: Object.freeze({ state: 'needs-assistance' }),
            collection,
            collectable: null
          });
        }
        const status: BookingPublicReservationPaymentStatus = Object.freeze({
          state: 'awaiting-payment',
          expiresAt: hold.expiresAt.toISOString()
        });
        return Object.freeze({
          status,
          collection,
          collectable: item?.obligationId
            ? Object.freeze({
                obligationId: item.obligationId,
                amountMinor: item.amountMinor,
                currency: schedule.currency,
                deadlineAt: hold.expiresAt.toISOString(),
                correlationId: `booking-payment:${schedule.id}`,
                idempotencyKey: `booking-collection:${item.obligationId}`
              })
            : null
        });
      });
    },
    async resolvePublicPaymentResumeToken(
      token: unknown,
      locale: unknown
    ): Promise<BookingPublicPaymentTokenResolution | null> {
      let material;
      let resolvedLocale;
      try {
        material = normalizeBookingPublicReservationResumeTokenMaterial(token);
        resolvedLocale = normalizeBookingPublicReservationResumeLocale(locale);
      } catch {
        return null;
      }
      const flow = await database.transaction(
        async (tx) =>
          (
            await tx
              .select()
              .from(bookingPublicReservationResumeFlows)
              .where(
                and(
                  eq(
                    bookingPublicReservationResumeFlows.resumeKeyId,
                    material.keyId
                  ),
                  eq(
                    bookingPublicReservationResumeFlows.resumeTokenHash,
                    material.hash
                  )
                )
              )
              .limit(1)
          )[0]
      );
      if (
        !flow ||
        flow.resumeKeyId !== material.keyId ||
        flow.resumeTokenHash !== material.hash ||
        flow.locale !== resolvedLocale ||
        flow.stage !== 'payment-pending' ||
        !flow.paymentHoldId ||
        flow.detailsPublicProtocolCorrelationId === null ||
        !['active', 'completed', 'expired'].includes(flow.state)
      )
        return null;
      const lockVersion =
        flow.state === 'active' ? flow.lockVersion : flow.lockVersion - 1;
      if (!Number.isSafeInteger(lockVersion) || lockVersion < 1) return null;
      let carrier;
      try {
        carrier = issueBookingPublicReservationResumeCarrier({
          flowId: flow.id,
          resourceId: flow.resourceId,
          quoteId: flow.quoteId,
          quoteSnapshotHash: flow.quoteSnapshotHash,
          holdId: flow.holdId,
          intakeId: flow.intakeId,
          correlationId: flow.publicProtocolCorrelationId,
          locale: flow.locale,
          lockVersion
        });
      } catch {
        return null;
      }
      const resolution = await repository.resolvePublicPaymentResume(carrier);
      if (!resolution) return null;
      // Carrier capability is governed by persisted lifecycle state, not the
      // closed status: a terminal flow with an open reconciliation case still
      // projects needs-assistance but must never regain an active bearer.
      return Object.freeze({
        ...resolution,
        carrier: flow.state === 'active' ? carrier : null
      });
    },
    async provisionAndBindObligation(
      itemId: string
    ): Promise<BookingPaymentObligationProvisionOutcome> {
      if (!opaque(itemId, 36)) return { kind: 'conflict' };
      // The transaction deliberately ends before provider I/O.  It records
      // `provisioning` first, making every subsequent retry replay-only.
      const attempt = await database.transaction((tx) =>
        beginProvisioningAttempt(tx, itemId)
      );
      if ('kind' in attempt) return attempt;
      const provider = options.obligationProvisioning;
      const invoke =
        attempt.mode === 'provision'
          ? provider?.provisionObligation
          : provider?.recoverObligation;
      if (typeof invoke !== 'function') return { kind: 'unavailable' };
      let rawResult: unknown;
      try {
        rawResult = await invoke.call(provider, attempt.aggregate.request);
      } catch {
        return { kind: 'unavailable' };
      }
      let result;
      try {
        result = normalizePaymentObligationProvisioningResult(rawResult);
      } catch {
        return { kind: 'conflict' };
      }
      if (!result.ok) {
        if (
          result.error.code === 'not-provisioned' &&
          attempt.mode === 'recover'
        ) {
          const activeRetry = await database.transaction(async (tx) => {
            const locked = await lockProvisioningAggregate(tx, itemId);
            if (isProvisioningLockOutcome(locked)) return locked;
            if (
              locked.item.state !== 'provisioning' ||
              locked.item.obligationId !== null ||
              !(locked.item.provisioningStartedAt instanceof Date)
            )
              return { kind: 'conflict' } as const;
            return activeProvisioningWindow(locked)
              ? { request: locked.request }
              : null;
          });
          if (activeRetry && 'kind' in activeRetry) return activeRetry;
          if (activeRetry) {
            let provisioned: unknown;
            try {
              provisioned = await provider?.provisionObligation(
                activeRetry.request
              );
            } catch {
              return { kind: 'unavailable' };
            }
            let normalized;
            try {
              normalized =
                normalizePaymentObligationProvisioningResult(provisioned);
            } catch {
              return { kind: 'conflict' };
            }
            if (!normalized.ok) {
              if (normalized.error.code === 'expired')
                return database.transaction((tx) =>
                  finalizeUnprovisionedObligation(tx, itemId)
                );
              return {
                kind:
                  normalized.error.code === 'unavailable'
                    ? 'unavailable'
                    : 'conflict'
              };
            }
            if (!proofEchoesRequest(normalized.proof, activeRetry.request))
              return { kind: 'conflict' };
            return database.transaction((tx) =>
              finalizeProvisionedObligation(
                tx,
                itemId,
                normalized.proof,
                options.paymentCommunication
              )
            );
          }
          return database.transaction((tx) =>
            finalizeUnprovisionedObligation(tx, itemId)
          );
        }
        // A normal call can race its local deadline at the provider.  The port
        // guarantees this means no new obligation was created.
        if (result.error.code === 'expired' && attempt.mode === 'provision') {
          return database.transaction((tx) =>
            finalizeUnprovisionedObligation(tx, itemId)
          );
        }
        return {
          kind: result.error.code === 'unavailable' ? 'unavailable' : 'conflict'
        };
      }
      if (!proofEchoesRequest(result.proof, attempt.aggregate.request))
        return { kind: 'conflict' };
      return database.transaction((tx) =>
        finalizeProvisionedObligation(
          tx,
          itemId,
          result.proof,
          options.paymentCommunication
        )
      );
    },
    async consumeVerifiedPaymentSettlement(
      evidence: PaymentSettlementEvidence
    ): Promise<BookingPaymentSettlementRepositoryOutcome> {
      let hash: string;
      let command: PaymentCommand;
      try {
        hash = bookingPaymentSettlementEvidenceHash(evidence);
        command = paymentCommand(
          'booking.payment.settlement.consume',
          evidence.idempotencyKey,
          {
            amountMinor: evidence.amountMinor,
            correlationId: evidence.correlationId,
            currency: evidence.currency,
            idempotencyKey: evidence.idempotencyKey,
            obligationId: evidence.obligationId,
            settledAt: evidence.settledAt,
            settlementId: evidence.settlementId
          }
        );
      } catch {
        return { kind: 'conflict' };
      }
      const consume = async (
        tx: Tx
      ): Promise<BookingPaymentSettlementRepositoryOutcome> => {
        // These are deliberately unlocked identity probes. They let a retry
        // with a changed obligation or idempotency key discover an existing
        // settlement receipt before an unrelated aggregate lookup can turn a
        // unique-identity drift into a misleading not-found result. The
        // authoritative receipt rows are locked again below, after the
        // resource -> intake -> hold -> schedule -> item locks.
        const receiptProbeByIdempotency = (
          await tx
            .select()
            .from(bookingPaymentSettlementReceipts)
            .where(
              eq(
                bookingPaymentSettlementReceipts.idempotencyKey,
                evidence.idempotencyKey
              )
            )
            .limit(1)
        )[0];
        const receiptProbeBySettlementId = (
          await tx
            .select()
            .from(bookingPaymentSettlementReceipts)
            .where(
              eq(
                bookingPaymentSettlementReceipts.settlementId,
                evidence.settlementId
              )
            )
            .limit(1)
        )[0];
        if (
          receiptProbeByIdempotency &&
          receiptProbeBySettlementId &&
          receiptProbeByIdempotency.id !== receiptProbeBySettlementId.id
        )
          return { kind: 'conflict' };
        const receiptProbe =
          receiptProbeByIdempotency ?? receiptProbeBySettlementId;
        if (
          receiptProbe &&
          !sameStoredSettlementEvidence(receiptProbe, evidence, hash)
        )
          return { kind: 'conflict' };
        const itemProbe = (
          await tx
            .select({
              id: bookingPaymentScheduleItems.id,
              scheduleId: bookingPaymentScheduleItems.scheduleId
            })
            .from(bookingPaymentScheduleItems)
            .where(
              receiptProbe
                ? eq(
                    bookingPaymentScheduleItems.id,
                    receiptProbe.scheduleItemId
                  )
                : eq(
                    bookingPaymentScheduleItems.obligationId,
                    evidence.obligationId
                  )
            )
            .limit(1)
        )[0];
        if (!itemProbe) return { kind: 'not-found' };
        const scheduleProbe = (
          await tx
            .select({
              resourceId: bookingPaymentSchedules.resourceId,
              intakeId: bookingPaymentSchedules.intakeId,
              paymentHoldId: bookingPaymentSchedules.paymentHoldId
            })
            .from(bookingPaymentSchedules)
            .where(eq(bookingPaymentSchedules.id, itemProbe.scheduleId))
            .limit(1)
        )[0];
        if (!scheduleProbe) return { kind: 'not-found' };
        const resource = (
          await tx
            .select()
            .from(bookingResources)
            .where(eq(bookingResources.id, scheduleProbe.resourceId))
            .limit(1)
            .for('update')
        )[0];
        if (!resource) return { kind: 'not-found' };
        // Payment aggregates share the privacy repository's lock order:
        // resource -> intake -> payment hold -> schedule -> item -> receipt.
        const intake = (
          await tx
            .select()
            .from(bookingReservationIntakes)
            .where(eq(bookingReservationIntakes.id, scheduleProbe.intakeId))
            .limit(1)
            .for('update')
        )[0];
        const hold = (
          await tx
            .select()
            .from(bookingPaymentHolds)
            .where(eq(bookingPaymentHolds.id, scheduleProbe.paymentHoldId))
            .limit(1)
            .for('update')
        )[0];
        const schedule = (
          await tx
            .select()
            .from(bookingPaymentSchedules)
            .where(eq(bookingPaymentSchedules.id, itemProbe.scheduleId))
            .limit(1)
            .for('update')
        )[0];
        const allRows = await tx
          .select()
          .from(bookingPaymentScheduleItems)
          .where(
            eq(bookingPaymentScheduleItems.scheduleId, itemProbe.scheduleId)
          )
          .orderBy(
            asc(bookingPaymentScheduleItems.position),
            asc(bookingPaymentScheduleItems.id)
          )
          .for('update');
        const item = allRows.find((candidate) => candidate.id === itemProbe.id);
        if (
          !intake ||
          !hold ||
          !schedule ||
          !item ||
          schedule.resourceId !== resource.id ||
          item.obligationId !== evidence.obligationId ||
          item.state === 'pending-binding' ||
          schedule.currency !== evidence.currency ||
          !rehydratePaymentScheduleEvidence(schedule, allRows)
        )
          return { kind: 'conflict' };
        const now = await dbNow(tx);
        const commandReceiptId = paymentDerivedId(
          'settlement-receipt',
          evidence.idempotencyKey
        );
        const receiptByIdempotency = (
          await tx
            .select()
            .from(bookingPaymentSettlementReceipts)
            .where(
              eq(
                bookingPaymentSettlementReceipts.idempotencyKey,
                evidence.idempotencyKey
              )
            )
            .limit(1)
            .for('update')
        )[0];
        const receiptBySettlementId = (
          await tx
            .select()
            .from(bookingPaymentSettlementReceipts)
            .where(
              eq(
                bookingPaymentSettlementReceipts.settlementId,
                evidence.settlementId
              )
            )
            .limit(1)
            .for('update')
        )[0];
        if (
          receiptByIdempotency &&
          receiptBySettlementId &&
          receiptByIdempotency.id !== receiptBySettlementId.id
        )
          return { kind: 'conflict' };
        const receipt = receiptByIdempotency ?? receiptBySettlementId;
        const prior = await paymentReceipt(tx, command);
        const priorMatch = paymentReceiptMatches(
          prior,
          command,
          'booking_payment_settlement_receipt',
          commandReceiptId
        );
        if (priorMatch === 'conflict') return { kind: 'conflict' };
        if (priorMatch === 'replayed') {
          if (
            !receipt ||
            receipt.id !== commandReceiptId ||
            !sameStoredSettlementEvidence(receipt, evidence, hash)
          )
            return { kind: 'conflict' };
          if (receipt.outcome === 'reconciled') {
            const existingCase = (
              await tx
                .select({ id: bookingPaymentReconciliationCases.id })
                .from(bookingPaymentReconciliationCases)
                .where(
                  eq(bookingPaymentReconciliationCases.receiptId, receipt.id)
                )
                .limit(1)
                .for('update')
            )[0];
            if (!existingCase) return { kind: 'conflict' };
          }
          return { kind: 'replayed' };
        }
        if (receipt) {
          if (!sameStoredSettlementEvidence(receipt, evidence, hash))
            return { kind: 'conflict' };
          if (receipt.outcome === 'reconciled') {
            const existingCase = (
              await tx
                .select({ id: bookingPaymentReconciliationCases.id })
                .from(bookingPaymentReconciliationCases)
                .where(
                  eq(bookingPaymentReconciliationCases.receiptId, receipt.id)
                )
                .limit(1)
                .for('update')
            )[0];
            if (!existingCase) return { kind: 'conflict' };
          }
          // Adoption of a legacy settlement receipt creates the command
          // receipt and its own bounded audit. A true command replay above
          // remains audit-free, so this does not duplicate the original
          // settlement audit.
          await writePaymentReceipt(
            tx,
            command,
            'booking_payment_settlement_receipt',
            receipt.id,
            'updated',
            now
          );
          await paymentAudit(
            tx,
            command,
            'booking.payment.settlement.replay-adopted',
            'booking_payment_settlement_receipt',
            receipt.id,
            'replayed',
            1,
            now,
            {
              amountMinor: evidence.amountMinor,
              currency: evidence.currency,
              evidenceHash: hash,
              paymentHoldId: hold.id,
              scheduleItemId: item.id
            }
          );
          return { kind: 'replayed' };
        }
        // Restricted or anonymized intake data is never processed further.
        // The financial evidence is retained, but no schedule item, intake,
        // identity, or reservation state is changed and the operator gets a
        // durable reconciliation case instead.
        if (intake.privacyState !== 'active') {
          await recordReconciledSettlement(
            tx,
            command,
            evidence,
            hash,
            now,
            item,
            hold,
            schedule,
            'confirmation-unavailable'
          );
          return { kind: 'recorded' };
        }
        const reconciliationCode = settlementReconciliationCode(
          hold,
          schedule,
          item,
          evidence,
          now
        );
        // Payments may already collect a raised price that Booking has yet to
        // take over. Ask again: the adjustment decides what is excess.
        if (
          reconciliationCode === 'excess-settlement' &&
          (await unfinishedBookingPriceIncrease(tx, item.id))
        )
          return { kind: 'unavailable' };
        if (reconciliationCode !== null) {
          await recordReconciledSettlement(
            tx,
            command,
            evidence,
            hash,
            now,
            item,
            hold,
            schedule,
            reconciliationCode
          );
          return { kind: 'recorded' };
        }
        let applied;
        try {
          applied = applyBookingPaymentSettlement(
            {
              id: item.id,
              obligationId: item.obligationId,
              amountMinor: item.amountMinor,
              settledAmountMinor: item.settledAmountMinor,
              currency: schedule.currency,
              requiredToConfirm: item.requiredToConfirm,
              state: item.state as never
            },
            evidence,
            allRows.map((row) => ({
              id: row.id,
              obligationId: row.obligationId,
              amountMinor: row.amountMinor,
              settledAmountMinor: row.settledAmountMinor,
              currency: schedule.currency,
              requiredToConfirm: row.requiredToConfirm,
              state: row.state as never
            }))
          );
        } catch {
          return { kind: 'conflict' };
        }
        const confirmedReservation =
          hold.state === 'confirmed' && schedule.state === 'confirmed';
        const receiptId = commandReceiptId;
        await tx.insert(bookingPaymentSettlementReceipts).values({
          id: receiptId,
          scheduleItemId: item.id,
          paymentHoldId: hold.id,
          settlementId: evidence.settlementId,
          obligationId: evidence.obligationId,
          idempotencyKey: evidence.idempotencyKey,
          evidenceHash: hash,
          amountMinor: evidence.amountMinor,
          currency: evidence.currency,
          settledAt: new Date(evidence.settledAt),
          outcome: 'recorded',
          createdAt: now
        });
        const updatedItem = await tx
          .update(bookingPaymentScheduleItems)
          .set({
            settledAmountMinor: applied.item.settledAmountMinor,
            state: applied.item.state,
            settledAt: applied.item.state === 'settled' ? now : null,
            lockVersion: item.lockVersion + 1
          })
          .where(
            and(
              eq(bookingPaymentScheduleItems.id, item.id),
              eq(bookingPaymentScheduleItems.lockVersion, item.lockVersion),
              eq(bookingPaymentScheduleItems.state, item.state)
            )
          );
        if (affectedRowCount(updatedItem) !== 1) {
          throw new Error(
            'Booking payment settlement item compare-and-set invariant failed.'
          );
        }
        await paymentAudit(
          tx,
          command,
          'booking.payment.settlement.apply',
          'booking_payment_schedule_item',
          item.id,
          'updated',
          item.lockVersion + 1,
          now,
          {
            amountMinor: evidence.amountMinor,
            currency: evidence.currency,
            obligationId: item.obligationId,
            scheduleId: schedule.id,
            settledAmountMinor: applied.item.settledAmountMinor,
            settlementReceiptId: receiptId,
            state: applied.item.state
          }
        );
        let reservationConfirmed = false;
        if (applied.requiredConditionMet && !confirmedReservation) {
          const intake = (
            await tx
              .select()
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, schedule.intakeId))
              .limit(1)
              .for('update')
          )[0];
          const guestRow =
            intake &&
            (
              await tx
                .select()
                .from(bookingReservationGuestSnapshots)
                .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
                .limit(2)
                .for('update')
            )[0];
          const legal =
            intake &&
            (await tx
              .select()
              .from(bookingReservationLegalReceiptSnapshots)
              .where(
                eq(bookingReservationLegalReceiptSnapshots.intakeId, intake.id)
              )
              .limit(9)
              .for('update'));
          const existingReservation =
            intake &&
            (
              await tx
                .select({ id: bookingReservations.id })
                .from(bookingReservations)
                .where(eq(bookingReservations.intakeId, intake.id))
                .limit(1)
                .for('update')
            )[0];
          const competingReservations = await tx
            .select({ id: bookingReservations.id })
            .from(bookingReservations)
            .where(
              and(
                eq(bookingReservations.resourceId, resource.id),
                inArray(bookingReservations.state, [
                  'confirmed',
                  'checked-in',
                  'completed'
                ]),
                gt(bookingReservations.departure, schedule.arrival),
                sql`${bookingReservations.arrival} < ${schedule.departure}`
              )
            )
            .limit(1)
            .for('update');
          const competingPaymentHolds = await tx
            .select({ id: bookingPaymentHolds.id })
            .from(bookingPaymentHolds)
            .where(
              and(
                eq(bookingPaymentHolds.resourceId, resource.id),
                eq(bookingPaymentHolds.state, 'active'),
                gt(bookingPaymentHolds.expiresAt, now),
                gt(bookingPaymentHolds.departure, schedule.arrival),
                sql`${bookingPaymentHolds.arrival} < ${schedule.departure}`,
                sql`${bookingPaymentHolds.id} <> ${hold.id}`
              )
            )
            .limit(1)
            .for('update');
          const preparedGuest =
            intake && guestRow && legal
              ? validPreparedEvidence(intake, guestRow, legal)
              : null;
          if (
            !intake ||
            intake.state !== 'prepared' ||
            intake.privacyState !== 'active' ||
            intake.paymentHoldId !== hold.id ||
            !legal ||
            !preparedGuest ||
            competingReservations[0] ||
            competingPaymentHolds[0]
          ) {
            await tx
              .update(bookingPaymentSettlementReceipts)
              .set({ outcome: 'reconciled' })
              .where(eq(bookingPaymentSettlementReceipts.id, receiptId));
            const caseId = paymentDerivedId(
              'reconciliation-case',
              evidence.idempotencyKey
            );
            await tx.insert(bookingPaymentReconciliationCases).values({
              id: caseId,
              receiptId,
              scheduleId: schedule.id,
              paymentHoldId: hold.id,
              caseCode:
                competingReservations[0] || competingPaymentHolds[0]
                  ? 'availability-conflict'
                  : 'confirmation-unavailable',
              state: 'open',
              createdAt: now,
              closedAt: null
            });
            await writePaymentReceipt(
              tx,
              command,
              'booking_payment_settlement_receipt',
              receiptId,
              'updated',
              now
            );
            await paymentAudit(
              tx,
              command,
              'booking.payment.settlement.reconcile',
              'booking_payment_reconciliation_case',
              caseId,
              'created',
              1,
              now,
              {
                caseCode:
                  competingReservations[0] || competingPaymentHolds[0]
                    ? 'availability-conflict'
                    : 'confirmation-unavailable',
                currency: evidence.currency,
                paymentHoldId: hold.id,
                scheduleId: schedule.id,
                settlementReceiptId: receiptId
              }
            );
            await paymentAudit(
              tx,
              command,
              'booking.payment.settlement.receipt',
              'booking_payment_settlement_receipt',
              receiptId,
              'updated',
              1,
              now,
              {
                amountMinor: evidence.amountMinor,
                currency: evidence.currency,
                evidenceHash: hash,
                paymentHoldId: hold.id,
                scheduleItemId: item.id
              }
            );
            return { kind: 'recorded' };
          }
          if (!existingReservation) {
            const reservationId = (options.nextId ?? randomUUID)();
            if (!opaque(reservationId, 36))
              throw new Error(
                'Booking payment reservation identity is invalid.'
              );
            await tx.insert(bookingReservations).values({
              id: reservationId,
              resourceId: resource.id,
              holdId: intake.holdId,
              paymentHoldId: hold.id,
              quoteId: schedule.quoteId,
              quoteSnapshotHash: schedule.quoteSnapshotHash,
              arrival: schedule.arrival,
              departure: schedule.departure,
              intakeId: intake.id,
              intakeSnapshotHash: intake.snapshotHash,
              state: 'confirmed',
              lockVersion: 1,
              confirmedAt: now,
              createdAt: now,
              updatedAt: now
            });
            const agreed = await adoptBookingPriceAdjustments(
              tx,
              intake.id,
              reservationId
            );
            if (communication) {
              const quoteRow = (
                await tx
                  .select()
                  .from(bookingQuotes)
                  .where(eq(bookingQuotes.id, schedule.quoteId))
                  .limit(1)
              )[0];
              if (
                !quoteRow ||
                quoteRow.resourceId !== resource.id ||
                quoteRow.snapshotHash !== schedule.quoteSnapshotHash ||
                quoteRow.snapshotVersion !== schedule.quoteSnapshotVersion ||
                quoteRow.arrival !== schedule.arrival ||
                quoteRow.departure !== schedule.departure ||
                quoteRow.resourceCurrency !== schedule.currency
              ) {
                throw new Error(
                  'Booking payment quote snapshot linkage is invalid.'
                );
              }
              const quoteSnapshot = paymentQuoteSnapshot(quoteRow);
              const communicationPlans = planBookingCommunicationDispatches({
                reservationId,
                partyId: preparedGuest.partyId,
                guest: preparedGuest,
                arrival: intake.arrival,
                departure: intake.departure,
                resourceName: quoteSnapshot.resource.label,
                guestCount: agreed
                  ? agreed.adults + agreed.children
                  : quoteSnapshot.evaluation.request.guests,
                now,
                dispatchIds: [randomUUID(), randomUUID()],
                configuration: communication,
                presentation: options.communicationPresentation,
                ...(options.communicationPresentation === undefined
                  ? {}
                  : {
                      commercialTerms:
                        projectBookingQuoteCommercialTermsForDisplay(
                          quoteSnapshot,
                          agreed?.totalMinor
                        )
                    })
              });
              await persistBookingCommunicationDispatches(
                tx,
                communicationPlans,
                now
              );
            }
            await tx
              .update(bookingPaymentHolds)
              .set({
                state: 'confirmed',
                confirmedAt: now,
                updatedAt: now,
                lockVersion: hold.lockVersion + 1
              })
              .where(
                and(
                  eq(bookingPaymentHolds.id, hold.id),
                  eq(bookingPaymentHolds.lockVersion, hold.lockVersion)
                )
              );
            await tx
              .update(bookingPaymentSchedules)
              .set({
                state: 'confirmed',
                closedAt: now,
                lockVersion: schedule.lockVersion + 1
              })
              .where(
                and(
                  eq(bookingPaymentSchedules.id, schedule.id),
                  eq(bookingPaymentSchedules.lockVersion, schedule.lockVersion)
                )
              );
            await tx
              .update(bookingReservationIntakes)
              .set({
                state: 'confirmed',
                confirmedAt: now,
                updatedAt: now,
                lockVersion: intake.lockVersion + 1
              })
              .where(
                and(
                  eq(bookingReservationIntakes.id, intake.id),
                  eq(bookingReservationIntakes.lockVersion, intake.lockVersion)
                )
              );
            // Only a successful Booking confirmation completes the public
            // continuation. Reconciled late settlement never reaches here.
            await tx
              .update(bookingPublicReservationResumeFlows)
              .set({
                state: 'completed',
                completedAt: now,
                lockVersion: sql`${bookingPublicReservationResumeFlows.lockVersion} + 1`,
                updatedAt: now
              })
              .where(
                and(
                  eq(bookingPublicReservationResumeFlows.intakeId, intake.id),
                  eq(
                    bookingPublicReservationResumeFlows.paymentHoldId,
                    hold.id
                  ),
                  eq(bookingPublicReservationResumeFlows.state, 'active'),
                  eq(
                    bookingPublicReservationResumeFlows.stage,
                    'payment-pending'
                  )
                )
              );
            await tx
              .update(bookingPaymentSettlementReceipts)
              .set({ outcome: 'confirmed' })
              .where(eq(bookingPaymentSettlementReceipts.id, receiptId));
            await paymentAudit(
              tx,
              command,
              'booking.payment.reservation.confirm',
              'booking_reservation',
              reservationId,
              'created',
              1,
              now,
              {
                holdId: intake.holdId,
                intakeId: intake.id,
                paymentHoldId: hold.id,
                quoteId: schedule.quoteId,
                settlementReceiptId: receiptId
              }
            );
            await paymentAudit(
              tx,
              command,
              'booking.payment-hold.confirm',
              'booking_payment_hold',
              hold.id,
              'updated',
              hold.lockVersion + 1,
              now,
              {
                reservationId,
                scheduleId: schedule.id
              }
            );
            await paymentAudit(
              tx,
              command,
              'booking.payment-schedule.confirm',
              'booking_payment_schedule',
              schedule.id,
              'updated',
              schedule.lockVersion + 1,
              now,
              {
                paymentHoldId: hold.id,
                reservationId
              }
            );
            await paymentAudit(
              tx,
              command,
              'booking.payment.intake.confirm',
              'booking_reservation_intake',
              intake.id,
              'updated',
              intake.lockVersion + 1,
              now,
              {
                paymentHoldId: hold.id,
                reservationId
              }
            );
            reservationConfirmed = true;
          }
        }
        await writePaymentReceipt(
          tx,
          command,
          'booking_payment_settlement_receipt',
          receiptId,
          'updated',
          now
        );
        await paymentAudit(
          tx,
          command,
          'booking.payment.settlement.receipt',
          'booking_payment_settlement_receipt',
          receiptId,
          reservationConfirmed ? 'confirmed' : 'updated',
          1,
          now,
          {
            amountMinor: evidence.amountMinor,
            currency: evidence.currency,
            evidenceHash: hash,
            paymentHoldId: hold.id,
            scheduleItemId: item.id
          }
        );
        return { kind: 'recorded' };
      };
      // It can wait behind a change to the same booking and then finds rows
      // newer than its first reads, which MariaDB refuses.
      return retryBookingTransaction(() => database.transaction(consume));
    },
    async materializeExpiredPaymentHolds(limit: number) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
        throw new TypeError(
          'Booking payment hold materialization limit is invalid.'
        );
      const candidates = await database
        .select({
          id: bookingPaymentHolds.id,
          resourceId: bookingPaymentHolds.resourceId
        })
        .from(bookingPaymentHolds)
        .where(eq(bookingPaymentHolds.state, 'active'))
        .orderBy(
          asc(bookingPaymentHolds.expiresAt),
          asc(bookingPaymentHolds.id)
        )
        .limit(limit);
      let materialized = 0;
      for (const candidate of candidates) {
        const changed = await database.transaction(async (tx) => {
          // The probe above is deliberately unlocked. Every candidate now
          // follows the shared resource -> intake -> payment hold -> schedule
          // -> item -> receipt order before it materializes expiry.
          const resource = (
            await tx
              .select({ id: bookingResources.id })
              .from(bookingResources)
              .where(eq(bookingResources.id, candidate.resourceId))
              .limit(1)
              .for('update')
          )[0];
          if (!resource) return false;
          const scheduleProbe = (
            await tx
              .select({
                id: bookingPaymentSchedules.id,
                intakeId: bookingPaymentSchedules.intakeId
              })
              .from(bookingPaymentSchedules)
              .where(eq(bookingPaymentSchedules.paymentHoldId, candidate.id))
              .limit(1)
          )[0];
          if (!scheduleProbe)
            throw new Error(
              'Booking payment hold/schedule expiry linkage drift detected.'
            );
          const intake = (
            await tx
              .select({
                id: bookingReservationIntakes.id,
                resourceId: bookingReservationIntakes.resourceId,
                paymentHoldId: bookingReservationIntakes.paymentHoldId
              })
              .from(bookingReservationIntakes)
              .where(eq(bookingReservationIntakes.id, scheduleProbe.intakeId))
              .limit(1)
              .for('update')
          )[0];
          const row = (
            await tx
              .select()
              .from(bookingPaymentHolds)
              .where(eq(bookingPaymentHolds.id, candidate.id))
              .limit(1)
              .for('update')
          )[0];
          if (
            !intake ||
            !row ||
            intake.resourceId !== resource.id ||
            intake.paymentHoldId !== row.id ||
            row.resourceId !== resource.id ||
            row.state !== 'active'
          )
            return false;
          const schedule = (
            await tx
              .select()
              .from(bookingPaymentSchedules)
              .where(eq(bookingPaymentSchedules.id, scheduleProbe.id))
              .limit(1)
              .for('update')
          )[0];
          if (
            !schedule ||
            schedule.resourceId !== resource.id ||
            schedule.paymentHoldId !== row.id ||
            (schedule.state !== 'pending-binding' &&
              schedule.state !== 'collectable') ||
            schedule.closedAt !== null
          ) {
            throw new Error(
              'Booking payment hold/schedule expiry linkage drift detected.'
            );
          }
          const now = await dbNow(tx);
          if (row.expiresAt > now) return false;
          const command = paymentCommand(
            'booking.payment-hold.expire',
            `booking-payment-hold:${row.id}`,
            {
              expiresAt: row.expiresAt.toISOString(),
              holdId: row.id,
              lockVersion: row.lockVersion,
              scheduleId: schedule.id,
              scheduleLockVersion: schedule.lockVersion,
              scheduleState: schedule.state,
              scheduleClosedAt: null
            }
          );
          const prior = await paymentReceipt(tx, command);
          const priorMatch = paymentReceiptMatches(
            prior,
            command,
            'booking_payment_hold',
            row.id
          );
          if (priorMatch === 'conflict')
            throw new Error(
              'Booking payment hold expiry receipt drift detected.'
            );
          if (priorMatch === 'replayed') return false;
          const pendingItems = await tx
            .select()
            .from(bookingPaymentScheduleItems)
            .where(eq(bookingPaymentScheduleItems.scheduleId, schedule.id))
            .orderBy(
              asc(bookingPaymentScheduleItems.position),
              asc(bookingPaymentScheduleItems.id)
            )
            .for('update');
          for (const item of pendingItems) {
            if (item.state !== 'pending-binding') continue;
            const itemUpdated = await tx
              .update(bookingPaymentScheduleItems)
              .set({
                state: 'expired-unprovisioned',
                lockVersion: item.lockVersion + 1
              })
              .where(
                and(
                  eq(bookingPaymentScheduleItems.id, item.id),
                  eq(bookingPaymentScheduleItems.lockVersion, item.lockVersion),
                  eq(bookingPaymentScheduleItems.state, 'pending-binding'),
                  sql`${bookingPaymentScheduleItems.provisioningStartedAt} IS NULL`
                )
              );
            if (affectedRowCount(itemUpdated) !== 1)
              throw new Error(
                'Booking payment schedule item expiry row drift detected.'
              );
          }
          const updated = await tx
            .update(bookingPaymentHolds)
            .set({
              state: 'expired',
              releasedAt: now,
              updatedAt: now,
              lockVersion: row.lockVersion + 1
            })
            .where(
              and(
                eq(bookingPaymentHolds.id, row.id),
                eq(bookingPaymentHolds.lockVersion, row.lockVersion),
                eq(bookingPaymentHolds.state, 'active')
              )
            );
          if (affectedRowCount(updated) !== 1) {
            throw new Error(
              'Booking payment hold expiry compare-and-set invariant failed.'
            );
          }
          const scheduleUpdated = await tx
            .update(bookingPaymentSchedules)
            .set({
              state: 'expired',
              closedAt: now,
              lockVersion: schedule.lockVersion + 1
            })
            .where(
              and(
                eq(bookingPaymentSchedules.id, schedule.id),
                eq(bookingPaymentSchedules.paymentHoldId, row.id),
                eq(bookingPaymentSchedules.lockVersion, schedule.lockVersion),
                eq(bookingPaymentSchedules.state, schedule.state),
                sql`${bookingPaymentSchedules.closedAt} IS NULL`
              )
            );
          if (affectedRowCount(scheduleUpdated) !== 1)
            throw new Error(
              'Booking payment schedule expiry row drift detected.'
            );
          // Expiry is a terminal fence. A later settlement is reconciled by
          // the normal settlement path and cannot resurrect this bearer flow.
          await tx
            .update(bookingPublicReservationResumeFlows)
            .set({
              state: 'expired',
              lockVersion: sql`${bookingPublicReservationResumeFlows.lockVersion} + 1`,
              updatedAt: now
            })
            .where(
              and(
                eq(bookingPublicReservationResumeFlows.paymentHoldId, row.id),
                eq(bookingPublicReservationResumeFlows.state, 'active'),
                eq(bookingPublicReservationResumeFlows.stage, 'payment-pending')
              )
            );
          await writePaymentReceipt(
            tx,
            command,
            'booking_payment_hold',
            row.id,
            'released',
            now
          );
          await paymentAudit(
            tx,
            command,
            'booking.payment-hold.expire',
            'booking_payment_hold',
            row.id,
            'released',
            row.lockVersion + 1,
            now,
            {
              expiresAt: row.expiresAt.toISOString(),
              paymentHoldId: row.id,
              scheduleId: schedule.id,
              scheduleLockVersion: schedule.lockVersion + 1
            }
          );
          await paymentAudit(
            tx,
            command,
            'booking.payment-schedule.expire',
            'booking_payment_schedule',
            schedule.id,
            'released',
            schedule.lockVersion + 1,
            now,
            {
              expiresAt: row.expiresAt.toISOString(),
              paymentHoldId: row.id,
              scheduleState: schedule.state
            }
          );
          return true;
        });
        if (changed) materialized += 1;
      }
      return materialized;
    }
  };
  return repository;
}
