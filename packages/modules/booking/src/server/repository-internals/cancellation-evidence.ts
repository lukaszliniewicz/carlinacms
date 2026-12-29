import { and, asc, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { normalizePaymentCancellationInspectionRequest } from '@carlinacms/domain-contracts';
import type { BookingDatabase } from '../database';
import {
  bookingPaymentSchedules,
  bookingPaymentScheduleItems,
  bookingQuotes,
  bookingReservations,
  bookingResources
} from '../db-schema';
import { bookingDatabaseNow } from './database-time';
import {
  confirmingAmountSettled,
  rehydratePaymentScheduleEvidence
} from './payment-schedule-evidence';
import {
  agreedBookingPrice,
  lockedBookingPriceAdjustments,
  unfinishedBookingPriceAdjustment
} from './price-adjustment-evidence';
import { verifiedReservationQuote } from './quote-projections';
import { reservationSummary } from './reservation-projections';

/** Read each domain separately: never hold Booking locks while calling Payments. */
type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
type CancellationEvidenceInput = {
  readonly reservationId: string;
  readonly expectedVersion: number;
  readonly correlationId: string;
};
export function readBookingCancellationEvidence(
  database: BookingDatabase,
  input: CancellationEvidenceInput
) {
  return database.transaction((tx) =>
    readBookingCancellationEvidenceInTransaction(tx, input)
  );
}
export async function readBookingCancellationEvidenceInTransaction(
  tx: BookingTransaction,
  input: CancellationEvidenceInput,
  allowCancelled = false
) {
  const [hint] = await tx
    .select({ resourceId: bookingReservations.resourceId })
    .from(bookingReservations)
    .where(eq(bookingReservations.id, input.reservationId))
    .limit(1);
  if (!hint) return null;
  const [resource] = await tx
    .select({ id: bookingResources.id })
    .from(bookingResources)
    .where(eq(bookingResources.id, hint.resourceId))
    .limit(1)
    .for('update');
  const [reservation] = await tx
    .select()
    .from(bookingReservations)
    .where(eq(bookingReservations.id, input.reservationId))
    .limit(1)
    .for('update');
  if (
    !resource ||
    !reservation ||
    reservation.resourceId !== resource.id ||
    !(
      (reservation.state === 'confirmed' &&
        reservation.lockVersion === input.expectedVersion) ||
      (allowCancelled &&
        reservation.state === 'cancelled' &&
        reservation.lockVersion === input.expectedVersion + 1)
    )
  )
    return null;
  reservationSummary(reservation);
  // Manual/unpaid reservations need their own proven no-payment path.
  if (!reservation.paymentHoldId) return null;
  const [quoteRow] = await tx
    .select()
    .from(bookingQuotes)
    .where(eq(bookingQuotes.id, reservation.quoteId))
    .limit(1)
    .for('update');
  if (!quoteRow) return null;
  const now = await bookingDatabaseNow(tx);
  const quote = verifiedReservationQuote(reservation, quoteRow, now);
  const schedules = await tx
    .select()
    .from(bookingPaymentSchedules)
    .where(eq(bookingPaymentSchedules.paymentHoldId, reservation.paymentHoldId))
    .orderBy(asc(bookingPaymentSchedules.id))
    .limit(2)
    .for('update');
  const schedule = schedules[0];
  if (
    schedules.length !== 1 ||
    !schedule ||
    schedule.state !== 'confirmed' ||
    !schedule.closedAt ||
    schedule.quoteId !== reservation.quoteId ||
    schedule.resourceId !== reservation.resourceId ||
    schedule.intakeId !== reservation.intakeId ||
    schedule.quoteSnapshotHash !== reservation.quoteSnapshotHash ||
    schedule.arrival !== reservation.arrival ||
    schedule.departure !== reservation.departure ||
    schedule.currency !== quote.resourceCurrency ||
    schedule.totalMinor !== quote.grandTotalMinor ||
    schedule.rounding !== 'half-up' ||
    schedule.closedAt.getTime() > now.getTime()
  )
    return null;
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(and(eq(bookingPaymentScheduleItems.scheduleId, schedule.id)))
    .orderBy(
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .limit(17)
    .for('update');
  const snapshot = rehydratePaymentScheduleEvidence(schedule, items);
  const adjustments = await lockedBookingPriceAdjustments(tx, reservation.id);
  const released = new Set(
    adjustments
      .filter((row) => row.state === 'applied' && row.itemReleased)
      .map((row) => row.scheduleItemId)
  );
  if (
    !snapshot ||
    adjustments.some(unfinishedBookingPriceAdjustment) ||
    items.some(
      (item) =>
        !item.obligationId ||
        !item.boundAt ||
        !item.provisioningStartedAt ||
        !(
          ['bound', 'partial', 'settled'].includes(item.state) ||
          (item.state === 'bound-expired' && released.has(item.id))
        ) ||
        item.ownerReference !== `booking:${schedule.id}:${item.position}` ||
        (item.requiredToConfirm && !confirmingAmountSettled(item))
    )
  )
    return null;
  const request = normalizePaymentCancellationInspectionRequest({
    correlationId: input.correlationId,
    bindings: items.map((item) => ({
      obligationId: item.obligationId,
      ownerReference: item.ownerReference,
      amountMinor: item.amountMinor,
      currency: schedule.currency
    }))
  });
  if (!request) return null;
  const recordedSettledMinor = items.reduce(
    (total, item) => total + item.settledAmountMinor,
    0
  );
  if (
    !Number.isSafeInteger(recordedSettledMinor) ||
    recordedSettledMinor < 0 ||
    recordedSettledMinor >
      items.reduce((total, item) => total + item.amountMinor, 0)
  )
    return null;
  // Every refund has ended by now, so whatever was not returned has failed.
  const priceRefunds = adjustments.reduce(
    (total, row) => ({
      agreedMinor: total.agreedMinor + row.refundMinor,
      failedMinor: total.failedMinor + row.refundMinor - row.refundedMinor
    }),
    { agreedMinor: 0, failedMinor: 0 }
  );
  if (priceRefunds.agreedMinor > recordedSettledMinor) return null;
  const party = agreedBookingPrice(adjustments) ?? quote;
  // Include the full evidence, not only lock versions, to detect header/row drift.
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        reservation,
        quote: quoteRow,
        schedule,
        items,
        // Absent without adjustments, so earlier fingerprints stay comparable.
        ...(adjustments.length > 0 ? { adjustments } : {})
      })
    )
    .digest('hex');
  return {
    reservation,
    recordedSettledMinor,
    /**
     * The guest's money whatever the policy says, because the price fell.
     * Staff return the failed part another way, so a cancellation leaves it
     * out: it is neither refunded again nor kept for the site.
     */
    priceRefunds,
    guestCount: party.adults + party.children,
    quote,
    request,
    fingerprint,
    scheduleId: schedule.id,
    scheduleSnapshotHash: schedule.snapshotHash,
    readAt: (await bookingDatabaseNow(tx)).toISOString()
  };
}
