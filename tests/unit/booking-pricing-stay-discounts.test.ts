import { describe, expect, it, vi } from 'vitest';
import {
  evaluateBookingPricing,
  type BookingPricingPlan,
  type BookingPricingRule
} from '@carlinacms/module-booking/pricing';
import { validateBookingPricingPublication } from '@carlinacms/module-booking/server/pricing-validation';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type {
  BookingRepository,
  BookingNormalizedPricingRule
} from '@carlinacms/module-booking/server/contracts';
import {
  evaluatorPlan,
  pricingDetail
} from '../../packages/modules/booking/src/server/repository-internals/catalog-projections';
import {
  createBookingQuoteSnapshot,
  serializeBookingQuoteSnapshot,
  rehydrateBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2,
  rehydrateBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  createBookingReservationPolicySnapshot,
  bookingReservationPolicySnapshotHash
} from '@carlinacms/module-booking/server/reservation-policy';

const identity = { version: 2, priority: 0 };
const base: BookingPricingRule = {
  ...identity,
  id: 'base',
  kind: 'nightly-base',
  rateMinor: 10_000
};
const tier = (
  minimumNights = 7,
  basisPoints = 800,
  priority = 0,
  id = `tier-${minimumNights}`
): BookingPricingRule => ({
  ...identity,
  id,
  kind: 'length-of-stay-discount',
  minimumNights,
  basisPoints,
  priority
});
const exclusion = (
  startDate: string,
  endDate: string,
  id = 'holiday'
): BookingPricingRule => ({
  ...identity,
  id,
  kind: 'stay-discount-exclusion',
  startDate,
  endDate
});
const plan = (rules: readonly BookingPricingRule[]): BookingPricingPlan => ({
  id: 'plan',
  version: 3,
  resourceId: 'resource',
  currency: 'PLN',
  rules: [base, ...rules]
});
const request = (
  nights = 7,
  payment: 'deposit' | 'full' = 'deposit',
  pets = 0
) => ({
  resourceId: 'resource',
  timezone: 'UTC',
  currency: 'PLN',
  arrival: '2026-06-01',
  departure: new Date(Date.UTC(2026, 5, 1 + nights)).toISOString().slice(0, 10),
  adults: 3,
  children: 0,
  pets,
  payment
});
function price(
  rules: readonly BookingPricingRule[],
  nights = 7,
  payment: 'deposit' | 'full' = 'deposit',
  pets = 0
) {
  const result = evaluateBookingPricing(
    plan(rules),
    request(nights, payment, pets)
  );
  if (!result.ok) throw new Error(result.code);
  return result.value;
}

describe('Booking length-of-stay discounts', () => {
  it.each([
    [6, 0],
    [7, 800],
    [13, 800],
    [14, 1600],
    [20, 1600],
    [21, 2500],
    [29, 2500],
    [30, 3000]
  ])('selects one tier for %i nights', (nights, basisPoints) => {
    const value = price(
      [tier(), tier(14, 1600), tier(21, 2500), tier(30, 3000)],
      nights
    );
    expect(value.discountTotalMinor).toBe(nights * basisPoints);
    expect(
      value.lineItems.filter((line) => line.category === 'discount')
    ).toHaveLength(basisPoints ? 1 : 0);
    if (basisPoints)
      expect(value.lineItems.at(-1)).toMatchObject({
        code: 'length-of-stay-discount',
        ruleVersion: 2
      });
  });

  it('discounts mixed-season accommodation once and leaves all extras unchanged', () => {
    const extras: BookingPricingRule[] = [
      {
        ...identity,
        id: 'season',
        kind: 'nightly-season',
        startDate: '2026-06-03',
        endDate: '2026-06-06',
        rateMinor: 20_000
      },
      {
        ...identity,
        id: 'clean',
        kind: 'cleaning-fee',
        basis: 'per-stay',
        amountMinor: 5000
      },
      {
        ...identity,
        id: 'guest',
        kind: 'occupancy-surcharge',
        basis: 'per-night',
        includedGuests: 2,
        amountMinor: 1000
      },
      {
        ...identity,
        id: 'pet',
        kind: 'pet-surcharge',
        basis: 'per-night',
        amountMinor: 500
      }
    ];
    const value = price([...extras, tier()], 7, 'deposit', 2);
    expect(value.accommodationTotalMinor).toBe(100_000);
    expect(value.discountTotalMinor).toBe(8000);
    expect(value.mandatoryFeesTotalMinor).toBe(19_000);
    expect(value.grandTotalMinor).toBe(111_000);
    expect(
      value.lineItems.filter((line) => line.category === 'mandatory-fee')
    ).toEqual(
      price(extras, 7, 'deposit', 2).lineItems.filter(
        (line) => line.category === 'mandatory-fee'
      )
    );
  });

  it.each([
    ['2026-06-08', '2026-06-09', false], // departure boundary
    ['2026-05-31', '2026-06-01', false], // exclusion end = arrival
    ['2026-06-01', '2026-06-02', true],
    ['2026-06-07', '2026-06-08', true],
    ['2026-05-31', '2026-06-02', true],
    ['2026-06-07', '2026-06-09', true],
    ['2026-05-01', '2026-07-01', true]
  ])('uses half-open exclusion %s to %s', (startDate, endDate, excluded) => {
    const value = price([tier(), exclusion(startDate, endDate)]);
    expect(value.discountTotalMinor).toBe(excluded ? 0 : 5600);
    expect(
      value.traces.find((trace) => trace.category === 'stay-discount-exclusion')
        ?.facts.overlapsStay
    ).toBe(excluded);
    expect(
      value.traces.find((trace) => trace.category === 'length-of-stay-discount')
        ?.facts.excluded
    ).toBe(excluded);
  });

  it('allows overlapping exclusions and suppresses all tiers for the whole stay', () => {
    const rules = [
      tier(),
      tier(14, 1600),
      exclusion('2026-06-10', '2026-06-12'),
      exclusion('2026-06-11', '2026-06-13', 'other')
    ];
    const value = price(rules, 14);
    expect(value.discountTotalMinor).toBe(0);
    expect(
      value.traces
        .filter((trace) => trace.category === 'length-of-stay-discount')
        .every((trace) => trace.facts.excluded && !trace.facts.selected)
    ).toBe(true);
    expect(
      validateBookingPricingPublication({ rules: plan(rules).rules })
    ).toEqual({ ok: true });
  });

  it('uses priority only among the greatest eligible threshold, and fails ties', () => {
    expect(
      price(
        [tier(7, 9000, 99), tier(14, 1600, 1), tier(14, 2000, 2, 'best')],
        14
      ).discountTotalMinor
    ).toBe(28_000);
    expect(
      evaluateBookingPricing(
        plan([tier(), tier(7, 900, 0, 'duplicate')]),
        request()
      )
    ).toMatchObject({
      ok: false,
      code: 'ambiguous-rule',
      ruleIds: ['duplicate', 'tier-7']
    });
    expect(
      validateBookingPricingPublication({
        rules: plan([tier(), tier(7, 900, 0, 'duplicate')]).rules
      })
    ).toMatchObject({ ok: false });
    expect(
      validateBookingPricingPublication({
        rules: plan([tier(), tier(14, 1600)]).rules
      })
    ).toEqual({ ok: true });
  });

  it.each([
    [5000, 'length-of-stay-discount', 5600],
    [5600, 'length-of-stay-discount', 5600],
    [7000, 'full-payment-discount', 7000]
  ])(
    'chooses the larger discount without stacking, full amount %i',
    (amountMinor, code, expected) => {
      const full: BookingPricingRule = {
        ...identity,
        id: 'full',
        kind: 'full-payment-discount',
        mode: 'fixed-minor',
        amountMinor
      };
      const value = price([tier(), full], 7, 'full');
      expect(value.discountTotalMinor).toBe(expected);
      expect(
        value.lineItems.filter((line) => line.category === 'discount')
      ).toEqual([
        expect.objectContaining({
          code,
          amountMinor: expected,
          ruleId: code === 'full-payment-discount' ? 'full' : 'tier-7',
          ruleVersion: 2
        })
      ]);
      expect(value.traces.filter((trace) => trace.facts.selected)).toHaveLength(
        1
      );
      expect(price([tier(), full], 7, 'deposit').discountTotalMinor).toBe(5600);
    }
  );

  it('preserves full-payment percentage subtotal semantics, including when LOS is excluded', () => {
    const rules: BookingPricingRule[] = [
      {
        ...identity,
        id: 'clean',
        kind: 'cleaning-fee',
        basis: 'per-stay',
        amountMinor: 30_000
      },
      {
        ...identity,
        id: 'full',
        kind: 'full-payment-discount',
        mode: 'basis-points',
        basisPoints: 1000
      }
    ];
    expect(price([...rules, tier()], 7, 'full').discountTotalMinor).toBe(
      10_000
    );
    expect(
      price(
        [...rules, tier(), exclusion('2026-06-02', '2026-06-03')],
        7,
        'full'
      ).discountTotalMinor
    ).toBe(10_000);
  });

  it('rounds the aggregate half penny up using BigInt, allows computed zero, and rejects overflow', () => {
    const single = plan([tier(1, 5000)]);
    const value = evaluateBookingPricing(
      { ...single, rules: [{ ...base, rateMinor: 1 }, tier(1, 5000)] },
      request(1)
    );
    expect(value).toMatchObject({ ok: true, value: { discountTotalMinor: 1 } });
    const zero = evaluateBookingPricing(
      { ...single, rules: [{ ...base, rateMinor: 0 }, tier(1, 5000)] },
      request(1)
    );
    expect(zero).toMatchObject({ ok: true, value: { discountTotalMinor: 0 } });
    if (zero.ok)
      expect(
        zero.value.lineItems.filter((line) => line.category === 'discount')
      ).toHaveLength(0);
    expect(
      evaluateBookingPricing(
        {
          ...single,
          rules: [
            { ...base, rateMinor: Number.MAX_SAFE_INTEGER },
            tier(1, 10_000)
          ]
        },
        request(2)
      )
    ).toMatchObject({ ok: false, code: 'overflow' });
    const large = evaluateBookingPricing(
      {
        ...single,
        rules: [{ ...base, rateMinor: Number.MAX_SAFE_INTEGER }, tier(1, 9999)]
      },
      request(1)
    );
    expect(large).toMatchObject({
      ok: true,
      value: {
        discountTotalMinor: Number(
          (BigInt(Number.MAX_SAFE_INTEGER) * 9999n + 5000n) / 10000n
        )
      }
    });
  });

  it.each([
    { ...tier(), minimumNights: 0 },
    { ...tier(), minimumNights: 3661 },
    { ...tier(), minimumNights: 1.5 },
    { ...tier(), basisPoints: 0 },
    { ...tier(), basisPoints: 10001 },
    { ...tier(), basisPoints: 1.5 },
    { ...tier(), amountMinor: 100 },
    { ...exclusion('2026-02-30', '2026-03-01') },
    exclusion('2026-06-02', '2026-06-02'),
    exclusion('2026-06-03', '2026-06-02'),
    { ...exclusion('2026-06-01', '2026-06-03'), weekdays: [1] }
  ])('rejects invalid new rule %j in evaluation and publication', (rule) => {
    expect(
      evaluateBookingPricing(plan([rule as BookingPricingRule]), request())
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      validateBookingPricingPublication({
        rules: plan([rule as BookingPricingRule]).rules
      })
    ).toMatchObject({ ok: false });
  });

  it('normalizes strict service ingress and projects exact persisted identities', async () => {
    const replacePricingPlanRules = vi.fn(
      async (
        _planId: string,
        rules: readonly BookingNormalizedPricingRule[]
      ) => ({
        kind: 'ok' as const,
        value: { id: 'plan', rules },
        replayed: false
      })
    );
    const service = createBookingAdminService({
      database: {} as never,
      repository: { replacePricingPlanRules } as unknown as BookingRepository,
      clock: { now: () => new Date('2026-01-01T00:00:00Z') },
      idFactory: { next: () => 'new-id' }
    });
    const inputs = [
      {
        kind: 'length-of-stay-discount',
        priority: 0,
        minimumNights: 7,
        basisPoints: 800
      },
      {
        kind: 'stay-discount-exclusion',
        priority: 0,
        startDate: '2026-06-01',
        endDate: '2026-06-03'
      }
    ];
    const actor = {
      userId: 'admin',
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    expect(
      await service.replacePricingPlanRules(
        { planId: 'plan', lockVersion: 1, rules: inputs },
        'request',
        actor
      )
    ).toMatchObject({ ok: true });
    expect(replacePricingPlanRules.mock.calls[0][1]).toEqual(inputs);
    for (const invalid of [
      { ...inputs[0], basisPoints: 0 },
      { ...inputs[0], minimumNights: 3661 },
      { ...inputs[0], id: 'caller' },
      { ...inputs[1], startDate: '2026-02-30' },
      { ...inputs[1], endDate: inputs[1].startDate },
      { ...inputs[1], amountMinor: 5 }
    ]) {
      expect(
        await service.replacePricingPlanRules(
          { planId: 'plan', lockVersion: 1, rules: [invalid] },
          'invalid-request',
          actor
        )
      ).toMatchObject({ ok: false, code: 'invalid-input' });
    }
    const now = new Date('2026-01-01T00:00:00Z');
    const detail = pricingDetail(
      {
        id: 'plan',
        resourceId: 'resource',
        label: 'Standard',
        currency: 'PLN',
        state: 'draft',
        lockVersion: 3,
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
        retiredAt: null,
        activeResourceId: null
      },
      inputs.map((input, index) => ({
        id: `rule-${index}`,
        planId: 'plan',
        lockVersion: 4,
        rateMinor: null,
        startDate: null,
        endDate: null,
        overrideDate: null,
        weekdayMask: null,
        basis: null,
        amountMinor: null,
        minGuests: null,
        maxGuests: null,
        includedGuests: null,
        minimumNights: null,
        dateMatch: null,
        discountMode: null,
        basisPoints: null,
        createdAt: now,
        updatedAt: now,
        ...input
      }))
    );
    expect(evaluatorPlan(detail).rules).toEqual(
      inputs.map((input, index) => ({
        id: `rule-${index}`,
        version: 4,
        ...input
      }))
    );
  });

  it('preserves the historical full-payment canonical hash without new rule kinds', () => {
    // Generated with evaluator source at 7c7edcfcc15c362a9062f52ed56a95d39a3d02f4.
    const rules: BookingPricingRule[] = [
      {
        ...identity,
        id: 'clean',
        kind: 'cleaning-fee',
        basis: 'per-stay',
        amountMinor: 5000
      },
      {
        ...identity,
        id: 'full',
        kind: 'full-payment-discount',
        mode: 'basis-points',
        basisPoints: 1000
      }
    ];
    const resource = {
      id: 'resource',
      version: 1,
      code: 'resource',
      label: 'Resource',
      timezone: 'UTC',
      currency: 'PLN'
    };
    const snapshot = createBookingQuoteSnapshot(
      resource,
      plan(rules),
      'Standard',
      price(rules, 7, 'full')
    );
    expect(serializeBookingQuoteSnapshot(snapshot).hash).toBe(
      '7d17742fbfca4c9946b4655ee393b0c1c794dd9e08c89d11876eb8f089c202a5'
    );
  });

  it('round trips both immutable quote versions and rejects malformed new stored rules/traces', () => {
    const pricingPlan = plan([tier(), exclusion('2026-12-24', '2026-12-28')]);
    const result = price(pricingPlan.rules.slice(1));
    const resource = {
      id: 'resource',
      version: 1,
      code: 'resource',
      label: 'Resource',
      timezone: 'UTC',
      currency: 'PLN'
    };
    const snapshot = createBookingQuoteSnapshot(
      resource,
      pricingPlan,
      'Standard',
      result
    );
    const serialized = serializeBookingQuoteSnapshot(snapshot);
    const header: Parameters<typeof rehydrateBookingQuoteSnapshot>[1] = {
      resourceVersion: resource.version,
      resourceCode: resource.code,
      resourceLabel: resource.label,
      resourceTimezone: resource.timezone,
      resourceCurrency: resource.currency,
      pricingPlanId: pricingPlan.id,
      pricingPlanVersion: pricingPlan.version,
      evaluatorVersion: result.evaluatorVersion,
      snapshotVersion: snapshot.snapshotVersion,
      snapshotHash: serialized.hash,
      ...result.request,
      accommodationTotalMinor: result.accommodationTotalMinor,
      mandatoryFeesTotalMinor: result.mandatoryFeesTotalMinor,
      discountTotalMinor: result.discountTotalMinor,
      grandTotalMinor: result.grandTotalMinor
    };
    expect(
      rehydrateBookingQuoteSnapshot(JSON.parse(serialized.json), header)
    ).toEqual(snapshot);
    const policy = createBookingReservationPolicySnapshot({
      id: 'policy',
      version: 1,
      resourceId: 'resource',
      label: 'Standard',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });
    const v2 = createBookingQuoteSnapshotV2(
      resource,
      pricingPlan,
      'Standard',
      result,
      policy
    );
    const serializedV2 = serializeBookingQuoteSnapshotV2(v2);
    expect(
      rehydrateBookingQuoteSnapshotV2(JSON.parse(serializedV2.json), {
        ...header,
        snapshotVersion: v2.snapshotVersion,
        snapshotHash: serializedV2.hash,
        reservationPolicyId: policy.id,
        reservationPolicyVersion: policy.version,
        reservationPolicyHash: bookingReservationPolicySnapshotHash(policy)
      })
    ).toEqual(v2);
    for (const malformed of [
      { ...tier(), basisPoints: 0 },
      { ...tier(), minimumNights: 3661 },
      { ...tier(), mode: 'basis-points' },
      exclusion('2026-02-30', '2026-03-01')
    ]) {
      expect(() =>
        serializeBookingQuoteSnapshot({
          ...snapshot,
          pricingPlan: {
            ...snapshot.pricingPlan,
            rules: [base, malformed as BookingPricingRule]
          }
        })
      ).toThrow();
    }
    expect(() =>
      serializeBookingQuoteSnapshot({
        ...snapshot,
        evaluation: {
          ...result,
          traces: [{ ...result.traces[0], category: 'unknown' as never }]
        }
      })
    ).toThrow();
  });
});
