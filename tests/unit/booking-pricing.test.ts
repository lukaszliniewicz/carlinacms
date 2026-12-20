import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  evaluateBookingNightlyRates,
  evaluateBookingPricing,
  type BookingPricingPlan,
  type BookingPricingRequest,
  type BookingPricingRule
} from '@carlinacms/module-booking/pricing';

const request = (
  overrides: Partial<BookingPricingRequest> = {}
): BookingPricingRequest => ({
  resourceId: 'seaside-villa',
  timezone: 'Europe/Warsaw',
  currency: 'PLN',
  arrival: '2026-06-15',
  departure: '2026-06-18',
  adults: 2,
  children: 0,
  pets: 0,
  payment: 'deposit',
  ...overrides
});

const baseRule = (
  overrides: Partial<Extract<BookingPricingRule, { kind: 'nightly-base' }>> = {}
): Extract<BookingPricingRule, { kind: 'nightly-base' }> => ({
  id: 'base',
  version: 1,
  priority: 0,
  kind: 'nightly-base',
  rateMinor: 10000,
  ...overrides
});

const plan = (
  rules: readonly BookingPricingRule[],
  overrides: Partial<BookingPricingPlan> = {}
): BookingPricingPlan => ({
  id: 'villa-default',
  resourceId: 'seaside-villa',
  version: 1,
  currency: 'PLN',
  rules,
  ...overrides
});

function resultFor(
  rules: readonly BookingPricingRule[],
  overrides: Partial<BookingPricingRequest> = {}
) {
  return evaluateBookingPricing(plan(rules), request(overrides));
}

function dateFromOffset(offset: number): string {
  const date = new Date(Date.UTC(2026, 0, 1 + offset));
  return date.toISOString().slice(0, 10);
}

function propertyShuffle<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let state = seed + 1;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const other = state % (index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

describe('booking pricing evaluator', () => {
  it('projects accommodation-only nightly rates with quote-identical precedence', () => {
    const result = evaluateBookingNightlyRates(
      plan([
        baseRule({ id: 'default', rateMinor: 100 }),
        {
          id: 'season',
          version: 1,
          priority: 1,
          kind: 'nightly-season',
          startDate: '2026-06-15',
          endDate: '2026-06-18',
          rateMinor: 300
        },
        {
          id: 'override',
          version: 1,
          priority: 1,
          kind: 'nightly-date-override',
          date: '2026-06-16',
          rateMinor: 500
        },
        {
          id: 'cleaning',
          version: 1,
          priority: 0,
          kind: 'cleaning-fee',
          basis: 'per-stay',
          amountMinor: 9_999
        }
      ]),
      {
        resourceId: 'seaside-villa',
        currency: 'PLN',
        rangeStartDate: '2026-06-14',
        rangeEndDate: '2026-06-18'
      }
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        currency: 'PLN',
        rangeStartDate: '2026-06-14',
        rangeEndDate: '2026-06-18',
        rates: [
          { date: '2026-06-14', amountMinor: 100 },
          { date: '2026-06-15', amountMinor: 300 },
          { date: '2026-06-16', amountMinor: 500 },
          { date: '2026-06-17', amountMinor: 300 }
        ]
      }
    });
    expect(JSON.stringify(result)).not.toMatch(/cleaning|9999/iu);
  });

  it('applies nightly precedence from date override through default fallback', () => {
    const rules: BookingPricingRule[] = [
      baseRule({ id: 'default', rateMinor: 100 }),
      baseRule({ id: 'weekday', rateMinor: 200, weekdays: [1], priority: 1 }),
      {
        id: 'season',
        version: 1,
        priority: 1,
        kind: 'nightly-season',
        startDate: '2026-06-15',
        endDate: '2026-06-18',
        rateMinor: 300
      },
      {
        id: 'season-weekday',
        version: 1,
        priority: 1,
        kind: 'nightly-season',
        startDate: '2026-06-15',
        endDate: '2026-06-18',
        weekdays: [1],
        rateMinor: 400
      },
      {
        id: 'override',
        version: 1,
        priority: 1,
        kind: 'nightly-date-override',
        date: '2026-06-16',
        rateMinor: 500
      }
    ];
    const result = resultFor(rules);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.value.lineItems
        .filter((item) => item.category === 'accommodation')
        .map((item) => item.amountMinor)
    ).toEqual([400, 500, 300]);
    expect(
      result.value.traces
        .filter((trace) => trace.category === 'accommodation')
        .map((trace) => trace.facts.layer)
    ).toEqual(['seasonal-weekday', 'date-override', 'seasonal']);
  });

  it('treats seasonal and date ranges as half-open and uses local Gregorian nights', () => {
    const result = resultFor(
      [
        baseRule({ rateMinor: 100 }),
        {
          id: 'leap',
          version: 1,
          priority: 1,
          kind: 'nightly-season',
          startDate: '2024-02-29',
          endDate: '2024-03-02',
          rateMinor: 250
        }
      ],
      { arrival: '2024-02-28', departure: '2024-03-02' }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.request.nights).toBe(3);
    expect(
      result.value.lineItems
        .filter((item) => item.category === 'accommodation')
        .map((item) => item.date)
    ).toEqual(['2024-02-28', '2024-02-29', '2024-03-01']);
    expect(
      result.value.lineItems
        .filter((item) => item.category === 'accommodation')
        .map((item) => item.amountMinor)
    ).toEqual([100, 250, 250]);
  });

  it('does not use timezone runtime or DST duration arithmetic', () => {
    for (const dates of [
      ['2026-03-28', '2026-03-30'],
      ['2026-10-24', '2026-10-26']
    ]) {
      const result = resultFor([baseRule({ rateMinor: 100 })], {
        arrival: dates[0],
        departure: dates[1]
      });
      expect(result.ok && result.value.request.nights).toBe(2);
    }
  });

  it('applies minimum stay rules using the arrival night and takes the maximum', () => {
    const rules: BookingPricingRule[] = [
      baseRule(),
      {
        id: 'global-min',
        version: 1,
        priority: 0,
        kind: 'minimum-stay',
        minimumNights: 2
      },
      {
        id: 'season-min',
        version: 1,
        priority: 0,
        kind: 'minimum-stay',
        minimumNights: 4,
        startDate: '2026-06-15',
        endDate: '2026-06-20'
      }
    ];
    expect(resultFor(rules)).toMatchObject({ ok: false, code: 'minimum-stay' });
    const result = resultFor(rules, { departure: '2026-06-19' });
    expect(result.ok && result.value.request.nights).toBe(4);
  });

  it.each([
    ['invalid start', { startDate: 'not-a-date', endDate: '2026-06-20' }],
    ['invalid end', { startDate: '2026-06-15', endDate: 'not-a-date' }],
    ['reversed', { startDate: '2026-06-20', endDate: '2026-06-15' }],
    ['equal', { startDate: '2026-06-15', endDate: '2026-06-15' }]
  ])('rejects %s minimum-stay ranges', (_, range) => {
    const result = resultFor([
      {
        id: 'minimum',
        version: 1,
        priority: 0,
        kind: 'minimum-stay',
        minimumNights: 2,
        ...range
      }
    ]);
    expect(result).toMatchObject({
      ok: false,
      code: 'invalid-input',
      path: 'plan'
    });
  });

  it('evaluates cleaning bands, per-night occupancy, and per-stay pets', () => {
    const result = resultFor(
      [
        baseRule({ rateMinor: 1000 }),
        {
          id: 'clean-low',
          version: 1,
          priority: 0,
          kind: 'cleaning-fee',
          basis: 'per-stay',
          amountMinor: 500,
          occupancyBand: { minGuests: 1, maxGuests: 2 }
        },
        {
          id: 'clean-high',
          version: 1,
          priority: 1,
          kind: 'cleaning-fee',
          basis: 'per-stay',
          amountMinor: 800,
          occupancyBand: { minGuests: 3 }
        },
        {
          id: 'occupancy',
          version: 1,
          priority: 0,
          kind: 'occupancy-surcharge',
          basis: 'per-night',
          includedGuests: 2,
          amountMinor: 100
        },
        {
          id: 'pets',
          version: 1,
          priority: 0,
          kind: 'pet-surcharge',
          basis: 'per-stay',
          amountMinor: 250
        }
      ],
      { adults: 2, children: 1, pets: 2 }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.accommodationTotalMinor).toBe(3000);
    expect(result.value.mandatoryFeesTotalMinor).toBe(1600);
    expect(result.value.grandTotalMinor).toBe(4600);
  });

  it.each([0, 1, 2])(
    'supports %s pets and applies pet amount per pet',
    (pets) => {
      const result = resultFor(
        [
          baseRule({ rateMinor: 100 }),
          {
            id: 'pet',
            version: 1,
            priority: 0,
            kind: 'pet-surcharge',
            basis: 'per-stay',
            amountMinor: 50
          }
        ],
        { pets }
      );
      expect(result.ok && result.value.mandatoryFeesTotalMinor).toBe(pets * 50);
    }
  );

  it('rounds basis-point full-payment discounts half-up and caps fixed discounts', () => {
    const basisPoints = resultFor(
      [
        baseRule({ rateMinor: 1001 }),
        {
          id: 'bp',
          version: 1,
          priority: 0,
          kind: 'full-payment-discount',
          mode: 'basis-points',
          basisPoints: 5000
        }
      ],
      { departure: '2026-06-16', payment: 'full' }
    );
    expect(basisPoints.ok && basisPoints.value.discountTotalMinor).toBe(501);
    const capped = resultFor(
      [
        baseRule({ rateMinor: 100 }),
        {
          id: 'fixed',
          version: 1,
          priority: 0,
          kind: 'full-payment-discount',
          mode: 'fixed-minor',
          amountMinor: 9999
        }
      ],
      { departure: '2026-06-16', payment: 'full' }
    );
    expect(capped.ok && capped.value.grandTotalMinor).toBe(0);
  });

  it('fails before discount tracing when the pre-discount subtotal overflows', () => {
    const result = resultFor(
      [
        baseRule({ rateMinor: Number.MAX_SAFE_INTEGER }),
        {
          id: 'cleaning',
          version: 1,
          priority: 0,
          kind: 'cleaning-fee',
          basis: 'per-stay',
          amountMinor: Number.MAX_SAFE_INTEGER
        },
        {
          id: 'discount',
          version: 1,
          priority: 0,
          kind: 'full-payment-discount',
          mode: 'basis-points',
          basisPoints: 5_000
        }
      ],
      { payment: 'full', departure: '2026-06-16' }
    );
    expect(result).toMatchObject({ ok: false, code: 'overflow' });
  });

  it('does not apply full-payment discounts to deposit requests', () => {
    const result = resultFor([
      baseRule({ rateMinor: 100 }),
      {
        id: 'fixed',
        version: 1,
        priority: 0,
        kind: 'full-payment-discount',
        mode: 'fixed-minor',
        amountMinor: 50
      }
    ]);
    expect(result.ok && result.value.discountTotalMinor).toBe(0);
  });

  it('fails closed for ambiguity, missing rates, currency, invalid rules, pets, and overflow', () => {
    expect(
      resultFor([
        baseRule({ id: 'a', priority: 1 }),
        baseRule({ id: 'b', priority: 1 })
      ])
    ).toMatchObject({ ok: false, code: 'ambiguous-rule' });
    expect(
      resultFor([], { arrival: '2026-06-15', departure: '2026-06-16' })
    ).toMatchObject({ ok: false, code: 'no-nightly-rate' });
    expect(resultFor([baseRule()], { currency: 'EUR' })).toMatchObject({
      ok: false,
      code: 'currency-mismatch'
    });
    expect(resultFor([baseRule()], { pets: 3 })).toMatchObject({
      ok: false,
      code: 'unsupported-pet-count'
    });
    expect(
      resultFor([
        { ...baseRule(), rateMinor: 1.5 } as unknown as BookingPricingRule
      ])
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      resultFor([baseRule({ rateMinor: Number.MAX_SAFE_INTEGER })], {
        departure: '2026-06-17'
      })
    ).toMatchObject({ ok: false, code: 'overflow' });
  });

  it('rejects bounded-input violations before large synchronous work', () => {
    expect(
      resultFor([baseRule()], {
        arrival: dateFromOffset(0),
        departure: dateFromOffset(3_661)
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(resultFor([baseRule()], { adults: 1_001 })).toMatchObject({
      ok: false,
      code: 'invalid-input'
    });
    const tooManyRules = Array.from(
      { length: 4_097 },
      (_, index): BookingPricingRule => ({
        id: `override-${index}`,
        version: 1,
        priority: 0,
        kind: 'nightly-date-override',
        date: '2026-06-15',
        rateMinor: 100
      })
    );
    expect(resultFor(tooManyRules)).toMatchObject({
      ok: false,
      code: 'invalid-input'
    });
    expect(
      resultFor([baseRule()], { timezone: `Europe/${'x'.repeat(128)}` })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      resultFor([
        baseRule({ weekdays: Array.from({ length: 100_000 }, () => 1) })
      ])
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      resultFor([
        baseRule(),
        {
          id: 'all-weekdays',
          version: 1,
          priority: 1,
          kind: 'nightly-base',
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          rateMinor: 100
        }
      ]).ok
    ).toBe(true);
  });

  it('rejects excessive valid night-rule combinations while permitting each simple corner', () => {
    const richRules = [
      baseRule({ id: 'fallback', rateMinor: 100 }),
      ...Array.from({ length: 4_095 }, (_, index): BookingPricingRule => ({
        id: `nonmatching-${index}`,
        version: 1,
        priority: 0,
        kind: 'nightly-date-override',
        date: '2026-06-16',
        rateMinor: 100
      }))
    ];
    const longSimple = resultFor([baseRule()], {
      arrival: dateFromOffset(0),
      departure: dateFromOffset(3_660)
    });
    expect(longSimple.ok).toBe(true);
    const shortRich = resultFor(richRules, {
      arrival: '2026-06-15',
      departure: '2026-06-16'
    });
    expect(shortRich.ok).toBe(true);
    const excessive = resultFor(richRules, {
      arrival: dateFromOffset(0),
      departure: dateFromOffset(3_660)
    });
    expect(excessive).toMatchObject({
      ok: false,
      code: 'invalid-input',
      path: 'request.evaluationComplexity'
    });
  });

  it('requires the pricing plan resource to match the request resource', () => {
    const result = resultFor([baseRule()], { resourceId: 'another-resource' });
    expect(result).toMatchObject({
      ok: false,
      code: 'resource-mismatch',
      path: 'request.resourceId'
    });
  });

  it('keeps zero-priced per-night quantities safe at the guest and night bounds', () => {
    const result = resultFor(
      [
        baseRule({ rateMinor: 0 }),
        {
          id: 'cleaning',
          version: 1,
          priority: 0,
          kind: 'cleaning-fee',
          basis: 'per-night',
          amountMinor: 0
        },
        {
          id: 'occupancy',
          version: 1,
          priority: 0,
          kind: 'occupancy-surcharge',
          basis: 'per-night',
          includedGuests: 0,
          amountMinor: 0
        }
      ],
      {
        arrival: dateFromOffset(0),
        departure: dateFromOffset(3_660),
        adults: 1_000
      }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.request.nights).toBe(3_660);
    expect(
      result.value.lineItems.every(
        (item) => Number.isSafeInteger(item.quantity) && item.quantity >= 0
      )
    ).toBe(true);
    expect(
      result.value.lineItems.find((item) => item.code === 'occupancy-surcharge')
        ?.quantity
    ).toBe(3_660_000);
  });

  it('returns frozen, JSON-safe output with stable traces and arithmetic identities', () => {
    const result = resultFor(
      [
        baseRule({ rateMinor: 123 }),
        {
          id: 'clean',
          version: 1,
          priority: 0,
          kind: 'cleaning-fee',
          basis: 'per-stay',
          amountMinor: 9
        }
      ],
      { departure: '2026-06-20' }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
    const serialized = JSON.stringify(result.value);
    expect(JSON.parse(serialized)).toEqual(result.value);
    expect(result.value.grandTotalMinor).toBe(
      result.value.accommodationTotalMinor +
        result.value.mandatoryFeesTotalMinor -
        result.value.discountTotalMinor
    );
    expect(
      result.value.traces.filter((trace) => trace.category === 'accommodation')
    ).toHaveLength(result.value.request.nights);
    expect(
      result.value.lineItems.every(
        (item) =>
          Number.isSafeInteger(item.amountMinor) && item.amountMinor >= 0
      )
    ).toBe(true);
  });

  it('deeply freezes failure wrappers and rule detail arrays', () => {
    const result = resultFor([
      baseRule({ id: 'a', priority: 1 }),
      baseRule({ id: 'b', priority: 1 })
    ]);
    expect(result.ok).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) return;
    expect(Object.isFrozen(result.ruleIds)).toBe(true);
  });

  it('is invariant to rule permutation and repeat evaluation', () => {
    const rules: BookingPricingRule[] = [
      baseRule({ id: 'base', rateMinor: 100 }),
      {
        id: 'summer',
        version: 1,
        priority: 1,
        kind: 'nightly-season',
        startDate: '2026-06-16',
        endDate: '2026-06-18',
        rateMinor: 200
      },
      {
        id: 'override',
        version: 1,
        priority: 0,
        kind: 'nightly-date-override',
        date: '2026-06-17',
        rateMinor: 300
      }
    ];
    const expected = evaluateBookingPricing(plan(rules), request());
    expect(
      evaluateBookingPricing(plan(propertyShuffle(rules, 73)), request())
    ).toEqual(expected);
    expect(evaluateBookingPricing(plan(rules), request())).toEqual(expected);
  });

  it('runs bounded property checks for permutation invariance and output invariants', async () => {
    const offsets = fc.array(fc.integer({ min: 0, max: 30 }), {
      minLength: 0,
      maxLength: 8
    });
    const property = fc.property(
      offsets,
      fc.integer({ min: 0, max: 0xffff }),
      (rawOffsets, seed) => {
        const uniqueOffsets = [...new Set(rawOffsets)].sort((a, b) => a - b);
        const rules: BookingPricingRule[] = [
          baseRule({ id: 'base', rateMinor: 100 })
        ];
        for (const [index, offset] of uniqueOffsets.entries()) {
          rules.push({
            id: `override-${index}`,
            version: 1,
            priority: 0,
            kind: 'nightly-date-override',
            date: dateFromOffset(offset),
            rateMinor: 101 + index
          });
        }
        const stay = request({
          arrival: dateFromOffset(0),
          departure: dateFromOffset(31)
        });
        const first = evaluateBookingPricing(plan(rules), stay);
        const second = evaluateBookingPricing(
          plan(propertyShuffle(rules, seed)),
          stay
        );
        expect(second).toEqual(first);
        expect(JSON.stringify(first)).not.toContain('bigint');
        if (first.ok) {
          expect(
            first.value.lineItems.filter(
              (item) => item.category === 'accommodation'
            )
          ).toHaveLength(first.value.request.nights);
          expect(first.value.grandTotalMinor).toBe(
            first.value.accommodationTotalMinor +
              first.value.mandatoryFeesTotalMinor -
              first.value.discountTotalMinor
          );
          expect(
            first.value.traces.every(
              (item, index, all) =>
                index === 0 ||
                `${item.category}|${item.date ?? ''}|${item.ruleId}` >=
                  `${all[index - 1].category}|${all[index - 1].date ?? ''}|${all[index - 1].ruleId}`
            )
          ).toBe(true);
        }
      }
    );
    await fc.assert(property, { numRuns: 120 });
  });

  it('keeps the pricing subpath browser-safe', async () => {
    const root = path.resolve('packages/modules/booking/src/pricing');
    const files = ['evaluate.ts', 'index.ts', 'types.ts'];
    for (const file of files) {
      const source = await readFile(path.join(root, file), 'utf8');
      expect(source).not.toMatch(
        /from\s+['"]node:|from\s+['"](?:drizzle|@sveltejs\/kit|svelte)(?:\/|['"])/
      );
      expect(source).not.toMatch(
        /\b(?:process|window|document|Intl|Date\.now|Math\.random)\b/
      );
    }
  });
});

describe('minimum stays matching occupied nights', () => {
  const minimum = {
    id: 'new-year',
    version: 1,
    priority: 0,
    kind: 'minimum-stay',
    minimumNights: 4,
    startDate: '2026-12-31',
    endDate: '2027-01-01',
    dateMatch: 'any-night'
  } as const;
  it.each([
    ['2026-12-29', '2027-01-01', false],
    ['2026-12-28', '2027-01-01', true],
    ['2026-12-31', '2027-01-03', false],
    ['2026-12-28', '2026-12-31', true],
    ['2027-01-01', '2027-01-04', true]
  ])('matches occupied range %s to %s', (arrival, departure, ok) => {
    const result = resultFor([baseRule(), minimum], { arrival, departure });
    expect(result.ok).toBe(ok);
    if (!ok) expect(result).toMatchObject({ code: 'minimum-stay' });
  });
  it('retains arrival semantics when omitted or explicitly selected', () => {
    const { dateMatch: _mode, ...legacy } = minimum;
    for (const rule of [legacy, { ...legacy, dateMatch: 'arrival' as const }]) {
      expect(
        resultFor([baseRule(), rule], {
          arrival: '2026-12-29',
          departure: '2027-01-01'
        }).ok
      ).toBe(true);
      expect(
        resultFor([baseRule(), rule], {
          arrival: '2026-12-31',
          departure: '2027-01-03'
        })
      ).toMatchObject({ ok: false, code: 'minimum-stay' });
    }
  });
  it('requires the range and weekday to match the same occupied night', () => {
    for (const [weekdays, ok] of [
      [[4], false],
      [[5], true]
    ] as const) {
      expect(
        resultFor([baseRule(), { ...minimum, weekdays }], {
          arrival: '2026-12-29',
          departure: '2027-01-01'
        }).ok
      ).toBe(ok);
    }
    const { startDate: _start, endDate: _end, ...weekdayOnly } = minimum;
    expect(
      resultFor([baseRule(), { ...weekdayOnly, weekdays: [3] }], {
        arrival: '2026-12-29',
        departure: '2027-01-01'
      })
    ).toMatchObject({ ok: false, code: 'minimum-stay' });
  });
  it('combines matching requirements using the maximum', () => {
    expect(
      resultFor(
        [
          baseRule(),
          minimum,
          {
            ...minimum,
            id: 'larger',
            minimumNights: 5
          }
        ],
        { arrival: '2026-12-28', departure: '2027-01-01' }
      )
    ).toMatchObject({ ok: false, code: 'minimum-stay' });
  });
  it.each(['unknown', '', null, 1])(
    'rejects invalid dateMatch %s',
    (dateMatch) => {
      expect(
        resultFor([baseRule(), { ...minimum, dateMatch } as never])
      ).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  );
  it('rejects dateMatch on other kinds', () => {
    expect(
      resultFor([{ ...baseRule(), dateMatch: 'any-night' } as never])
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });
});
