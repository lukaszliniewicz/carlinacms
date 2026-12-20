import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';
import {
  assessBookingCancellationPolicy,
  BOOKING_CANCELLATION_EVALUATOR_VERSION
} from '@carlinacms/module-booking/server/cancellation-policy';
import {
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';
import {
  bookingQuoteSnapshotHashV2,
  createBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

type Cancellation =
  | { readonly mode: 'retain-confirmation-deposit' }
  | { readonly mode: 'non-refundable' }
  | {
      readonly mode: 'tiered';
      readonly refundBasis: 'amount-paid';
      readonly tiers: readonly {
        readonly minimumDaysBeforeArrival: number;
        readonly refundBasisPoints: number;
      }[];
    };

function nextDate(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

function fixture(
  options: {
    arrival?: string;
    currency?: string;
    departure?: string;
    rateMinor?: number;
    timezone?: string;
    cancellation?: Cancellation;
    deposit?:
      | {
          readonly mode: 'fixed-minor';
          readonly amountMinor: number;
          readonly dueWithinHours: number;
        }
      | {
          readonly mode: 'basis-points';
          readonly basisPoints: number;
          readonly dueWithinHours: number;
        };
  } = {}
) {
  const arrival = options.arrival ?? '2026-09-20';
  const departure = options.departure ?? nextDate(arrival, 1);
  const resource = {
    id: 'resource-synthetic',
    version: 1,
    code: 'synthetic-resource',
    label: 'Synthetic resource',
    timezone: options.timezone ?? 'Europe/Warsaw',
    currency: options.currency ?? 'PLN'
  } as const;
  const plan = {
    id: 'plan-synthetic',
    resourceId: resource.id,
    version: 1,
    currency: resource.currency,
    rules: [
      {
        id: 'nightly',
        version: 1,
        priority: 0,
        kind: 'nightly-base' as const,
        rateMinor: options.rateMinor ?? 10_000
      }
    ]
  } as const;
  const evaluation = evaluateBookingPricing(plan, {
    resourceId: resource.id,
    timezone: resource.timezone,
    currency: resource.currency,
    arrival,
    departure,
    adults: 1,
    children: 0,
    pets: 0,
    payment: 'full'
  });
  if (!evaluation.ok)
    throw new Error(`pricing fixture failed: ${evaluation.code}`);

  const cancellation = options.cancellation ?? {
    mode: 'tiered' as const,
    refundBasis: 'amount-paid' as const,
    tiers: [
      { minimumDaysBeforeArrival: 30, refundBasisPoints: 10_000 },
      { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
    ]
  };
  const policy = createBookingReservationPolicySnapshot({
    id: 'policy-synthetic',
    resourceId: resource.id,
    version: 2,
    label: 'Synthetic policy',
    deposit: options.deposit ?? { mode: 'none' },
    ...(cancellation.mode === 'retain-confirmation-deposit'
      ? { securityDeposit: { mode: 'none' as const } }
      : {}),
    balanceDue: { mode: 'on-arrival' },
    cancellation
  });
  const snapshot = createBookingQuoteSnapshotV2(
    resource,
    plan,
    'Synthetic plan',
    evaluation.value,
    policy
  );
  const hash = bookingQuoteSnapshotHashV2(snapshot);
  const legacySnapshot = createBookingQuoteSnapshot(
    resource,
    plan,
    'Synthetic plan',
    evaluation.value
  );
  return {
    resource,
    plan,
    evaluation: evaluation.value,
    policy,
    snapshot,
    hash,
    legacySnapshot
  };
}

function inputFor(
  value: ReturnType<typeof fixture>,
  overrides: Partial<{
    quoteSnapshot: unknown;
    quoteSnapshotHash: string;
    evaluatedAt: string;
    amountPaidMinor: number;
    currency: string;
  }> = {}
) {
  return {
    quoteSnapshot: value.snapshot as unknown,
    quoteSnapshotHash: value.hash,
    evaluatedAt: '2026-09-10T12:34:56.789Z',
    amountPaidMinor: 1_001,
    currency: value.resource.currency,
    ...overrides
  };
}

function successfulValue(
  result: ReturnType<typeof assessBookingCancellationPolicy>
) {
  if (!result.ok) throw new Error(`assessment failed: ${result.code}`);
  return result.value;
}

describe('booking cancellation policy assessment', () => {
  it('selects the first qualifying descending tier with inclusive cutoffs', () => {
    const value = fixture({
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 10, refundBasisPoints: 10_000 },
          { minimumDaysBeforeArrival: 5, refundBasisPoints: 5_000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    });
    const exactTen = successfulValue(
      assessBookingCancellationPolicy(
        inputFor(value, { evaluatedAt: '2026-09-10T00:00:00.000Z' })
      )
    );
    const adjacentNine = successfulValue(
      assessBookingCancellationPolicy(
        inputFor(value, { evaluatedAt: '2026-09-11T00:00:00.000Z' })
      )
    );
    const exactFive = successfulValue(
      assessBookingCancellationPolicy(
        inputFor(value, { evaluatedAt: '2026-09-15T00:00:00.000Z' })
      )
    );
    const adjacentFour = successfulValue(
      assessBookingCancellationPolicy(
        inputFor(value, { evaluatedAt: '2026-09-16T00:00:00.000Z' })
      )
    );

    expect(exactTen).toMatchObject({
      daysBeforeArrival: 10,
      refundBasisPoints: 10_000,
      matchedTier: { minimumDaysBeforeArrival: 10 }
    });
    expect(adjacentNine).toMatchObject({
      daysBeforeArrival: 9,
      refundBasisPoints: 5_000,
      matchedTier: { minimumDaysBeforeArrival: 5 }
    });
    expect(exactFive).toMatchObject({
      daysBeforeArrival: 5,
      refundBasisPoints: 5_000,
      matchedTier: { minimumDaysBeforeArrival: 5 }
    });
    expect(adjacentFour).toMatchObject({
      daysBeforeArrival: 4,
      refundBasisPoints: 0,
      matchedTier: { minimumDaysBeforeArrival: 0 }
    });
  });

  it('uses arrival day zero, handles non-refundable and full/zero percentages, and rejects dates after arrival', () => {
    const tiered = fixture({
      arrival: '2026-09-20',
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 10_000 }]
      }
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(tiered, { evaluatedAt: '2026-09-20T00:00:00.000Z' })
        )
      ).daysBeforeArrival
    ).toBe(0);
    expect(
      assessBookingCancellationPolicy(
        inputFor(tiered, { evaluatedAt: '2026-09-21T00:00:00.000Z' })
      )
    ).toEqual({ ok: false, code: 'unsupported-date' });

    const nonRefundable = fixture({ cancellation: { mode: 'non-refundable' } });
    expect(
      successfulValue(assessBookingCancellationPolicy(inputFor(nonRefundable)))
    ).toMatchObject({
      refundBasisPoints: 0,
      matchedTier: null,
      policyRefundMinor: 0,
      policyRetainedMinor: 1_001
    });
    expect(
      successfulValue(assessBookingCancellationPolicy(inputFor(tiered)))
    ).toMatchObject({
      refundBasisPoints: 10_000,
      policyRefundMinor: 1_001,
      policyRetainedMinor: 0
    });

    const nonRefundableAfterArrival = fixture({
      cancellation: { mode: 'non-refundable' }
    });
    expect(
      assessBookingCancellationPolicy(
        inputFor(nonRefundableAfterArrival, {
          evaluatedAt: '2026-09-21T00:00:00.000Z'
        })
      )
    ).toEqual({ ok: false, code: 'unsupported-date' });
  });

  it('rounds odd minor units half-up and stays exact near the safe-integer limit', () => {
    const half = fixture({
      rateMinor: 2_000,
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 5_000 }]
      }
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(half, { amountPaidMinor: 1_001 })
        )
      ).policyRefundMinor
    ).toBe(501);
    expect(
      successfulValue(
        assessBookingCancellationPolicy(inputFor(half, { amountPaidMinor: 1 }))
      ).policyRefundMinor
    ).toBe(1);
    expect(
      successfulValue(
        assessBookingCancellationPolicy(inputFor(half, { amountPaidMinor: 0 }))
      ).policyRefundMinor
    ).toBe(0);

    const maximum = fixture({
      rateMinor: MAX_SAFE,
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 5_000 }]
      }
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(maximum, { amountPaidMinor: MAX_SAFE })
        )
      ).policyRefundMinor
    ).toBe(4_503_599_627_370_496);
    const full = fixture({
      rateMinor: MAX_SAFE,
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 10_000 }]
      }
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(full, { amountPaidMinor: MAX_SAFE })
        )
      ).policyRefundMinor
    ).toBe(MAX_SAFE);
  });

  it.each([
    ['Europe/Warsaw', '2026-05-31T23:30:00.000Z', '2026-06-01', 1],
    ['America/New_York', '2026-05-31T23:30:00.000Z', '2026-05-31', 2],
    ['Pacific/Kiritimati', '2026-05-31T23:30:00.000Z', '2026-06-01', 1]
  ])(
    'derives the local Gregorian date in %s across UTC midnight',
    (timezone, evaluatedAt, expectedDate, days) => {
      const value = fixture({ arrival: '2026-06-02', timezone });
      expect(
        successfulValue(
          assessBookingCancellationPolicy(inputFor(value, { evaluatedAt }))
        )
      ).toMatchObject({
        localDate: expectedDate,
        daysBeforeArrival: days
      });
    }
  );

  it('counts civil days across both Warsaw DST transitions and leap day', () => {
    const spring = fixture({
      arrival: '2026-03-30',
      timezone: 'Europe/Warsaw'
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(spring, { evaluatedAt: '2026-03-28T23:30:00.000Z' })
        )
      )
    ).toMatchObject({
      localDate: '2026-03-29',
      daysBeforeArrival: 1
    });

    const autumn = fixture({
      arrival: '2026-10-26',
      timezone: 'Europe/Warsaw'
    });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(autumn, { evaluatedAt: '2026-10-24T22:30:00.000Z' })
        )
      )
    ).toMatchObject({
      localDate: '2026-10-25',
      daysBeforeArrival: 1
    });

    const leapDay = fixture({ arrival: '2024-03-01', timezone: 'UTC' });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(leapDay, { evaluatedAt: '2024-02-29T23:59:59.999Z' })
        )
      )
    ).toMatchObject({
      localDate: '2024-02-29',
      daysBeforeArrival: 1
    });
  });

  it('returns stable quote and policy evidence without freezing or changing caller inputs', () => {
    const value = fixture();
    const mutableSnapshot = structuredClone(value.snapshot);
    const input = inputFor(value, { quoteSnapshot: mutableSnapshot });
    const inputBefore = structuredClone(input);
    const first = assessBookingCancellationPolicy(input);
    const second = assessBookingCancellationPolicy(input);

    expect(first).toEqual(second);
    expect(JSON.stringify(input)).toBe(JSON.stringify(inputBefore));
    expect(Object.isFrozen(input)).toBe(false);
    expect(Object.isFrozen(mutableSnapshot)).toBe(false);
    expect(Object.isFrozen(mutableSnapshot.resource)).toBe(false);
    expect(first).toMatchObject({
      ok: true,
      value: {
        evaluatorVersion: BOOKING_CANCELLATION_EVALUATOR_VERSION,
        quoteSnapshotHash: value.hash,
        resourceId: value.resource.id,
        policyId: value.policy.id,
        policyVersion: value.policy.version,
        currency: 'PLN',
        arrival: '2026-09-20',
        timezone: 'Europe/Warsaw',
        evaluatedAt: '2026-09-10T12:34:56.789Z',
        localDate: '2026-09-10',
        daysBeforeArrival: 10,
        rounding: 'half-up'
      }
    });
    if (!first.ok) throw new Error('expected successful result');
    expect(first.value.policyHash).toBe(
      bookingReservationPolicySnapshotHash(value.policy)
    );
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.value)).toBe(true);
    expect(Object.isFrozen(first.value.matchedTier)).toBe(true);
    expect(
      first.value.policyRefundMinor + first.value.policyRetainedMinor
    ).toBe(first.value.amountPaidMinor);
  });

  it('rejects malformed input fields, own keys, money, time, currency, and overpayment', () => {
    const value = fixture();
    const base = inputFor(value);
    const invalidInputs: unknown[] = [
      null,
      { ...base, unexpected: true },
      { ...base, quoteSnapshotHash: 'A'.repeat(64) },
      { ...base, quoteSnapshotHash: 'f'.repeat(63) },
      { ...base, evaluatedAt: '2026-09-10T12:34:56Z' },
      { ...base, evaluatedAt: '2026-09-10T12:34:56.789+00:00' },
      { ...base, evaluatedAt: '2026-09-10T12:34:56.7800Z' },
      { ...base, evaluatedAt: '0999-09-10T12:34:56.789Z' },
      { ...base, evaluatedAt: '2026-02-30T12:34:56.789Z' },
      { ...base, amountPaidMinor: -1 },
      { ...base, amountPaidMinor: 1.5 },
      { ...base, amountPaidMinor: MAX_SAFE + 1 },
      { ...base, currency: 'pln' },
      { ...base, currency: 'EUR' },
      { ...base, amountPaidMinor: value.evaluation.grandTotalMinor + 1 }
    ];
    for (const invalid of invalidInputs)
      expect(assessBookingCancellationPolicy(invalid)).toEqual({
        ok: false,
        code: 'invalid-input'
      });
    expect(
      successfulValue(
        assessBookingCancellationPolicy(
          inputFor(value, { evaluatedAt: '2026-09-10T12:34:56.780Z' })
        )
      ).evaluatedAt
    ).toBe('2026-09-10T12:34:56.780Z');

    const accessorInput = { ...base };
    Object.defineProperty(accessorInput, 'currency', {
      enumerable: true,
      get: () => 'PLN'
    });
    expect(assessBookingCancellationPolicy(accessorInput)).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    const symbolInput = { ...base, [Symbol('unexpected')]: true };
    expect(assessBookingCancellationPolicy(symbolInput)).toEqual({
      ok: false,
      code: 'invalid-input'
    });
  });

  it('distinguishes unsupported quote versions from malformed and hash-corrupt v2 quotes', () => {
    const value = fixture();
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, { quoteSnapshot: value.legacySnapshot as unknown })
      )
    ).toEqual({
      ok: false,
      code: 'unsupported-quote'
    });
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, {
          quoteSnapshot: {
            ...value.snapshot,
            snapshotVersion: 'booking-quote-snapshot-v3'
          }
        })
      )
    ).toEqual({ ok: false, code: 'unsupported-quote' });

    const changed = structuredClone(value.snapshot);
    (changed.evaluation as { grandTotalMinor: number }).grandTotalMinor += 1;
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, { quoteSnapshot: changed })
      )
    ).toEqual({ ok: false, code: 'invalid-quote' });
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, { quoteSnapshotHash: '0'.repeat(64) })
      )
    ).toEqual({ ok: false, code: 'invalid-quote' });

    const unknownKey = { ...value.snapshot, extra: true };
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, { quoteSnapshot: unknownKey })
      )
    ).toEqual({ ok: false, code: 'invalid-quote' });
    const malformedPolicy = structuredClone(value.snapshot);
    (
      malformedPolicy.reservationPolicy.cancellation as { refundBasis?: string }
    ).refundBasis = 'grand-total';
    expect(
      assessBookingCancellationPolicy(
        inputFor(value, { quoteSnapshot: malformedPolicy })
      )
    ).toEqual({ ok: false, code: 'invalid-quote' });
  });

  it('rejects quote timezones Intl cannot convert and local dates outside supported years', () => {
    const usableZone = fixture({ timezone: 'UTC' });
    const unusableZone = {
      ...usableZone.snapshot,
      resource: { ...usableZone.snapshot.resource, timezone: 'Mars/Olympus' },
      evaluation: {
        ...usableZone.snapshot.evaluation,
        request: {
          ...usableZone.snapshot.evaluation.request,
          timezone: 'Mars/Olympus'
        }
      }
    };
    const unusableZoneHash = bookingQuoteSnapshotHashV2(unusableZone);
    expect(
      assessBookingCancellationPolicy(
        inputFor(usableZone, {
          quoteSnapshot: unusableZone,
          quoteSnapshotHash: unusableZoneHash
        })
      )
    ).toEqual({ ok: false, code: 'invalid-quote' });

    const belowSupported = fixture({
      arrival: '1000-01-02',
      timezone: 'Etc/GMT+12'
    });
    expect(
      assessBookingCancellationPolicy(
        inputFor(belowSupported, { evaluatedAt: '1000-01-01T00:00:00.000Z' })
      )
    ).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    const aboveSupported = fixture({
      arrival: '9999-12-30',
      departure: '9999-12-31',
      timezone: 'Pacific/Kiritimati'
    });
    expect(
      assessBookingCancellationPolicy(
        inputFor(aboveSupported, { evaluatedAt: '9999-12-31T23:59:59.999Z' })
      )
    ).toEqual({
      ok: false,
      code: 'invalid-input'
    });
  });

  it('keeps refunds bounded and conserved while monotonic in paid amount and tier percentage', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_SAFE }),
        fc.integer({ min: 0, max: MAX_SAFE }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        (paidA, paidB, percentA, percentB) => {
          const lowPercent = Math.min(percentA, percentB);
          const highPercent = Math.max(percentA, percentB);
          const value = fixture({
            rateMinor: MAX_SAFE,
            timezone: 'UTC',
            cancellation: {
              mode: 'tiered',
              refundBasis: 'amount-paid',
              tiers: [
                {
                  minimumDaysBeforeArrival: 30,
                  refundBasisPoints: highPercent
                },
                { minimumDaysBeforeArrival: 0, refundBasisPoints: lowPercent }
              ]
            }
          });
          const paidLow = Math.min(paidA, paidB);
          const paidHigh = Math.max(paidA, paidB);
          const early = successfulValue(
            assessBookingCancellationPolicy(
              inputFor(value, {
                evaluatedAt: '2026-08-21T12:00:00.000Z',
                amountPaidMinor: paidLow
              })
            )
          );
          const later = successfulValue(
            assessBookingCancellationPolicy(
              inputFor(value, {
                evaluatedAt: '2026-08-22T12:00:00.000Z',
                amountPaidMinor: paidLow
              })
            )
          );
          const paidHighEarly = successfulValue(
            assessBookingCancellationPolicy(
              inputFor(value, {
                evaluatedAt: '2026-08-21T12:00:00.000Z',
                amountPaidMinor: paidHigh
              })
            )
          );

          for (const result of [early, later, paidHighEarly]) {
            expect(result.policyRefundMinor).toBeGreaterThanOrEqual(0);
            expect(result.policyRefundMinor).toBeLessThanOrEqual(
              result.amountPaidMinor
            );
            expect(result.policyRefundMinor + result.policyRetainedMinor).toBe(
              result.amountPaidMinor
            );
          }
          expect(early.refundBasisPoints).toBe(highPercent);
          expect(later.refundBasisPoints).toBe(lowPercent);
          expect(paidHighEarly.policyRefundMinor).toBeGreaterThanOrEqual(
            early.policyRefundMinor
          );
          expect(early.policyRefundMinor).toBeGreaterThanOrEqual(
            later.policyRefundMinor
          );
        }
      ),
      { seed: 20_260_923, numRuns: 100 }
    );
  });
});

describe('quote-bound retained confirmation deposit', () => {
  it.each([
    [0, 0],
    [10000, 0],
    [20000, 0],
    [50000, 30000],
    [100000, 80000]
  ])('retains at most actual paid %i, returning %i', (paid, refund) => {
    const value = fixture({
      rateMinor: 100000,
      cancellation: { mode: 'retain-confirmation-deposit' },
      deposit: { mode: 'fixed-minor', amountMinor: 20000, dueWithinHours: 24 }
    });
    expect(value.policy.snapshotVersion).toBe('booking-reservation-policy-v3');
    expect(bookingQuoteSnapshotHashV2(value.snapshot)).toBe(value.hash);
    const result = successfulValue(
      assessBookingCancellationPolicy(
        inputFor(value, {
          amountPaidMinor: paid,
          evaluatedAt: '2026-09-21T12:00:00.000Z'
        })
      )
    );
    expect(result).toMatchObject({
      refundBasisPoints: null,
      refundRule: { mode: 'retain-fixed-minor', amountMinor: 20000 },
      policyRefundMinor: refund,
      policyRetainedMinor: Math.min(paid, 20000),
      daysBeforeArrival: -1
    });
  });
  it.each([
    [1001, 5000, 501],
    [Number.MAX_SAFE_INTEGER, 5000, 4503599627370496]
  ])(
    'uses exact half-up basis deposit for quote total %i',
    (total, basisPoints, retained) => {
      const value = fixture({
        rateMinor: total,
        cancellation: { mode: 'retain-confirmation-deposit' },
        deposit: { mode: 'basis-points', basisPoints, dueWithinHours: 24 }
      });
      const result = successfulValue(
        assessBookingCancellationPolicy(
          inputFor(value, { amountPaidMinor: total })
        )
      );
      expect(result.refundRule?.amountMinor).toBe(retained);
      expect(result.policyRefundMinor).toBe(total - retained);
    }
  );
});
