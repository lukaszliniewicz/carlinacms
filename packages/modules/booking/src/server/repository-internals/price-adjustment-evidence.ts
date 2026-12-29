import { and, asc, eq, gt, or, type SQL } from 'drizzle-orm';
import type { BookingPriceTarget } from '../../price-adjustment-types';
import type { BookingDatabase } from '../database';
import {
  bookingCancellationRequests,
  bookingPaymentHolds,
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
  /** Null while the booking waits for its first payment. */
  readonly reservation: typeof bookingReservations.$inferSelect | null;
  /** Null for an old reservation that was taken without an intake. */
  readonly intakeId: string | null;
  readonly quote: BookingQuoteDetail;
  /** Null for a reservation taken without payments through the site. */
  readonly schedule: ScheduleRow | null;
  readonly items: readonly ItemRow[];
  readonly adjustments: readonly BookingPriceAdjustmentRow[];
  /** Set once nothing more can be agreed or collected on the booking. */
  readonly ended: 'cancelled' | 'expired' | null;
  /**
   * What the adjustments returned to the guest no longer changes here: a
   * cancellation counts on it from the moment it has stopped the collection.
   */
  readonly refundsFixed: boolean;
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

function lockedAdjustments(tx: BookingPriceTransaction, booking: SQL) {
  return tx
    .select()
    .from(bookingReservationAdjustments)
    .where(booking)
    .orderBy(asc(bookingReservationAdjustments.sequence))
    .for('update');
}

/** The change that holds the present price and party, if there was one. */
export function agreedBookingPrice(
  rows: readonly BookingPriceAdjustmentRow[]
): BookingPriceAdjustmentRow | undefined {
  return rows.filter((row) => row.state === 'applied').at(-1);
}

export function lockedBookingPriceAdjustments(
  tx: BookingPriceTransaction,
  reservationId: string
): Promise<BookingPriceAdjustmentRow[]> {
  return lockedAdjustments(
    tx,
    eq(bookingReservationAdjustments.reservationId, reservationId)
  );
}

/**
 * The first payment has made a reservation of the booking: its price changes
 * go with it. Returns the last one in force, which holds the price and party.
 */
export async function adoptBookingPriceAdjustments(
  tx: BookingPriceTransaction,
  intakeId: string,
  reservationId: string
): Promise<BookingPriceAdjustmentRow | undefined> {
  const rows = await lockedAdjustments(
    tx,
    eq(bookingReservationAdjustments.intakeId, intakeId)
  );
  if (rows.length === 0) return undefined;
  await tx
    .update(bookingReservationAdjustments)
    .set({ reservationId })
    .where(eq(bookingReservationAdjustments.intakeId, intakeId));
  return agreedBookingPrice(rows);
}

async function lockedQuote(
  tx: BookingPriceTransaction,
  booking: Parameters<typeof verifiedReservationQuote>[0]
) {
  const [row] = await tx
    .select()
    .from(bookingQuotes)
    .where(eq(bookingQuotes.id, booking.quoteId))
    .limit(1)
    .for('update');
  if (!row) throw new Error('booking price evidence has no quote');
  const now = await bookingDatabaseNow(tx);
  return { quote: verifiedReservationQuote(booking, row, now), now };
}

async function lockedSchedule(
  tx: BookingPriceTransaction,
  paymentHoldId: string,
  quote: BookingQuoteDetail
) {
  const [schedule] = await tx
    .select()
    .from(bookingPaymentSchedules)
    .where(eq(bookingPaymentSchedules.paymentHoldId, paymentHoldId))
    .limit(1)
    .for('update');
  if (
    !schedule ||
    schedule.quoteId !== quote.id ||
    schedule.quoteSnapshotHash !== quote.snapshotHash ||
    schedule.currency !== quote.resourceCurrency
  )
    throw new Error('booking price evidence has no matching schedule');
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, schedule.id))
    .orderBy(asc(bookingPaymentScheduleItems.position))
    .for('update');
  if (
    !rehydratePaymentScheduleEvidence(schedule, items) ||
    // Only a booking that ran out of time can lack an obligation.
    (schedule.state !== 'expired' && items.some((item) => !item.obligationId))
  )
    throw new Error('booking price evidence has a drifted schedule');
  return { schedule, items };
}

/** A booking whose first payment is due; null if the intake is not one. */
async function awaitingPriceEvidence(
  tx: BookingPriceTransaction,
  intakeId: string
): Promise<BookingPriceEvidence | null> {
  const [intake] = await tx
    .select()
    .from(bookingReservationIntakes)
    .where(eq(bookingReservationIntakes.id, intakeId))
    .limit(1)
    .for('update');
  if (!intake?.paymentHoldId || intake.state !== 'prepared') return null;
  const [hold] = await tx
    .select()
    .from(bookingPaymentHolds)
    .where(eq(bookingPaymentHolds.id, intake.paymentHoldId))
    .limit(1)
    .for('update');
  if (!hold) throw new Error('booking price evidence has no payment hold');
  const { now, quote } = await lockedQuote(tx, intake);
  const { items, schedule } = await lockedSchedule(tx, hold.id, quote);
  const expired = hold.state !== 'active' || hold.expiresAt <= now;
  if (!expired && schedule.state !== 'collectable')
    throw new Error('booking price evidence is still being prepared');
  return {
    reservation: null,
    intakeId,
    quote,
    schedule,
    items,
    adjustments: await lockedAdjustments(
      tx,
      eq(bookingReservationAdjustments.intakeId, intakeId)
    ),
    ended: expired ? 'expired' : null,
    refundsFixed: expired,
    privacyActive: intake.privacyState === 'active',
    now
  };
}

/**
 * Read and lock everything a booking's price rests on, in the shared order:
 * resource, reservation, intake, hold, quote, schedule, items. An intake leads
 * to its reservation once there is one. Null when there is no such booking;
 * throws when the stored evidence disagrees.
 */
export async function lockedBookingPriceEvidence(
  tx: BookingPriceTransaction,
  target: BookingPriceTarget
): Promise<BookingPriceEvidence | null> {
  const [hint] =
    target.intakeId === undefined
      ? await tx
          .select({ resourceId: bookingReservations.resourceId })
          .from(bookingReservations)
          .where(eq(bookingReservations.id, target.reservationId))
          .limit(1)
      : await tx
          .select({ resourceId: bookingReservationIntakes.resourceId })
          .from(bookingReservationIntakes)
          .where(eq(bookingReservationIntakes.id, target.intakeId))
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
    .where(
      target.intakeId === undefined
        ? eq(bookingReservations.id, target.reservationId)
        : eq(bookingReservations.intakeId, target.intakeId)
    )
    .limit(1)
    .for('update');
  if (!reservation)
    return target.intakeId === undefined
      ? null
      : awaitingPriceEvidence(tx, target.intakeId);
  reservationSummary(reservation);
  const [intake] = reservation.intakeId
    ? await tx
        .select({ privacyState: bookingReservationIntakes.privacyState })
        .from(bookingReservationIntakes)
        .where(eq(bookingReservationIntakes.id, reservation.intakeId))
        .limit(1)
        .for('update')
    : [];
  const { now, quote } = await lockedQuote(tx, reservation);
  const payments = reservation.paymentHoldId
    ? await lockedSchedule(tx, reservation.paymentHoldId, quote)
    : null;
  if (payments && payments.schedule.state !== 'confirmed')
    throw new Error('booking price evidence has no confirmed schedule');
  const adjustments = await lockedBookingPriceAdjustments(tx, reservation.id);
  const [cancellation] = await tx
    .select({ state: bookingCancellationRequests.state })
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.reservationId, reservation.id))
    .limit(1)
    // A plain read would miss a request committed while this waited for locks.
    .for('update');
  return {
    reservation,
    intakeId: reservation.intakeId,
    quote,
    schedule: payments?.schedule ?? null,
    items: payments?.items ?? [],
    adjustments,
    ended:
      reservation.state === 'cancelled' || cancellation ? 'cancelled' : null,
    refundsFixed:
      reservation.state === 'cancelled' ||
      (cancellation !== undefined && cancellation.state !== 'requested'),
    privacyActive: !intake || intake.privacyState === 'active',
    now
  };
}
