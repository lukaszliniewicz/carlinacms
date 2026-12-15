import { createHash } from 'node:crypto';
import type { BookingQuoteDetail } from './contracts';
import {
  BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
  bookingQuoteSnapshotHashV2,
  rehydrateBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshotV2,
  type BookingQuoteSnapshotV2Header
} from './quote-snapshot';
import {
  BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION,
  bookingReservationPolicySnapshotHash,
  type BookingReservationBalanceDue,
  type BookingReservationPolicySnapshot
} from './reservation-policy';
import {
  normalizeBookingPaymentCollectionEvidence,
  type BookingPaymentCollectionEvidence
} from './payment-collection';

/** Immutable schedule evidence derived from one validated v2 quote. */
export const BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION =
  'booking-payment-schedule-v1' as const;
export const BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION =
  'booking-payment-schedule-v2' as const;
/**
 * Compatibility alias for the original schedule contract.
 * @alias BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION
 */
export const BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_VERSION =
  BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION;
/**
 * Alias retained for callers that name all immutable contracts by version.
 * @alias BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_VERSION
 */
export const BOOKING_PAYMENT_SCHEDULE_VERSION =
  BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_VERSION;
export const BOOKING_PAYMENT_SCHEDULE_HASH_DOMAIN =
  'carlinacms.booking.payment.schedule.v1\u0000';
export const BOOKING_PAYMENT_SCHEDULE_V2_HASH_DOMAIN =
  'carlinacms.booking.payment.schedule.v2\u0000';

export type BookingPaymentScheduleMode = 'full' | 'deposit';
export type BookingPaymentScheduleItemKind = 'full' | 'deposit' | 'balance';
export type BookingPaymentScheduleRounding = 'half-up';

export type BookingPaymentScheduleDue =
  | { readonly kind: 'immediate' }
  | { readonly kind: 'after-creation'; readonly hours: number }
  | {
      readonly kind: 'local-date';
      readonly rule: 'on-arrival' | 'days-before-arrival';
      readonly date: string;
      readonly timezone: string;
      readonly localTime: '12:00:00';
      readonly dueAt: string;
      readonly utcOffsetSeconds: number;
      readonly daysBeforeArrival?: number;
    };

export interface BookingPaymentScheduleItem {
  readonly kind: BookingPaymentScheduleItemKind;
  readonly amountMinor: number;
  readonly requiredToConfirm: boolean;
  readonly due: BookingPaymentScheduleDue;
}

interface BookingPaymentScheduleSnapshotBase {
  readonly quoteId: string;
  readonly quoteSnapshotVersion: typeof BOOKING_QUOTE_SNAPSHOT_V2_VERSION;
  readonly quoteSnapshotHash: string;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly resourceTimezone: string;
  readonly pricingPlanId: string;
  readonly pricingPlanVersion: number;
  readonly reservationPolicyId: string;
  readonly reservationPolicyVersion: number;
  readonly reservationPolicyHash: string;
  readonly currency: string;
  readonly arrival: string;
  readonly departure: string;
  readonly scheduleMode: BookingPaymentScheduleMode;
  readonly totalMinor: number;
  readonly rounding: BookingPaymentScheduleRounding;
  readonly createdAt: string;
  readonly items: readonly BookingPaymentScheduleItem[];
}

export interface BookingPaymentScheduleSnapshotV1 extends BookingPaymentScheduleSnapshotBase {
  readonly snapshotVersion: typeof BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION;
}

export interface BookingPaymentScheduleSnapshotV2 extends BookingPaymentScheduleSnapshotBase {
  readonly snapshotVersion: typeof BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION;
  /** Trusted installation policy evidence, never raw browser/provider data. */
  readonly collection: BookingPaymentCollectionEvidence;
}

export type BookingPaymentScheduleSnapshot =
  BookingPaymentScheduleSnapshotV1 | BookingPaymentScheduleSnapshotV2;

export interface BookingPaymentScheduleInput {
  readonly quote: BookingQuoteDetail;
  readonly createdAt: Date;
  readonly collection?: BookingPaymentCollectionEvidence;
}

export interface BookingPaymentScheduleHeader {
  readonly snapshotVersion: string;
  readonly quoteId: string;
  readonly quoteSnapshotVersion: string;
  readonly quoteSnapshotHash: string;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly resourceTimezone: string;
  readonly pricingPlanId: string;
  readonly pricingPlanVersion: number;
  readonly reservationPolicyId: string;
  readonly reservationPolicyVersion: number;
  readonly reservationPolicyHash: string;
  readonly currency: string;
  readonly arrival: string;
  readonly departure: string;
  readonly scheduleMode: BookingPaymentScheduleMode;
  readonly totalMinor: number;
  readonly rounding: BookingPaymentScheduleRounding;
  readonly createdAt: string;
  readonly snapshotHash: string;
}

// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const ISO_CURRENCY = /^[A-Z]{3}$/u;
const ISO_HASH = /^[0-9a-f]{64}$/u;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const TIMEZONE = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/u;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_ID = 128;
const MAX_VERSION = 2_147_483_647;
const MAX_DEPOSIT_HOURS = 8_760;
const MAX_DAYS_BEFORE_ARRIVAL = 3_660;
const UTF8_ENCODER = new TextEncoder();
const LOCAL_DUE_TIME = '12:00:00' as const;
const LOCAL_DUE_TIME_PARTS = { hour: 12, minute: 0, second: 0 } as const;
const DATE_SCAN_STEP_MS = 15 * 60 * 1_000;
const DATE_SCAN_RADIUS_MS = 36 * 60 * 60 * 1_000;
const IANA_TIMEZONES = new Set([
  ...(typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['Europe/Warsaw']),
  'UTC'
]);

function plainData(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;
  return Object.getOwnPropertyNames(value).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      descriptor !== undefined && 'value' in descriptor && descriptor.enumerable
    );
  });
}

function dataArray(value: unknown): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Object.getOwnPropertySymbols(value).length > 0
  )
    return false;
  const names = Object.getOwnPropertyNames(value);
  if (
    !names.every((key) => key === 'length' || /^(?:0|[1-9][0-9]*)$/u.test(key))
  )
    return false;
  if (names.length !== value.length + 1) return false;
  return names.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      descriptor !== undefined &&
      'value' in descriptor &&
      (key === 'length' || descriptor.enumerable)
    );
  });
}

function dataTree(value: unknown, seen = new WeakSet<object>()): boolean {
  if (typeof value !== 'object' || value === null) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  if (dataArray(value)) {
    const result = value.every((item) => dataTree(item, seen));
    seen.delete(value);
    return result;
  }
  if (!plainData(value)) return false;
  const result = Object.values(value).every((item) => dataTree(item, seen));
  seen.delete(value);
  return result;
}

function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  const names = Object.getOwnPropertyNames(value);
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    names.length === keys.length &&
    names.every((key) => expected.has(key))
  );
}

function text(value: unknown, maximum = MAX_ID): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}

function safeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_SAFE
  );
}

function positiveInteger(value: unknown, maximum = MAX_SAFE): value is number {
  return safeInteger(value) && value > 0 && value <= maximum;
}

function hash(value: unknown): value is string {
  return typeof value === 'string' && ISO_HASH.test(value);
}

function isoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1)
    return false;
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
  );
}

function timezoneIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= 64 && TIMEZONE.test(value)
  );
}

function supportedTimezone(value: unknown): value is string {
  if (!timezoneIdentifier(value) || !IANA_TIMEZONES.has(value)) return false;
  try {
    return (
      new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions()
        .timeZone === value
    );
  } catch {
    return false;
  }
}

function instant(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_INSTANT.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function dateFromCreatedAt(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new Error('invalid payment schedule creation instant');
  const result = value.toISOString();
  if (!instant(result))
    throw new Error('payment schedule creation instant is out of bounds');
  return result;
}

interface LocalDateTimeParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

function wallClockFormatter(timezoneName: string): Intl.DateTimeFormat {
  if (!supportedTimezone(timezoneName))
    throw new Error('invalid IANA resource timezone');
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezoneName,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function wallClockParts(
  value: Date,
  formatter: Intl.DateTimeFormat
): LocalDateTimeParts {
  const parts = new Map(
    formatter.formatToParts(value).map((part) => [part.type, part.value])
  );
  const year = Number(parts.get('year'));
  const month = Number(parts.get('month'));
  const day = Number(parts.get('day'));
  const hour = Number(parts.get('hour'));
  const minute = Number(parts.get('minute'));
  const second = Number(parts.get('second'));
  if (![year, month, day, hour, minute, second].every(Number.isInteger))
    throw new Error('invalid IANA timezone wall clock');
  return { year, month, day, hour, minute, second };
}

function utcMillisForParts(parts: LocalDateTimeParts): number {
  const value = new Date(0);
  value.setUTCHours(0, 0, 0, 0);
  value.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  value.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  return value.getTime();
}

function sameWallClock(
  left: LocalDateTimeParts,
  right: LocalDateTimeParts
): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second
  );
}

/**
 * Resolve the platform's explicit local payment clock. Noon avoids ordinary
 * DST gaps, but resolution still verifies the actual IANA rules and rejects
 * an impossible or ambiguous local instant instead of guessing.
 */
interface ResolvedLocalDue {
  readonly dueAt: string;
  readonly utcOffsetSeconds: number;
}

function localDueParts(date: string): LocalDateTimeParts {
  if (!isoDate(date)) throw new Error('invalid payment due date');
  return {
    ...(() => {
      const match = ISO_DATE.exec(date);
      if (!match) throw new Error('invalid payment due date');
      return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3])
      };
    })(),
    ...LOCAL_DUE_TIME_PARTS
  };
}

function localDueWallMillis(date: string): number {
  return utcMillisForParts(localDueParts(date));
}

function resolveLocalDue(date: string, timezoneName: string): ResolvedLocalDue {
  const target = localDueParts(date);
  const targetWallMillis = utcMillisForParts(target);
  const formatter = wallClockFormatter(timezoneName);
  const offsets = new Set<number>();
  for (
    let candidate = targetWallMillis - DATE_SCAN_RADIUS_MS;
    candidate <= targetWallMillis + DATE_SCAN_RADIUS_MS;
    candidate += DATE_SCAN_STEP_MS
  ) {
    const parts = wallClockParts(new Date(candidate), formatter);
    const offset = utcMillisForParts(parts) - candidate;
    if (Number.isSafeInteger(offset) && Math.abs(offset) <= DATE_SCAN_RADIUS_MS)
      offsets.add(offset);
  }
  const candidates = [...offsets]
    .map((offset) => targetWallMillis - offset)
    .filter((candidate) =>
      sameWallClock(wallClockParts(new Date(candidate), formatter), target)
    );
  if (candidates.length !== 1)
    throw new Error(
      candidates.length === 0
        ? 'payment due local instant does not exist'
        : 'payment due local instant is ambiguous'
    );
  const result = new Date(candidates[0]).toISOString();
  if (!instant(result)) throw new Error('payment due instant is out of bounds');
  const utcOffsetSeconds = (targetWallMillis - candidates[0]) / 1_000;
  if (
    !Number.isSafeInteger(utcOffsetSeconds) ||
    Math.abs(utcOffsetSeconds) > DATE_SCAN_RADIUS_MS / 1_000
  ) {
    throw new Error('payment due UTC offset is out of bounds');
  }
  return Object.freeze({ dueAt: result, utcOffsetSeconds });
}

function hasConsistentLocalDueEvidence(value: unknown): boolean {
  if (!plainData(value)) return false;
  const { date, dueAt, utcOffsetSeconds } = value;
  if (
    !isoDate(date) ||
    !instant(dueAt) ||
    typeof utcOffsetSeconds !== 'number' ||
    !Number.isSafeInteger(utcOffsetSeconds) ||
    Math.abs(utcOffsetSeconds) > DATE_SCAN_RADIUS_MS / 1_000
  )
    return false;
  return (
    localDueWallMillis(date) - new Date(dueAt).getTime() ===
    utcOffsetSeconds * 1_000
  );
}

function quoteDetailHeader(
  quote: BookingQuoteDetail
): BookingQuoteSnapshotV2Header {
  if (!plainData(quote) || !dataTree(quote))
    throw new Error('invalid booking quote detail');
  const expected = [
    'id',
    'resourceId',
    'resourceVersion',
    'resourceCode',
    'resourceLabel',
    'resourceTimezone',
    'resourceCurrency',
    'pricingPlanId',
    'pricingPlanVersion',
    'reservationPolicyId',
    'reservationPolicyVersion',
    'reservationPolicyHash',
    'evaluatorVersion',
    'snapshotVersion',
    'snapshotHash',
    'arrival',
    'departure',
    'adults',
    'children',
    'pets',
    'payment',
    'accommodationTotalMinor',
    'mandatoryFeesTotalMinor',
    'discountTotalMinor',
    'grandTotalMinor',
    'issuedAt',
    'offerExpiresAt',
    'status',
    'snapshot'
  ];
  const quoteKeys = Object.getOwnPropertyNames(quote);
  const requiredQuoteKeys = expected.filter((key) => key !== 'offerExpiresAt');
  const hasOfferExpiry = Object.prototype.hasOwnProperty.call(
    quote,
    'offerExpiresAt'
  );
  if (
    quoteKeys.length !== requiredQuoteKeys.length + (hasOfferExpiry ? 1 : 0) ||
    !quoteKeys.every((key) => expected.includes(key)) ||
    !requiredQuoteKeys.every((key) => quoteKeys.includes(key))
  )
    throw new Error('invalid booking quote detail keys');
  if (
    !text(quote.id) ||
    !instant(quote.issuedAt) ||
    (hasOfferExpiry && !instant(quote.offerExpiresAt)) ||
    quote.status !== 'offered' ||
    quote.reservationPolicyId === undefined ||
    quote.reservationPolicyVersion === undefined ||
    quote.reservationPolicyHash === undefined
  ) {
    throw new Error('invalid booking quote detail');
  }
  return {
    resourceId: quote.resourceId,
    resourceVersion: quote.resourceVersion,
    resourceCode: quote.resourceCode,
    resourceLabel: quote.resourceLabel,
    resourceTimezone: quote.resourceTimezone,
    resourceCurrency: quote.resourceCurrency,
    pricingPlanId: quote.pricingPlanId,
    pricingPlanVersion: quote.pricingPlanVersion,
    evaluatorVersion: quote.evaluatorVersion,
    snapshotVersion: quote.snapshotVersion,
    snapshotHash: quote.snapshotHash,
    arrival: quote.arrival,
    departure: quote.departure,
    adults: quote.adults,
    children: quote.children,
    pets: quote.pets,
    payment: quote.payment,
    accommodationTotalMinor: quote.accommodationTotalMinor,
    mandatoryFeesTotalMinor: quote.mandatoryFeesTotalMinor,
    discountTotalMinor: quote.discountTotalMinor,
    grandTotalMinor: quote.grandTotalMinor,
    reservationPolicyId: quote.reservationPolicyId,
    reservationPolicyVersion: quote.reservationPolicyVersion,
    reservationPolicyHash: quote.reservationPolicyHash
  };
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

function dateDue(
  policy: BookingReservationBalanceDue,
  arrival: string,
  timezone: string
): BookingPaymentScheduleDue {
  if (policy.mode === 'on-arrival') {
    const resolved = resolveLocalDue(arrival, timezone);
    return {
      kind: 'local-date',
      rule: 'on-arrival',
      date: arrival,
      timezone,
      localTime: LOCAL_DUE_TIME,
      ...resolved
    };
  }
  if (policy.mode === 'days-before-arrival') {
    const dueDate = addCalendarDays(arrival, -policy.daysBeforeArrival);
    const resolved = resolveLocalDue(dueDate, timezone);
    return {
      kind: 'local-date',
      rule: 'days-before-arrival',
      date: dueDate,
      timezone,
      localTime: LOCAL_DUE_TIME,
      ...resolved,
      daysBeforeArrival: policy.daysBeforeArrival
    };
  }
  return { kind: 'immediate' };
}

function addCalendarDays(value: string, amount: number): string {
  if (!isoDate(value) || !Number.isSafeInteger(amount))
    throw new Error('invalid booking arrival date');
  const match = ISO_DATE.exec(value);
  if (!match) throw new Error('invalid booking arrival date');
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + amount
  );
  const result = parsed.toISOString().slice(0, 10);
  if (!isoDate(result))
    throw new Error('payment due date falls outside supported calendar range');
  return result;
}

export function bookingPaymentScheduleDepositAmount(
  total: number,
  policy: BookingReservationPolicySnapshot
): number {
  if (policy.deposit.mode === 'fixed-minor') return policy.deposit.amountMinor;
  if (policy.deposit.mode === 'basis-points') {
    const result =
      (BigInt(total) * BigInt(policy.deposit.basisPoints) + 5_000n) / 10_000n;
    if (result > BigInt(MAX_SAFE)) throw new Error('payment deposit overflow');
    return Number(result);
  }
  // `none` is intentionally schedule-free: the existing no-payment public
  // flow owns that case, so this payment-required constructor fails closed.
  throw new Error('a payment-required schedule cannot use a no-deposit policy');
}

function due(value: unknown): value is BookingPaymentScheduleDue {
  if (!plainData(value) || typeof value.kind !== 'string') return false;
  if (value.kind === 'immediate') return exact(value, ['kind']);
  if (value.kind === 'after-creation') {
    return (
      exact(value, ['kind', 'hours']) &&
      positiveInteger(value.hours, MAX_DEPOSIT_HOURS)
    );
  }
  if (value.kind !== 'local-date') return false;
  const allowed = [
    'kind',
    'rule',
    'date',
    'timezone',
    'localTime',
    'dueAt',
    'utcOffsetSeconds',
    'daysBeforeArrival'
  ];
  const keys = Object.getOwnPropertyNames(value);
  if (
    keys.some((key) => !allowed.includes(key)) ||
    (value.rule !== 'on-arrival' && value.rule !== 'days-before-arrival') ||
    !isoDate(value.date) ||
    !timezoneIdentifier(value.timezone) ||
    value.localTime !== LOCAL_DUE_TIME ||
    !hasConsistentLocalDueEvidence(value)
  )
    return false;
  if (value.rule === 'on-arrival')
    return keys.length === 7 && value.daysBeforeArrival === undefined;
  return (
    keys.length === 8 &&
    safeInteger(value.daysBeforeArrival) &&
    value.daysBeforeArrival <= MAX_DAYS_BEFORE_ARRIVAL
  );
}

function item(value: unknown): value is BookingPaymentScheduleItem {
  if (
    !plainData(value) ||
    !exact(value, ['kind', 'amountMinor', 'requiredToConfirm', 'due']) ||
    (value.kind !== 'full' &&
      value.kind !== 'deposit' &&
      value.kind !== 'balance') ||
    !positiveInteger(value.amountMinor) ||
    typeof value.requiredToConfirm !== 'boolean' ||
    !due(value.due)
  )
    return false;
  if (value.kind === 'full')
    return value.requiredToConfirm && value.due.kind === 'immediate';
  if (value.kind === 'deposit')
    return value.requiredToConfirm && value.due.kind === 'after-creation';
  return value.requiredToConfirm === (value.due.kind === 'immediate');
}

function scheduleSemantics(value: BookingPaymentScheduleSnapshot): boolean {
  const v1 =
    value.snapshotVersion === BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION;
  const v2 =
    value.snapshotVersion === BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION;
  const collection =
    v2 && 'collection' in value
      ? (() => {
          try {
            return normalizeBookingPaymentCollectionEvidence(value.collection);
          } catch {
            return undefined;
          }
        })()
      : undefined;
  if (
    !plainData(value) ||
    !exact(value, [
      'snapshotVersion',
      'quoteId',
      'quoteSnapshotVersion',
      'quoteSnapshotHash',
      'resourceId',
      'resourceVersion',
      'resourceTimezone',
      'pricingPlanId',
      'pricingPlanVersion',
      'reservationPolicyId',
      'reservationPolicyVersion',
      'reservationPolicyHash',
      'currency',
      'arrival',
      'departure',
      'scheduleMode',
      'totalMinor',
      'rounding',
      'createdAt',
      'items',
      ...(v2 ? ['collection'] : [])
    ]) ||
    (!v1 && !v2) ||
    (v2 && collection === undefined) ||
    !text(value.quoteId) ||
    value.quoteSnapshotVersion !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION ||
    !ISO_HASH.test(value.quoteSnapshotHash) ||
    !text(value.resourceId) ||
    !positiveInteger(value.resourceVersion, MAX_VERSION) ||
    !timezoneIdentifier(value.resourceTimezone) ||
    !text(value.pricingPlanId) ||
    !positiveInteger(value.pricingPlanVersion, MAX_VERSION) ||
    !text(value.reservationPolicyId) ||
    !positiveInteger(value.reservationPolicyVersion, MAX_VERSION) ||
    !ISO_HASH.test(value.reservationPolicyHash) ||
    typeof value.currency !== 'string' ||
    !ISO_CURRENCY.test(value.currency) ||
    !isoDate(value.arrival) ||
    !isoDate(value.departure) ||
    value.arrival >= value.departure ||
    (value.scheduleMode !== 'full' && value.scheduleMode !== 'deposit') ||
    !positiveInteger(value.totalMinor) ||
    value.rounding !== 'half-up' ||
    !instant(value.createdAt) ||
    !dataArray(value.items) ||
    (value.items.length !== 1 && value.items.length !== 2) ||
    !value.items.every(item)
  )
    return false;

  const kinds = value.items.map((entry) => entry.kind);
  if (value.scheduleMode === 'full') {
    return (
      kinds.length === 1 &&
      kinds[0] === 'full' &&
      value.items[0]?.amountMinor === value.totalMinor
    );
  }
  if (kinds[0] !== 'deposit') return false;
  if (value.items.length === 1)
    return value.items[0]?.amountMinor === value.totalMinor;
  if (value.items[0]!.amountMinor >= value.totalMinor) return false;
  const balance = value.items[1]!;
  if (kinds[1] !== 'balance') return false;
  if (balance.due.kind === 'local-date') {
    if (balance.due.timezone !== value.resourceTimezone) return false;
    try {
      if (
        balance.due.rule === 'on-arrival' &&
        balance.due.date !== value.arrival
      )
        return false;
      if (
        balance.due.rule === 'days-before-arrival' &&
        (balance.due.daysBeforeArrival === undefined ||
          balance.due.date !==
            addCalendarDays(value.arrival, -balance.due.daysBeforeArrival))
      )
        return false;
      if (!hasConsistentLocalDueEvidence(balance.due)) return false;
    } catch {
      return false;
    }
  }
  return (
    balance.amountMinor > 0 &&
    value.items[0]!.amountMinor + value.items[1]!.amountMinor ===
      value.totalMinor &&
    balance.amountMinor === value.totalMinor - value.items[0]!.amountMinor
  );
}

export function isBookingPaymentScheduleSnapshot(
  value: unknown
): value is BookingPaymentScheduleSnapshot {
  try {
    return (
      dataTree(value) &&
      scheduleSemantics(value as BookingPaymentScheduleSnapshot)
    );
  } catch {
    return false;
  }
}

function canonicalize(value: unknown): string {
  const seen = new WeakSet<object>();
  const encode = (current: unknown): string => {
    if (current === null) return 'null';
    if (typeof current === 'string') return JSON.stringify(current);
    if (typeof current === 'boolean') return current ? 'true' : 'false';
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new Error('unsupported payment schedule value');
      return JSON.stringify(current);
    }
    if (
      typeof current !== 'object' ||
      (!plainData(current) && !dataArray(current))
    )
      throw new Error('unsupported payment schedule value');
    if (seen.has(current)) throw new Error('cyclic payment schedule');
    seen.add(current);
    const result = dataArray(current)
      ? `[${current.map(encode).join(',')}]`
      : `{${Object.keys(current)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${encode(current[key])}`)
          .join(',')}}`;
    seen.delete(current);
    return result;
  };
  return encode(value);
}

export function canonicalizeBookingPaymentScheduleSnapshot(
  value: unknown
): string {
  if (!isBookingPaymentScheduleSnapshot(value))
    throw new Error('invalid payment schedule snapshot');
  const result = canonicalize(value);
  if (UTF8_ENCODER.encode(result).byteLength > 128 * 1024)
    throw new Error('payment schedule snapshot too large');
  return result;
}

export function bookingPaymentScheduleSnapshotHash(
  value: BookingPaymentScheduleSnapshot
): string {
  const domain =
    value.snapshotVersion === BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION
      ? BOOKING_PAYMENT_SCHEDULE_V2_HASH_DOMAIN
      : BOOKING_PAYMENT_SCHEDULE_HASH_DOMAIN;
  return createHash('sha256')
    .update(domain, 'utf8')
    .update(canonicalizeBookingPaymentScheduleSnapshot(value), 'utf8')
    .digest('hex');
}

export function serializeBookingPaymentScheduleSnapshot(
  snapshot: BookingPaymentScheduleSnapshot
): { readonly json: string; readonly hash: string } {
  const json = canonicalizeBookingPaymentScheduleSnapshot(snapshot);
  const domain =
    snapshot.snapshotVersion === BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION
      ? BOOKING_PAYMENT_SCHEDULE_V2_HASH_DOMAIN
      : BOOKING_PAYMENT_SCHEDULE_HASH_DOMAIN;
  return Object.freeze({
    json,
    hash: createHash('sha256')
      .update(domain, 'utf8')
      .update(json, 'utf8')
      .digest('hex')
  });
}

function deriveFromInput(
  input: BookingPaymentScheduleInput
): BookingPaymentScheduleSnapshot {
  const createdAt = dateFromCreatedAt(input.createdAt);
  const quote = input.quote;
  const header = quoteDetailHeader(quote);
  const createdAtMillis = input.createdAt.getTime();
  const issuedAtMillis = new Date(quote.issuedAt).getTime();
  const offerExpiresAtMillis =
    quote.offerExpiresAt === undefined
      ? undefined
      : new Date(quote.offerExpiresAt).getTime();
  if (
    createdAtMillis < issuedAtMillis ||
    (offerExpiresAtMillis !== undefined &&
      createdAtMillis >= offerExpiresAtMillis)
  ) {
    throw new Error(
      'payment schedule creation instant is outside the quote offer'
    );
  }
  const snapshot = rehydrateBookingQuoteSnapshotV2(quote.snapshot, header);
  const serializedQuote = serializeBookingQuoteSnapshotV2(snapshot);
  if (
    serializedQuote.hash !== quote.snapshotHash ||
    bookingQuoteSnapshotHashV2(snapshot) !== quote.snapshotHash
  ) {
    throw new Error('quote snapshot hash mismatch');
  }
  const totalMinor = snapshot.evaluation.grandTotalMinor;
  if (!positiveInteger(totalMinor))
    throw new Error('a payment schedule requires a positive total');
  const policy = snapshot.reservationPolicy;
  const collection =
    input.collection === undefined
      ? undefined
      : normalizeBookingPaymentCollectionEvidence(input.collection);
  const timezone = snapshot.resource.timezone;
  if (!supportedTimezone(timezone))
    throw new Error('quote uses an unsupported IANA resource timezone');
  const arrival = snapshot.evaluation.request.arrival;
  const scheduleMode = snapshot.evaluation.request.payment;
  const items: BookingPaymentScheduleItem[] = [];
  if (scheduleMode === 'full') {
    items.push({
      kind: 'full',
      amountMinor: totalMinor,
      requiredToConfirm: true,
      due: { kind: 'immediate' }
    });
  } else {
    const amountMinor = bookingPaymentScheduleDepositAmount(totalMinor, policy);
    if (!positiveInteger(amountMinor) || amountMinor > totalMinor)
      throw new Error('deposit must be positive and no greater than the total');
    let depositDueHours =
      policy.deposit.mode === 'none' ? 0 : policy.deposit.dueWithinHours;
    if (
      policy.snapshotVersion ===
        BOOKING_RESERVATION_POLICY_SNAPSHOT_V3_VERSION &&
      collection?.method === 'bank-transfer' &&
      collection.paymentHoldDurationSeconds < depositDueHours * 3600
    ) {
      const selectedHours = collection.paymentHoldDurationSeconds / 3600;
      if (
        collection.paymentHoldDurationSeconds % 3600 !== 0 ||
        selectedHours < 1
      )
        throw new Error(
          'shortened bank deposit deadline must use positive whole hours'
        );
      depositDueHours = selectedHours;
    }
    items.push({
      kind: 'deposit',
      amountMinor,
      requiredToConfirm: true,
      due: {
        kind: 'after-creation',
        hours: depositDueHours
      }
    });
    const balanceMinor = totalMinor - amountMinor;
    if (balanceMinor > 0) {
      const balanceDue = policy.balanceDue;
      items.push({
        kind: 'balance',
        amountMinor: balanceMinor,
        requiredToConfirm: balanceDue.mode === 'on-confirmation',
        due:
          balanceDue.mode === 'on-confirmation'
            ? { kind: 'immediate' }
            : dateDue(balanceDue, arrival, timezone)
      });
    }
  }
  const shared = {
    quoteId: quote.id,
    quoteSnapshotVersion: snapshot.snapshotVersion,
    quoteSnapshotHash: serializedQuote.hash,
    resourceId: snapshot.resource.id,
    resourceVersion: snapshot.resource.version,
    resourceTimezone: timezone,
    pricingPlanId: snapshot.pricingPlan.id,
    pricingPlanVersion: snapshot.pricingPlan.version,
    reservationPolicyId: policy.id,
    reservationPolicyVersion: policy.version,
    reservationPolicyHash: bookingReservationPolicySnapshotHash(policy),
    currency: snapshot.resource.currency,
    arrival,
    departure: snapshot.evaluation.request.departure,
    scheduleMode,
    totalMinor,
    rounding: 'half-up' as const,
    createdAt,
    items
  };
  const result: BookingPaymentScheduleSnapshot =
    collection === undefined
      ? {
          snapshotVersion: BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION,
          ...shared
        }
      : {
          snapshotVersion: BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION,
          ...shared,
          collection
        };
  if (!isBookingPaymentScheduleSnapshot(result))
    throw new Error('invalid derived payment schedule');
  canonicalizeBookingPaymentScheduleSnapshot(result);
  return freezeDeep(result);
}

export function deriveBookingPaymentSchedule(
  input: BookingPaymentScheduleInput
): BookingPaymentScheduleSnapshot;
export function deriveBookingPaymentSchedule(
  quote: BookingQuoteDetail,
  createdAt: Date
): BookingPaymentScheduleSnapshot;
export function deriveBookingPaymentSchedule(
  quote: BookingQuoteDetail,
  createdAt: Date,
  collection: BookingPaymentCollectionEvidence
): BookingPaymentScheduleSnapshotV2;
export function deriveBookingPaymentSchedule(
  inputOrQuote: BookingPaymentScheduleInput | BookingQuoteDetail,
  createdAt?: Date,
  collection?: BookingPaymentCollectionEvidence
): BookingPaymentScheduleSnapshot {
  const input =
    createdAt === undefined
      ? (inputOrQuote as BookingPaymentScheduleInput)
      : {
          quote: inputOrQuote as BookingQuoteDetail,
          createdAt,
          ...(collection === undefined ? {} : { collection })
        };
  if (
    !plainData(input) ||
    !exact(
      input,
      input.collection === undefined
        ? ['quote', 'createdAt']
        : ['quote', 'createdAt', 'collection']
    ) ||
    !dataTree(input.quote) ||
    !(input.createdAt instanceof Date)
  )
    throw new Error('invalid payment schedule input');
  return deriveFromInput(input);
}

function scheduleHeader(value: unknown): value is BookingPaymentScheduleHeader {
  if (!plainData(value) || !dataTree(value)) return false;
  const keys = [
    'snapshotVersion',
    'quoteId',
    'quoteSnapshotVersion',
    'quoteSnapshotHash',
    'resourceId',
    'resourceVersion',
    'resourceTimezone',
    'pricingPlanId',
    'pricingPlanVersion',
    'reservationPolicyId',
    'reservationPolicyVersion',
    'reservationPolicyHash',
    'currency',
    'arrival',
    'departure',
    'scheduleMode',
    'totalMinor',
    'rounding',
    'createdAt',
    'snapshotHash'
  ];
  if (
    !exact(value, keys) ||
    (value.snapshotVersion !== BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V1_VERSION &&
      value.snapshotVersion !== BOOKING_PAYMENT_SCHEDULE_SNAPSHOT_V2_VERSION) ||
    !text(value.quoteId) ||
    value.quoteSnapshotVersion !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION ||
    !hash(value.quoteSnapshotHash) ||
    !text(value.resourceId) ||
    !positiveInteger(value.resourceVersion, MAX_VERSION) ||
    !timezoneIdentifier(value.resourceTimezone) ||
    !text(value.pricingPlanId) ||
    !positiveInteger(value.pricingPlanVersion, MAX_VERSION) ||
    !text(value.reservationPolicyId) ||
    !positiveInteger(value.reservationPolicyVersion, MAX_VERSION) ||
    !hash(value.reservationPolicyHash) ||
    typeof value.currency !== 'string' ||
    !ISO_CURRENCY.test(value.currency) ||
    !isoDate(value.arrival) ||
    !isoDate(value.departure) ||
    value.arrival >= value.departure ||
    (value.scheduleMode !== 'full' && value.scheduleMode !== 'deposit') ||
    !positiveInteger(value.totalMinor) ||
    value.rounding !== 'half-up' ||
    !instant(value.createdAt) ||
    !hash(value.snapshotHash)
  )
    return false;
  return true;
}

export function rehydrateBookingPaymentSchedule(
  raw: unknown,
  header: BookingPaymentScheduleHeader
): BookingPaymentScheduleSnapshot {
  if (!isBookingPaymentScheduleSnapshot(raw) || !scheduleHeader(header))
    throw new Error('corrupt payment schedule snapshot');
  const serialized = serializeBookingPaymentScheduleSnapshot(raw);
  if (
    serialized.hash !== header.snapshotHash ||
    raw.snapshotVersion !== header.snapshotVersion ||
    raw.quoteId !== header.quoteId ||
    raw.quoteSnapshotVersion !== header.quoteSnapshotVersion ||
    raw.quoteSnapshotHash !== header.quoteSnapshotHash ||
    raw.resourceId !== header.resourceId ||
    raw.resourceVersion !== header.resourceVersion ||
    raw.resourceTimezone !== header.resourceTimezone ||
    raw.pricingPlanId !== header.pricingPlanId ||
    raw.pricingPlanVersion !== header.pricingPlanVersion ||
    raw.reservationPolicyId !== header.reservationPolicyId ||
    raw.reservationPolicyVersion !== header.reservationPolicyVersion ||
    raw.reservationPolicyHash !== header.reservationPolicyHash ||
    raw.currency !== header.currency ||
    raw.arrival !== header.arrival ||
    raw.departure !== header.departure ||
    raw.scheduleMode !== header.scheduleMode ||
    raw.totalMinor !== header.totalMinor ||
    raw.rounding !== header.rounding ||
    raw.createdAt !== header.createdAt
  ) {
    throw new Error('payment schedule header mismatch');
  }
  return freezeDeep(raw);
}
