import {
  BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
  bookingQuoteSnapshotHashV2,
  type BookingQuoteSnapshotV2
} from './quote-snapshot';
import { bookingReservationPolicySnapshotHash } from './reservation-policy';

/** Version of the deterministic cancellation assessment rules. */
export const BOOKING_CANCELLATION_EVALUATOR_VERSION =
  'booking-cancellation-v1' as const;

export interface BookingCancellationPolicyAssessment {
  readonly evaluatorVersion: typeof BOOKING_CANCELLATION_EVALUATOR_VERSION;
  readonly quoteSnapshotHash: string;
  readonly resourceId: string;
  readonly policyId: string;
  readonly policyVersion: number;
  readonly policyHash: string;
  readonly currency: string;
  readonly arrival: string;
  readonly timezone: string;
  readonly evaluatedAt: string;
  readonly localDate: string;
  readonly daysBeforeArrival: number;
  readonly amountPaidMinor: number;
  readonly refundBasisPoints: number | null;
  readonly refundRule?: {
    readonly mode: 'retain-fixed-minor';
    readonly amountMinor: number;
  };
  readonly matchedTier: {
    readonly minimumDaysBeforeArrival: number;
    readonly refundBasisPoints: number;
  } | null;
  readonly rounding: 'half-up';
  readonly policyRefundMinor: number;
  readonly policyRetainedMinor: number;
}

export type BookingCancellationPolicyResult =
  | {
      readonly ok: false;
      readonly code:
        | 'invalid-input'
        | 'invalid-quote'
        | 'unsupported-quote'
        | 'unsupported-date';
    }
  | { readonly ok: true; readonly value: BookingCancellationPolicyAssessment };

const INPUT_KEYS = [
  'quoteSnapshot',
  'quoteSnapshotHash',
  'evaluatedAt',
  'amountPaidMinor',
  'currency'
] as const;
const HASH = /^[0-9a-f]{64}$/u;
const ISO_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/u;
const DAY_MS = 86_400_000;

interface ParsedInput {
  readonly quoteSnapshot: unknown;
  readonly quoteSnapshotHash: string;
  readonly evaluatedAt: string;
  readonly instant: Date;
  readonly amountPaidMinor: number;
  readonly currency: string;
}

interface QuoteFacts {
  readonly snapshot: BookingQuoteSnapshotV2;
  readonly policyHash: string;
  readonly arrival: string;
  readonly timezone: string;
  readonly grandTotalMinor: number;
}

function invalid(
  code: Extract<BookingCancellationPolicyResult, { readonly ok: false }>['code']
): BookingCancellationPolicyResult {
  return Object.freeze({ ok: false as const, code });
}

function plain(value: unknown): value is Record<PropertyKey, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonicalInstant(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const match = ISO_INSTANT.exec(value);
  if (!match || Number(match[1]) < 1000 || Number(match[1]) > 9999)
    return undefined;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) &&
    instant.getUTCFullYear() >= 1000 &&
    instant.getUTCFullYear() <= 9999 &&
    instant.toISOString() === value
    ? instant
    : undefined;
}

function readInput(value: unknown): ParsedInput | undefined {
  try {
    if (!plain(value)) return undefined;
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== INPUT_KEYS.length ||
      !keys.every(
        (key) =>
          typeof key === 'string' &&
          INPUT_KEYS.includes(key as (typeof INPUT_KEYS)[number])
      )
    )
      return undefined;
    const fields: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    for (const key of INPUT_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        !descriptor ||
        !descriptor.enumerable ||
        !Object.hasOwn(descriptor, 'value')
      )
        return undefined;
      fields[key] = descriptor.value;
    }
    const instant = canonicalInstant(fields.evaluatedAt);
    if (
      typeof fields.quoteSnapshotHash !== 'string' ||
      !HASH.test(fields.quoteSnapshotHash) ||
      !instant ||
      typeof fields.amountPaidMinor !== 'number' ||
      !Number.isSafeInteger(fields.amountPaidMinor) ||
      fields.amountPaidMinor < 0 ||
      typeof fields.currency !== 'string' ||
      !/^[A-Z]{3}$/u.test(fields.currency)
    )
      return undefined;
    return {
      quoteSnapshot: fields.quoteSnapshot,
      quoteSnapshotHash: fields.quoteSnapshotHash,
      evaluatedAt: fields.evaluatedAt as string,
      instant,
      amountPaidMinor: fields.amountPaidMinor,
      currency: fields.currency
    };
  } catch {
    return undefined;
  }
}

function localDate(
  instant: Date,
  timezone: string
):
  | { readonly date: string; readonly ordinal: number }
  | { readonly error: 'invalid-input' | 'invalid-quote' } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(instant);
  } catch {
    return { error: 'invalid-quote' };
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  const yearPart = part('year');
  const monthText = part('month');
  const dayText = part('day');
  if (
    !yearPart ||
    !monthText ||
    !dayText ||
    !/^[\d,]+$/u.test(yearPart) ||
    !/^\d{1,2}$/u.test(monthText) ||
    !/^\d{1,2}$/u.test(dayText)
  ) {
    return { error: 'invalid-quote' };
  }
  const year = Number(yearPart.replaceAll(',', ''));
  if (year < 1000 || year > 9999) return { error: 'invalid-input' };
  const month = Number(monthText);
  const day = Number(dayText);
  const ordinal = Date.UTC(year, month - 1, day) / DAY_MS;
  const roundTrip = new Date(ordinal * DAY_MS);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day
  ) {
    return { error: 'invalid-quote' };
  }
  return {
    date: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    ordinal
  };
}

function ordinal(date: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const milliseconds = Date.UTC(year, month - 1, day);
  const roundTrip = new Date(milliseconds);
  return year >= 1000 &&
    year <= 9999 &&
    roundTrip.getUTCFullYear() === year &&
    roundTrip.getUTCMonth() === month - 1 &&
    roundTrip.getUTCDate() === day
    ? milliseconds / DAY_MS
    : undefined;
}

/**
 * Assess the quote-bound cancellation rule using a caller-supplied, trusted
 * database-time instant. The assessment grants no cancellation authority.
 * `policyRefundMinor` is the cumulative policy amount for this quote's gross
 * settled amount before prior refunds, not an additional refund due. The
 * amount paid may exceed the quoted price, which can be raised after booking;
 * callers bound it by the payment schedule.
 */
export function assessBookingCancellationPolicy(
  input: unknown
): BookingCancellationPolicyResult {
  const parsed = readInput(input);
  if (!parsed) return invalid('invalid-input');
  const snapshotValue = parsed.quoteSnapshot;
  let version: unknown;
  try {
    if (typeof snapshotValue !== 'object' || snapshotValue === null)
      return invalid('invalid-quote');
    version = Object.getOwnPropertyDescriptor(
      snapshotValue,
      'snapshotVersion'
    )?.value;
  } catch {
    return invalid('invalid-quote');
  }
  if (
    typeof version === 'string' &&
    version !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION
  )
    return invalid('unsupported-quote');
  if (version !== BOOKING_QUOTE_SNAPSHOT_V2_VERSION)
    return invalid('invalid-quote');

  let quote: QuoteFacts;
  try {
    const snapshot = snapshotValue as BookingQuoteSnapshotV2;
    if (bookingQuoteSnapshotHashV2(snapshot) !== parsed.quoteSnapshotHash)
      return invalid('invalid-quote');
    quote = {
      snapshot,
      policyHash: bookingReservationPolicySnapshotHash(
        snapshot.reservationPolicy
      ),
      arrival: snapshot.evaluation.request.arrival,
      timezone: snapshot.resource.timezone,
      grandTotalMinor: snapshot.evaluation.grandTotalMinor
    };
  } catch {
    return invalid('invalid-quote');
  }
  const { snapshot } = quote;
  if (parsed.currency !== snapshot.resource.currency)
    return invalid('invalid-input');
  const local = localDate(parsed.instant, quote.timezone);
  if ('error' in local) return invalid(local.error);
  const arrivalOrdinal = ordinal(quote.arrival);
  if (arrivalOrdinal === undefined) return invalid('invalid-quote');
  const daysBeforeArrival = arrivalOrdinal - local.ordinal;
  const cancellation = snapshot.reservationPolicy.cancellation;
  if (
    daysBeforeArrival < 0 &&
    cancellation.mode !== 'retain-confirmation-deposit'
  )
    return invalid('unsupported-date');
  const tier =
    cancellation.mode === 'tiered'
      ? cancellation.tiers.find(
          (item) => item.minimumDaysBeforeArrival <= daysBeforeArrival
        )
      : undefined;
  if (cancellation.mode === 'tiered' && !tier) return invalid('invalid-quote');
  const retainedDeposit = cancellation.mode === 'retain-confirmation-deposit';
  const deposit = snapshot.reservationPolicy.deposit;
  const acceptedDeposit = retainedDeposit
    ? deposit.mode === 'fixed-minor'
      ? deposit.amountMinor
      : deposit.mode === 'basis-points'
        ? Number(
            (BigInt(quote.grandTotalMinor) * BigInt(deposit.basisPoints) +
              5_000n) /
              10_000n
          )
        : 0
    : 0;
  const refundBasisPoints = retainedDeposit
    ? null
    : (tier?.refundBasisPoints ?? 0);
  const matchedTier = tier
    ? Object.freeze({
        minimumDaysBeforeArrival: tier.minimumDaysBeforeArrival,
        refundBasisPoints: tier.refundBasisPoints
      })
    : null;
  const policyRefundMinor = retainedDeposit
    ? Math.max(0, parsed.amountPaidMinor - acceptedDeposit)
    : Number(
        (BigInt(parsed.amountPaidMinor) * BigInt(refundBasisPoints ?? 0) +
          5_000n) /
          10_000n
      );
  const value = Object.freeze({
    evaluatorVersion: BOOKING_CANCELLATION_EVALUATOR_VERSION,
    quoteSnapshotHash: parsed.quoteSnapshotHash,
    resourceId: snapshot.resource.id,
    policyId: snapshot.reservationPolicy.id,
    policyVersion: snapshot.reservationPolicy.version,
    policyHash: quote.policyHash,
    currency: parsed.currency,
    arrival: quote.arrival,
    timezone: quote.timezone,
    evaluatedAt: parsed.evaluatedAt,
    localDate: local.date,
    daysBeforeArrival,
    amountPaidMinor: parsed.amountPaidMinor,
    refundBasisPoints,
    ...(retainedDeposit
      ? {
          refundRule: Object.freeze({
            mode: 'retain-fixed-minor' as const,
            amountMinor: acceptedDeposit
          })
        }
      : {}),
    matchedTier,
    rounding: 'half-up' as const,
    policyRefundMinor,
    policyRetainedMinor: parsed.amountPaidMinor - policyRefundMinor
  });
  return Object.freeze({ ok: true as const, value });
}
