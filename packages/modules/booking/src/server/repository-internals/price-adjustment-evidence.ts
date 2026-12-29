import { and, asc, eq, gt, or } from 'drizzle-orm';
import type { BookingDatabase } from '../database';
import {
  bookingCancellationRequests,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingQuotes,
  bookingReservationAdjustments,
  bookingReservationIntakes,
  bookingReservations,
  bookingResources
} from '../db-schema';
import type { BookingQuoteDetail } from '../contracts';
import { bookingDatabaseNow } from './database-time';
import { rehydratePaymentScheduleEvidence } from './payment-schedule-evidence';
import { verifiedReservationQuote } from './quote-projections';
import { reservationSummary } from './reservation-projections';

export type BookingPriceTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
export type BookingPriceAdjustmentRow =
  typeof bookingReservationAdjustments.$inferSelect;
type ScheduleRow = typeof bookingPaymentSchedules.$inferSelect;
type ItemRow = typeof bookingPaymentScheduleItems.$inferSelect;

export interface BookingPriceEvidence {
  readonly reservation: typeof bookingReservations.$inferSelect;
  readonly quote: BookingQuoteDetail;
  /** Null for a reservation taken without payments through the site. */
  readonly schedule: ScheduleRow | null;
  readonly items: readonly ItemRow[];
  readonly adjustments: readonly BookingPriceAdjustmentRow[];
  readonly cancelling: boolean;
  readonly privacyActive: boolean;
  readonly now: Date;
}

/**
 * An adjustment whose ledger change or refund is still under way. The amounts
 * a cancellation would settle are not final until it ends.
 */
export function unfinishedBookingPriceAdjustment(
  row: Pick<BookingPriceAdjustmentRow, 'state' | 'refundState'>
): boolean {
  return (
    row.state === 'pending' ||
    (row.state === 'applied' && row.refundState === 'pending')
  );
}

export async function hasUnfinishedBookingPriceAdjustment(
  database: Pick<BookingDatabase, 'select'>,
  reservationId: string
): Promise<boolean> {
  const rows = await database
    .select({ id: bookingReservationAdjustments.id })
    .from(bookingReservationAdjustments)
    .where(
      and(
        eq(bookingReservationAdjustments.reservationId, reservationId),
        or(
          eq(bookingReservationAdjustments.state, 'pending'),
          and(
            eq(bookingReservationAdjustments.state, 'applied'),
            eq(bookingReservationAdjustments.refundState, 'pending')
          )
        )
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** Whether a payment is about to be raised, on the ledger or already past it. */
export async function unfinishedBookingPriceIncrease(
  tx: BookingPriceTransaction,
  scheduleItemId: string
): Promise<boolean> {
  const rows = await tx
    .select({ id: bookingReservationAdjustments.id })
    .from(bookingReservationAdjustments)
    .where(
      and(
        eq(bookingReservationAdjustments.scheduleItemId, scheduleItemId),
        eq(bookingReservationAdjustments.state, 'pending'),
        gt(bookingReservationAdjustments.itemDeltaMinor, 0)
      )
    )
    .limit(1)
    .for('update');
  return rows.length > 0;
}

export function lockedBookingPriceAdjustments(
  tx: BookingPriceTransaction,
  reservationId: string
): Promise<BookingPriceAdjustmentRow[]> {
  return tx
    .select()
    .from(bookingReservationAdjustments)
    .where(eq(bookingReservationAdjustments.reservationId, reservationId))
    .orderBy(asc(bookingReservationAdjustments.sequence))
    .for('update');
}

/**
 * Read and lock everything a reservation's price rests on, in the shared
 * order: resource, reservation, intake, quote, schedule, items. Null when the
 * reservation does not exist; throws when the stored evidence disagrees.
 */
export async function lockedBookingPriceEvidence(
  tx: BookingPriceTransaction,
  reservationId: string
): Promise<BookingPriceEvidence | null> {
  const [hint] = await tx
    .select({ resourceId: bookingReservations.resourceId })
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservationId))
    .limit(1);
  if (!hint) return null;
  await tx
    .select({ id: bookingResources.id })
    .from(bookingResources)
    .where(eq(bookingResources.id, hint.resourceId))
    .limit(1)
    .for('update');
  const [reservation] = await tx
    .select()
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservationId))
    .limit(1)
    .for('update');
  if (!reservation) return null;
  reservationSummary(reservation);
  const [intake] = reservation.intakeId
    ? await tx
        .select({ privacyState: bookingReservationIntakes.privacyState })
        .from(bookingReservationIntakes)
        .where(eq(bookingReservationIntakes.id, reservation.intakeId))
        .limit(1)
        .for('update')
    : [];
  const [quoteRow] = await tx
    .select()
    .from(bookingQuotes)
    .where(eq(bookingQuotes.id, reservation.quoteId))
    .limit(1)
    .for('update');
  if (!quoteRow) throw new Error('booking price evidence has no quote');
  const now = await bookingDatabaseNow(tx);
  const quote = verifiedReservationQuote(reservation, quoteRow, now);

  let schedule: ScheduleRow | null = null;
  let items: ItemRow[] = [];
  if (reservation.paymentHoldId) {
    const [row] = await tx
      .select()
      .from(bookingPaymentSchedules)
      .where(
        eq(bookingPaymentSchedules.paymentHoldId, reservation.paymentHoldId)
      )
      .limit(1)
      .for('update');
    if (
      !row ||
      row.state !== 'confirmed' ||
      row.quoteId !== reservation.quoteId ||
      row.quoteSnapshotHash !== reservation.quoteSnapshotHash ||
      row.currency !== quote.resourceCurrency
    )
      throw new Error('booking price evidence has no confirmed schedule');
    schedule = row;
    items = await tx
      .select()
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.scheduleId, row.id))
      .orderBy(asc(bookingPaymentScheduleItems.position))
      .for('update');
    if (
      !rehydratePaymentScheduleEvidence(row, items) ||
      items.some((item) => !item.obligationId)
    )
      throw new Error('booking price evidence has a drifted schedule');
  }
  const adjustments = await lockedBookingPriceAdjustments(tx, reservationId);
  const [cancellation] = await tx
    .select({ id: bookingCancellationRequests.id })
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.reservationId, reservationId))
    .limit(1)
    // A plain read would miss a request committed while this waited for locks.
    .for('update');
  return {
    reservation,
    quote,
    schedule,
    items,
    adjustments,
    cancelling: reservation.state === 'cancelled' || cancellation !== undefined,
    privacyActive: !intake || intake.privacyState === 'active',
    now
  };
}
