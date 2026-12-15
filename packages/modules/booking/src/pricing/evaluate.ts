import {
  BOOKING_PRICING_EVALUATOR_VERSION,
  type BookingPricingBasis,
  type BookingPricingEvaluation,
  type BookingPricingFact,
  type BookingPricingFailure,
  type BookingPricingLineItem,
  type BookingPricingPlan,
  type BookingPricingRequest,
  type BookingPricingResult,
  type BookingPricingRule,
  type BookingPricingRuleTrace,
  type BookingPricingTraceCategory,
  type BookingPricingMinimumStayRule,
  type BookingNightlyRate,
  type BookingNightlyRateRequest,
  type BookingNightlyRateResult
} from './types';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_NIGHTS = 3_660;
const MAX_GUESTS = 1_000;
const MAX_RULES = 4_096;
const MAX_TIMEZONE_LENGTH = 128;
const MAX_EVALUATION_COMPLEXITY = 1_000_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMEZONE = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/;

interface CivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface ValidatedPlan {
  readonly plan: BookingPricingPlan;
  readonly rules: readonly BookingPricingRule[];
}

interface ValidatedRequest {
  readonly request: BookingPricingRequest;
  readonly arrival: CivilDate;
  readonly departure: CivilDate;
  readonly nights: readonly string[];
  readonly guests: number;
}

interface Candidate {
  readonly rule: BookingPricingRule;
  readonly layer: string;
}

function failure(
  code: BookingPricingFailure['code'],
  message: string,
  path?: string,
  ruleIds?: readonly string[]
): BookingPricingFailure {
  return Object.freeze({
    ok: false as const,
    code,
    message,
    ...(path ? { path } : {}),
    ...(ruleIds ? { ruleIds: Object.freeze([...ruleIds].sort()) } : {})
  });
}

function isPricingFailure(value: unknown): value is BookingPricingFailure {
  return (
    isPlainObject(value) && value.ok === false && typeof value.code === 'string'
  );
}

function isCandidate(
  value: Candidate | BookingPricingFailure
): value is Candidate {
  return 'rule' in value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isNonnegativeSafeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value > 0;
}

function isRecordString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function parseDate(value: unknown): CivilDate | undefined {
  if (typeof value !== 'string') return undefined;
  const match = ISO_DATE.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return undefined;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) return undefined;
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function dateString(date: CivilDate): string {
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

function compareDates(left: CivilDate, right: CivilDate): number {
  return (
    left.year - right.year || left.month - right.month || left.day - right.day
  );
}

function nextDate(date: CivilDate): CivilDate {
  if (date.day < daysInMonth(date.year, date.month)) {
    return { ...date, day: date.day + 1 };
  }
  if (date.month < 12)
    return { year: date.year, month: date.month + 1, day: 1 };
  return { year: date.year + 1, month: 1, day: 1 };
}

/** Howard Hinnant's Gregorian day count, used only for calendar arithmetic. */
function daysFromCivil(date: CivilDate): number {
  let year = date.year;
  year -= date.month <= 2 ? 1 : 0;
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear =
    Math.floor((153 * (date.month + (date.month > 2 ? -3 : 9)) + 2) / 5) +
    date.day -
    1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** ISO weekday: Monday = 1 ... Sunday = 7. */
function weekday(date: CivilDate): number {
  return ((((daysFromCivil(date) + 3) % 7) + 7) % 7) + 1;
}

function inRange(date: CivilDate, start: CivilDate, end: CivilDate): boolean {
  return compareDates(start, date) <= 0 && compareDates(date, end) < 0;
}

function hasOnlyWeekdays(value: unknown): value is readonly number[] {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length === 0) return false;
  if (value.length > 7) return false;
  const values = value as unknown[];
  return (
    values.every((day) => isSafeInteger(day) && day >= 1 && day <= 7) &&
    new Set(values).size === values.length
  );
}

function hasValidIdentity(rule: BookingPricingRule): boolean {
  return (
    isRecordString(rule.id) &&
    isPositiveSafeInteger(rule.version) &&
    isSafeInteger(rule.priority)
  );
}

function hasValidAmount(value: unknown): value is number {
  return isNonnegativeSafeInteger(value);
}

function hasValidBand(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isPlainObject(value)) return false;
  if (!isNonnegativeSafeInteger(value.minGuests)) return false;
  if (
    value.maxGuests !== undefined &&
    !isNonnegativeSafeInteger(value.maxGuests)
  )
    return false;
  return value.maxGuests === undefined || value.maxGuests >= value.minGuests;
}

function validateRule(rule: unknown): rule is BookingPricingRule {
  if (!isPlainObject(rule) || typeof rule.kind !== 'string') return false;
  if (!hasValidIdentity(rule as unknown as BookingPricingRule)) return false;

  switch (rule.kind) {
    case 'nightly-base':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'rateMinor',
          'weekdays'
        ]) &&
        hasValidAmount(rule.rateMinor) &&
        hasOnlyWeekdays(rule.weekdays)
      );
    case 'nightly-season': {
      if (
        !hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'startDate',
          'endDate',
          'rateMinor',
          'weekdays'
        ])
      )
        return false;
      const start = parseDate(rule.startDate);
      const end = parseDate(rule.endDate);
      return (
        start !== undefined &&
        end !== undefined &&
        compareDates(start, end) < 0 &&
        hasValidAmount(rule.rateMinor) &&
        hasOnlyWeekdays(rule.weekdays)
      );
    }
    case 'nightly-date-override':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'date',
          'rateMinor'
        ]) &&
        parseDate(rule.date) !== undefined &&
        hasValidAmount(rule.rateMinor)
      );
    case 'minimum-stay': {
      if (
        !hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'minimumNights',
          'dateMatch',
          'startDate',
          'endDate',
          'weekdays'
        ])
      )
        return false;
      const start =
        rule.startDate === undefined ? undefined : parseDate(rule.startDate);
      const end =
        rule.endDate === undefined ? undefined : parseDate(rule.endDate);
      const hasNoRange =
        rule.startDate === undefined && rule.endDate === undefined;
      const hasValidRange =
        rule.startDate !== undefined &&
        rule.endDate !== undefined &&
        start !== undefined &&
        end !== undefined &&
        compareDates(start, end) < 0;
      return (
        isPositiveSafeInteger(rule.minimumNights) &&
        (rule.dateMatch === undefined ||
          rule.dateMatch === 'arrival' ||
          rule.dateMatch === 'any-night') &&
        (hasNoRange || hasValidRange) &&
        hasOnlyWeekdays(rule.weekdays)
      );
    }
    case 'cleaning-fee':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'amountMinor',
          'occupancyBand'
        ]) &&
        hasOnlyKeysIfPresent(rule.occupancyBand, ['minGuests', 'maxGuests']) &&
        (rule.basis === 'per-stay' || rule.basis === 'per-night') &&
        hasValidAmount(rule.amountMinor) &&
        hasValidBand(rule.occupancyBand)
      );
    case 'occupancy-surcharge':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'includedGuests',
          'amountMinor'
        ]) &&
        (rule.basis === 'per-stay' || rule.basis === 'per-night') &&
        isNonnegativeSafeInteger(rule.includedGuests) &&
        hasValidAmount(rule.amountMinor)
      );
    case 'pet-surcharge':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'amountMinor'
        ]) &&
        (rule.basis === 'per-stay' || rule.basis === 'per-night') &&
        hasValidAmount(rule.amountMinor)
      );
    case 'length-of-stay-discount':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'minimumNights',
          'basisPoints'
        ]) &&
        isPositiveSafeInteger(rule.minimumNights) &&
        rule.minimumNights <= MAX_NIGHTS &&
        isPositiveSafeInteger(rule.basisPoints) &&
        rule.basisPoints <= 10_000
      );
    case 'stay-discount-exclusion': {
      const start = parseDate(rule.startDate);
      const end = parseDate(rule.endDate);
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'startDate',
          'endDate'
        ]) &&
        start !== undefined &&
        end !== undefined &&
        compareDates(start, end) < 0
      );
    }
    case 'full-payment-discount':
      return (
        hasOnlyKeys(rule, [
          'id',
          'version',
          'priority',
          'kind',
          'mode',
          'amountMinor',
          'basisPoints'
        ]) &&
        (rule.mode === 'fixed-minor'
          ? rule.amountMinor !== undefined &&
            hasValidAmount(rule.amountMinor) &&
            rule.basisPoints === undefined
          : rule.mode === 'basis-points' &&
            rule.basisPoints !== undefined &&
            isNonnegativeSafeInteger(rule.basisPoints) &&
            rule.basisPoints <= 10_000 &&
            rule.amountMinor === undefined)
      );
    default:
      return false;
  }
}

function hasOnlyKeysIfPresent(
  value: unknown,
  keys: readonly string[]
): boolean {
  return (
    value === undefined || (isPlainObject(value) && hasOnlyKeys(value, keys))
  );
}

function validatePlan(plan: unknown): ValidatedPlan | BookingPricingFailure {
  if (
    !isPlainObject(plan) ||
    !hasOnlyKeys(plan, ['id', 'resourceId', 'version', 'currency', 'rules']) ||
    !isRecordString(plan.id) ||
    !isRecordString(plan.resourceId) ||
    !isPositiveSafeInteger(plan.version) ||
    typeof plan.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(plan.currency) ||
    !Array.isArray(plan.rules) ||
    plan.rules.length > MAX_RULES ||
    !plan.rules.every(validateRule)
  ) {
    return failure('invalid-input', 'The pricing plan is invalid.', 'plan');
  }
  const rules = plan.rules as readonly BookingPricingRule[];
  const ids = new Set<string>();
  for (const [index, rule] of rules.entries()) {
    if (ids.has(rule.id))
      return failure(
        'invalid-input',
        'Rule IDs must be unique.',
        `plan.rules[${index}].id`
      );
    ids.add(rule.id);
  }
  return { plan: plan as unknown as BookingPricingPlan, rules: [...rules] };
}

function validateRequest(
  request: unknown,
  ruleCount: number
): ValidatedRequest | BookingPricingFailure {
  if (
    !isPlainObject(request) ||
    !hasOnlyKeys(request, [
      'resourceId',
      'timezone',
      'currency',
      'arrival',
      'departure',
      'adults',
      'children',
      'pets',
      'payment'
    ]) ||
    !isRecordString(request.resourceId) ||
    typeof request.timezone !== 'string' ||
    request.timezone.length > MAX_TIMEZONE_LENGTH ||
    !TIMEZONE.test(request.timezone) ||
    typeof request.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(request.currency) ||
    (request.payment !== 'deposit' && request.payment !== 'full')
  ) {
    return failure(
      'invalid-input',
      'The pricing request is invalid.',
      'request'
    );
  }
  const arrival = parseDate(request.arrival);
  const departure = parseDate(request.departure);
  if (!arrival || !departure || compareDates(arrival, departure) >= 0) {
    return failure(
      'invalid-input',
      'The stay must use canonical dates with arrival before departure.',
      'request.arrival'
    );
  }
  if (![request.adults, request.children].every(isNonnegativeSafeInteger)) {
    return failure(
      'invalid-input',
      'Party counts must be nonnegative safe integers.',
      'request.adults'
    );
  }
  if (!isNonnegativeSafeInteger(request.pets)) {
    return failure(
      'invalid-input',
      'Pet count must be a nonnegative safe integer.',
      'request.pets'
    );
  }
  if (request.pets > 2)
    return failure(
      'unsupported-pet-count',
      'Pricing v1 supports zero, one, or two pets.',
      'request.pets'
    );
  const adults = request.adults as number;
  const children = request.children as number;
  const guests = adults + children;
  if (!Number.isSafeInteger(guests) || guests > MAX_GUESTS) {
    return failure(
      'invalid-input',
      'The party exceeds the pricing evaluator guest bound.',
      'request.adults'
    );
  }
  const nightsCount = daysFromCivil(departure) - daysFromCivil(arrival);
  if (nightsCount > MAX_NIGHTS) {
    return failure(
      'invalid-input',
      'The stay exceeds the pricing evaluator night bound.',
      'request.departure'
    );
  }
  if (nightsCount * ruleCount > MAX_EVALUATION_COMPLEXITY) {
    return failure(
      'invalid-input',
      'The stay and pricing plan exceed the evaluator complexity bound.',
      'request.evaluationComplexity'
    );
  }
  const nights: string[] = [];
  let cursor = arrival;
  while (compareDates(cursor, departure) < 0) {
    nights.push(dateString(cursor));
    cursor = nextDate(cursor);
    if (nights.length > MAX_NIGHTS)
      return failure(
        'invalid-input',
        'The stay exceeds the pricing evaluator night bound.',
        'request.departure'
      );
  }
  return {
    request: request as unknown as BookingPricingRequest,
    arrival,
    departure,
    nights,
    guests
  };
}

function ruleMatchesNight(rule: BookingPricingRule, date: CivilDate): boolean {
  const day = weekday(date);
  switch (rule.kind) {
    case 'nightly-base':
      return rule.weekdays === undefined || rule.weekdays.includes(day);
    case 'nightly-season': {
      const start = parseDate(rule.startDate);
      const end = parseDate(rule.endDate);
      return (
        start !== undefined &&
        end !== undefined &&
        inRange(date, start, end) &&
        (rule.weekdays === undefined || rule.weekdays.includes(day))
      );
    }
    case 'nightly-date-override':
      return rule.date === dateString(date);
    default:
      return false;
  }
}

function selectOne(
  candidates: readonly Candidate[]
): Candidate | BookingPricingFailure | undefined {
  if (candidates.length === 0) return undefined;
  const priority = Math.max(
    ...candidates.map((candidate) => candidate.rule.priority)
  );
  const winners = candidates.filter(
    (candidate) => candidate.rule.priority === priority
  );
  if (winners.length > 1) {
    return failure(
      'ambiguous-rule',
      'Multiple pricing rules have the same winning priority.',
      undefined,
      winners.map((winner) => winner.rule.id)
    );
  }
  return winners[0];
}

function selectNightlyRule(
  rules: readonly BookingPricingRule[],
  dateText: string
): Candidate | BookingPricingFailure {
  const date = parseDate(dateText);
  if (!date) return failure('invalid-input', 'A nightly date is invalid.');
  const dateOverride = rules
    .filter(
      (rule) =>
        rule.kind === 'nightly-date-override' && ruleMatchesNight(rule, date)
    )
    .map((rule) => ({ rule, layer: 'date-override' }));
  const seasonWeekday = rules
    .filter(
      (rule) =>
        rule.kind === 'nightly-season' &&
        rule.weekdays !== undefined &&
        ruleMatchesNight(rule, date)
    )
    .map((rule) => ({ rule, layer: 'seasonal-weekday' }));
  const season = rules
    .filter(
      (rule) =>
        rule.kind === 'nightly-season' &&
        rule.weekdays === undefined &&
        ruleMatchesNight(rule, date)
    )
    .map((rule) => ({ rule, layer: 'seasonal' }));
  const weekdayBase = rules
    .filter(
      (rule) =>
        rule.kind === 'nightly-base' &&
        rule.weekdays !== undefined &&
        ruleMatchesNight(rule, date)
    )
    .map((rule) => ({ rule, layer: 'weekday-base' }));
  const defaultBase = rules
    .filter(
      (rule) => rule.kind === 'nightly-base' && rule.weekdays === undefined
    )
    .map((rule) => ({ rule, layer: 'default-base' }));
  for (const candidates of [
    dateOverride,
    seasonWeekday,
    season,
    weekdayBase,
    defaultBase
  ]) {
    const selected = selectOne(candidates);
    if (selected === undefined) continue;
    return selected;
  }
  return failure(
    'no-nightly-rate',
    'No nightly rate applies to every stay night.',
    undefined
  );
}

function ruleMatchesStay(
  rule: BookingPricingRule,
  request: ValidatedRequest
): rule is BookingPricingMinimumStayRule {
  if (rule.kind !== 'minimum-stay') return false;
  const matches = (date: CivilDate): boolean => {
    if (rule.startDate !== undefined && rule.endDate !== undefined) {
      const start = parseDate(rule.startDate);
      const end = parseDate(rule.endDate);
      if (!start || !end || !inRange(date, start, end)) return false;
    }
    return rule.weekdays === undefined || rule.weekdays.includes(weekday(date));
  };
  return rule.dateMatch === 'any-night'
    ? request.nights.some((night) => matches(parseDate(night)!))
    : matches(request.arrival);
}

function matchesBand(
  guests: number,
  band: { readonly minGuests: number; readonly maxGuests?: number } | undefined
): boolean {
  return (
    band === undefined ||
    (guests >= band.minGuests &&
      (band.maxGuests === undefined || guests <= band.maxGuests))
  );
}

function asBigInt(value: number): bigint {
  return BigInt(value);
}

function safeNumber(value: bigint): number | undefined {
  return value >= 0n && value <= MAX_SAFE ? Number(value) : undefined;
}

function multiply(left: number, right: number): bigint {
  return asBigInt(left) * asBigInt(right);
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>))
      freezeDeep(child);
  }
  return value;
}

function sortTraces(
  traces: readonly BookingPricingRuleTrace[]
): BookingPricingRuleTrace[] {
  const categoryOrder: Record<BookingPricingTraceCategory, number> = {
    accommodation: 1,
    'minimum-stay': 2,
    'cleaning-fee': 3,
    'occupancy-surcharge': 4,
    'pet-surcharge': 5,
    'full-payment-discount': 6,
    'stay-discount-exclusion': 7,
    'length-of-stay-discount': 8
  };
  return [...traces].sort(
    (left, right) =>
      categoryOrder[left.category] - categoryOrder[right.category] ||
      compareStrings(left.date ?? '', right.date ?? '') ||
      compareStrings(left.ruleId, right.ruleId) ||
      left.ruleVersion - right.ruleVersion
  );
}

function compareStrings(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

function trace(
  category: BookingPricingTraceCategory,
  rule: BookingPricingRule,
  facts: Readonly<Record<string, BookingPricingFact>>,
  date?: string
): BookingPricingRuleTrace {
  return {
    category,
    ruleId: rule.id,
    ruleVersion: rule.version,
    ...(date ? { date } : {}),
    facts
  };
}

function feeAmount(
  basis: BookingPricingBasis,
  amountMinor: number,
  nights: number
): bigint {
  return basis === 'per-night'
    ? multiply(amountMinor, nights)
    : asBigInt(amountMinor);
}

/**
 * Resolve the exact nightly-rule precedence used by quote evaluation without
 * manufacturing a quote or exposing rule identities. The output is suitable
 * for a separately validated public projection, but is not itself a browser
 * contract and must never be presented as a complete stay total.
 */
export function evaluateBookingNightlyRates(
  plan: unknown,
  request: unknown
): BookingNightlyRateResult {
  const validatedPlan = validatePlan(plan);
  if (isPricingFailure(validatedPlan)) return validatedPlan;
  if (
    !isPlainObject(request) ||
    !hasOnlyKeys(request, [
      'resourceId',
      'currency',
      'rangeStartDate',
      'rangeEndDate'
    ]) ||
    !isRecordString(request.resourceId) ||
    typeof request.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(request.currency)
  ) {
    return failure(
      'invalid-input',
      'The nightly-rate request is invalid.',
      'request'
    );
  }
  const typedRequest = request as unknown as BookingNightlyRateRequest;
  const rangeStart = parseDate(typedRequest.rangeStartDate);
  const rangeEnd = parseDate(typedRequest.rangeEndDate);
  if (!rangeStart || !rangeEnd || compareDates(rangeStart, rangeEnd) >= 0) {
    return failure(
      'invalid-input',
      'The nightly-rate range is invalid.',
      'request.rangeStartDate'
    );
  }
  if (validatedPlan.plan.resourceId !== typedRequest.resourceId) {
    return failure(
      'resource-mismatch',
      'Pricing plan and nightly-rate request resources must match.',
      'request.resourceId'
    );
  }
  if (validatedPlan.plan.currency !== typedRequest.currency) {
    return failure(
      'currency-mismatch',
      'Pricing plan and nightly-rate request currencies must match.',
      'request.currency'
    );
  }
  const days = daysFromCivil(rangeEnd) - daysFromCivil(rangeStart);
  if (
    days > MAX_NIGHTS ||
    days * validatedPlan.rules.length > MAX_EVALUATION_COMPLEXITY
  ) {
    return failure(
      'invalid-input',
      'The nightly-rate range exceeds the evaluator bound.',
      'request.rangeEndDate'
    );
  }

  const rates: BookingNightlyRate[] = [];
  let cursor = rangeStart;
  while (compareDates(cursor, rangeEnd) < 0) {
    const date = dateString(cursor);
    const selected = selectNightlyRule(validatedPlan.rules, date);
    if (isPricingFailure(selected)) return selected;
    const rule = selected.rule;
    if (
      rule.kind !== 'nightly-base' &&
      rule.kind !== 'nightly-season' &&
      rule.kind !== 'nightly-date-override'
    ) {
      return failure(
        'invalid-input',
        'A nightly selector returned a non-nightly rule.'
      );
    }
    rates.push(Object.freeze({ date, amountMinor: rule.rateMinor }));
    cursor = nextDate(cursor);
  }

  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      evaluatorVersion: BOOKING_PRICING_EVALUATOR_VERSION,
      planId: validatedPlan.plan.id,
      planVersion: validatedPlan.plan.version,
      resourceId: typedRequest.resourceId,
      currency: typedRequest.currency,
      rangeStartDate: typedRequest.rangeStartDate,
      rangeEndDate: typedRequest.rangeEndDate,
      rates: Object.freeze(rates)
    })
  });
}

/** Evaluate a validated-in-concept plan without clocks, locale, randomness, or persistence. */
export function evaluateBookingPricing(
  plan: unknown,
  request: unknown
): BookingPricingResult {
  const validatedPlan = validatePlan(plan);
  if (isPricingFailure(validatedPlan)) return validatedPlan;
  const validatedRequest = validateRequest(request, validatedPlan.rules.length);
  if (isPricingFailure(validatedRequest)) return validatedRequest;
  if (validatedPlan.plan.resourceId !== validatedRequest.request.resourceId) {
    return failure(
      'resource-mismatch',
      'Pricing plan and request resources must match.',
      'request.resourceId'
    );
  }
  if (validatedPlan.plan.currency !== validatedRequest.request.currency) {
    return failure(
      'currency-mismatch',
      'Pricing plan and request currencies must match.',
      'request.currency'
    );
  }

  const accommodation: BookingPricingLineItem[] = [];
  const traces: BookingPricingRuleTrace[] = [];
  let accommodationTotal = 0n;
  for (const date of validatedRequest.nights) {
    const selected = selectNightlyRule(validatedPlan.rules, date);
    if (isPricingFailure(selected)) return selected;
    const rule = selected.rule;
    if (
      rule.kind !== 'nightly-base' &&
      rule.kind !== 'nightly-season' &&
      rule.kind !== 'nightly-date-override'
    ) {
      return failure(
        'invalid-input',
        'A nightly selector returned a non-nightly rule.'
      );
    }
    accommodationTotal += asBigInt(rule.rateMinor);
    accommodation.push({
      category: 'accommodation',
      code: 'nightly-accommodation',
      date,
      quantity: 1,
      unitMinor: rule.rateMinor,
      amountMinor: rule.rateMinor,
      ruleId: rule.id,
      ruleVersion: rule.version
    });
    traces.push(
      trace(
        'accommodation',
        rule,
        {
          layer: selected.layer,
          date,
          rateMinor: rule.rateMinor,
          quantity: 1
        },
        date
      )
    );
  }

  const applicableMinimums = validatedPlan.rules.filter(
    (rule) =>
      rule.kind === 'minimum-stay' && ruleMatchesStay(rule, validatedRequest)
  );
  const minimumNights = applicableMinimums.reduce(
    (maximum, rule) => Math.max(maximum, rule.minimumNights),
    1
  );
  for (const rule of applicableMinimums) {
    traces.push(
      trace('minimum-stay', rule, {
        arrival: validatedRequest.nights[0],
        minimumNights: rule.minimumNights,
        effectiveMinimumNights: minimumNights
      })
    );
  }
  if (validatedRequest.nights.length < minimumNights) {
    return failure(
      'minimum-stay',
      'The stay does not meet the applicable minimum nights.',
      'request.departure'
    );
  }

  const fees: BookingPricingLineItem[] = [];
  let mandatoryFeesTotal = 0n;
  const selectFee = (
    kind: BookingPricingRule['kind'],
    predicate: (rule: BookingPricingRule) => boolean
  ): BookingPricingRule | BookingPricingFailure | undefined => {
    const selected = selectOne(
      validatedPlan.rules
        .filter((rule) => rule.kind === kind && predicate(rule))
        .map((rule) => ({ rule, layer: kind }))
    );
    if (selected === undefined) return undefined;
    return isCandidate(selected) ? selected.rule : selected;
  };
  const cleaning = selectFee(
    'cleaning-fee',
    (rule) =>
      rule.kind === 'cleaning-fee' &&
      matchesBand(validatedRequest.guests, rule.occupancyBand)
  );
  if (isPricingFailure(cleaning)) return cleaning;
  if (cleaning) {
    if (cleaning.kind !== 'cleaning-fee')
      return failure(
        'invalid-input',
        'A fee selector returned a non-cleaning rule.'
      );
    const amount = feeAmount(
      cleaning.basis,
      cleaning.amountMinor,
      validatedRequest.nights.length
    );
    const amountNumber = safeNumber(amount);
    if (amountNumber === undefined)
      return failure(
        'overflow',
        'The cleaning fee exceeds the safe integer range.'
      );
    mandatoryFeesTotal += amount;
    fees.push({
      category: 'mandatory-fee',
      code: 'cleaning-fee',
      quantity:
        cleaning.basis === 'per-night' ? validatedRequest.nights.length : 1,
      unitMinor: cleaning.amountMinor,
      amountMinor: amountNumber,
      ruleId: cleaning.id,
      ruleVersion: cleaning.version
    });
    traces.push(
      trace('cleaning-fee', cleaning, {
        guests: validatedRequest.guests,
        basis: cleaning.basis,
        amountMinor: cleaning.amountMinor,
        totalMinor: amountNumber
      })
    );
  }

  const occupancy = selectFee('occupancy-surcharge', () => true);
  if (isPricingFailure(occupancy)) return occupancy;
  if (occupancy) {
    if (occupancy.kind !== 'occupancy-surcharge')
      return failure(
        'invalid-input',
        'A fee selector returned a non-occupancy rule.'
      );
    const extraGuests = Math.max(
      0,
      validatedRequest.guests - occupancy.includedGuests
    );
    const amount =
      feeAmount(
        occupancy.basis,
        occupancy.amountMinor,
        validatedRequest.nights.length
      ) * asBigInt(extraGuests);
    const amountNumber = safeNumber(amount);
    if (amountNumber === undefined)
      return failure(
        'overflow',
        'The occupancy surcharge exceeds the safe integer range.'
      );
    mandatoryFeesTotal += amount;
    fees.push({
      category: 'mandatory-fee',
      code: 'occupancy-surcharge',
      quantity:
        extraGuests *
        (occupancy.basis === 'per-night' ? validatedRequest.nights.length : 1),
      unitMinor: occupancy.amountMinor,
      amountMinor: amountNumber,
      ruleId: occupancy.id,
      ruleVersion: occupancy.version
    });
    traces.push(
      trace('occupancy-surcharge', occupancy, {
        guests: validatedRequest.guests,
        includedGuests: occupancy.includedGuests,
        extraGuests,
        basis: occupancy.basis,
        amountMinor: occupancy.amountMinor,
        totalMinor: amountNumber
      })
    );
  }

  const pet = selectFee(
    'pet-surcharge',
    () => validatedRequest.request.pets > 0
  );
  if (isPricingFailure(pet)) return pet;
  if (pet) {
    if (pet.kind !== 'pet-surcharge')
      return failure(
        'invalid-input',
        'A fee selector returned a non-pet rule.'
      );
    const amount =
      feeAmount(pet.basis, pet.amountMinor, validatedRequest.nights.length) *
      asBigInt(validatedRequest.request.pets);
    const amountNumber = safeNumber(amount);
    if (amountNumber === undefined)
      return failure(
        'overflow',
        'The pet surcharge exceeds the safe integer range.'
      );
    mandatoryFeesTotal += amount;
    fees.push({
      category: 'mandatory-fee',
      code: 'pet-surcharge',
      quantity:
        validatedRequest.request.pets *
        (pet.basis === 'per-night' ? validatedRequest.nights.length : 1),
      unitMinor: pet.amountMinor,
      amountMinor: amountNumber,
      ruleId: pet.id,
      ruleVersion: pet.version
    });
    traces.push(
      trace('pet-surcharge', pet, {
        pets: validatedRequest.request.pets,
        basis: pet.basis,
        amountMinor: pet.amountMinor,
        totalMinor: amountNumber
      })
    );
  }

  const beforeDiscount = accommodationTotal + mandatoryFeesTotal;
  const beforeDiscountNumber = safeNumber(beforeDiscount);
  if (beforeDiscountNumber === undefined) {
    return failure(
      'overflow',
      'The pre-discount subtotal exceeds the safe integer range.'
    );
  }
  const stayRules = validatedPlan.rules.filter(
    (rule) => rule.kind === 'length-of-stay-discount'
  );
  const exclusions = validatedPlan.rules.filter(
    (rule) => rule.kind === 'stay-discount-exclusion'
  );
  const excluded = exclusions.some(
    (rule) =>
      rule.startDate < validatedRequest.request.departure &&
      rule.endDate > validatedRequest.request.arrival
  );
  for (const rule of exclusions) {
    traces.push(
      trace('stay-discount-exclusion', rule, {
        startDate: rule.startDate,
        endDate: rule.endDate,
        overlapsStay:
          rule.startDate < validatedRequest.request.departure &&
          rule.endDate > validatedRequest.request.arrival,
        suppressesStayDiscount: excluded
      })
    );
  }
  const eligibleStayRules = excluded
    ? []
    : stayRules.filter(
        (rule) => rule.minimumNights <= validatedRequest.nights.length
      );
  const threshold = eligibleStayRules.reduce(
    (maximum, rule) => Math.max(maximum, rule.minimumNights),
    0
  );
  const selectedStay = selectOne(
    eligibleStayRules
      .filter((rule) => rule.minimumNights === threshold)
      .map((rule) => ({ rule, layer: 'length-of-stay-discount' }))
  );
  if (isPricingFailure(selectedStay)) return selectedStay;
  const stayDiscount =
    selectedStay &&
    isCandidate(selectedStay) &&
    selectedStay.rule.kind === 'length-of-stay-discount'
      ? selectedStay.rule
      : undefined;
  const stayDiscountAmount = stayDiscount
    ? (accommodationTotal * BigInt(stayDiscount.basisPoints) + 5000n) / 10000n
    : 0n;
  let discountTotal = 0n;
  const discount = selectFee(
    'full-payment-discount',
    () => validatedRequest.request.payment === 'full'
  );
  if (isPricingFailure(discount)) return discount;
  if (discount) {
    if (discount.kind !== 'full-payment-discount')
      return failure(
        'invalid-input',
        'A fee selector returned a non-discount rule.'
      );
    discountTotal =
      discount.mode === 'fixed-minor'
        ? BigInt(Math.min(discount.amountMinor ?? 0, beforeDiscountNumber))
        : (beforeDiscount * BigInt(discount.basisPoints ?? 0) + 5000n) / 10000n;
    if (discountTotal > beforeDiscount) discountTotal = beforeDiscount;
    const amountNumber = safeNumber(discountTotal);
    if (amountNumber === undefined)
      return failure(
        'overflow',
        'The discount exceeds the safe integer range.'
      );
    if (
      amountNumber > 0 &&
      (!stayDiscount || discountTotal > stayDiscountAmount)
    )
      fees.push({
        category: 'discount',
        code: 'full-payment-discount',
        quantity: 1,
        unitMinor: amountNumber,
        amountMinor: amountNumber,
        ruleId: discount.id,
        ruleVersion: discount.version
      });
    traces.push(
      trace('full-payment-discount', discount, {
        mode: discount.mode,
        basisPoints: discount.basisPoints ?? 0,
        fixedMinor: discount.amountMinor ?? 0,
        subtotalMinor: beforeDiscountNumber,
        totalMinor: amountNumber,
        ...(stayRules.length > 0
          ? { selected: !stayDiscount || discountTotal > stayDiscountAmount }
          : {})
      })
    );
  }
  const stayWins =
    stayDiscount !== undefined && stayDiscountAmount >= discountTotal;
  for (const rule of stayRules) {
    traces.push(
      trace('length-of-stay-discount', rule, {
        nights: validatedRequest.nights.length,
        minimumNights: rule.minimumNights,
        basisPoints: rule.basisPoints,
        excluded,
        eligible:
          !excluded && rule.minimumNights <= validatedRequest.nights.length,
        selectedTier: rule.id === stayDiscount?.id,
        selected: stayWins && rule.id === stayDiscount?.id,
        accommodationTotalMinor: Number(accommodationTotal),
        totalMinor:
          rule.id === stayDiscount?.id ? Number(stayDiscountAmount) : 0
      })
    );
  }
  if (stayWins) {
    discountTotal = stayDiscountAmount;
    if (discountTotal > 0n)
      fees.push({
        category: 'discount',
        code: 'length-of-stay-discount',
        quantity: 1,
        unitMinor: Number(discountTotal),
        amountMinor: Number(discountTotal),
        ruleId: stayDiscount.id,
        ruleVersion: stayDiscount.version
      });
  }

  const accommodationNumber = safeNumber(accommodationTotal);
  const feesNumber = safeNumber(mandatoryFeesTotal);
  const discountNumber = safeNumber(discountTotal);
  const grandNumber = safeNumber(beforeDiscount - discountTotal);
  if (
    accommodationNumber === undefined ||
    feesNumber === undefined ||
    discountNumber === undefined ||
    grandNumber === undefined
  ) {
    return failure(
      'overflow',
      'The pricing result exceeds the safe integer range.'
    );
  }
  const lineItems = [...accommodation, ...fees];
  if (
    !lineItems.every(
      (item) => Number.isSafeInteger(item.quantity) && item.quantity >= 0
    )
  ) {
    return failure(
      'overflow',
      'A pricing line-item quantity exceeds the safe integer range.'
    );
  }
  const result: BookingPricingEvaluation = {
    evaluatorVersion: BOOKING_PRICING_EVALUATOR_VERSION,
    planId: validatedPlan.plan.id,
    planVersion: validatedPlan.plan.version,
    currency: validatedPlan.plan.currency,
    request: {
      resourceId: validatedRequest.request.resourceId,
      timezone: validatedRequest.request.timezone,
      currency: validatedRequest.request.currency,
      arrival: validatedRequest.request.arrival,
      departure: validatedRequest.request.departure,
      adults: validatedRequest.request.adults,
      children: validatedRequest.request.children,
      pets: validatedRequest.request.pets,
      payment: validatedRequest.request.payment,
      guests: validatedRequest.guests,
      nights: validatedRequest.nights.length
    },
    lineItems,
    traces: sortTraces(traces),
    accommodationTotalMinor: accommodationNumber,
    mandatoryFeesTotalMinor: feesNumber,
    discountTotalMinor: discountNumber,
    grandTotalMinor: grandNumber,
    rounding: 'half-up'
  };
  return freezeDeep({ ok: true as const, value: freezeDeep(result) });
}
