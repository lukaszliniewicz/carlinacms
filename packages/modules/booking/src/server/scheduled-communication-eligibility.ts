import { asc, eq } from 'drizzle-orm';
import {
  bookingCancellationRequests,
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingQuotes,
  bookingReservationIntakes,
  bookingReservations,
  bookingResources,
  bookingScheduledMailDispatches
} from './db-schema';
import { rehydratePaymentScheduleEvidence } from './repository-internals/payment-schedule-evidence';
import {
  BookingScheduledSourceInvalidError,
  guestSnapshot,
  quoteSnapshot,
  type ScheduledTx,
  type ScheduledRow,
  type Intake,
  type Resource
} from './scheduled-communication-source';

/** Retry the queued notice while its first required item becomes collectable. */
export class BookingScheduledCommunicationNotReadyError extends Error {
  constructor() {
    super('Booking scheduled payment is not yet collectable.');
    this.name = 'BookingScheduledCommunicationNotReadyError';
  }
}

/** Locks business authority before the delivery worker locks outbox or dispatch. */
export async function lockScheduledCommunicationEligibility(
  tx: ScheduledTx,
  job: { readonly id: string },
  now: Date
): Promise<boolean> {
  if (
    !job ||
    typeof job.id !== 'string' ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  )
    return false;
  const row = (
    await tx
      .select()
      .from(bookingScheduledMailDispatches)
      .where(eq(bookingScheduledMailDispatches.outboxJobId, job.id))
      .limit(1)
  )[0];
  if (
    !row ||
    row.privacyState !== 'active' ||
    row.availableAt > now ||
    row.eligibleUntil <= now ||
    row.retentionExpiresAt <= now
  )
    return false;
  const resource = (
    await tx
      .select()
      .from(bookingResources)
      .where(eq(bookingResources.id, row.resourceId))
      .limit(1)
      .for('update')
  )[0];
  const intake = (
    await tx
      .select()
      .from(bookingReservationIntakes)
      .where(eq(bookingReservationIntakes.id, row.intakeId))
      .limit(1)
      .for('update')
  )[0];
  if (
    !resource ||
    !intake ||
    resource.state !== 'active' ||
    intake.privacyState !== 'active' ||
    (row.basis === 'payment' && intake.state !== 'prepared') ||
    intake.resourceId !== resource.id ||
    row.partyId !== intake.partyId ||
    !intake.snapshot ||
    !intake.snapshotHash
  )
    return false;
  try {
    const guest = await guestSnapshot(tx, intake);
    if (row.recipientKind === 'guest' && row.recipient !== guest.email)
      return false;
  } catch (error) {
    if (error instanceof BookingScheduledSourceInvalidError) return false;
    throw error;
  }
  if (row.basis === 'payment')
    return lockPaymentEligibility(tx, row, intake, resource, now);
  if (row.basis === 'arrival')
    return lockArrivalEligibility(tx, row, intake, resource);
  return false;
}
async function lockPaymentEligibility(
  tx: ScheduledTx,
  row: ScheduledRow,
  intake: Intake,
  resource: Resource,
  now: Date
): Promise<boolean> {
  if (
    !row.paymentHoldId ||
    !row.paymentScheduleId ||
    !row.paymentScheduleItemId ||
    row.reservationId
  )
    return false;
  const hold = (
    await tx
      .select()
      .from(bookingPaymentHolds)
      .where(eq(bookingPaymentHolds.id, row.paymentHoldId))
      .limit(1)
      .for('update')
  )[0];
  const schedule = (
    await tx
      .select()
      .from(bookingPaymentSchedules)
      .where(eq(bookingPaymentSchedules.id, row.paymentScheduleId))
      .limit(1)
      .for('update')
  )[0];
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, row.paymentScheduleId))
    .orderBy(
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .for('update');
  const item = items.find(
    (candidate) => candidate.id === row.paymentScheduleItemId
  );
  if (
    !hold ||
    !schedule ||
    !item ||
    !item.requiredToConfirm ||
    item.obligationId === null ||
    schedule.snapshotHash !== row.sourceHash ||
    schedule.resourceId !== resource.id ||
    schedule.intakeId !== intake.id ||
    schedule.paymentHoldId !== hold.id ||
    hold.resourceId !== resource.id ||
    hold.quoteSnapshotHash !== schedule.quoteSnapshotHash ||
    intake.quoteSnapshotHash !== schedule.quoteSnapshotHash ||
    intake.paymentHoldId !== hold.id
  )
    return false;
  const snapshot = rehydratePaymentScheduleEvidence(schedule, items);
  if (
    !snapshot ||
    snapshot.snapshotVersion !== 'booking-payment-schedule-v2' ||
    snapshot.collection.method !== 'bank-transfer' ||
    items.find((candidate) => candidate.requiredToConfirm)?.id !== item.id
  )
    return false;
  const quote = (
    await tx
      .select()
      .from(bookingQuotes)
      .where(eq(bookingQuotes.id, schedule.quoteId))
      .limit(1)
  )[0];
  if (
    !quote ||
    quote.snapshotHash !== schedule.quoteSnapshotHash ||
    quote.resourceId !== resource.id ||
    quote.arrival !== schedule.arrival ||
    quote.departure !== schedule.departure
  )
    return false;
  try {
    quoteSnapshot(quote);
  } catch (error) {
    if (error instanceof BookingScheduledSourceInvalidError) return false;
    throw error;
  }
  const reservation = (
    await tx
      .select({ id: bookingReservations.id })
      .from(bookingReservations)
      .where(eq(bookingReservations.intakeId, intake.id))
      .limit(1)
  )[0];
  if (reservation) return false;
  const reconciliation = (
    await tx
      .select({ id: bookingPaymentReconciliationCases.id })
      .from(bookingPaymentReconciliationCases)
      .where(eq(bookingPaymentReconciliationCases.scheduleId, schedule.id))
      .limit(1)
  )[0];
  if (reconciliation) return false;
  if (row.topic === 'payment-reminder') {
    if (
      row.recipientKind === 'guest' &&
      schedule.state === 'pending-binding' &&
      schedule.closedAt === null &&
      hold.state === 'active' &&
      hold.expiresAt > now &&
      item.state === 'bound' &&
      item.settledAmountMinor === 0
    ) {
      throw new BookingScheduledCommunicationNotReadyError();
    }
    return (
      row.recipientKind === 'guest' &&
      schedule.state === 'collectable' &&
      schedule.closedAt === null &&
      hold.state === 'active' &&
      hold.expiresAt > now &&
      item.state === 'bound' &&
      item.settledAmountMinor === 0
    );
  }
  return (
    row.topic === 'payment-overdue-internal-notification' &&
    row.recipientKind === 'internal' &&
    (schedule.state === 'pending-binding' ||
      schedule.state === 'collectable' ||
      schedule.state === 'expired') &&
    (item.state === 'bound' ||
      item.state === 'bound-expired' ||
      item.state === 'partial') &&
    item.settledAmountMinor < item.amountMinor &&
    (hold.state === 'active' || hold.state === 'expired')
  );
}
async function lockArrivalEligibility(
  tx: ScheduledTx,
  row: ScheduledRow,
  intake: Intake,
  resource: Resource
): Promise<boolean> {
  if (
    !row.reservationId ||
    row.paymentHoldId ||
    row.paymentScheduleId ||
    row.paymentScheduleItemId ||
    row.topic !== 'arrival-instructions' ||
    row.recipientKind !== 'guest'
  )
    return false;
  const reservation = (
    await tx
      .select()
      .from(bookingReservations)
      .where(eq(bookingReservations.id, row.reservationId))
      .limit(1)
      .for('update')
  )[0];
  const cancellation = (
    await tx
      .select({ id: bookingCancellationRequests.id })
      .from(bookingCancellationRequests)
      .where(eq(bookingCancellationRequests.reservationId, row.reservationId))
      .limit(1)
      .for('update')
  )[0];
  const quote = reservation
    ? (
        await tx
          .select()
          .from(bookingQuotes)
          .where(eq(bookingQuotes.id, reservation.quoteId))
          .limit(1)
      )[0]
    : undefined;
  if (
    !quote ||
    quote.snapshotHash !== row.sourceHash ||
    quote.resourceId !== resource.id ||
    quote.arrival !== reservation?.arrival ||
    quote.departure !== reservation?.departure
  )
    return false;
  try {
    quoteSnapshot(quote);
  } catch (error) {
    if (error instanceof BookingScheduledSourceInvalidError) return false;
    throw error;
  }
  return (
    !!reservation &&
    !cancellation &&
    reservation.state === 'confirmed' &&
    intake.state === 'confirmed' &&
    reservation.resourceId === resource.id &&
    reservation.intakeId === intake.id &&
    reservation.quoteSnapshotHash === row.sourceHash &&
    reservation.arrival === intake.arrival &&
    reservation.departure === intake.departure
  );
}
