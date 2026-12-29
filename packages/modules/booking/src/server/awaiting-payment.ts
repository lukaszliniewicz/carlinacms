import { and, asc, desc, eq, gt, inArray } from 'drizzle-orm';
import type { BookingAwaitingPayment } from '../price-adjustment-types';
import type { BookingDatabase } from './database';
import {
  bookingPaymentHolds,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingQuotes,
  bookingReservationAdjustments,
  bookingReservationIntakes
} from './db-schema';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { verifiedReservationQuote } from './repository-internals/quote-projections';

/** Bookings whose first payment is still due, the most urgent first. */
export async function listBookingsAwaitingPayment(
  database: BookingDatabase,
  limit: number
): Promise<readonly BookingAwaitingPayment[]> {
  return database.transaction(async (tx) => {
    const now = await bookingDatabaseNow(tx);
    const rows = await tx
      .select({
        intake: bookingReservationIntakes,
        payBy: bookingPaymentHolds.expiresAt,
        scheduleId: bookingPaymentSchedules.id,
        quote: bookingQuotes
      })
      .from(bookingPaymentHolds)
      .innerJoin(
        bookingReservationIntakes,
        eq(bookingReservationIntakes.paymentHoldId, bookingPaymentHolds.id)
      )
      .innerJoin(
        bookingPaymentSchedules,
        eq(bookingPaymentSchedules.paymentHoldId, bookingPaymentHolds.id)
      )
      .innerJoin(
        bookingQuotes,
        eq(bookingQuotes.id, bookingReservationIntakes.quoteId)
      )
      .where(
        and(
          eq(bookingPaymentHolds.state, 'active'),
          gt(bookingPaymentHolds.expiresAt, now),
          eq(bookingPaymentSchedules.state, 'collectable'),
          eq(bookingReservationIntakes.state, 'prepared')
        )
      )
      .orderBy(asc(bookingPaymentHolds.expiresAt), asc(bookingPaymentHolds.id))
      .limit(limit);
    if (rows.length === 0) return [];
    const items = await tx
      .select({
        scheduleId: bookingPaymentScheduleItems.scheduleId,
        amountMinor: bookingPaymentScheduleItems.amountMinor,
        settledAmountMinor: bookingPaymentScheduleItems.settledAmountMinor,
        requiredToConfirm: bookingPaymentScheduleItems.requiredToConfirm
      })
      .from(bookingPaymentScheduleItems)
      .where(
        inArray(
          bookingPaymentScheduleItems.scheduleId,
          rows.map((row) => row.scheduleId)
        )
      );
    const changes = await tx
      .select({
        intakeId: bookingReservationAdjustments.intakeId,
        totalMinor: bookingReservationAdjustments.totalMinor,
        adults: bookingReservationAdjustments.adults,
        children: bookingReservationAdjustments.children,
        pets: bookingReservationAdjustments.pets
      })
      .from(bookingReservationAdjustments)
      .where(
        and(
          inArray(
            bookingReservationAdjustments.intakeId,
            rows.map((row) => row.intake.id)
          ),
          eq(bookingReservationAdjustments.state, 'applied')
        )
      )
      .orderBy(desc(bookingReservationAdjustments.sequence));
    return rows.map(({ intake, payBy, quote, scheduleId }) => {
      const detail = verifiedReservationQuote(intake, quote, now);
      const own = items.filter((item) => item.scheduleId === scheduleId);
      const latest = changes.find((change) => change.intakeId === intake.id);
      const { adults, children, pets } = latest ?? detail;
      return {
        intakeId: intake.id,
        resourceLabel: detail.resourceLabel,
        timezone: detail.resourceTimezone,
        arrival: intake.arrival,
        departure: intake.departure,
        adults,
        children,
        pets,
        currency: detail.resourceCurrency,
        totalMinor: latest?.totalMinor ?? detail.grandTotalMinor,
        paidMinor: own.reduce((sum, item) => sum + item.settledAmountMinor, 0),
        dueMinor: own
          .filter((item) => item.requiredToConfirm)
          .reduce(
            (sum, item) => sum + item.amountMinor - item.settledAmountMinor,
            0
          ),
        payBy: payBy.toISOString(),
        createdAt: intake.createdAt.toISOString()
      };
    });
  });
}
