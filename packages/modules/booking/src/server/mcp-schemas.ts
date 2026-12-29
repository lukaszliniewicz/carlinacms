import { z } from 'zod';
import { boundedArray } from '@carlinacms/sveltekit/server/api/bounded-array';
import {
  opaqueString,
  utcTimestampPattern,
  uuidV4
} from '@carlinacms/agent/mcp/schemas';

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;
const CIVIL_DATE =
  /^(?:[1-9]\d{3})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/u;
const CANONICAL_UTC_TIMESTAMP =
  /^(?:[1-9]\d{3})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/u;
const CODE = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/u;
const ISO_CURRENCIES = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : ['EUR', 'USD', 'GBP', 'PLN']
);
const IANA_TIMEZONES = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['UTC', 'Europe/Warsaw']
);

const id = opaqueString(36);
const requestId = z.string().regex(uuidV4);
const civilDate = z.string().regex(CIVIL_DATE);
const utcTimestamp = z.string().regex(utcTimestampPattern);
const canonicalUtcTimestamp = z.string().regex(CANONICAL_UTC_TIMESTAMP);
const currencyCode = z
  .string()
  .regex(/^[A-Z]{3}$/u)
  .refine((currency) => ISO_CURRENCIES.has(currency));
const timezoneName = opaqueString(64).refine(
  (timezone) =>
    IANA_TIMEZONES.has(timezone) &&
    Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions()
      .timeZone === timezone
);

function safeInteger(minimum: number, maximum: number) {
  return z.number().int().min(minimum).max(maximum);
}

const positiveLockVersion = safeInteger(1, MAX_SAFE_INTEGER);
const smallDatabaseLockVersion = safeInteger(1, 2_147_483_647);
const listLimit100 = safeInteger(1, 100);
const listLimit250 = safeInteger(1, 250);
const pricingAmount = safeInteger(0, MAX_SAFE_INTEGER);
const pricingPriority = safeInteger(-2_147_483_648, 2_147_483_647);
const guestCount = safeInteger(0, 1_000);
const basisPoints = safeInteger(0, 10_000);

const pricingFacts = z
  .strictObject({
    arrival: civilDate,
    departure: civilDate,
    adults: guestCount,
    children: guestCount,
    pets: safeInteger(0, 2),
    payment: z.enum(['deposit', 'full'])
  })
  .refine(
    (value) =>
      value.departure > value.arrival && value.adults + value.children <= 1_000
  );

const weekdays = boundedArray(safeInteger(1, 7), 7, { min: 1 }).refine(
  (days) => new Set(days).size === days.length
);

const nightlyBaseRule = z.strictObject({
  kind: z.literal('nightly-base'),
  priority: pricingPriority,
  rateMinor: pricingAmount,
  weekdays: weekdays.optional()
});

const nightlySeasonRule = z
  .strictObject({
    kind: z.literal('nightly-season'),
    priority: pricingPriority,
    startDate: civilDate,
    endDate: civilDate,
    rateMinor: pricingAmount,
    weekdays: weekdays.optional()
  })
  .refine((rule) => rule.endDate > rule.startDate);

const nightlyDateOverrideRule = z.strictObject({
  kind: z.literal('nightly-date-override'),
  priority: pricingPriority,
  date: civilDate,
  rateMinor: pricingAmount
});

const minimumStayRule = z
  .strictObject({
    kind: z.literal('minimum-stay'),
    dateMatch: z.enum(['arrival', 'any-night']).optional(),
    priority: pricingPriority,
    minimumNights: safeInteger(1, 3_660),
    startDate: civilDate.optional(),
    endDate: civilDate.optional(),
    weekdays: weekdays.optional()
  })
  .refine(
    (rule) =>
      (rule.startDate === undefined) === (rule.endDate === undefined) &&
      (rule.startDate === undefined || rule.endDate! > rule.startDate)
  );

const guestBand = z
  .strictObject({
    minGuests: guestCount,
    maxGuests: guestCount.optional()
  })
  .refine(
    (band) => band.maxGuests === undefined || band.minGuests <= band.maxGuests
  );

const cleaningFeeRule = z.strictObject({
  kind: z.literal('cleaning-fee'),
  priority: pricingPriority,
  basis: z.enum(['per-stay', 'per-night']),
  amountMinor: pricingAmount,
  occupancyBand: guestBand.optional()
});

const occupancySurchargeRule = z.strictObject({
  kind: z.literal('occupancy-surcharge'),
  priority: pricingPriority,
  basis: z.enum(['per-stay', 'per-night']),
  includedGuests: guestCount,
  amountMinor: pricingAmount
});

const petSurchargeRule = z.strictObject({
  kind: z.literal('pet-surcharge'),
  priority: pricingPriority,
  basis: z.enum(['per-stay', 'per-night']),
  amountMinor: pricingAmount
});

const fixedFullPaymentDiscountRule = z.strictObject({
  kind: z.literal('full-payment-discount'),
  priority: pricingPriority,
  mode: z.literal('fixed-minor'),
  amountMinor: pricingAmount
});

const percentageFullPaymentDiscountRule = z.strictObject({
  kind: z.literal('full-payment-discount'),
  priority: pricingPriority,
  mode: z.literal('basis-points'),
  basisPoints
});

const lengthOfStayDiscountRule = z.strictObject({
  kind: z.literal('length-of-stay-discount'),
  priority: pricingPriority,
  minimumNights: safeInteger(1, 3_660),
  basisPoints: safeInteger(1, 10_000)
});
const stayDiscountExclusionRule = z
  .strictObject({
    kind: z.literal('stay-discount-exclusion'),
    priority: pricingPriority,
    startDate: civilDate.refine(validCivilDate),
    endDate: civilDate.refine(validCivilDate)
  })
  .refine((rule) => rule.startDate < rule.endDate);
function validCivilDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const pricingRule = z.union([
  nightlyBaseRule,
  nightlySeasonRule,
  nightlyDateOverrideRule,
  minimumStayRule,
  cleaningFeeRule,
  occupancySurchargeRule,
  petSurchargeRule,
  fixedFullPaymentDiscountRule,
  percentageFullPaymentDiscountRule,
  lengthOfStayDiscountRule,
  stayDiscountExclusionRule
]);

const pricingRules = boundedArray(pricingRule, 4_096);

const depositPolicy = z.union([
  z.strictObject({ mode: z.literal('none') }),
  z.strictObject({
    mode: z.literal('fixed-minor'),
    amountMinor: safeInteger(1, MAX_SAFE_INTEGER),
    dueWithinHours: safeInteger(1, 8_760)
  }),
  z.strictObject({
    mode: z.literal('basis-points'),
    basisPoints: safeInteger(1, 10_000),
    dueWithinHours: safeInteger(1, 8_760)
  })
]);

const balanceDuePolicy = z.union([
  z.strictObject({ mode: z.literal('on-arrival') }),
  z.strictObject({ mode: z.literal('on-confirmation') }),
  z.strictObject({
    mode: z.literal('days-before-arrival'),
    daysBeforeArrival: safeInteger(0, 3_660)
  })
]);

const cancellationPolicy = z.union([
  z.strictObject({ mode: z.literal('retain-confirmation-deposit') }),
  z.strictObject({ mode: z.literal('non-refundable') }),
  z
    .strictObject({
      mode: z.literal('tiered'),
      refundBasis: z.literal('amount-paid'),
      tiers: boundedArray(
        z.strictObject({
          minimumDaysBeforeArrival: safeInteger(0, 3_660),
          refundBasisPoints: basisPoints
        }),
        32,
        { min: 1 }
      )
    })
    .refine((policy) => {
      let previousDays = Number.POSITIVE_INFINITY;
      let previousRefund = 10_000;
      for (const tier of policy.tiers) {
        if (
          tier.minimumDaysBeforeArrival >= previousDays ||
          tier.refundBasisPoints > previousRefund
        ) {
          return false;
        }
        previousDays = tier.minimumDaysBeforeArrival;
        previousRefund = tier.refundBasisPoints;
      }
      return previousDays === 0;
    })
]);

const reservationPolicyFields = {
  label: opaqueString(255),
  deposit: depositPolicy,
  balanceDue: balanceDuePolicy,
  cancellation: cancellationPolicy,
  securityDeposit: z
    .union([
      z.strictObject({ mode: z.literal('none') }),
      z.strictObject({
        mode: z.literal('fixed-minor'),
        amountMinor: safeInteger(1, MAX_SAFE_INTEGER),
        collection: z.literal('manual-on-arrival'),
        returnWithinDays: safeInteger(1, 30)
      })
    ])
    .optional()
};

const beforeCursor = z.strictObject({
  createdAt: canonicalUtcTimestamp,
  id
});

export const bookingCancellationResolutionSchema = z.union([
  z.strictObject({ mode: z.literal('policy') }),
  z.strictObject({
    mode: z.literal('return-all'),
    reason: z.enum([
      'mutual-agreement',
      'neither-party-responsible',
      'operator-non-performance'
    ]),
    evidenceReference: z
      .string()
      .min(4)
      .max(120)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u)
  })
]);

const positiveAmount = safeInteger(1, MAX_SAFE_INTEGER);
const priceChange = z
  .union([
    z.strictObject({
      kind: z.literal('discount'),
      amountMinor: positiveAmount
    }),
    z.strictObject({
      kind: z.literal('discount'),
      basisPoints: safeInteger(1, 10_000)
    }),
    z.strictObject({ kind: z.literal('charge'), amountMinor: positiveAmount }),
    z.strictObject({
      kind: z.literal('guests'),
      adults: safeInteger(1, 1_000),
      children: guestCount,
      pets: safeInteger(0, 2),
      priceChangeMinor: safeInteger(-MAX_SAFE_INTEGER, MAX_SAFE_INTEGER)
        .describe(
          "A signed amount to use instead of the difference the booking's own price rules give."
        )
        .optional()
    })
  ])
  .describe(
    'A discount (an amount or basis points of the present price), an extra charge, or a new party.'
  );

const priceTarget = {
  reservationId: requestId.optional().describe('A confirmed reservation.'),
  intakeId: requestId
    .optional()
    .describe(
      'A booking awaiting its first payment, from booking_reservation_awaiting_list. Give this or reservationId, not both.'
    )
};
const onePriceTarget = (value: {
  readonly reservationId?: string | undefined;
  readonly intakeId?: string | undefined;
}) => (value.reservationId === undefined) !== (value.intakeId === undefined);

const refundTarget = {
  reservationId: requestId.describe(
    'From booking_reservation_refund_unconfirmed_list.'
  ),
  refundId: requestId.describe(
    'From booking_reservation_refund_unconfirmed_list.'
  ),
  requestId
};

export const bookingMcpInputSchemas = {
  'booking.communication.status.list': z.strictObject({
    limit: z.number().int().min(1).max(100).optional()
  }),
  'booking.reservation.cancellation.read': z.strictObject({
    reservationId: requestId
  }),
  'booking.reservation.cancellation.preview': z.strictObject({
    reservationId: requestId,
    lockVersion: smallDatabaseLockVersion,
    requestId,
    resolution: bookingCancellationResolutionSchema.optional()
  }),
  'booking.reservation.cancellation.request': z.union([
    z.strictObject({
      reservationId: requestId,
      lockVersion: smallDatabaseLockVersion,
      requestId,
      reviewedRefundBasisPoints: basisPoints,
      operatorAttested: z.literal(true)
    }),
    z.strictObject({
      reservationId: requestId,
      lockVersion: smallDatabaseLockVersion,
      requestId,
      reviewedRetentionMinor: safeInteger(0, MAX_SAFE_INTEGER),
      resolution: bookingCancellationResolutionSchema,
      operatorAttested: z.literal(true)
    })
  ]),
  'booking.reservation.awaiting.list': z.strictObject({
    limit: listLimit100.optional()
  }),
  'booking.reservation.price.read': z
    .strictObject(priceTarget)
    .refine(onePriceTarget),
  'booking.reservation.price.preview': z
    .strictObject({ ...priceTarget, change: priceChange })
    .refine(onePriceTarget),
  'booking.reservation.price.adjust': z
    .strictObject({
      ...priceTarget,
      change: priceChange,
      reason: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe('Why the price changes. Staff only; the guest is not told.'),
      reviewedTotalMinor: safeInteger(0, MAX_SAFE_INTEGER).describe(
        'totalMinor from the preview.'
      ),
      reviewedRefundMinor: safeInteger(0, MAX_SAFE_INTEGER).describe(
        'payments.refundMinor from the preview, or 0 without payments.'
      ),
      requestId,
      operatorAttested: z.literal(true)
    })
    .refine(onePriceTarget),
  'booking.reservation.refund.unconfirmed.list': z.strictObject({
    limit: listLimit100.optional()
  }),
  'booking.reservation.refund.check': z.strictObject(refundTarget),
  'booking.reservation.refund.settle': z.strictObject({
    ...refundTarget,
    operatorAttested: z
      .literal(true)
      .describe(
        'A person looked up the payment in the payment provider dashboard and it shows no such refund.'
      )
  }),
  'booking.resource.list': z.strictObject({ limit: listLimit100.optional() }),
  'booking.resource.read': z.strictObject({ resourceId: id }),
  'booking.resource.create': z.strictObject({
    input: z.strictObject({
      code: z.string().regex(CODE),
      label: opaqueString(255),
      timezone: timezoneName,
      currency: currencyCode
    }),
    requestId
  }),
  'booking.resource.update': z.strictObject({
    resourceId: id,
    input: z.strictObject({
      code: z.string().regex(CODE),
      label: opaqueString(255),
      timezone: timezoneName,
      currency: currencyCode
    }),
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.resource.archive': z.strictObject({
    resourceId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.availability-block.list': z.strictObject({
    resourceId: id,
    limit: listLimit250.optional()
  }),
  'booking.availability-block.create': z.strictObject({
    input: z
      .strictObject({
        resourceId: id,
        origin: z.literal('manual'),
        sourceCode: opaqueString(128),
        sourceKey: opaqueString(256),
        startDate: civilDate,
        endDate: civilDate
      })
      .refine((input) => input.endDate > input.startDate),
    requestId
  }),
  'booking.availability-block.release': z.strictObject({
    resourceId: id,
    blockId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.pricing-plan.list': z.strictObject({
    resourceId: id.optional(),
    limit: listLimit100.optional()
  }),
  'booking.pricing-plan.read': z.strictObject({ planId: id }),
  'booking.pricing-plan.create-draft': z.strictObject({
    input: z.strictObject({
      resourceId: id,
      label: opaqueString(255),
      currency: currencyCode
    }),
    requestId
  }),
  'booking.pricing-plan.replace-rules': z.strictObject({
    planId: id,
    rules: pricingRules,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.pricing-plan.preview': z.strictObject({
    planId: id,
    request: pricingFacts
  }),
  'booking.pricing-plan.publish': z.strictObject({
    planId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.pricing-plan.retire': z.strictObject({
    planId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.reservation-policy.list': z.strictObject({
    resourceId: id.optional(),
    limit: listLimit100.optional()
  }),
  'booking.reservation-policy.read': z.strictObject({ policyId: id }),
  'booking.reservation-policy.create-draft': z.strictObject({
    input: z.strictObject({
      resourceId: id,
      ...reservationPolicyFields
    }),
    requestId
  }),
  'booking.reservation-policy.replace': z.strictObject({
    policyId: id,
    ...reservationPolicyFields,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.reservation-policy.publish': z.strictObject({
    policyId: id,
    lockVersion: positiveLockVersion,
    requestId,
    operatorAttested: z.literal(true)
  }),
  'booking.reservation-policy.retire': z.strictObject({
    policyId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.quote.list': z.strictObject({ limit: listLimit100.optional() }),
  'booking.quote.read': z.strictObject({ quoteId: id }),
  'booking.quote.issue': z.strictObject({
    resourceId: id,
    request: pricingFacts,
    offerExpiresAt: utcTimestamp.optional(),
    requestId
  }),
  'booking.hold.list': z.strictObject({
    resourceId: id.optional(),
    limit: listLimit250.optional()
  }),
  'booking.hold.read': z.strictObject({ holdId: id }),
  'booking.hold.create': z.strictObject({
    quoteId: id,
    expiresAt: utcTimestamp,
    requestId
  }),
  'booking.hold.extend': z.strictObject({
    holdId: id,
    lockVersion: positiveLockVersion,
    expiresAt: utcTimestamp,
    requestId
  }),
  'booking.hold.release': z.strictObject({
    holdId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.reservation.list': z.strictObject({
    resourceId: id.optional(),
    limit: listLimit250.optional(),
    before: beforeCursor.optional()
  }),
  'booking.reservation.read': z.strictObject({ reservationId: id }),
  'booking.reservation.confirm': z.strictObject({
    intakeId: id,
    lockVersion: positiveLockVersion,
    requestId
  }),
  'booking.reservation.check-in': z.strictObject({
    reservationId: id,
    lockVersion: positiveLockVersion,
    requestId,
    operatorAttested: z.literal(true)
  }),
  'booking.reservation.complete': z.strictObject({
    reservationId: id,
    lockVersion: positiveLockVersion,
    requestId,
    operatorAttested: z.literal(true)
  })
} as const;

export type BookingMcpOperationId = keyof typeof bookingMcpInputSchemas;
