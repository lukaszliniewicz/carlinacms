import type {
  BookingHoldDetail,
  BookingHoldSummary,
  BookingReservationDetail,
  BookingReservationState,
  BookingReservationSummary
} from '../../types';
import type { BookingReservationIntakeDetail } from '../contracts';
import type {
  bookingHolds,
  bookingReservationIntakes,
  bookingReservations
} from '../db-schema';

const SHA256 = /^[0-9a-f]{64}$/u;

function holdState(
  row: typeof bookingHolds.$inferSelect,
  now: Date
): BookingHoldSummary['state'] {
  if (row.state === 'active') {
    return row.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active';
  }
  if (row.state === 'released' || row.state === 'confirmed') return row.state;
  throw new Error('corrupt booking hold state');
}

export function holdSummary(
  row: typeof bookingHolds.$inferSelect,
  now: Date
): BookingHoldSummary {
  const state = holdState(row, now);
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    quoteId: row.quoteId,
    quoteSnapshotHash: row.quoteSnapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    state,
    expiresAt: row.expiresAt.toISOString(),
    ...(row.releasedAt ? { releasedAt: row.releasedAt.toISOString() } : {}),
    ...(row.confirmedAt ? { confirmedAt: row.confirmedAt.toISOString() } : {}),
    createdAt: row.createdAt.toISOString(),
    version: row.lockVersion,
    updatedAt: row.updatedAt.toISOString()
  });
}

export function holdDetail(
  row: typeof bookingHolds.$inferSelect,
  now: Date
): BookingHoldDetail {
  return holdSummary(row, now);
}

export function reservationSummary(
  row: typeof bookingReservations.$inferSelect
): BookingReservationSummary {
  const timestamps = [row.confirmedAt, row.createdAt, row.updatedAt];
  if (
    timestamps.some(
      (timestamp) =>
        !(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())
    )
  ) {
    throw new Error('corrupt booking reservation timestamp');
  }
  if (
    row.confirmedAt.getTime() !== row.createdAt.getTime() ||
    row.updatedAt.getTime() < row.createdAt.getTime()
  ) {
    throw new Error('corrupt booking reservation timestamp order');
  }
  const checkedInAt = row.checkedInAt;
  const completedAt = row.completedAt;
  const cancelledAt = row.cancelledAt;
  const validOptionalTimestamp = (timestamp: Date | null) =>
    timestamp === null ||
    (timestamp instanceof Date && Number.isFinite(timestamp.getTime()));
  if (
    !validOptionalTimestamp(checkedInAt) ||
    !validOptionalTimestamp(completedAt) ||
    !validOptionalTimestamp(cancelledAt)
  ) {
    throw new Error('corrupt booking reservation lifecycle timestamp');
  }
  if (!Number.isSafeInteger(row.lockVersion) || row.lockVersion < 1) {
    throw new Error('corrupt booking reservation version');
  }
  if (
    row.state !== 'confirmed' &&
    row.state !== 'checked-in' &&
    row.state !== 'completed' &&
    row.state !== 'cancelled'
  ) {
    throw new Error('corrupt booking reservation state');
  }
  const state: BookingReservationState = row.state;
  const validStateVersion =
    row.state === 'cancelled'
      ? row.lockVersion === 2 &&
        checkedInAt === null &&
        completedAt === null &&
        cancelledAt instanceof Date &&
        cancelledAt >= row.confirmedAt &&
        cancelledAt.getTime() === row.updatedAt.getTime()
      : cancelledAt === null &&
        (row.state === 'confirmed'
          ? row.lockVersion === 1 &&
            checkedInAt === null &&
            completedAt === null &&
            row.updatedAt.getTime() === row.createdAt.getTime()
          : row.state === 'checked-in'
            ? row.lockVersion === 2 &&
              checkedInAt instanceof Date &&
              completedAt === null &&
              checkedInAt.getTime() >= row.confirmedAt.getTime() &&
              checkedInAt.getTime() === row.updatedAt.getTime()
            : row.state === 'completed'
              ? row.lockVersion === 3 &&
                checkedInAt instanceof Date &&
                completedAt instanceof Date &&
                checkedInAt.getTime() >= row.confirmedAt.getTime() &&
                completedAt.getTime() >= checkedInAt.getTime() &&
                completedAt.getTime() === row.updatedAt.getTime()
              : false);
  if (!validStateVersion) throw new Error('corrupt booking reservation state');
  if (
    Boolean(row.intakeId) !== Boolean(row.intakeSnapshotHash) ||
    (row.intakeSnapshotHash !== null && !SHA256.test(row.intakeSnapshotHash))
  ) {
    throw new Error('corrupt booking reservation intake linkage');
  }
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    holdId: row.holdId,
    quoteId: row.quoteId,
    quoteSnapshotHash: row.quoteSnapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    ...(row.intakeId ? { intakeId: row.intakeId } : {}),
    ...(row.intakeSnapshotHash
      ? { intakeSnapshotHash: row.intakeSnapshotHash }
      : {}),
    state,
    confirmedAt: row.confirmedAt.toISOString(),
    ...(checkedInAt ? { checkedInAt: checkedInAt.toISOString() } : {}),
    ...(completedAt ? { completedAt: completedAt.toISOString() } : {}),
    ...(cancelledAt ? { cancelledAt: cancelledAt.toISOString() } : {}),
    createdAt: row.createdAt.toISOString(),
    version: row.lockVersion,
    updatedAt: row.updatedAt.toISOString()
  });
}

export function reservationIntakeDetail(
  row: typeof bookingReservationIntakes.$inferSelect
): BookingReservationIntakeDetail {
  if (
    row.state !== 'draft' &&
    row.state !== 'prepared' &&
    row.state !== 'confirmed'
  ) {
    throw new Error('corrupt booking reservation intake state');
  }
  if (
    row.privacyState !== 'active' &&
    row.privacyState !== 'restricted' &&
    row.privacyState !== 'anonymized'
  ) {
    throw new Error('corrupt booking reservation intake lifecycle');
  }
  const prepared = row.state === 'prepared' || row.state === 'confirmed';
  const activeEvidence = Boolean(
    row.partyId &&
    row.partyVersion &&
    row.snapshotVersion &&
    row.snapshotHash &&
    row.snapshot &&
    row.preparedAt
  );
  const anonymizedEvidence =
    Boolean(row.snapshotHash && row.preparedAt && row.anonymizedAt) &&
    !row.partyId &&
    !row.partyVersion &&
    !row.snapshotVersion &&
    !row.snapshot;
  if (
    row.state === 'draft' &&
    (row.privacyState !== 'active' || activeEvidence || row.anonymizedAt)
  ) {
    throw new Error('corrupt booking reservation intake lifecycle');
  }
  if (prepared && row.privacyState === 'active' && !activeEvidence) {
    throw new Error('corrupt booking reservation intake lifecycle');
  }
  if (prepared && row.privacyState === 'restricted' && !activeEvidence) {
    throw new Error('corrupt booking reservation intake lifecycle');
  }
  if (prepared && row.privacyState === 'anonymized' && !anonymizedEvidence) {
    throw new Error('corrupt booking reservation intake lifecycle');
  }
  if ((row.state === 'confirmed') !== Boolean(row.confirmedAt)) {
    throw new Error('corrupt booking reservation intake confirmation');
  }
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    holdId: row.holdId,
    quoteId: row.quoteId,
    quoteSnapshotHash: row.quoteSnapshotHash,
    arrival: row.arrival,
    departure: row.departure,
    state: row.state,
    privacyState: row.privacyState,
    version: row.lockVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.preparedAt ? { preparedAt: row.preparedAt.toISOString() } : {}),
    ...(row.confirmedAt ? { confirmedAt: row.confirmedAt.toISOString() } : {}),
    ...(row.anonymizedAt
      ? { anonymizedAt: row.anonymizedAt.toISOString() }
      : {}),
    // Restricted and anonymized projections never expose the party reference
    // or snapshot metadata; those values remain server-only for erasure.
    ...(row.privacyState === 'active' && row.partyId
      ? { partyId: row.partyId }
      : {}),
    ...(row.privacyState === 'active' && row.partyVersion
      ? { partyVersion: row.partyVersion }
      : {}),
    ...(row.privacyState === 'active' && row.snapshotVersion
      ? { snapshotVersion: row.snapshotVersion }
      : {}),
    ...(row.privacyState === 'active' && row.snapshotHash
      ? { snapshotHash: row.snapshotHash }
      : {})
  });
}

export function reservationDetail(
  row: typeof bookingReservations.$inferSelect
): BookingReservationDetail {
  return reservationSummary(row);
}
