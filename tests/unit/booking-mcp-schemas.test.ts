import { describe, expect, it } from 'vitest';
import {
  bookingMcpInputSchemas,
  type BookingMcpOperationId
} from '@carlinacms/module-booking/server/mcp-schemas';

const requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const reservationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const refundId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const reservationPolicy = {
  label: 'Direct booking',
  deposit: {
    mode: 'fixed-minor',
    amountMinor: 12_500,
    dueWithinHours: 24
  },
  balanceDue: {
    mode: 'days-before-arrival',
    daysBeforeArrival: 7
  },
  cancellation: {
    mode: 'tiered',
    refundBasis: 'amount-paid',
    tiers: [
      { minimumDaysBeforeArrival: 30, refundBasisPoints: 10_000 },
      { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
    ]
  }
} as const;

const pricingFacts = {
  arrival: '2026-10-01',
  departure: '2026-10-04',
  adults: 2,
  children: 0,
  pets: 0,
  payment: 'deposit'
} as const;

const validInputs = {
  'booking.communication.status.list': {},
  'booking.reservation.cancellation.read': { reservationId },
  'booking.reservation.cancellation.preview': {
    reservationId,
    lockVersion: 1,
    requestId
  },
  'booking.reservation.cancellation.request': {
    reservationId,
    lockVersion: 1,
    requestId,
    reviewedRefundBasisPoints: 5_000,
    operatorAttested: true
  },
  'booking.reservation.awaiting.list': { limit: 20 },
  'booking.reservation.price.read': { reservationId },
  'booking.reservation.price.preview': {
    reservationId,
    change: { kind: 'guests', adults: 3, children: 0, pets: 0 }
  },
  'booking.reservation.price.adjust': {
    reservationId,
    change: { kind: 'discount', basisPoints: 1_000 },
    reason: 'Loyal guest',
    reviewedTotalMinor: 90_000,
    reviewedRefundMinor: 0,
    requestId,
    operatorAttested: true
  },
  'booking.reservation.refund.unconfirmed.list': { limit: 20 },
  'booking.reservation.refund.check': { reservationId, refundId, requestId },
  'booking.reservation.refund.settle': {
    reservationId,
    refundId,
    requestId,
    operatorAttested: true
  },
  'booking.resource.list': {},
  'booking.resource.read': { resourceId: 'resource-1' },
  'booking.resource.create': {
    input: {
      code: 'villa',
      label: 'Villa',
      timezone: 'Europe/Warsaw',
      currency: 'EUR'
    },
    requestId
  },
  'booking.resource.update': {
    resourceId: 'resource-1',
    input: {
      code: 'villa',
      label: 'Villa',
      timezone: 'Europe/Warsaw',
      currency: 'EUR'
    },
    lockVersion: 1,
    requestId
  },
  'booking.resource.archive': {
    resourceId: 'resource-1',
    lockVersion: 1,
    requestId
  },
  'booking.availability-block.list': { resourceId: 'resource-1' },
  'booking.availability-block.create': {
    input: {
      resourceId: 'resource-1',
      origin: 'manual',
      sourceCode: 'staff-block',
      sourceKey: 'maintenance-2026-10',
      startDate: '2026-10-01',
      endDate: '2026-10-02'
    },
    requestId
  },
  'booking.availability-block.release': {
    resourceId: 'resource-1',
    blockId: 'block-1',
    lockVersion: 1,
    requestId
  },
  'booking.pricing-plan.list': { resourceId: 'resource-1', limit: 25 },
  'booking.pricing-plan.read': { planId: 'plan-1' },
  'booking.pricing-plan.create-draft': {
    input: { resourceId: 'resource-1', label: 'Autumn', currency: 'EUR' },
    requestId
  },
  'booking.pricing-plan.replace-rules': {
    planId: 'plan-1',
    rules: [
      {
        kind: 'nightly-base',
        priority: 0,
        rateMinor: 10_000
      }
    ],
    lockVersion: 1,
    requestId
  },
  'booking.pricing-plan.preview': {
    planId: 'plan-1',
    request: pricingFacts
  },
  'booking.pricing-plan.publish': {
    planId: 'plan-1',
    lockVersion: 1,
    requestId
  },
  'booking.pricing-plan.retire': {
    planId: 'plan-1',
    lockVersion: 1,
    requestId
  },
  'booking.reservation-policy.list': { resourceId: 'resource-1', limit: 25 },
  'booking.reservation-policy.read': { policyId: 'policy-1' },
  'booking.reservation-policy.create-draft': {
    input: { resourceId: 'resource-1', ...reservationPolicy },
    requestId
  },
  'booking.reservation-policy.replace': {
    policyId: 'policy-1',
    ...reservationPolicy,
    lockVersion: 1,
    requestId
  },
  'booking.reservation-policy.publish': {
    policyId: 'policy-1',
    lockVersion: 1,
    requestId,
    operatorAttested: true
  },
  'booking.reservation-policy.retire': {
    policyId: 'policy-1',
    lockVersion: 1,
    requestId
  },
  'booking.quote.list': {},
  'booking.quote.read': { quoteId: 'quote-1' },
  'booking.quote.issue': {
    resourceId: 'resource-1',
    request: pricingFacts,
    offerExpiresAt: '2026-09-30T12:00:00.000Z',
    requestId
  },
  'booking.hold.list': { resourceId: 'resource-1', limit: 50 },
  'booking.hold.read': { holdId: 'hold-1' },
  'booking.hold.create': {
    quoteId: 'quote-1',
    expiresAt: '2026-09-30T12:00:00.000Z',
    requestId
  },
  'booking.hold.extend': {
    holdId: 'hold-1',
    lockVersion: 1,
    expiresAt: '2026-09-30T12:00:00.000Z',
    requestId
  },
  'booking.hold.release': { holdId: 'hold-1', lockVersion: 1, requestId },
  'booking.reservation.list': {
    resourceId: 'resource-1',
    limit: 50,
    before: {
      createdAt: '2026-09-29T10:00:00.000Z',
      id: 'reservation-cursor'
    }
  },
  'booking.reservation.read': { reservationId: 'reservation-1' },
  'booking.reservation.confirm': {
    intakeId: 'prepared-intake-1',
    lockVersion: 3,
    requestId
  },
  'booking.reservation.check-in': {
    reservationId: 'reservation-1',
    lockVersion: 3,
    requestId,
    operatorAttested: true
  },
  'booking.reservation.complete': {
    reservationId: 'reservation-1',
    lockVersion: 4,
    requestId,
    operatorAttested: true
  }
} satisfies Record<BookingMcpOperationId, unknown>;

const operationIds = [
  'booking.communication.status.list',
  'booking.reservation.cancellation.read',
  'booking.reservation.cancellation.preview',
  'booking.reservation.cancellation.request',
  'booking.reservation.awaiting.list',
  'booking.reservation.price.read',
  'booking.reservation.price.preview',
  'booking.reservation.price.adjust',
  'booking.reservation.refund.unconfirmed.list',
  'booking.reservation.refund.check',
  'booking.reservation.refund.settle',
  'booking.resource.list',
  'booking.resource.read',
  'booking.resource.create',
  'booking.resource.update',
  'booking.resource.archive',
  'booking.availability-block.list',
  'booking.availability-block.create',
  'booking.availability-block.release',
  'booking.pricing-plan.list',
  'booking.pricing-plan.read',
  'booking.pricing-plan.create-draft',
  'booking.pricing-plan.replace-rules',
  'booking.pricing-plan.preview',
  'booking.pricing-plan.publish',
  'booking.pricing-plan.retire',
  'booking.reservation-policy.list',
  'booking.reservation-policy.read',
  'booking.reservation-policy.create-draft',
  'booking.reservation-policy.replace',
  'booking.reservation-policy.publish',
  'booking.reservation-policy.retire',
  'booking.quote.list',
  'booking.quote.read',
  'booking.quote.issue',
  'booking.hold.list',
  'booking.hold.read',
  'booking.hold.create',
  'booking.hold.extend',
  'booking.hold.release',
  'booking.reservation.list',
  'booking.reservation.read',
  'booking.reservation.confirm',
  'booking.reservation.check-in',
  'booking.reservation.complete'
] satisfies readonly BookingMcpOperationId[];

describe('Booking MCP input schemas', () => {
  it('covers every private Booking operation and parses a representative input for each', () => {
    expect(Object.keys(bookingMcpInputSchemas).sort()).toEqual(
      [...operationIds].sort()
    );
    for (const operationId of operationIds) {
      expect(
        bookingMcpInputSchemas[operationId].safeParse(validInputs[operationId])
          .success,
        operationId
      ).toBe(true);
    }
    expect(bookingMcpInputSchemas).not.toHaveProperty(
      'booking.public-reservation.submit'
    );
    expect(bookingMcpInputSchemas).not.toHaveProperty(
      'booking.public-reservation.prepare'
    );
  });

  it('takes a reservation or an intake for a price, never both or neither', () => {
    for (const id of [
      'booking.reservation.price.read',
      'booking.reservation.price.preview',
      'booking.reservation.price.adjust'
    ] as const) {
      const { reservationId: booking, ...rest } = validInputs[id];
      const accepts = (target: object) =>
        bookingMcpInputSchemas[id].safeParse({ ...rest, ...target }).success;
      expect(accepts({ intakeId: booking })).toBe(true);
      expect(accepts({ intakeId: booking, reservationId: booking })).toBe(
        false
      );
      expect(accepts({})).toBe(false);
    }
  });

  it('settles a refund only with the attestation', () => {
    const schema = bookingMcpInputSchemas['booking.reservation.refund.settle'];
    const input = validInputs['booking.reservation.refund.settle'];
    expect(
      schema.safeParse({ ...input, operatorAttested: false }).success
    ).toBe(false);
    const { operatorAttested: _, ...unattested } = input;
    expect(schema.safeParse(unattested).success).toBe(false);
  });

  it('rejects forged actor, provenance, and idempotency fields', () => {
    expect(
      bookingMcpInputSchemas['booking.resource.create'].safeParse({
        ...validInputs['booking.resource.create'],
        actor: { userId: 'forged-admin' }
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.resource.create'].safeParse({
        input: {
          code: 'villa',
          label: 'Villa',
          timezone: 'Europe/Warsaw',
          currency: 'EUR',
          createdBy: 'forged-admin'
        },
        requestId
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.availability-block.create'].safeParse({
        input: {
          resourceId: 'resource-1',
          origin: 'external',
          sourceCode: 'calendar',
          sourceKey: 'external-event-1',
          startDate: '2026-10-01',
          endDate: '2026-10-02',
          providerId: 'forged-provider'
        },
        requestId
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.resource.create'].safeParse({
        ...validInputs['booking.resource.create'],
        idempotencyKey: requestId
      }).success
    ).toBe(false);
  });

  it('requires UUIDv4 request IDs on commands and bounded list limits', () => {
    expect(
      bookingMcpInputSchemas['booking.resource.create'].safeParse({
        input: {
          code: 'villa',
          label: 'Villa',
          timezone: 'Europe/Warsaw',
          currency: 'EUR'
        }
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.resource.create'].safeParse({
        ...validInputs['booking.resource.create'],
        requestId: 'request-1'
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.resource.list'].safeParse({
        limit: 101
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.availability-block.list'].safeParse({
        resourceId: 'resource-1',
        limit: 251
      }).success
    ).toBe(false);
  });

  it('keeps cancellation review and stay lifecycle commands explicitly attested', () => {
    const cancellation =
      validInputs['booking.reservation.cancellation.request'];
    expect(
      bookingMcpInputSchemas[
        'booking.reservation.cancellation.request'
      ].safeParse({ ...cancellation, operatorAttested: false }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas[
        'booking.reservation.cancellation.request'
      ].safeParse({
        reservationId,
        lockVersion: 1,
        requestId,
        operatorAttested: true
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.reservation.check-in'].safeParse({
        ...validInputs['booking.reservation.check-in'],
        operatorAttested: false
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.reservation.complete'].safeParse({
        reservationId: 'reservation-1',
        lockVersion: 4,
        requestId
      }).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.reservation-policy.publish'].safeParse({
        ...validInputs['booking.reservation-policy.publish'],
        operatorAttested: false
      }).success
    ).toBe(false);
  });

  it('confirms only a prepared intake identity and optimistic lock', () => {
    expect(
      bookingMcpInputSchemas['booking.reservation.confirm'].safeParse({
        intakeId: 'prepared-intake-1',
        lockVersion: 3,
        requestId,
        guestSnapshot: { givenName: 'Forged' },
        legalReceipts: []
      }).success
    ).toBe(false);
  });

  it('accepts each canonical pricing rule and rejects service-owned metadata', () => {
    const ruleCases = [
      { kind: 'nightly-base', priority: 0, rateMinor: 10_000 },
      {
        kind: 'nightly-season',
        priority: 1,
        startDate: '2026-10-01',
        endDate: '2026-11-01',
        rateMinor: 12_000,
        weekdays: [1, 3, 5]
      },
      {
        kind: 'nightly-date-override',
        priority: 2,
        date: '2026-10-31',
        rateMinor: 15_000
      },
      {
        kind: 'minimum-stay',
        priority: 3,
        minimumNights: 3,
        startDate: '2026-10-01',
        endDate: '2026-11-01',
        weekdays: [5, 6]
      },
      {
        kind: 'cleaning-fee',
        priority: 4,
        basis: 'per-stay',
        amountMinor: 5_000,
        occupancyBand: { minGuests: 2, maxGuests: 6 }
      },
      {
        kind: 'occupancy-surcharge',
        priority: 5,
        basis: 'per-night',
        includedGuests: 2,
        amountMinor: 1_000
      },
      {
        kind: 'pet-surcharge',
        priority: 6,
        basis: 'per-stay',
        amountMinor: 2_000
      },
      {
        kind: 'full-payment-discount',
        priority: 7,
        mode: 'fixed-minor',
        amountMinor: 3_000
      },
      {
        kind: 'full-payment-discount',
        priority: 8,
        mode: 'basis-points',
        basisPoints: 500
      }
    ];
    const base = validInputs['booking.pricing-plan.replace-rules'];
    for (const rule of ruleCases) {
      expect(
        bookingMcpInputSchemas['booking.pricing-plan.replace-rules'].safeParse(
          Object.assign({}, base, { rules: [rule] })
        ).success,
        rule.kind
      ).toBe(true);
    }
    expect(
      bookingMcpInputSchemas['booking.pricing-plan.replace-rules'].safeParse(
        Object.assign({}, base, {
          rules: [
            {
              kind: 'nightly-base',
              priority: 0,
              rateMinor: 10_000,
              id: 'caller-owned-id'
            }
          ]
        })
      ).success
    ).toBe(false);
    expect(
      bookingMcpInputSchemas['booking.pricing-plan.replace-rules'].safeParse(
        Object.assign({}, base, {
          rules: [
            {
              kind: 'full-payment-discount',
              priority: 0,
              mode: 'fixed-minor',
              amountMinor: 1_000,
              basisPoints: 500
            }
          ]
        })
      ).success
    ).toBe(false);
  });

  it('accepts fixed and percentage deposits plus valid tiered refund policies', () => {
    const base = validInputs['booking.reservation-policy.create-draft'];
    const input = base.input;
    for (const deposit of [
      { mode: 'fixed-minor', amountMinor: 12_500, dueWithinHours: 24 },
      { mode: 'basis-points', basisPoints: 3_000, dueWithinHours: 24 }
    ]) {
      expect(
        bookingMcpInputSchemas[
          'booking.reservation-policy.create-draft'
        ].safeParse(
          Object.assign({}, base, {
            input: Object.assign({}, input, { deposit })
          })
        ).success
      ).toBe(true);
    }
    for (const deposit of [
      { mode: 'fixed-minor', amountMinor: 0, dueWithinHours: 24 },
      { mode: 'basis-points', basisPoints: 0, dueWithinHours: 24 }
    ]) {
      expect(
        bookingMcpInputSchemas[
          'booking.reservation-policy.create-draft'
        ].safeParse(
          Object.assign({}, base, {
            input: Object.assign({}, input, { deposit })
          })
        ).success
      ).toBe(false);
    }
    expect(
      bookingMcpInputSchemas[
        'booking.reservation-policy.create-draft'
      ].safeParse(
        Object.assign({}, base, {
          input: Object.assign({}, input, { deposit: { mode: 'none' } })
        })
      ).success
    ).toBe(true);
    expect(
      bookingMcpInputSchemas[
        'booking.reservation-policy.create-draft'
      ].safeParse(
        Object.assign({}, base, {
          input: Object.assign({}, input, {
            cancellation: {
              mode: 'tiered',
              refundBasis: 'amount-paid',
              tiers: [
                { minimumDaysBeforeArrival: 10, refundBasisPoints: 5_000 },
                { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
              ]
            }
          })
        })
      ).success
    ).toBe(true);
    expect(
      bookingMcpInputSchemas[
        'booking.reservation-policy.create-draft'
      ].safeParse(
        Object.assign({}, base, {
          input: Object.assign({}, input, {
            cancellation: {
              mode: 'tiered',
              refundBasis: 'amount-paid',
              tiers: [
                { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 },
                { minimumDaysBeforeArrival: 10, refundBasisPoints: 5_000 }
              ]
            }
          })
        })
      ).success
    ).toBe(false);
  });
});

describe('Booking stay discount MCP rules', () => {
  const schema = bookingMcpInputSchemas['booking.pricing-plan.replace-rules'];
  const parse = (rules: unknown[]) =>
    schema.safeParse({ planId: 'plan', lockVersion: 1, requestId, rules });
  const tier = {
    kind: 'length-of-stay-discount',
    priority: 0,
    minimumNights: 7,
    basisPoints: 800
  };
  const excluded = {
    kind: 'stay-discount-exclusion',
    priority: 0,
    startDate: '2026-12-24',
    endDate: '2026-12-28'
  };
  it('accepts bounded tiers and civil half-open exclusions', () => {
    expect(parse([tier, excluded]).success).toBe(true);
    expect(
      parse([
        { ...tier, minimumNights: 3660, basisPoints: 10000 },
        { ...excluded, startDate: '2028-02-29', endDate: '2028-03-01' }
      ]).success
    ).toBe(true);
  });
  it.each([
    { ...tier, basisPoints: 0 },
    { ...tier, basisPoints: 10001 },
    { ...tier, minimumNights: 0 },
    { ...tier, minimumNights: 3661 },
    { ...tier, basisPoints: 1.5 },
    { ...tier, minimumNights: 1.5 },
    { ...tier, amountMinor: 5 },
    { ...tier, id: 'caller' },
    { ...excluded, startDate: '2026-02-30' },
    { ...excluded, endDate: '2026-02-30' },
    { ...excluded, endDate: excluded.startDate },
    { ...excluded, endDate: '2026-01-01' },
    { ...excluded, weekdays: [1] },
    { ...excluded, minimumNights: 7 }
  ])('rejects invalid or extended rule %j', (rule) => {
    expect(parse([rule]).success).toBe(false);
  });
});

describe('minimum-stay dateMatch MCP boundary', () => {
  const schema = bookingMcpInputSchemas['booking.pricing-plan.replace-rules'];
  const input = (rule: unknown) => ({
    planId: 'plan-1',
    lockVersion: 1,
    rules: [rule],
    requestId
  });
  it.each([undefined, 'arrival', 'any-night'])(
    'accepts optional mode %s',
    (dateMatch) => {
      expect(
        schema.safeParse(
          input({
            kind: 'minimum-stay',
            priority: 0,
            minimumNights: 4,
            ...(dateMatch === undefined ? {} : { dateMatch })
          })
        ).success
      ).toBe(true);
    }
  );
  it.each(['other', null, 1])('rejects invalid mode %s', (dateMatch) => {
    expect(
      schema.safeParse(
        input({
          kind: 'minimum-stay',
          priority: 0,
          minimumNights: 4,
          dateMatch
        })
      ).success
    ).toBe(false);
  });
  it('rejects the field on other rules', () => {
    expect(
      schema.safeParse(
        input({
          kind: 'nightly-base',
          priority: 0,
          rateMinor: 100,
          dateMatch: 'any-night'
        })
      ).success
    ).toBe(false);
  });
});
