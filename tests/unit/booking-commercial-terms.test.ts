import { describe, expect, it } from 'vitest';
import { isBookingPublicCommercialTerms } from '@carlinacms/module-booking/public';
import {
  BookingQuoteCommercialTermsError,
  projectBookingQuoteCommercialTerms,
  projectBookingQuoteCommercialTermsForDisplay
} from '@carlinacms/module-booking/server/communication';
import { bookingPaymentScheduleDepositAmount } from '@carlinacms/module-booking/server/payment-schedule';
import {
  createBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  createBookingReservationPolicySnapshot,
  type BookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';

function quote(
  total = 900,
  payment: 'deposit' | 'full' = 'deposit',
  overrides: Partial<BookingReservationPolicySnapshot> = {}
) {
  const resource = {
    id: 'machine-resource',
    version: 1,
    code: 'machine',
    label: 'machine',
    currency: 'PLN',
    timezone: 'Europe/Warsaw'
  };
  const plan = {
    id: 'machine-plan',
    resourceId: resource.id,
    version: 1,
    currency: resource.currency,
    rules: [
      {
        id: 'machine-rate',
        version: 1,
        priority: 0,
        kind: 'nightly-base' as const,
        rateMinor: total
      }
    ]
  };
  const result = evaluateBookingPricing(plan, {
    resourceId: resource.id,
    timezone: resource.timezone,
    currency: resource.currency,
    arrival: '2026-11-01',
    departure: '2026-11-02',
    adults: 1,
    children: 0,
    pets: 0,
    payment
  });
  if (!result.ok) throw new Error('fixture evaluation failed');
  const policy = createBookingReservationPolicySnapshot({
    id: 'machine-policy',
    resourceId: resource.id,
    version: 1,
    label: 'machine',
    deposit: { mode: 'fixed-minor', amountMinor: 200, dueWithinHours: 48 },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' },
    ...overrides
  });
  return {
    snapshot: createBookingQuoteSnapshotV2(
      resource,
      plan,
      'machine',
      result.value,
      policy
    ),
    legacy: createBookingQuoteSnapshot(resource, plan, 'machine', result.value)
  };
}

describe('public immutable commercial terms', () => {
  it('projects fixed 200/900 amounts with no private metadata and preserves quote bytes', () => {
    const { snapshot, legacy } = quote();
    const before = serializeBookingQuoteSnapshotV2(snapshot);
    const terms = projectBookingQuoteCommercialTerms(snapshot)!;
    expect(terms).toEqual({
      kind: 'booking-commercial-terms-v1',
      currency: 'PLN',
      timezone: 'Europe/Warsaw',
      payment: 'deposit',
      totalMinor: 900,
      depositMinor: 200,
      confirmationPaymentMinor: 200,
      balanceMinor: 700,
      depositDueWithinHours: 48,
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });
    expect(isBookingPublicCommercialTerms(terms)).toBe(true);
    expect(projectBookingQuoteCommercialTerms(legacy)).toBeUndefined();
    expect(serializeBookingQuoteSnapshotV2(snapshot)).toEqual(before);
  });
  it.each(['full', 'on-confirmation'] as const)(
    'requires full confirmation for %s',
    (mode) => {
      const { snapshot } = quote(
        900,
        mode === 'full' ? 'full' : 'deposit',
        mode === 'on-confirmation'
          ? { balanceDue: { mode: 'on-confirmation' } }
          : {}
      );
      expect(projectBookingQuoteCommercialTerms(snapshot)).toMatchObject({
        depositMinor: 200,
        confirmationPaymentMinor: 900,
        balanceMinor: 0
      });
    }
  );
  it('retains schedule BigInt half-up arithmetic including a safe-integer boundary', () => {
    for (const [total, basisPoints, expected] of [
      [901, 5_000, 451],
      [899, 5_000, 450],
      [Number.MAX_SAFE_INTEGER, 5_000, 4_503_599_627_370_496]
    ]) {
      const { snapshot } = quote(total, 'deposit', {
        deposit: { mode: 'basis-points', basisPoints, dueWithinHours: 24 }
      });
      expect(projectBookingQuoteCommercialTerms(snapshot)?.depositMinor).toBe(
        expected
      );
      expect(
        bookingPaymentScheduleDepositAmount(total, snapshot.reservationPolicy)
      ).toBe(expected);
    }
  });
  it.each(['deposit', 'full'] as const)(
    'projects no-deposit %s without a deadline',
    (payment) => {
      const { snapshot } = quote(900, payment, { deposit: { mode: 'none' } });
      expect(projectBookingQuoteCommercialTerms(snapshot)).toMatchObject({
        depositMinor: 0,
        confirmationPaymentMinor: payment === 'full' ? 900 : 0,
        balanceMinor: payment === 'full' ? 0 : 900
      });
      expect(
        isBookingPublicCommercialTerms(
          projectBookingQuoteCommercialTerms(snapshot)
        )
      ).toBe(true);
      expect(projectBookingQuoteCommercialTerms(snapshot)).not.toHaveProperty(
        'depositDueWithinHours'
      );
    }
  );
  it('rejects zero/over-total deposits and unsafe quote totals without clamping', () => {
    for (const payment of ['deposit', 'full'] as const) {
      for (const amountMinor of [0, 901]) {
        const accepted = quote(900, payment, {
          deposit: { mode: 'fixed-minor', amountMinor, dueWithinHours: 24 }
        }).snapshot;
        expect(() => projectBookingQuoteCommercialTerms(accepted)).toThrow(
          BookingQuoteCommercialTermsError
        );
        try {
          projectBookingQuoteCommercialTerms(accepted);
        } catch (error) {
          expect(error).toMatchObject({
            code: 'unschedulable-payment-amounts'
          });
        }
      }
    }
    expect(() =>
      projectBookingQuoteCommercialTerms(
        quote(1, 'full', {
          deposit: { mode: 'basis-points', basisPoints: 1, dueWithinHours: 24 }
        }).snapshot
      )
    ).toThrow(BookingQuoteCommercialTermsError);
    const { snapshot } = quote();
    expect(() =>
      projectBookingQuoteCommercialTerms({
        ...snapshot,
        evaluation: {
          ...snapshot.evaluation,
          grandTotalMinor: Number.MAX_SAFE_INTEGER + 1
        }
      })
    ).toThrow();
    expect(() =>
      bookingPaymentScheduleDepositAmount(Number.MAX_SAFE_INTEGER, {
        ...snapshot.reservationPolicy,
        deposit: {
          mode: 'basis-points',
          basisPoints: 10_001,
          dueWithinHours: 24
        }
      })
    ).toThrow(/overflow/u);
  });
  it('omits only incompatible unused deposit rules from valid full-quote display', () => {
    for (const deposit of [
      { mode: 'fixed-minor' as const, amountMinor: 0, dueWithinHours: 24 },
      { mode: 'fixed-minor' as const, amountMinor: 901, dueWithinHours: 24 },
      { mode: 'basis-points' as const, basisPoints: 1, dueWithinHours: 24 }
    ]) {
      expect(
        projectBookingQuoteCommercialTermsForDisplay(
          quote(900, 'full', { deposit }).snapshot
        )
      ).toBeUndefined();
      expect(() =>
        projectBookingQuoteCommercialTermsForDisplay(
          quote(900, 'deposit', { deposit }).snapshot
        )
      ).toThrow(BookingQuoteCommercialTermsError);
    }
    expect(
      projectBookingQuoteCommercialTermsForDisplay(
        quote(900, 'full', { deposit: { mode: 'none' } }).snapshot
      )
    ).toMatchObject({ confirmationPaymentMinor: 900, balanceMinor: 0 });
    const { snapshot } = quote(900, 'full');
    expect(() =>
      projectBookingQuoteCommercialTermsForDisplay({
        ...snapshot,
        evaluation: {
          ...snapshot.evaluation,
          grandTotalMinor: Number.MAX_SAFE_INTEGER + 1
        }
      })
    ).toThrow();
  });
  it('states a price agreed before the first payment', () => {
    const { snapshot } = quote(900, 'deposit');
    const booked = projectBookingQuoteCommercialTermsForDisplay(snapshot)!;
    const paid = booked.confirmationPaymentMinor;
    expect(projectBookingQuoteCommercialTermsForDisplay(snapshot, 800)).toEqual(
      { ...booked, totalMinor: 800, balanceMinor: 800 - paid }
    );
    // The first payment is never lowered, so a smaller total is an error.
    expect(() =>
      projectBookingQuoteCommercialTermsForDisplay(snapshot, paid - 1)
    ).toThrow();
  });
  it('projects retain-confirmation-deposit without private security-policy fields', () => {
    const { snapshot } = quote(900, 'deposit', {
      cancellation: { mode: 'retain-confirmation-deposit' },
      securityDeposit: {
        mode: 'fixed-minor',
        amountMinor: 100,
        collection: 'manual-on-arrival',
        returnWithinDays: 7
      }
    });
    const terms = projectBookingQuoteCommercialTerms(snapshot)!;
    expect(terms.cancellation).toEqual({ mode: 'retain-confirmation-deposit' });
    expect(terms).not.toHaveProperty('securityDeposit');
    expect(isBookingPublicCommercialTerms(terms)).toBe(true);
  });
  it('clones and freezes all nested cancellation and balance data', () => {
    const { snapshot } = quote(900, 'deposit', {
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 7, refundBasisPoints: 10_000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    });
    const terms = projectBookingQuoteCommercialTerms(snapshot)!;
    expect(terms.balanceDue).not.toBe(snapshot.reservationPolicy.balanceDue);
    expect(terms.cancellation).not.toBe(
      snapshot.reservationPolicy.cancellation
    );
    expect(Object.isFrozen(terms)).toBe(true);
    expect(Object.isFrozen(terms.balanceDue)).toBe(true);
    if (
      terms.cancellation.mode !== 'tiered' ||
      snapshot.reservationPolicy.cancellation.mode !== 'tiered'
    )
      throw new Error('fixture');
    expect(terms.cancellation.tiers).not.toBe(
      snapshot.reservationPolicy.cancellation.tiers
    );
    expect(terms.cancellation.tiers[0]).not.toBe(
      snapshot.reservationPolicy.cancellation.tiers[0]
    );
    expect(Object.isFrozen(terms.cancellation.tiers)).toBe(true);
    expect(Object.isFrozen(terms.cancellation.tiers[0])).toBe(true);
  });
  it('rejects malformed sums, private fields, getters, symbols and tier shapes without invoking getters', () => {
    const terms = projectBookingQuoteCommercialTerms(quote().snapshot)!;
    let invoked = false;
    const accessor = { ...terms };
    Object.defineProperty(accessor, 'totalMinor', {
      enumerable: true,
      get: () => {
        invoked = true;
        return 900;
      }
    });
    for (const value of [
      { ...terms, balanceMinor: 701 },
      { ...terms, policyId: 'private' },
      { ...terms, [Symbol('private')]: 1 },
      accessor,
      { ...terms, timezone: 'Unsupported/Zone' },
      { ...terms, balanceDue: { mode: 'on-arrival', daysBeforeArrival: 1 } },
      { ...terms, cancellation: { mode: 'non-refundable', tiers: [] } },
      {
        ...terms,
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 10_001 }]
        }
      }
    ])
      expect(isBookingPublicCommercialTerms(value)).toBe(false);
    expect(invoked).toBe(false);
  });
});
