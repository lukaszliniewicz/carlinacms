import { sql, eq } from 'drizzle-orm';
import {
  bookingQuotes,
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingResources,
  bookingPaymentHolds,
  bookingPaymentSchedules,
  bookingScheduledMailDispatches
} from './db-schema';
import type { BookingDatabase } from './database';
import { rehydrateBookingQuoteSnapshotV2 } from './quote-snapshot';
import {
  rehydrateBookingGuestSnapshot,
  rehydrateBookingReservationIntakeSnapshot,
  type BookingGuestSnapshot
} from './reservation-intake';

export type ScheduledTx = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
export type ScheduledRow = typeof bookingScheduledMailDispatches.$inferSelect;
export type Resource = typeof bookingResources.$inferSelect;
export type Intake = typeof bookingReservationIntakes.$inferSelect;
export type Hold = typeof bookingPaymentHolds.$inferSelect;
export type Schedule = typeof bookingPaymentSchedules.$inferSelect;

/** A bounded, non-PII signal for corrupt or missing Booking source evidence. */
export class BookingScheduledSourceInvalidError extends Error {
  constructor() {
    super('Booking scheduled source is invalid.');
    this.name = 'BookingScheduledSourceInvalidError';
  }
}

export async function databaseNow(tx: ScheduledTx): Promise<Date> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  const raw = (
    result as unknown as [Array<{ now: Date | string }>, unknown]
  )[0]?.[0]?.now;
  const value =
    raw instanceof Date ? raw : new Date(`${String(raw).replace(' ', 'T')}Z`);
  if (!Number.isFinite(value.getTime()))
    throw new Error('Booking scheduled database time is invalid.');
  return value;
}
export function quoteSnapshot(row: typeof bookingQuotes.$inferSelect) {
  try {
    if (
      row.snapshotVersion !== 'booking-quote-snapshot-v2' ||
      !row.reservationPolicyId ||
      row.reservationPolicyVersion === null ||
      !row.reservationPolicyHash
    )
      throw new BookingScheduledSourceInvalidError();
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
  } catch {
    throw new BookingScheduledSourceInvalidError();
  }
}
export async function guestSnapshot(
  tx: ScheduledTx,
  intake: Intake
): Promise<BookingGuestSnapshot> {
  const row = (
    await tx
      .select()
      .from(bookingReservationGuestSnapshots)
      .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
      .limit(1)
  )[0];
  try {
    if (
      !row ||
      !intake.snapshot ||
      !intake.snapshotHash ||
      !intake.partyId ||
      !intake.partyVersion
    )
      throw new BookingScheduledSourceInvalidError();
    const root = rehydrateBookingReservationIntakeSnapshot(
      intake.snapshot,
      intake.snapshotHash
    );
    const guest = rehydrateBookingGuestSnapshot(row.snapshot, row.snapshotHash);
    if (
      root.id !== intake.id ||
      root.resourceId !== intake.resourceId ||
      root.quoteId !== intake.quoteId ||
      root.quoteSnapshotHash !== intake.quoteSnapshotHash ||
      root.arrival !== intake.arrival ||
      root.departure !== intake.departure ||
      root.partyId !== intake.partyId ||
      root.partyVersion !== intake.partyVersion ||
      root.guestSnapshotHash !== row.snapshotHash ||
      guest.snapshotId !== row.snapshotId ||
      guest.partyId !== intake.partyId ||
      guest.partyVersion !== intake.partyVersion ||
      guest.preferredLocale !== row.preferredLocale ||
      guest.email !== row.email ||
      guest.givenName !== row.givenName ||
      guest.familyName !== row.familyName ||
      guest.phone !== row.phone ||
      guest.address.streetAddress !== row.streetAddress ||
      guest.address.postalCode !== row.postalCode ||
      guest.address.locality !== row.locality ||
      (guest.address.region ?? null) !== row.region ||
      guest.address.countryCode !== row.countryCode
    )
      throw new BookingScheduledSourceInvalidError();
    return guest;
  } catch {
    throw new BookingScheduledSourceInvalidError();
  }
}
