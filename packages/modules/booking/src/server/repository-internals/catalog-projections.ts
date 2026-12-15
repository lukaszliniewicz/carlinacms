import type {
  BookingAvailabilityBlockSummary,
  BookingResourceSummary
} from '../../types';
import type {
  BookingPricingPlanDetail,
  BookingPricingPlanSummary,
  BookingPricingRuleRecord,
  BookingReservationPolicyDetail,
  BookingReservationPolicySummary
} from '../contracts';
import type { BookingPricingPlan, BookingPricingRule } from '../../pricing';
import type {
  bookingAvailabilityBlocks,
  bookingPricingPlans,
  bookingPricingRules,
  bookingReservationPolicies,
  bookingResources
} from '../db-schema';
import { rehydrateBookingReservationPolicySnapshot } from '../reservation-policy';

export function resource(
  row: typeof bookingResources.$inferSelect
): BookingResourceSummary {
  return Object.freeze({
    id: row.id,
    code: row.code,
    label: row.label,
    timezone: row.timezone,
    currency: row.defaultCurrency,
    state: row.state === 'archived' ? 'archived' : 'active',
    version: row.lockVersion,
    updatedAt: row.updatedAt.toISOString()
  });
}

export function block(
  row: typeof bookingAvailabilityBlocks.$inferSelect
): BookingAvailabilityBlockSummary {
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    origin: row.origin === 'external' ? 'external' : 'manual',
    sourceCode: row.sourceCode,
    sourceKey: row.sourceKey,
    startDate: row.startDate,
    endDate: row.endDate,
    state: row.state === 'released' ? 'released' : 'active',
    version: row.lockVersion,
    ...(row.releasedAt ? { releasedAt: row.releasedAt.toISOString() } : {}),
    updatedAt: row.updatedAt.toISOString()
  });
}

function isoDate(value: string | Date | null): string | undefined {
  if (value === null) return undefined;
  if (typeof value === 'string') return value;
  return value.toISOString().slice(0, 10);
}

function isoTimestamp(value: Date | string | null): string | undefined {
  if (value === null) return undefined;
  return typeof value === 'string'
    ? new Date(value).toISOString()
    : value.toISOString();
}

function weekdayValues(mask: number | null): readonly number[] | undefined {
  if (mask === null || mask === undefined) return undefined;
  const values = Array.from({ length: 7 }, (_, index) => index + 1).filter(
    (day) => (mask & (1 << (day - 1))) !== 0
  );
  return values.length ? values : undefined;
}

export function pricingPlanSummary(
  row: typeof bookingPricingPlans.$inferSelect
): BookingPricingPlanSummary {
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    label: row.label,
    currency: row.currency,
    state: row.state as BookingPricingPlanSummary['state'],
    version: row.lockVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(isoTimestamp(row.publishedAt)
      ? { publishedAt: isoTimestamp(row.publishedAt)! }
      : {}),
    ...(isoTimestamp(row.retiredAt)
      ? { retiredAt: isoTimestamp(row.retiredAt)! }
      : {})
  });
}

function pricingRule(
  row: typeof bookingPricingRules.$inferSelect
): BookingPricingRuleRecord {
  const common = {
    id: row.id,
    version: row.lockVersion,
    priority: row.priority,
    kind: row.kind as BookingPricingRuleRecord['kind']
  } as const;
  const weekdays = weekdayValues(row.weekdayMask);
  switch (row.kind) {
    case 'nightly-base':
      return Object.freeze({
        ...common,
        kind: 'nightly-base',
        rateMinor: row.rateMinor!,
        ...(weekdays ? { weekdays } : {})
      });
    case 'nightly-season':
      return Object.freeze({
        ...common,
        kind: 'nightly-season',
        startDate: isoDate(row.startDate)!,
        endDate: isoDate(row.endDate)!,
        rateMinor: row.rateMinor!,
        ...(weekdays ? { weekdays } : {})
      });
    case 'nightly-date-override':
      return Object.freeze({
        ...common,
        kind: 'nightly-date-override',
        overrideDate: isoDate(row.overrideDate)!,
        rateMinor: row.rateMinor!
      });
    case 'minimum-stay':
      return Object.freeze({
        ...common,
        kind: 'minimum-stay',
        minimumNights: row.minimumNights!,
        ...(row.dateMatch !== null
          ? { dateMatch: row.dateMatch as 'arrival' | 'any-night' }
          : {}),
        ...(isoDate(row.startDate)
          ? { startDate: isoDate(row.startDate)! }
          : {}),
        ...(isoDate(row.endDate) ? { endDate: isoDate(row.endDate)! } : {}),
        ...(weekdays ? { weekdays } : {})
      });
    case 'cleaning-fee':
      return Object.freeze({
        ...common,
        kind: 'cleaning-fee',
        basis: row.basis as 'per-stay' | 'per-night',
        amountMinor: row.amountMinor!,
        ...(row.minGuests !== null ? { minGuests: row.minGuests! } : {}),
        ...(row.maxGuests !== null ? { maxGuests: row.maxGuests! } : {})
      });
    case 'occupancy-surcharge':
      return Object.freeze({
        ...common,
        kind: 'occupancy-surcharge',
        basis: row.basis as 'per-stay' | 'per-night',
        includedGuests: row.includedGuests!,
        amountMinor: row.amountMinor!
      });
    case 'pet-surcharge':
      return Object.freeze({
        ...common,
        kind: 'pet-surcharge',
        basis: row.basis as 'per-stay' | 'per-night',
        amountMinor: row.amountMinor!
      });
    case 'length-of-stay-discount':
      return Object.freeze({
        ...common,
        kind: 'length-of-stay-discount',
        minimumNights: row.minimumNights!,
        basisPoints: row.basisPoints!
      });
    case 'stay-discount-exclusion':
      return Object.freeze({
        ...common,
        kind: 'stay-discount-exclusion',
        startDate: isoDate(row.startDate)!,
        endDate: isoDate(row.endDate)!
      });
    case 'full-payment-discount':
      return Object.freeze({
        ...common,
        kind: 'full-payment-discount',
        discountMode: row.discountMode as 'fixed-minor' | 'basis-points',
        ...(row.amountMinor !== null ? { amountMinor: row.amountMinor! } : {}),
        ...(row.basisPoints !== null ? { basisPoints: row.basisPoints! } : {})
      });
    default:
      throw new Error('Stored booking pricing rule kind is invalid.');
  }
}

export function pricingDetail(
  planRow: typeof bookingPricingPlans.$inferSelect,
  ruleRows: readonly (typeof bookingPricingRules.$inferSelect)[]
): BookingPricingPlanDetail {
  return Object.freeze({
    ...pricingPlanSummary(planRow),
    rules: Object.freeze(ruleRows.map(pricingRule))
  });
}

export function reservationPolicySummary(
  row: typeof bookingReservationPolicies.$inferSelect
): BookingReservationPolicySummary {
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    label: row.label,
    state: row.state as BookingReservationPolicySummary['state'],
    version: row.policyVersion,
    lockVersion: row.lockVersion,
    snapshotVersion: row.snapshotVersion,
    snapshotHash: row.snapshotHash,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(isoTimestamp(row.publishedAt)
      ? { publishedAt: isoTimestamp(row.publishedAt)! }
      : {}),
    ...(isoTimestamp(row.retiredAt)
      ? { retiredAt: isoTimestamp(row.retiredAt)! }
      : {})
  });
}

export function reservationPolicyDetail(
  row: typeof bookingReservationPolicies.$inferSelect
): BookingReservationPolicyDetail {
  const snapshot = rehydrateBookingReservationPolicySnapshot(
    row.snapshot,
    row.snapshotHash
  );
  if (
    snapshot.id !== row.id ||
    snapshot.resourceId !== row.resourceId ||
    snapshot.version !== row.policyVersion ||
    snapshot.label !== row.label
  ) {
    throw new Error('Stored booking reservation policy header mismatch.');
  }
  return Object.freeze({ ...reservationPolicySummary(row), snapshot });
}

function evaluatorRule(record: BookingPricingRuleRecord): BookingPricingRule {
  const identity = {
    id: record.id,
    version: record.version,
    priority: record.priority
  };
  switch (record.kind) {
    case 'nightly-base':
      return {
        ...identity,
        kind: record.kind,
        rateMinor: record.rateMinor!,
        ...(record.weekdays ? { weekdays: record.weekdays } : {})
      };
    case 'nightly-season':
      return {
        ...identity,
        kind: record.kind,
        startDate: record.startDate!,
        endDate: record.endDate!,
        rateMinor: record.rateMinor!,
        ...(record.weekdays ? { weekdays: record.weekdays } : {})
      };
    case 'nightly-date-override':
      return {
        ...identity,
        kind: record.kind,
        date: record.overrideDate!,
        rateMinor: record.rateMinor!
      };
    case 'minimum-stay':
      return {
        ...identity,
        kind: record.kind,
        minimumNights: record.minimumNights!,
        ...(record.dateMatch !== undefined
          ? { dateMatch: record.dateMatch }
          : {}),
        ...(record.startDate ? { startDate: record.startDate } : {}),
        ...(record.endDate ? { endDate: record.endDate } : {}),
        ...(record.weekdays ? { weekdays: record.weekdays } : {})
      };
    case 'cleaning-fee':
      return {
        ...identity,
        kind: record.kind,
        basis: record.basis!,
        amountMinor: record.amountMinor!,
        ...(record.minGuests !== undefined
          ? {
              occupancyBand: {
                minGuests: record.minGuests,
                ...(record.maxGuests !== undefined
                  ? { maxGuests: record.maxGuests }
                  : {})
              }
            }
          : {})
      };
    case 'occupancy-surcharge':
      return {
        ...identity,
        kind: record.kind,
        basis: record.basis!,
        includedGuests: record.includedGuests!,
        amountMinor: record.amountMinor!
      };
    case 'pet-surcharge':
      return {
        ...identity,
        kind: record.kind,
        basis: record.basis!,
        amountMinor: record.amountMinor!
      };
    case 'length-of-stay-discount':
      return {
        ...identity,
        kind: record.kind,
        minimumNights: record.minimumNights!,
        basisPoints: record.basisPoints!
      };
    case 'stay-discount-exclusion':
      return {
        ...identity,
        kind: record.kind,
        startDate: record.startDate!,
        endDate: record.endDate!
      };
    case 'full-payment-discount':
      return {
        ...identity,
        kind: record.kind,
        mode: record.discountMode!,
        ...(record.amountMinor !== undefined
          ? { amountMinor: record.amountMinor }
          : {}),
        ...(record.basisPoints !== undefined
          ? { basisPoints: record.basisPoints }
          : {})
      };
  }
}

export function evaluatorPlan(
  detail: BookingPricingPlanDetail
): BookingPricingPlan {
  return {
    id: detail.id,
    resourceId: detail.resourceId,
    version: detail.version,
    currency: detail.currency,
    rules: detail.rules.map(evaluatorRule)
  };
}
