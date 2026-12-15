import { describe, expect, it } from 'vitest';
import {
  bookingReservationIntakes,
  bookingReservations
} from '../../packages/modules/booking/src/server/db-schema';
import {
  reservationIntakeDetail,
  reservationSummary
} from '../../packages/modules/booking/src/server/repository-internals/reservation-projections';

type IntakeRow = typeof bookingReservationIntakes.$inferSelect;
type ReservationRow = typeof bookingReservations.$inferSelect;

const confirmedAt = new Date('2026-09-23T10:00:00.000Z');
const preparedAt = new Date('2026-09-23T09:00:00.000Z');
const quoteSnapshotHash = 'a'.repeat(64);
const intakeSnapshotHash = 'b'.repeat(64);

function intakeRow(overrides: Partial<IntakeRow> = {}): IntakeRow {
  return {
    id: 'intake-1',
    resourceId: 'resource-1',
    holdId: 'hold-1',
    paymentHoldId: null,
    quoteId: 'quote-1',
    quoteSnapshotHash,
    arrival: '2026-10-01',
    departure: '2026-10-03',
    state: 'prepared',
    privacyState: 'active',
    partyId: 'party-1',
    partyVersion: 2,
    snapshotVersion: 'booking-reservation-intake-v1',
    snapshotHash: intakeSnapshotHash,
    snapshot: { version: 1 },
    lockVersion: 2,
    createdAt: preparedAt,
    updatedAt: preparedAt,
    preparedAt,
    confirmedAt: null,
    anonymizedAt: null,
    ...overrides
  };
}

function reservationRow(
  overrides: Partial<ReservationRow> = {}
): ReservationRow {
  return {
    id: 'reservation-1',
    resourceId: 'resource-1',
    holdId: 'hold-1',
    paymentHoldId: null,
    quoteId: 'quote-1',
    quoteSnapshotHash,
    arrival: '2026-10-01',
    departure: '2026-10-03',
    intakeId: 'intake-1',
    intakeSnapshotHash,
    state: 'confirmed',
    lockVersion: 1,
    confirmedAt,
    createdAt: confirmedAt,
    updatedAt: confirmedAt,
    checkedInAt: null,
    completedAt: null,
    cancelledAt: null,
    ...overrides
  };
}

describe('booking reservation projections', () => {
  it('exposes active prepared intake party and snapshot metadata', () => {
    expect(reservationIntakeDetail(intakeRow())).toMatchObject({
      id: 'intake-1',
      state: 'prepared',
      privacyState: 'active',
      partyId: 'party-1',
      partyVersion: 2,
      snapshotVersion: 'booking-reservation-intake-v1',
      snapshotHash: intakeSnapshotHash,
      version: 2,
      preparedAt: preparedAt.toISOString()
    });
  });

  it('omits party and snapshot metadata from a restricted intake with stored evidence', () => {
    const row = intakeRow({ privacyState: 'restricted' });
    expect(row.partyId).toBe('party-1');
    expect(row.snapshotHash).toBe(intakeSnapshotHash);

    const detail = reservationIntakeDetail(row);
    expect(detail).toMatchObject({
      state: 'prepared',
      privacyState: 'restricted',
      version: 2
    });
    expect(detail).not.toHaveProperty('partyId');
    expect(detail).not.toHaveProperty('partyVersion');
    expect(detail).not.toHaveProperty('snapshotVersion');
    expect(detail).not.toHaveProperty('snapshotHash');
  });

  it('projects anonymized cleared evidence without party or snapshot metadata', () => {
    const anonymizedAt = new Date('2026-09-23T11:00:00.000Z');
    const row = intakeRow({
      privacyState: 'anonymized',
      partyId: null,
      partyVersion: null,
      snapshotVersion: null,
      snapshot: null,
      anonymizedAt
    });
    expect(row.snapshotHash).toBe(intakeSnapshotHash);

    const detail = reservationIntakeDetail(row);
    expect(detail).toMatchObject({
      state: 'prepared',
      privacyState: 'anonymized',
      anonymizedAt: anonymizedAt.toISOString()
    });
    expect(detail).not.toHaveProperty('partyId');
    expect(detail).not.toHaveProperty('partyVersion');
    expect(detail).not.toHaveProperty('snapshotVersion');
    expect(detail).not.toHaveProperty('snapshotHash');
  });

  it('rejects inconsistent intake privacy and lifecycle evidence', () => {
    expect(() =>
      reservationIntakeDetail(
        intakeRow({
          privacyState: 'restricted',
          partyId: null
        })
      )
    ).toThrow('corrupt booking reservation intake lifecycle');
    expect(() =>
      reservationIntakeDetail(
        intakeRow({
          privacyState: 'anonymized',
          anonymizedAt: confirmedAt
        })
      )
    ).toThrow('corrupt booking reservation intake lifecycle');
    expect(() =>
      reservationIntakeDetail(
        intakeRow({
          state: 'confirmed',
          confirmedAt: null
        })
      )
    ).toThrow('corrupt booking reservation intake confirmation');
  });

  it('maps a confirmed reservation and its intake linkage', () => {
    expect(reservationSummary(reservationRow())).toEqual({
      id: 'reservation-1',
      resourceId: 'resource-1',
      holdId: 'hold-1',
      quoteId: 'quote-1',
      quoteSnapshotHash,
      arrival: '2026-10-01',
      departure: '2026-10-03',
      intakeId: 'intake-1',
      intakeSnapshotHash,
      state: 'confirmed',
      confirmedAt: confirmedAt.toISOString(),
      createdAt: confirmedAt.toISOString(),
      version: 1,
      updatedAt: confirmedAt.toISOString()
    });
  });

  it('rejects invalid reservation lifecycle timestamps and intake hash pairing', () => {
    expect(() =>
      reservationSummary(
        reservationRow({
          checkedInAt: new Date('2026-09-23T11:00:00.000Z')
        })
      )
    ).toThrow('corrupt booking reservation state');
    expect(() =>
      reservationSummary(
        reservationRow({
          updatedAt: new Date('2026-09-23T09:59:59.000Z')
        })
      )
    ).toThrow('corrupt booking reservation timestamp order');
    expect(() =>
      reservationSummary(
        reservationRow({
          intakeSnapshotHash: null
        })
      )
    ).toThrow('corrupt booking reservation intake linkage');
  });
});

// Cancellation preserves the original confirmation while carrying its own terminal time.
describe('cancelled reservation projection', () => {
  it('projects only a coherent terminal cancellation', () => {
    const cancelledAt = new Date('2026-09-24T10:00:00.000Z');
    const row = reservationRow({
      state: 'cancelled',
      cancelledAt,
      updatedAt: cancelledAt,
      lockVersion: 2
    });
    expect(reservationSummary(row)).toMatchObject({
      state: 'cancelled',
      version: 2,
      cancelledAt: cancelledAt.toISOString()
    });
    expect(() => reservationSummary({ ...row, cancelledAt: null })).toThrow();
    expect(() =>
      reservationSummary({ ...row, checkedInAt: cancelledAt })
    ).toThrow();
    expect(() => reservationSummary({ ...row, state: 'confirmed' })).toThrow();
  });
});
