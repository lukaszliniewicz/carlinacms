import { eq } from 'drizzle-orm';
import type { BookingDatabase } from '../database';
import {
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingReservations
} from '../db-schema';
import {
  BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
  rehydrateBookingGuestSnapshot,
  rehydrateBookingReservationIntakeSnapshot,
  type BookingGuestSnapshot
} from '../reservation-intake';

type Transaction = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];
type Reservation = typeof bookingReservations.$inferSelect;

function unavailable(): never {
  throw new Error('Cancellation communication evidence is unavailable.');
}

/**
 * Load private guest evidence only for a newly completed cancellation. The
 * caller holds the resource/reservation locks and keeps the returned snapshot
 * inside the same transaction that records the dispatches.
 */
export async function loadBookingCancellationCommunicationGuest(
  tx: Transaction,
  reservation: Reservation
): Promise<BookingGuestSnapshot> {
  if (!reservation.intakeId || !reservation.intakeSnapshotHash) unavailable();

  const intakes = await tx
    .select()
    .from(bookingReservationIntakes)
    .where(eq(bookingReservationIntakes.id, reservation.intakeId))
    .limit(2)
    .for('update');
  const intake = intakes[0];
  if (
    intakes.length !== 1 ||
    !intake ||
    intake.state !== 'confirmed' ||
    intake.privacyState !== 'active' ||
    intake.anonymizedAt !== null ||
    !intake.partyId ||
    !intake.partyVersion ||
    !intake.snapshotVersion ||
    !intake.snapshotHash ||
    !intake.snapshot ||
    intake.snapshotHash !== reservation.intakeSnapshotHash ||
    intake.id !== reservation.intakeId ||
    intake.resourceId !== reservation.resourceId ||
    intake.holdId !== reservation.holdId ||
    intake.quoteId !== reservation.quoteId ||
    intake.quoteSnapshotHash !== reservation.quoteSnapshotHash ||
    intake.arrival !== reservation.arrival ||
    intake.departure !== reservation.departure
  )
    unavailable();

  const guestRows = await tx
    .select()
    .from(bookingReservationGuestSnapshots)
    .where(eq(bookingReservationGuestSnapshots.intakeId, intake.id))
    .limit(2)
    .for('update');
  if (guestRows.length !== 1 || !guestRows[0]) unavailable();
  const guestRow = guestRows[0];

  let root: ReturnType<typeof rehydrateBookingReservationIntakeSnapshot>;
  let guest: BookingGuestSnapshot;
  try {
    root = rehydrateBookingReservationIntakeSnapshot(
      intake.snapshot,
      intake.snapshotHash
    );
    guest = rehydrateBookingGuestSnapshot(
      guestRow.snapshot,
      guestRow.snapshotHash
    );
  } catch {
    return unavailable();
  }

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
    root.guestSnapshotHash !== guestRow.snapshotHash ||
    guest.partyId !== intake.partyId ||
    guest.partyVersion !== intake.partyVersion ||
    guestRow.intakeId !== intake.id ||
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
    guestRow.snapshotVersion !== guest.snapshotVersion
  )
    unavailable();

  return guest;
}
