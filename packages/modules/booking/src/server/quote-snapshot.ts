import { createHash } from 'node:crypto';
import {
  BOOKING_PRICING_EVALUATOR_VERSION,
  type BookingPricingEvaluation,
  type BookingPricingPlan,
  type BookingPricingRequestFacts,
  type BookingPricingRule,
  type BookingPricingRuleTrace,
  type BookingPricingLineItem
} from '../pricing';
import {
  bookingReservationPolicySnapshotHash,
  isBookingReservationPolicySnapshot,
  type BookingReservationPolicySnapshot
} from './reservation-policy';

/** The serialized immutable quote contract. It is intentionally versioned independently of SQL. */
export const BOOKING_QUOTE_SNAPSHOT_VERSION =
  'booking-quote-snapshot-v1' as const;

/**
 * Eight MiB is comfortably above the worst practical v1 result (the evaluator
 * bounds 3,660 nights and 4,096 rules) while keeping a corrupt or malicious
 * JSON document from consuming an unbounded amount of memory.
 */
export const BOOKING_QUOTE_SNAPSHOT_MAX_BYTES = 8 * 1024 * 1024;

const HASH_DOMAIN = 'carlinacms.booking.quote.snapshot.v1\u0000';
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const ISO_CURRENCY = /^[A-Z]{3}$/u;
const TIMEZONE = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/u;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_DB_INT = 2_147_483_647;
const MAX_GUESTS = 1_000;
const MAX_NIGHTS = 3_660;
const MAX_FACT_MEMBERS = 64;
const MAX_FACT_KEY_BYTES = 128;
const MAX_FACT_VALUE_BYTES = 512;
const UTF8_ENCODER = new TextEncoder();

export interface BookingQuoteResourceSnapshot {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly label: string;
  readonly timezone: string;
  readonly currency: string;
}

export interface BookingQuotePricingPlanSnapshot extends BookingPricingPlan {
  readonly label: string;
}

export interface BookingQuoteSnapshot {
  readonly snapshotVersion: typeof BOOKING_QUOTE_SNAPSHOT_VERSION;
  readonly resource: BookingQuoteResourceSnapshot;
  readonly pricingPlan: BookingQuotePricingPlanSnapshot;
  readonly evaluation: BookingPricingEvaluation;
}

export const BOOKING_QUOTE_SNAPSHOT_V2_VERSION =
  'booking-quote-snapshot-v2' as const;
const HASH_DOMAIN_V2 = 'carlinacms.booking.quote.snapshot.v2\u0000';

export interface BookingQuoteSnapshotV2 extends Omit<
  BookingQuoteSnapshot,
  'snapshotVersion'
> {
  readonly snapshotVersion: typeof BOOKING_QUOTE_SNAPSHOT_V2_VERSION;
  readonly reservationPolicy: BookingReservationPolicySnapshot;
}

export type BookingQuoteSnapshotAny =
  BookingQuoteSnapshot | BookingQuoteSnapshotV2;

function plain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  // Optional contract members are omitted from canonical JSON; callers still
  // fail the type-specific checks below when a required member is absent.
  return Object.keys(value).every((key) => expected.has(key));
}

function text(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}

function safe(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_SAFE
  );
}

function positive(value: unknown, maximum = MAX_DB_INT): value is number {
  return safe(value) && value > 0 && value <= maximum;
}

function date(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  return (
    year >= 1000 &&
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
  );
}

function weekdays(value: unknown): value is readonly number[] {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.length <= 7 &&
      value.every(
        (item) => Number.isSafeInteger(item) && item >= 1 && item <= 7
      ) &&
      new Set(value).size === value.length)
  );
}

function rule(value: unknown): value is BookingPricingRule {
  if (
    !plain(value) ||
    !text(value.id, 128) ||
    !positive(value.version) ||
    typeof value.priority !== 'number' ||
    !Number.isInteger(value.priority) ||
    value.priority < -MAX_DB_INT ||
    value.priority > MAX_DB_INT ||
    typeof value.kind !== 'string'
  )
    return false;
  switch (value.kind) {
    case 'nightly-base':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'rateMinor',
          'weekdays'
        ]) &&
        safe(value.rateMinor) &&
        weekdays(value.weekdays)
      );
    case 'nightly-season': {
      if (
        !exact(value, [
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
      return (
        date(value.startDate) &&
        date(value.endDate) &&
        value.startDate < value.endDate &&
        safe(value.rateMinor) &&
        weekdays(value.weekdays)
      );
    }
    case 'nightly-date-override':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'date',
          'rateMinor'
        ]) &&
        date(value.date) &&
        safe(value.rateMinor)
      );
    case 'minimum-stay': {
      if (
        !exact(value, [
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
      const hasRange =
        value.startDate !== undefined || value.endDate !== undefined;
      return (
        positive(value.minimumNights, MAX_NIGHTS) &&
        (value.dateMatch === undefined ||
          value.dateMatch === 'arrival' ||
          value.dateMatch === 'any-night') &&
        (!hasRange ||
          (date(value.startDate) &&
            date(value.endDate) &&
            value.startDate < value.endDate)) &&
        weekdays(value.weekdays)
      );
    }
    case 'cleaning-fee': {
      if (
        !exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'amountMinor',
          'occupancyBand'
        ])
      )
        return false;
      const band = value.occupancyBand;
      return (
        (value.basis === 'per-stay' || value.basis === 'per-night') &&
        safe(value.amountMinor) &&
        (band === undefined ||
          (plain(band) &&
            exact(band, ['minGuests', 'maxGuests']) &&
            safe(band.minGuests) &&
            band.minGuests <= MAX_GUESTS &&
            (band.maxGuests === undefined ||
              (safe(band.maxGuests) &&
                band.maxGuests <= MAX_GUESTS &&
                band.maxGuests >= band.minGuests))))
      );
    }
    case 'occupancy-surcharge':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'includedGuests',
          'amountMinor'
        ]) &&
        (value.basis === 'per-stay' || value.basis === 'per-night') &&
        safe(value.includedGuests) &&
        value.includedGuests <= MAX_GUESTS &&
        safe(value.amountMinor)
      );
    case 'pet-surcharge':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'basis',
          'amountMinor'
        ]) &&
        (value.basis === 'per-stay' || value.basis === 'per-night') &&
        safe(value.amountMinor)
      );
    case 'length-of-stay-discount':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'minimumNights',
          'basisPoints'
        ]) &&
        positive(value.minimumNights, MAX_NIGHTS) &&
        positive(value.basisPoints, 10_000)
      );
    case 'stay-discount-exclusion':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'startDate',
          'endDate'
        ]) &&
        date(value.startDate) &&
        date(value.endDate) &&
        value.startDate < value.endDate
      );
    case 'full-payment-discount':
      return (
        exact(value, [
          'id',
          'version',
          'priority',
          'kind',
          'mode',
          'amountMinor',
          'basisPoints'
        ]) &&
        (value.mode === 'fixed-minor'
          ? value.amountMinor !== undefined &&
            safe(value.amountMinor) &&
            value.basisPoints === undefined
          : value.mode === 'basis-points' &&
            value.basisPoints !== undefined &&
            safe(value.basisPoints) &&
            value.basisPoints <= 10_000 &&
            value.amountMinor === undefined)
      );
    default:
      return false;
  }
}

function request(value: unknown): value is BookingPricingRequestFacts {
  return (
    plain(value) &&
    exact(value, [
      'resourceId',
      'timezone',
      'currency',
      'arrival',
      'departure',
      'adults',
      'children',
      'pets',
      'payment',
      'guests',
      'nights'
    ]) &&
    text(value.resourceId, 128) &&
    text(value.timezone, 64) &&
    TIMEZONE.test(value.timezone) &&
    text(value.currency, 3) &&
    ISO_CURRENCY.test(value.currency) &&
    date(value.arrival) &&
    date(value.departure) &&
    value.arrival < value.departure &&
    safe(value.adults) &&
    value.adults <= MAX_GUESTS &&
    safe(value.children) &&
    value.children <= MAX_GUESTS &&
    safe(value.pets) &&
    value.pets <= 2 &&
    safe(value.guests) &&
    value.guests <= MAX_GUESTS &&
    value.guests === value.adults + value.children &&
    positive(value.nights, MAX_NIGHTS)
  );
}

function line(value: unknown): value is BookingPricingLineItem {
  return (
    plain(value) &&
    exact(value, [
      'category',
      'code',
      'date',
      'quantity',
      'unitMinor',
      'amountMinor',
      'ruleId',
      'ruleVersion'
    ]) &&
    (value.category === 'accommodation' ||
      value.category === 'mandatory-fee' ||
      value.category === 'discount') &&
    text(value.code, 128) &&
    (value.date === undefined || date(value.date)) &&
    safe(value.quantity) &&
    safe(value.unitMinor) &&
    safe(value.amountMinor) &&
    text(value.ruleId, 128) &&
    positive(value.ruleVersion)
  );
}

function trace(value: unknown): value is BookingPricingRuleTrace {
  if (
    !plain(value) ||
    !exact(value, ['category', 'ruleId', 'ruleVersion', 'date', 'facts']) ||
    ![
      'accommodation',
      'minimum-stay',
      'cleaning-fee',
      'occupancy-surcharge',
      'pet-surcharge',
      'full-payment-discount',
      'length-of-stay-discount',
      'stay-discount-exclusion'
    ].includes(String(value.category)) ||
    !text(value.ruleId, 128) ||
    !positive(value.ruleVersion) ||
    (value.date !== undefined && !date(value.date)) ||
    !plain(value.facts)
  )
    return false;
  const factKeys = Object.keys(value.facts);
  if (
    factKeys.length > MAX_FACT_MEMBERS ||
    !factKeys.every(
      (key) =>
        key.length > 0 &&
        key.length <= MAX_FACT_KEY_BYTES &&
        !CONTROL.test(key) &&
        utf8Size(key) <= MAX_FACT_KEY_BYTES
    )
  )
    return false;
  return Object.values(value.facts).every(
    (fact) =>
      (typeof fact === 'string' &&
        text(fact, 128) &&
        utf8Size(fact) <= MAX_FACT_VALUE_BYTES) ||
      (typeof fact === 'number' && Number.isSafeInteger(fact)) ||
      typeof fact === 'boolean'
  );
}

function evaluation(value: unknown): value is BookingPricingEvaluation {
  return (
    plain(value) &&
    exact(value, [
      'evaluatorVersion',
      'planId',
      'planVersion',
      'currency',
      'request',
      'lineItems',
      'traces',
      'accommodationTotalMinor',
      'mandatoryFeesTotalMinor',
      'discountTotalMinor',
      'grandTotalMinor',
      'rounding'
    ]) &&
    value.evaluatorVersion === BOOKING_PRICING_EVALUATOR_VERSION &&
    text(value.planId, 128) &&
    positive(value.planVersion) &&
    text(value.currency, 3) &&
    ISO_CURRENCY.test(value.currency) &&
    request(value.request) &&
    Array.isArray(value.lineItems) &&
    value.lineItems.length <= 20_000 &&
    value.lineItems.every(line) &&
    Array.isArray(value.traces) &&
    value.traces.length <= 20_000 &&
    value.traces.every(trace) &&
    safe(value.accommodationTotalMinor) &&
    safe(value.mandatoryFeesTotalMinor) &&
    safe(value.discountTotalMinor) &&
    safe(value.grandTotalMinor) &&
    value.grandTotalMinor ===
      value.accommodationTotalMinor +
        value.mandatoryFeesTotalMinor -
        value.discountTotalMinor &&
    value.rounding === 'half-up'
  );
}

function snapshotShape(value: unknown): value is BookingQuoteSnapshot {
  if (
    !plain(value) ||
    !exact(value, [
      'snapshotVersion',
      'resource',
      'pricingPlan',
      'evaluation'
    ]) ||
    value.snapshotVersion !== BOOKING_QUOTE_SNAPSHOT_VERSION
  )
    return false;
  const resource = value.resource;
  const plan = value.pricingPlan;
  if (
    !plain(resource) ||
    !exact(resource, [
      'id',
      'version',
      'code',
      'label',
      'timezone',
      'currency'
    ]) ||
    !text(resource.id, 128) ||
    !positive(resource.version) ||
    !text(resource.code, 128) ||
    !text(resource.label, 255) ||
    !text(resource.timezone, 64) ||
    !TIMEZONE.test(resource.timezone) ||
    !text(resource.currency, 3) ||
    !ISO_CURRENCY.test(resource.currency)
  )
    return false;
  if (
    !plain(plan) ||
    !exact(plan, [
      'id',
      'resourceId',
      'version',
      'currency',
      'rules',
      'label'
    ]) ||
    !text(plan.id, 128) ||
    !text(plan.resourceId, 128) ||
    !positive(plan.version) ||
    !text(plan.currency, 3) ||
    !ISO_CURRENCY.test(plan.currency) ||
    !text(plan.label, 255) ||
    !Array.isArray(plan.rules) ||
    plan.rules.length > 4_096 ||
    !plan.rules.every(rule)
  )
    return false;
  const ids = new Set(plan.rules.map((item) => item.id));
  return (
    ids.size === plan.rules.length &&
    evaluation(value.evaluation) &&
    plan.resourceId === resource.id &&
    plan.currency === resource.currency &&
    value.evaluation.planId === plan.id &&
    value.evaluation.planVersion === plan.version &&
    value.evaluation.currency === resource.currency &&
    value.evaluation.request.resourceId === resource.id &&
    value.evaluation.request.currency === resource.currency &&
    value.evaluation.request.timezone === resource.timezone
  );
}

function utf8Size(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

function freezeDeep<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === 'object') {
    if (seen.has(value)) return value;
    seen.add(value);
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>))
      freezeDeep(child, seen);
  }
  return value;
}

/** Canonical JSON with recursively sorted object keys and preserved array order. */
export function canonicalizeBookingQuoteSnapshot(value: unknown): string {
  const seen = new WeakSet<object>();
  const chunks: string[] = [];
  let bytes = 0;
  const append = (chunk: string): void => {
    const chunkBytes = utf8Size(chunk);
    if (bytes + chunkBytes > BOOKING_QUOTE_SNAPSHOT_MAX_BYTES)
      throw new Error('snapshot too large');
    chunks.push(chunk);
    bytes += chunkBytes;
  };
  const appendString = (current: string): void => {
    append('"');
    for (let index = 0; index < current.length; index += 1) {
      const code = current.charCodeAt(index);
      switch (code) {
        case 0x08:
          append('\\b');
          continue;
        case 0x09:
          append('\\t');
          continue;
        case 0x0a:
          append('\\n');
          continue;
        case 0x0c:
          append('\\f');
          continue;
        case 0x0d:
          append('\\r');
          continue;
        case 0x22:
          append('\\"');
          continue;
        case 0x5c:
          append('\\\\');
          continue;
        default:
          break;
      }
      if (code < 0x20) {
        append(`\\u${code.toString(16).padStart(4, '0')}`);
      } else if (code >= 0xd800 && code <= 0xdbff) {
        const next = current.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          append(current.slice(index, index + 2));
          index += 1;
        } else {
          append(`\\u${code.toString(16).padStart(4, '0')}`);
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        append(`\\u${code.toString(16).padStart(4, '0')}`);
      } else {
        append(current[index]);
      }
    }
    append('"');
  };
  const encode = (current: unknown): string => {
    if (current === null) {
      append('null');
      return '';
    }
    if (typeof current === 'string') {
      appendString(current);
      return '';
    }
    if (typeof current === 'boolean') {
      append(current ? 'true' : 'false');
      return '';
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new Error('unsupported snapshot value');
      append(JSON.stringify(current));
      return '';
    }
    if (typeof current !== 'object' || current === undefined)
      throw new Error('unsupported snapshot value');
    if (seen.has(current)) throw new Error('cyclic snapshot value');
    seen.add(current);
    if (Array.isArray(current)) {
      append('[');
      current.forEach((item, index) => {
        if (index > 0) append(',');
        encode(item);
      });
      append(']');
    } else if (plain(current)) {
      append('{');
      Object.keys(current)
        .sort()
        .forEach((key, index) => {
          if (index > 0) append(',');
          appendString(key);
          append(':');
          encode(current[key]);
        });
      append('}');
    } else {
      throw new Error('unsupported snapshot value');
    }
    seen.delete(current);
    return '';
  };
  encode(value);
  return chunks.join('');
}

export function bookingQuoteSnapshotHash(value: BookingQuoteSnapshot): string {
  const canonical = canonicalizeBookingQuoteSnapshot(value);
  return createHash('sha256')
    .update(HASH_DOMAIN, 'utf8')
    .update(canonical, 'utf8')
    .digest('hex');
}

export function createBookingQuoteSnapshot(
  resource: BookingQuoteResourceSnapshot,
  pricingPlan: BookingPricingPlan,
  pricingPlanLabel: string,
  result: BookingPricingEvaluation
): BookingQuoteSnapshot {
  const snapshot = {
    snapshotVersion: BOOKING_QUOTE_SNAPSHOT_VERSION,
    resource: { ...resource },
    pricingPlan: {
      ...pricingPlan,
      label: pricingPlanLabel,
      rules: pricingPlan.rules.map((item) => ({ ...item }))
    },
    evaluation: {
      ...result,
      request: { ...result.request },
      lineItems: result.lineItems.map((item) => ({ ...item })),
      traces: result.traces.map((item) => ({
        ...item,
        facts: { ...item.facts }
      }))
    }
  } satisfies BookingQuoteSnapshot;
  if (!snapshotShape(snapshot)) throw new Error('invalid quote snapshot');
  canonicalizeBookingQuoteSnapshot(snapshot);
  return freezeDeep(snapshot);
}

export function serializeBookingQuoteSnapshot(snapshot: BookingQuoteSnapshot): {
  readonly json: string;
  readonly hash: string;
} {
  if (!snapshotShape(snapshot)) throw new Error('invalid quote snapshot');
  const json = canonicalizeBookingQuoteSnapshot(snapshot);
  return Object.freeze({
    json,
    hash: createHash('sha256')
      .update(HASH_DOMAIN, 'utf8')
      .update(json, 'utf8')
      .digest('hex')
  });
}

export interface BookingQuoteSnapshotHeader {
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly resourceCode: string;
  readonly resourceLabel: string;
  readonly resourceTimezone: string;
  readonly resourceCurrency: string;
  readonly pricingPlanId: string;
  readonly pricingPlanVersion: number;
  readonly evaluatorVersion: string;
  readonly snapshotVersion: string;
  readonly snapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly payment: 'deposit' | 'full';
  readonly accommodationTotalMinor: number;
  readonly mandatoryFeesTotalMinor: number;
  readonly discountTotalMinor: number;
  readonly grandTotalMinor: number;
}

/** Validate hash and all queryable copies before exposing a stored quote. */
export function rehydrateBookingQuoteSnapshot(
  raw: unknown,
  header: BookingQuoteSnapshotHeader
): BookingQuoteSnapshot {
  if (!snapshotShape(raw)) throw new Error('corrupt quote snapshot');
  const serialized = serializeBookingQuoteSnapshot(raw);
  if (
    serialized.hash !== header.snapshotHash ||
    raw.snapshotVersion !== header.snapshotVersion ||
    raw.resource.id !== header.resourceId ||
    raw.resource.version !== header.resourceVersion ||
    raw.resource.code !== header.resourceCode ||
    raw.resource.label !== header.resourceLabel ||
    raw.resource.timezone !== header.resourceTimezone ||
    raw.resource.currency !== header.resourceCurrency ||
    raw.pricingPlan.id !== header.pricingPlanId ||
    raw.pricingPlan.version !== header.pricingPlanVersion ||
    raw.evaluation.evaluatorVersion !== header.evaluatorVersion ||
    raw.evaluation.request.arrival !== header.arrival ||
    raw.evaluation.request.departure !== header.departure ||
    raw.evaluation.request.adults !== header.adults ||
    raw.evaluation.request.children !== header.children ||
    raw.evaluation.request.pets !== header.pets ||
    raw.evaluation.request.payment !== header.payment ||
    raw.evaluation.accommodationTotalMinor !== header.accommodationTotalMinor ||
    raw.evaluation.mandatoryFeesTotalMinor !== header.mandatoryFeesTotalMinor ||
    raw.evaluation.discountTotalMinor !== header.discountTotalMinor ||
    raw.evaluation.grandTotalMinor !== header.grandTotalMinor
  ) {
    throw new Error('quote snapshot header mismatch');
  }
  return freezeDeep(raw);
}

function snapshotV2Shape(value: unknown): value is BookingQuoteSnapshotV2 {
  if (
    !plain(value) ||
    !exact(value, [
      'snapshotVersion',
      'resource',
      'pricingPlan',
      'evaluation',
      'reservationPolicy'
    ]) ||
    value.snapshotVersion !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION
  )
    return false;
  const { reservationPolicy, ...base } = value;
  const v1Base = { ...base, snapshotVersion: BOOKING_QUOTE_SNAPSHOT_VERSION };
  return (
    snapshotShape(v1Base) &&
    isBookingReservationPolicySnapshot(reservationPolicy) &&
    reservationPolicy.resourceId ===
      (v1Base as BookingQuoteSnapshot).resource.id
  );
}

export function createBookingQuoteSnapshotV2(
  resource: BookingQuoteResourceSnapshot,
  pricingPlan: BookingPricingPlan,
  pricingPlanLabel: string,
  result: BookingPricingEvaluation,
  reservationPolicy: BookingReservationPolicySnapshot
): BookingQuoteSnapshotV2 {
  const base = createBookingQuoteSnapshot(
    resource,
    pricingPlan,
    pricingPlanLabel,
    result
  );
  const snapshot = {
    ...base,
    snapshotVersion: BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
    reservationPolicy
  } satisfies BookingQuoteSnapshotV2;
  if (!snapshotV2Shape(snapshot)) throw new Error('invalid quote snapshot v2');
  canonicalizeBookingQuoteSnapshot(snapshot);
  return freezeDeep(snapshot);
}

export function bookingQuoteSnapshotHashV2(
  value: BookingQuoteSnapshotV2
): string {
  const canonical = serializeBookingQuoteSnapshotV2(value).json;
  return createHash('sha256')
    .update(HASH_DOMAIN_V2, 'utf8')
    .update(canonical, 'utf8')
    .digest('hex');
}

export function serializeBookingQuoteSnapshotV2(
  snapshot: BookingQuoteSnapshotV2
): { readonly json: string; readonly hash: string } {
  if (!snapshotV2Shape(snapshot)) throw new Error('invalid quote snapshot v2');
  const json = canonicalizeBookingQuoteSnapshot(snapshot);
  return Object.freeze({
    json,
    hash: createHash('sha256')
      .update(HASH_DOMAIN_V2, 'utf8')
      .update(json, 'utf8')
      .digest('hex')
  });
}

export interface BookingQuoteSnapshotV2Header extends BookingQuoteSnapshotHeader {
  readonly reservationPolicyId: string;
  readonly reservationPolicyVersion: number;
  readonly reservationPolicyHash: string;
}

export function rehydrateBookingQuoteSnapshotV2(
  raw: unknown,
  header: BookingQuoteSnapshotV2Header
): BookingQuoteSnapshotV2 {
  if (!snapshotV2Shape(raw)) throw new Error('corrupt quote snapshot v2');
  const serialized = serializeBookingQuoteSnapshotV2(raw);
  if (
    serialized.hash !== header.snapshotHash ||
    raw.snapshotVersion !== header.snapshotVersion ||
    raw.resource.id !== header.resourceId ||
    raw.resource.version !== header.resourceVersion ||
    raw.resource.code !== header.resourceCode ||
    raw.resource.label !== header.resourceLabel ||
    raw.resource.timezone !== header.resourceTimezone ||
    raw.resource.currency !== header.resourceCurrency ||
    raw.pricingPlan.id !== header.pricingPlanId ||
    raw.pricingPlan.version !== header.pricingPlanVersion ||
    raw.evaluation.evaluatorVersion !== header.evaluatorVersion ||
    raw.evaluation.request.arrival !== header.arrival ||
    raw.evaluation.request.departure !== header.departure ||
    raw.evaluation.request.adults !== header.adults ||
    raw.evaluation.request.children !== header.children ||
    raw.evaluation.request.pets !== header.pets ||
    raw.evaluation.request.payment !== header.payment ||
    raw.evaluation.accommodationTotalMinor !== header.accommodationTotalMinor ||
    raw.evaluation.mandatoryFeesTotalMinor !== header.mandatoryFeesTotalMinor ||
    raw.evaluation.discountTotalMinor !== header.discountTotalMinor ||
    raw.evaluation.grandTotalMinor !== header.grandTotalMinor ||
    raw.reservationPolicy.id !== header.reservationPolicyId ||
    raw.reservationPolicy.version !== header.reservationPolicyVersion ||
    bookingReservationPolicySnapshotHash(raw.reservationPolicy) !==
      header.reservationPolicyHash
  ) {
    throw new Error('quote snapshot v2 header mismatch');
  }
  return freezeDeep(raw);
}
