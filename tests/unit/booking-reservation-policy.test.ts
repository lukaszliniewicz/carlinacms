import { describe, expect, it } from 'vitest';
import {
  BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION,
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot,
  isBookingReservationPolicySnapshot,
  rehydrateBookingReservationPolicySnapshot,
  serializeBookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';

const policy = () =>
  createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId: 'resource-1',
    version: 2,
    label: 'Default reservation policy',
    deposit: { mode: 'basis-points', basisPoints: 300, dueWithinHours: 24 },
    balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
    cancellation: {
      mode: 'tiered',
      refundBasis: 'amount-paid',
      tiers: [
        { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
        { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
      ]
    }
  });

describe('booking reservation policy snapshot contract', () => {
  it('validates and domain-hashes immutable controller policy data', () => {
    const snapshot = policy();
    const serialized = serializeBookingReservationPolicySnapshot(snapshot);
    expect(snapshot.snapshotVersion).toBe(
      BOOKING_RESERVATION_POLICY_SNAPSHOT_VERSION
    );
    expect(serialized.hash).toBe(
      bookingReservationPolicySnapshotHash(snapshot)
    );
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(snapshot.cancellation.mode).toBe('tiered');
    if (snapshot.cancellation.mode !== 'tiered') {
      throw new Error('Expected a tiered cancellation policy snapshot.');
    }
    expect(Object.isFrozen(snapshot.cancellation.tiers)).toBe(true);
    expect(
      rehydrateBookingReservationPolicySnapshot(
        JSON.parse(serialized.json),
        serialized.hash
      )
    ).toEqual(snapshot);
  });

  it('requires a zero-day final cutoff and refunds that do not increase near arrival', () => {
    const snapshot = policy();
    expect(
      isBookingReservationPolicySnapshot({
        ...snapshot,
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [{ minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 }]
        }
      })
    ).toBe(false);
    expect(
      isBookingReservationPolicySnapshot({
        ...snapshot,
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [
            { minimumDaysBeforeArrival: 30, refundBasisPoints: 0 },
            { minimumDaysBeforeArrival: 0, refundBasisPoints: 10000 }
          ]
        }
      })
    ).toBe(false);
  });
});

describe('retained confirmation deposit policy v3', () => {
  const retained = () => ({
    ...policy(),
    cancellation: { mode: 'retain-confirmation-deposit' as const },
    securityDeposit: { mode: 'none' as const }
  });
  it('preserves frozen legacy v1/v2 hashes and creation versions', () => {
    expect(serializeBookingReservationPolicySnapshot(policy()).hash).toBe(
      '240822c1642e8b06922effb61034b2d3114974c9bd676aef105185ba324bdc20'
    );
    const { snapshotVersion: _snapshotVersion, ...input } = policy();
    const v2 = createBookingReservationPolicySnapshot({
      ...input,
      securityDeposit: { mode: 'none' }
    });
    expect(v2.snapshotVersion).toBe('booking-reservation-policy-v2');
    expect(serializeBookingReservationPolicySnapshot(v2).hash).toBe(
      '769bd3e7425e0d9afdf717dcb9b0780b37ebd2367aff66a68a409e3261691342'
    );
  });
  it('selects v3 with explicit security and a positive deposit, roundtrips immutable data', () => {
    const { snapshotVersion: _snapshotVersion, ...input } = retained();
    const snapshot = createBookingReservationPolicySnapshot(input);
    expect(snapshot.snapshotVersion).toBe('booking-reservation-policy-v3');
    const serialized = serializeBookingReservationPolicySnapshot(snapshot);
    expect(
      rehydrateBookingReservationPolicySnapshot(
        JSON.parse(serialized.json),
        serialized.hash
      )
    ).toEqual(snapshot);
    expect(Object.isFrozen(snapshot.deposit)).toBe(true);
    for (const patch of [
      { snapshotVersion: 'booking-reservation-policy-v1' },
      { snapshotVersion: 'booking-reservation-policy-v2' },
      {
        cancellation: {
          mode: 'retain-confirmation-deposit',
          refundBasisPoints: 0
        }
      },
      { deposit: { mode: 'none' } },
      { deposit: { mode: 'fixed-minor', amountMinor: 0, dueWithinHours: 24 } },
      { deposit: { mode: 'basis-points', basisPoints: 0, dueWithinHours: 24 } },
      { deposit: { mode: 'fixed-minor', amountMinor: 20000 } },
      { securityDeposit: undefined }
    ])
      expect(
        isBookingReservationPolicySnapshot({ ...snapshot, ...patch })
      ).toBe(false);
    if (snapshot.snapshotVersion !== 'booking-reservation-policy-v3')
      throw new Error('expected v3');
    const { securityDeposit: _securityDeposit, ...missingSecurity } = snapshot;
    expect(isBookingReservationPolicySnapshot(missingSecurity)).toBe(false);
    expect(() =>
      createBookingReservationPolicySnapshot({
        ...input,
        securityDeposit: undefined
      })
    ).toThrow();
  });
});
