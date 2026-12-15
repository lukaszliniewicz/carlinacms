import type {
  BookingPricingPlanDetail,
  BookingPricingRuleRecord
} from './contracts';

const MAX_RULES = 4_096;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_GUESTS = 1_000;
const MAX_NIGHTS = 3_660;
const MAX_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

export interface BookingPricingPublicationValidation {
  readonly ok: true;
}

export interface BookingPricingPublicationFailure {
  readonly ok: false;
  readonly ruleIds: readonly string[];
  readonly reason: string;
}

export type BookingPricingPublicationResult =
  BookingPricingPublicationValidation | BookingPricingPublicationFailure;

function date(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = MAX_DATE.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1) return undefined;
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  )
    return undefined;
  return parsed.getTime();
}

function weekdayOverlap(
  left: readonly number[] | undefined,
  right: readonly number[] | undefined
): boolean {
  if (!left || !right) return true;
  const rightSet = new Set(right);
  return left.some((day) => rightSet.has(day));
}

function dateRangeOverlap(
  leftStart: string | undefined,
  leftEnd: string | undefined,
  rightStart: string | undefined,
  rightEnd: string | undefined
): boolean {
  const starts = [date(leftStart), date(rightStart)];
  const ends = [date(leftEnd), date(rightEnd)];
  if (
    starts.some((value) => value === undefined) ||
    ends.some((value) => value === undefined)
  ) {
    return false;
  }
  return starts[0]! < ends[1]! && starts[1]! < ends[0]!;
}

function guestBandOverlap(
  left: BookingPricingRuleRecord,
  right: BookingPricingRuleRecord
): boolean {
  const leftMin = left.minGuests ?? 0;
  const rightMin = right.minGuests ?? 0;
  const leftMax = left.maxGuests ?? Number.POSITIVE_INFINITY;
  const rightMax = right.maxGuests ?? Number.POSITIVE_INFINITY;
  return leftMin <= rightMax && rightMin <= leftMax;
}

function invalid(
  reason: string,
  ruleIds: readonly string[]
): BookingPricingPublicationFailure {
  return { ok: false, reason, ruleIds: [...new Set(ruleIds)].sort() };
}

function validRule(rule: BookingPricingRuleRecord): boolean {
  if (
    !rule.id ||
    !Number.isSafeInteger(rule.version) ||
    rule.version < 1 ||
    !Number.isSafeInteger(rule.priority)
  ) {
    return false;
  }
  if (
    rule.dateMatch !== undefined &&
    (rule.kind !== 'minimum-stay' ||
      !['arrival', 'any-night'].includes(rule.dateMatch))
  )
    return false;
  const safeAmount = (value: number | undefined) =>
    value === undefined ||
    (Number.isSafeInteger(value) && value >= 0 && value <= MAX_SAFE);
  if (!safeAmount(rule.rateMinor) || !safeAmount(rule.amountMinor))
    return false;
  if (
    rule.weekdays &&
    (rule.weekdays.length === 0 ||
      rule.weekdays.length > 7 ||
      new Set(rule.weekdays).size !== rule.weekdays.length ||
      rule.weekdays.some(
        (day) => !Number.isSafeInteger(day) || day < 1 || day > 7
      ))
  )
    return false;
  if (rule.startDate !== undefined || rule.endDate !== undefined) {
    const start = date(rule.startDate);
    const end = date(rule.endDate);
    if (start === undefined || end === undefined || start >= end) return false;
  }
  if (rule.overrideDate !== undefined && date(rule.overrideDate) === undefined)
    return false;
  if (
    rule.minGuests !== undefined &&
    (!Number.isSafeInteger(rule.minGuests) ||
      rule.minGuests < 0 ||
      rule.minGuests > MAX_GUESTS)
  )
    return false;
  if (
    rule.maxGuests !== undefined &&
    (!Number.isSafeInteger(rule.maxGuests) ||
      rule.maxGuests < 0 ||
      rule.maxGuests > MAX_GUESTS)
  )
    return false;
  if (
    rule.minGuests !== undefined &&
    rule.maxGuests !== undefined &&
    rule.minGuests > rule.maxGuests
  )
    return false;
  if (
    rule.includedGuests !== undefined &&
    (!Number.isSafeInteger(rule.includedGuests) ||
      rule.includedGuests < 0 ||
      rule.includedGuests > MAX_GUESTS)
  )
    return false;
  if (
    rule.minimumNights !== undefined &&
    (!Number.isSafeInteger(rule.minimumNights) ||
      rule.minimumNights < 1 ||
      rule.minimumNights > MAX_NIGHTS)
  )
    return false;
  if (
    rule.basisPoints !== undefined &&
    (!Number.isSafeInteger(rule.basisPoints) ||
      rule.basisPoints < 0 ||
      rule.basisPoints > 10_000)
  )
    return false;
  if (
    rule.basis !== undefined &&
    rule.basis !== 'per-stay' &&
    rule.basis !== 'per-night'
  )
    return false;
  if (
    rule.discountMode !== undefined &&
    rule.discountMode !== 'fixed-minor' &&
    rule.discountMode !== 'basis-points'
  )
    return false;
  switch (rule.kind) {
    case 'nightly-base':
      return (
        rule.rateMinor !== undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'nightly-season':
      return (
        rule.rateMinor !== undefined &&
        rule.startDate !== undefined &&
        rule.endDate !== undefined &&
        rule.overrideDate === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'nightly-date-override':
      return (
        rule.rateMinor !== undefined &&
        rule.overrideDate !== undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.weekdays === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'minimum-stay':
      return (
        rule.minimumNights !== undefined &&
        rule.rateMinor === undefined &&
        rule.overrideDate === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'cleaning-fee':
      return (
        rule.basis !== undefined &&
        rule.amountMinor !== undefined &&
        rule.rateMinor === undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined &&
        (rule.maxGuests === undefined || rule.minGuests !== undefined)
      );
    case 'occupancy-surcharge':
      return (
        rule.basis !== undefined &&
        rule.amountMinor !== undefined &&
        rule.includedGuests !== undefined &&
        rule.rateMinor === undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'pet-surcharge':
      return (
        rule.basis !== undefined &&
        rule.amountMinor !== undefined &&
        rule.rateMinor === undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'length-of-stay-discount':
      return (
        Object.keys(rule).every((key) =>
          [
            'id',
            'version',
            'priority',
            'kind',
            'minimumNights',
            'basisPoints'
          ].includes(key)
        ) &&
        rule.minimumNights !== undefined &&
        rule.basisPoints !== undefined &&
        rule.basisPoints >= 1 &&
        rule.rateMinor === undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.discountMode === undefined
      );
    case 'stay-discount-exclusion':
      return (
        Object.keys(rule).every((key) =>
          [
            'id',
            'version',
            'priority',
            'kind',
            'startDate',
            'endDate'
          ].includes(key)
        ) &&
        rule.startDate !== undefined &&
        rule.endDate !== undefined &&
        rule.rateMinor === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.basis === undefined &&
        rule.amountMinor === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        rule.discountMode === undefined &&
        rule.basisPoints === undefined
      );
    case 'full-payment-discount':
      return (
        rule.discountMode !== undefined &&
        rule.rateMinor === undefined &&
        rule.startDate === undefined &&
        rule.endDate === undefined &&
        rule.overrideDate === undefined &&
        rule.weekdays === undefined &&
        rule.basis === undefined &&
        rule.minGuests === undefined &&
        rule.maxGuests === undefined &&
        rule.includedGuests === undefined &&
        rule.minimumNights === undefined &&
        ((rule.discountMode === 'fixed-minor' &&
          rule.amountMinor !== undefined &&
          rule.basisPoints === undefined) ||
          (rule.discountMode === 'basis-points' &&
            rule.amountMinor === undefined &&
            rule.basisPoints !== undefined))
      );
  }
}

function hasNightlyOverlap(
  left: BookingPricingRuleRecord,
  right: BookingPricingRuleRecord
): boolean {
  if (
    left.kind === 'length-of-stay-discount' ||
    left.kind === 'stay-discount-exclusion'
  )
    return false;
  if (left.kind !== right.kind) return false;
  if (left.kind === 'nightly-date-override')
    return left.overrideDate === right.overrideDate;
  if (left.kind === 'nightly-base') {
    const leftIsWeekdayLayer = left.weekdays !== undefined;
    const rightIsWeekdayLayer = right.weekdays !== undefined;
    return (
      leftIsWeekdayLayer === rightIsWeekdayLayer &&
      (!leftIsWeekdayLayer || weekdayOverlap(left.weekdays, right.weekdays))
    );
  }
  const leftIsWeekdayLayer = left.weekdays !== undefined;
  const rightIsWeekdayLayer = right.weekdays !== undefined;
  if (leftIsWeekdayLayer !== rightIsWeekdayLayer) return false;
  return (
    dateRangeOverlap(
      left.startDate,
      left.endDate,
      right.startDate,
      right.endDate
    ) &&
    (!leftIsWeekdayLayer || weekdayOverlap(left.weekdays, right.weekdays))
  );
}

function hasAlwaysOverlap(
  left: BookingPricingRuleRecord,
  right: BookingPricingRuleRecord
): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === 'cleaning-fee') return guestBandOverlap(left, right);
  return (
    left.kind === 'occupancy-surcharge' ||
    left.kind === 'pet-surcharge' ||
    left.kind === 'full-payment-discount'
  );
}

/**
 * Publication is stricter than evaluation: an active plan must have a
 * fallback and must never depend on runtime ambiguity for a stable layer.
 */
export function validateBookingPricingPublication(
  plan: Pick<BookingPricingPlanDetail, 'rules'>
): BookingPricingPublicationResult {
  const rules = plan.rules;
  if (
    rules.length === 0 ||
    rules.length > MAX_RULES ||
    new Set(rules.map((rule) => rule.id)).size !== rules.length ||
    !rules.every(validRule)
  ) {
    return invalid(
      'Pricing rules are invalid.',
      rules.map((rule) => rule.id)
    );
  }
  const fallback = rules.filter(
    (rule) => rule.kind === 'nightly-base' && rule.weekdays === undefined
  );
  if (fallback.length === 0)
    return invalid('An unconditional nightly-base fallback is required.', []);

  for (let leftIndex = 0; leftIndex < rules.length; leftIndex += 1) {
    for (
      let rightIndex = leftIndex + 1;
      rightIndex < rules.length;
      rightIndex += 1
    ) {
      const left = rules[leftIndex];
      const right = rules[rightIndex];
      if (left.priority !== right.priority) continue;
      if (hasNightlyOverlap(left, right)) {
        return invalid('Equal-priority nightly rules overlap.', [
          left.id,
          right.id
        ]);
      }
      if (
        left.kind === 'length-of-stay-discount' &&
        right.kind === left.kind &&
        left.minimumNights === right.minimumNights
      ) {
        return invalid(
          'Equal-priority length-of-stay tiers share a threshold.',
          [left.id, right.id]
        );
      }
      if (hasAlwaysOverlap(left, right)) {
        return invalid('Equal-priority fee rules overlap.', [
          left.id,
          right.id
        ]);
      }
    }
  }
  return { ok: true };
}
