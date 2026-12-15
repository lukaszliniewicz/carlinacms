import { describe, expect, it } from 'vitest';
import {
  BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_VERSION,
  BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION,
  bookingPaymentScheduleSnapshotHash,
  canonicalizeBookingPaymentScheduleSnapshot,
  deriveBookingPaymentSchedule,
  isBookingPaymentScheduleSnapshot,
  rehydrateBookingPaymentSchedule,
  serializeBookingPaymentScheduleSnapshot,
  type BookingPaymentScheduleHeader,
  type BookingPaymentScheduleSnapshot
} from '@carlinacms/module-booking/server/payment-schedule';
import {
  createBookingPaymentPreparationPlan,
  createBookingPreparedPaymentSchedule
} from '@carlinacms/module-booking/server/payment-domain';
import {
  createBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshot,
  serializeBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  bookingReservationPolicySnapshotHash,
  createBookingReservationPolicySnapshot
} from '@carlinacms/module-booking/server/reservation-policy';
import {
  evaluateBookingPricing,
  type BookingPricingPayment,
  type BookingPricingRule
} from '@carlinacms/module-booking/pricing';

const resource = {
  id: 'resource-1',
  version: 4,
  code: 'seaside-villa',
  label: 'Seaside Villa',
  timezone: 'Europe/Warsaw',
  currency: 'PLN'
} as const;

const basePlan = {
  id: 'plan-1',
  resourceId: resource.id,
  version: 7,
  currency: resource.currency,
  rules: [
    {
      id: 'base',
      version: 1,
      priority: 0,
      kind: 'nightly-base',
      rateMinor: 1_000
    }
  ]
} as const;

function policy(overrides: Record<string, unknown> = {}) {
  const deposit = overrides.deposit ?? {
    mode: 'fixed-minor',
    amountMinor: 700,
    dueWithinHours: 48
  };
  const balanceDue = overrides.balanceDue ?? { mode: 'on-arrival' };
  return createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId: resource.id,
    version: 3,
    label: 'Policy',
    deposit: deposit as never,
    balanceDue: balanceDue as never,
    cancellation: { mode: 'non-refundable' },
    ...overrides
  });
}

function quote(
  options: {
    payment?: BookingPricingPayment;
    arrival?: string;
    departure?: string;
    rules?: readonly BookingPricingRule[];
    reservationPolicy?: ReturnType<typeof policy>;
  } = {}
) {
  const plan = {
    ...basePlan,
    rules: options.rules ?? basePlan.rules
  };
  const result = evaluateBookingPricing(plan, {
    resourceId: resource.id,
    timezone: resource.timezone,
    currency: resource.currency,
    arrival: options.arrival ?? '2026-09-01',
    departure: options.departure ?? '2026-09-03',
    adults: 2,
    children: 0,
    pets: 0,
    payment: options.payment ?? 'deposit'
  });
  if (!result.ok) throw new Error(result.message);
  const reservationPolicy = options.reservationPolicy ?? policy();
  const snapshot = createBookingQuoteSnapshotV2(
    resource,
    plan,
    'Summer plan',
    result.value,
    reservationPolicy
  );
  const serialized = serializeBookingQuoteSnapshotV2(snapshot);
  return {
    id: 'quote-1',
    resourceId: resource.id,
    resourceVersion: resource.version,
    resourceCode: resource.code,
    resourceLabel: resource.label,
    resourceTimezone: resource.timezone,
    resourceCurrency: resource.currency,
    pricingPlanId: plan.id,
    pricingPlanVersion: plan.version,
    reservationPolicyId: reservationPolicy.id,
    reservationPolicyVersion: reservationPolicy.version,
    reservationPolicyHash: serializedPolicyHash(reservationPolicy),
    evaluatorVersion: result.value.evaluatorVersion,
    snapshotVersion: snapshot.snapshotVersion,
    snapshotHash: serialized.hash,
    arrival: result.value.request.arrival,
    departure: result.value.request.departure,
    adults: result.value.request.adults,
    children: result.value.request.children,
    pets: result.value.request.pets,
    payment: result.value.request.payment,
    accommodationTotalMinor: result.value.accommodationTotalMinor,
    mandatoryFeesTotalMinor: result.value.mandatoryFeesTotalMinor,
    discountTotalMinor: result.value.discountTotalMinor,
    grandTotalMinor: result.value.grandTotalMinor,
    issuedAt: '2026-08-01T12:00:00.000Z',
    status: 'offered' as const,
    snapshot
  };
}

function serializedPolicyHash(value: ReturnType<typeof policy>): string {
  return bookingReservationPolicySnapshotHash(value);
}

function header(
  snapshot: BookingPaymentScheduleSnapshot
): BookingPaymentScheduleHeader {
  return {
    snapshotVersion: snapshot.snapshotVersion,
    quoteId: snapshot.quoteId,
    quoteSnapshotVersion: snapshot.quoteSnapshotVersion,
    quoteSnapshotHash: snapshot.quoteSnapshotHash,
    resourceId: snapshot.resourceId,
    resourceVersion: snapshot.resourceVersion,
    resourceTimezone: snapshot.resourceTimezone,
    pricingPlanId: snapshot.pricingPlanId,
    pricingPlanVersion: snapshot.pricingPlanVersion,
    reservationPolicyId: snapshot.reservationPolicyId,
    reservationPolicyVersion: snapshot.reservationPolicyVersion,
    reservationPolicyHash: snapshot.reservationPolicyHash,
    currency: snapshot.currency,
    arrival: snapshot.arrival,
    departure: snapshot.departure,
    scheduleMode: snapshot.scheduleMode,
    totalMinor: snapshot.totalMinor,
    rounding: snapshot.rounding,
    createdAt: snapshot.createdAt,
    snapshotHash: serializeBookingPaymentScheduleSnapshot(snapshot).hash
  };
}

describe('booking payment schedule contract', () => {
  it('derives one full item from a discounted full-payment quote', () => {
    const detail = quote({
      payment: 'full',
      rules: [
        {
          id: 'base',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 1_001
        },
        {
          id: 'discount',
          version: 1,
          priority: 0,
          kind: 'full-payment-discount',
          mode: 'fixed-minor',
          amountMinor: 2
        }
      ],
      reservationPolicy: policy({ deposit: { mode: 'none' } })
    });
    const schedule = deriveBookingPaymentSchedule(
      detail,
      new Date('2026-08-28T10:00:00.123Z')
    );
    expect(schedule.snapshotVersion).toBe(
      BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_VERSION
    );
    expect(schedule.totalMinor).toBe(2_000);
    expect(schedule.items).toEqual([
      {
        kind: 'full',
        amountMinor: 2_000,
        requiredToConfirm: true,
        due: { kind: 'immediate' }
      }
    ]);
  });

  it('commits a provider-neutral collection policy to a v2 schedule', () => {
    const collection = {
      method: 'bank-transfer' as const,
      policyId: 'villa-bank-transfer',
      policyVersion: 3,
      policyHash: 'b'.repeat(64),
      paymentHoldDurationSeconds: 48 * 60 * 60
    };
    const schedule = deriveBookingPaymentSchedule(
      quote(),
      new Date('2026-08-28T10:00:00.000Z'),
      collection
    );
    expect(schedule.snapshotVersion).toBe(
      BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION
    );
    expect(schedule.collection).toEqual(collection);
    const serialized = serializeBookingPaymentScheduleSnapshot(schedule);
    expect(
      rehydrateBookingPaymentSchedule(
        JSON.parse(serialized.json),
        header(schedule)
      )
    ).toEqual(schedule);
    expect(
      isBookingPaymentScheduleSnapshot({
        ...schedule,
        collection: { ...collection, paymentHoldDurationSeconds: 24 * 60 * 60 }
      })
    ).toBe(true);
    expect(
      isBookingPaymentScheduleSnapshot({
        ...schedule,
        collection: { ...collection, method: 'cash' }
      })
    ).toBe(false);
    expect(
      isBookingPaymentScheduleSnapshot({
        ...schedule,
        collection: { ...collection, policyHash: 'x' }
      })
    ).toBe(false);
    expect(
      serializeBookingPaymentScheduleSnapshot({
        ...schedule,
        collection: { ...collection, paymentHoldDurationSeconds: 24 * 60 * 60 }
      }).hash
    ).not.toBe(serialized.hash);
  });

  it('derives fixed deposit and an on-arrival balance without UTC date invention', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote(),
      new Date('2026-08-28T10:00:00.000Z')
    );
    expect(schedule.items).toEqual([
      {
        kind: 'deposit',
        amountMinor: 700,
        requiredToConfirm: true,
        due: { kind: 'after-creation', hours: 48 }
      },
      {
        kind: 'balance',
        amountMinor: 1_300,
        requiredToConfirm: false,
        due: {
          kind: 'local-date',
          rule: 'on-arrival',
          date: '2026-09-01',
          timezone: 'Europe/Warsaw',
          localTime: '12:00:00',
          dueAt: '2026-09-01T10:00:00.000Z',
          utcOffsetSeconds: 7_200
        }
      }
    ]);
  });

  it('rounds percentage deposits half-up with overflow-safe integer arithmetic', () => {
    const total = Number.MAX_SAFE_INTEGER;
    const schedule = deriveBookingPaymentSchedule(
      quote({
        departure: '2026-09-02',
        rules: [
          {
            id: 'base',
            version: 1,
            priority: 0,
            kind: 'nightly-base',
            rateMinor: total
          }
        ],
        reservationPolicy: policy({
          deposit: {
            mode: 'basis-points',
            basisPoints: 5_001,
            dueWithinHours: 1
          }
        })
      }),
      new Date('2026-08-28T10:00:00.000Z')
    );
    const expected = Number((BigInt(total) * 5_001n + 5_000n) / 10_000n);
    expect(schedule.totalMinor).toBe(total);
    expect(schedule.items[0]?.amountMinor).toBe(expected);
    expect(schedule.items[1]?.amountMinor).toBe(total - expected);
  });

  it('makes an on-confirmation balance immediately required', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote({
        reservationPolicy: policy({ balanceDue: { mode: 'on-confirmation' } })
      }),
      new Date('2026-08-28T10:00:00.000Z')
    );
    expect(schedule.items[1]).toMatchObject({
      kind: 'balance',
      requiredToConfirm: true,
      due: { kind: 'immediate' }
    });
  });

  it('computes days-before-arrival in the resource timezone calendar, including leap day', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote({
        arrival: '2024-03-01',
        departure: '2024-03-03',
        reservationPolicy: policy({
          balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 1 }
        })
      }),
      new Date('2026-08-28T10:00:00.000Z')
    );
    expect(schedule.items[1]?.due).toEqual({
      kind: 'local-date',
      rule: 'days-before-arrival',
      date: '2024-02-29',
      timezone: 'Europe/Warsaw',
      localTime: '12:00:00',
      dueAt: '2024-02-29T11:00:00.000Z',
      utcOffsetSeconds: 3_600,
      daysBeforeArrival: 1
    });
  });

  it('supports a zero-day balance rule without shifting the arrival date', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote({
        reservationPolicy: policy({
          balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 0 }
        })
      }),
      new Date('2026-08-28T10:00:00.000Z')
    );
    expect(schedule.items[1]?.due).toMatchObject({
      kind: 'local-date',
      rule: 'days-before-arrival',
      date: '2026-09-01',
      daysBeforeArrival: 0,
      localTime: '12:00:00',
      dueAt: '2026-09-01T10:00:00.000Z',
      utcOffsetSeconds: 7_200
    });
  });

  it('omits a zero balance when the deposit covers the total', () => {
    const detail = quote({
      reservationPolicy: policy({
        deposit: { mode: 'fixed-minor', amountMinor: 2_000, dueWithinHours: 1 }
      })
    });
    const schedule = deriveBookingPaymentSchedule(
      detail,
      new Date('2026-08-28T10:00:00.000Z')
    );
    expect(schedule.items).toHaveLength(1);
    expect(schedule.items[0]?.kind).toBe('deposit');
    expect(schedule.items[0]?.amountMinor).toBe(schedule.totalMinor);
  });

  it.each([
    [
      'v1 quote',
      () => {
        const detail = quote({
          reservationPolicy: policy({ deposit: { mode: 'none' } })
        });
        const v1 = createBookingQuoteSnapshot(
          detail.snapshot.resource,
          detail.snapshot.pricingPlan,
          'Summer plan',
          detail.snapshot.evaluation
        );
        return {
          ...detail,
          snapshot: v1,
          snapshotVersion: v1.snapshotVersion,
          snapshotHash: serializeBookingQuoteSnapshot(v1).hash
        };
      }
    ],
    [
      'none policy',
      () => quote({ reservationPolicy: policy({ deposit: { mode: 'none' } }) })
    ],
    [
      'zero deposit',
      () =>
        quote({
          reservationPolicy: policy({
            deposit: { mode: 'fixed-minor', amountMinor: 0, dueWithinHours: 1 }
          })
        })
    ],
    [
      'over-total deposit',
      () =>
        quote({
          reservationPolicy: policy({
            deposit: {
              mode: 'fixed-minor',
              amountMinor: 2_001,
              dueWithinHours: 1
            }
          })
        })
    ],
    [
      'malformed snapshot',
      () => {
        const detail = quote();
        return {
          ...detail,
          snapshot: {
            ...detail.snapshot,
            reservationPolicy: {
              ...detail.snapshot.reservationPolicy,
              version: 0
            }
          }
        };
      }
    ],
    [
      'tampered quote hash',
      () => ({ ...quote(), snapshotHash: '0'.repeat(64) })
    ]
  ])('rejects %s', (_, input) => {
    expect(() =>
      deriveBookingPaymentSchedule(
        input() as never,
        new Date('2026-08-28T10:00:00.000Z')
      )
    ).toThrow();
  });

  it('rejects invalid schedule snapshots, getters, prototypes, and hash/header drift', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote(),
      new Date('2026-08-28T10:00:00.000Z')
    );
    const serialized = serializeBookingPaymentScheduleSnapshot(schedule);
    expect(bookingPaymentScheduleSnapshotHash(schedule)).toBe(serialized.hash);
    expect(isBookingPaymentScheduleSnapshot(JSON.parse(serialized.json))).toBe(
      true
    );
    expect(canonicalizeBookingPaymentScheduleSnapshot(schedule)).toBe(
      canonicalizeBookingPaymentScheduleSnapshot(JSON.parse(serialized.json))
    );
    expect(
      rehydrateBookingPaymentSchedule(
        JSON.parse(serialized.json),
        header(schedule)
      )
    ).toBeTruthy();
    expect(() =>
      rehydrateBookingPaymentSchedule(JSON.parse(serialized.json), {
        ...header(schedule),
        totalMinor: 1
      })
    ).toThrow();
    expect(() =>
      rehydrateBookingPaymentSchedule(JSON.parse(serialized.json), {
        ...header(schedule),
        departure: '2026-09-04'
      })
    ).toThrow();
    expect(() =>
      rehydrateBookingPaymentSchedule(JSON.parse(serialized.json), {
        ...header(schedule),
        snapshotHash: '0'.repeat(64)
      })
    ).toThrow();
    expect(
      isBookingPaymentScheduleSnapshot({ ...schedule, totalMinor: 1 })
    ).toBe(false);
    const driftedDue = JSON.parse(
      serialized.json
    ) as BookingPaymentScheduleSnapshot;
    const driftedItems = [...driftedDue.items];
    const balance = driftedItems[1];
    if (balance?.due.kind !== 'local-date')
      throw new Error('fixture should contain a local balance due');
    driftedItems[1] = {
      ...balance,
      due: { ...balance.due, dueAt: '2026-09-01T09:00:00.000Z' }
    };
    (driftedDue as { items: BookingPaymentScheduleSnapshot['items'] }).items =
      driftedItems;
    expect(isBookingPaymentScheduleSnapshot(driftedDue)).toBe(false);
    expect(() =>
      rehydrateBookingPaymentSchedule(driftedDue, header(schedule))
    ).toThrow();
    expect(
      isBookingPaymentScheduleSnapshot({
        ...schedule,
        resourceTimezone: 'bad zone'
      })
    ).toBe(false);
    const offsetDrift = JSON.parse(
      serialized.json
    ) as BookingPaymentScheduleSnapshot;
    const offsetItems = [...offsetDrift.items];
    const offsetBalance = offsetItems[1];
    if (offsetBalance?.due.kind !== 'local-date')
      throw new Error('fixture should contain a local balance due');
    offsetItems[1] = {
      ...offsetBalance,
      due: { ...offsetBalance.due, utcOffsetSeconds: 3_600 }
    };
    (offsetDrift as { items: BookingPaymentScheduleSnapshot['items'] }).items =
      offsetItems;
    expect(isBookingPaymentScheduleSnapshot(offsetDrift)).toBe(false);
    const getter = { ...schedule } as Record<string, unknown>;
    Object.defineProperty(getter, 'currency', { get: () => 'PLN' });
    expect(isBookingPaymentScheduleSnapshot(getter)).toBe(false);
    const proto = Object.create({ extra: true }) as Record<string, unknown>;
    Object.assign(proto, schedule);
    expect(isBookingPaymentScheduleSnapshot(proto)).toBe(false);
    expect(Object.isFrozen(schedule)).toBe(true);
    expect(Object.isFrozen(schedule.items)).toBe(true);
    expect(Object.isFrozen(schedule.items[0])).toBe(true);
  });

  it('requires an offered quote and a creation instant within its offer window', () => {
    const detail = quote();
    expect(() =>
      deriveBookingPaymentSchedule(
        { ...detail, status: 'expired' } as never,
        new Date('2026-08-28T10:00:00.000Z')
      )
    ).toThrow();
    expect(() =>
      deriveBookingPaymentSchedule(detail, new Date('2026-07-31T23:59:59.999Z'))
    ).toThrow();
    expect(() =>
      deriveBookingPaymentSchedule(
        { ...detail, offerExpiresAt: '2026-08-28T10:00:00.000Z' } as never,
        new Date('2026-08-28T10:00:00.000Z')
      )
    ).toThrow();
    expect(() =>
      deriveBookingPaymentSchedule(
        { ...detail, offerExpiresAt: '2026-08-28T10:00:00.000Z' } as never,
        new Date('2026-08-28T09:59:59.999Z')
      )
    ).not.toThrow();
  });

  it('rejects non-enumerable collisions instead of omitting them from canonical bytes', () => {
    const schedule = deriveBookingPaymentSchedule(
      quote(),
      new Date('2026-08-28T10:00:00.000Z')
    );
    const hidden = { ...schedule } as Record<string, unknown>;
    Object.defineProperty(hidden, 'currency', {
      value: schedule.currency,
      enumerable: false
    });
    expect(isBookingPaymentScheduleSnapshot(hidden)).toBe(false);
    const extra = { ...schedule } as Record<string, unknown>;
    Object.defineProperty(extra, 'futureField', {
      value: 'must-not-disappear',
      enumerable: false
    });
    expect(isBookingPaymentScheduleSnapshot(extra)).toBe(false);
    const detail = quote();
    const hiddenQuote = { ...detail } as Record<string, unknown>;
    Object.defineProperty(hiddenQuote, 'status', {
      value: detail.status,
      enumerable: false
    });
    expect(() =>
      deriveBookingPaymentSchedule(
        hiddenQuote as never,
        new Date('2026-08-28T10:00:00.000Z')
      )
    ).toThrow();
  });
});

describe('v3 bank confirmation deposit deadlines', () => {
  const createdAt = new Date('2026-08-28T10:00:00.000Z');
  const ids = {
    scheduleId: '00000000-0000-4000-8000-000000000001',
    paymentHoldId: '00000000-0000-4000-8000-000000000002',
    itemIds: [
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000004'
    ]
  };
  function collection(
    seconds: number,
    method: 'bank-transfer' | 'hosted-online' = 'bank-transfer'
  ) {
    return {
      method,
      policyId: 'villa-bank-transfer',
      policyVersion: 3,
      policyHash: 'b'.repeat(64),
      paymentHoldDurationSeconds: seconds
    };
  }
  function retainedQuote() {
    return quote({
      rules: [{ ...basePlan.rules[0], rateMinor: 25_000 }],
      reservationPolicy: policy({
        deposit: {
          mode: 'fixed-minor',
          amountMinor: 20_000,
          dueWithinHours: 48
        },
        cancellation: { mode: 'retain-confirmation-deposit' },
        securityDeposit: { mode: 'none' }
      })
    });
  }
  function prepared(schedule: BookingPaymentScheduleSnapshot, seconds: number) {
    const plan = createBookingPaymentPreparationPlan(schedule, seconds, ids);
    return createBookingPreparedPaymentSchedule({
      scheduleId: plan.scheduleId,
      paymentHoldId: plan.paymentHoldId,
      scheduleCreatedAt: createdAt,
      paymentHoldExpiresAt: new Date(createdAt.getTime() + seconds * 1000),
      items: plan.items
    });
  }
  it.each([1, 7])(
    'commits the selected %i-hour bank deadline and prepares an exact due/expiry instruction',
    (hours) => {
      const detail = retainedQuote();
      const quoteBefore = serializeBookingQuoteSnapshotV2(detail.snapshot);
      const schedule = deriveBookingPaymentSchedule(
        detail,
        createdAt,
        collection(hours * 3600)
      );
      expect(detail.snapshot.reservationPolicy.snapshotVersion).toBe(
        'booking-reservation-policy-v3'
      );
      expect(schedule.items[0]).toEqual({
        kind: 'deposit',
        amountMinor: 20_000,
        requiredToConfirm: true,
        due: { kind: 'after-creation', hours }
      });
      const expectedAt = new Date(
        createdAt.getTime() + hours * 3600000
      ).toISOString();
      expect(prepared(schedule, hours * 3600).items[0]?.request).toMatchObject({
        amountMinor: 20_000,
        dueAt: expectedAt,
        expiresAt: expectedAt,
        provisioningDeadlineAt: expectedAt
      });
      expect(detail.snapshot.reservationPolicy.deposit).toEqual({
        mode: 'fixed-minor',
        amountMinor: 20_000,
        dueWithinHours: 48
      });
      expect(serializeBookingQuoteSnapshotV2(detail.snapshot)).toEqual(
        quoteBefore
      );
      const serialized = serializeBookingPaymentScheduleSnapshot(schedule);
      expect(
        rehydrateBookingPaymentSchedule(
          JSON.parse(serialized.json),
          header(schedule)
        )
      ).toEqual(schedule);
    }
  );
  it.each([48, 72])(
    'preserves the accepted 48-hour due for a %i-hour bank hold',
    (hours) => {
      const schedule = deriveBookingPaymentSchedule(
        retainedQuote(),
        createdAt,
        collection(hours * 3600)
      );
      expect(schedule.items[0]?.due).toEqual({
        kind: 'after-creation',
        hours: 48
      });
      expect(prepared(schedule, hours * 3600).items[0]?.request.dueAt).toBe(
        '2026-08-30T10:00:00.000Z'
      );
    }
  );
  it.each([1800, 5400, 3601])(
    'rejects a shortened bank hold of %i seconds rather than rounding',
    (seconds) => {
      expect(() =>
        deriveBookingPaymentSchedule(
          retainedQuote(),
          createdAt,
          collection(seconds)
        )
      ).toThrow('positive whole hours');
    }
  );
  it('preserves the default deadline for hosted collection and omitted collection', () => {
    for (const schedule of [
      deriveBookingPaymentSchedule(retainedQuote(), createdAt),
      deriveBookingPaymentSchedule(
        retainedQuote(),
        createdAt,
        collection(3600, 'hosted-online')
      )
    ]) {
      expect(schedule.items[0]?.due).toEqual({
        kind: 'after-creation',
        hours: 48
      });
      expect(() => prepared(schedule, 3600)).toThrow(
        'due after its hold expires'
      );
    }
  });
  it.each([
    [
      false,
      'booking-reservation-policy-v1',
      '9222c1f5879a8f3ae4b19d845daa9c080d7031d6e02ea65b01c91c06c5c268ac'
    ],
    [
      true,
      'booking-reservation-policy-v2',
      'ff7948a35fd0a024790ae3f3d5b9a3c02b001872b469dad758b4b9ee8b8b342f'
    ]
  ] as const)(
    'preserves legacy snapshot bytes and rejects a too-short preparation: %s',
    (security, version, frozenHash) => {
      const detail = quote({
        reservationPolicy: policy(
          security ? { securityDeposit: { mode: 'none' } } : {}
        )
      });
      expect(detail.snapshot.reservationPolicy.snapshotVersion).toBe(version);
      expect(detail.snapshot.reservationPolicy.version).toBe(3); // Row revision must not opt a legacy snapshot into v3 rules.
      const schedule = deriveBookingPaymentSchedule(
        detail,
        createdAt,
        collection(3600)
      );
      expect(schedule.items[0]?.due).toEqual({
        kind: 'after-creation',
        hours: 48
      });
      expect(serializeBookingPaymentScheduleSnapshot(schedule).hash).toBe(
        frozenHash
      );
      expect(() => prepared(schedule, 3600)).toThrow(
        'due after its hold expires'
      );
    }
  );
});
