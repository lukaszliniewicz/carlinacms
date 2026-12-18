import {
  normalizeAvailabilityPublicationResult,
  type AvailabilityPublicationSnapshotV1
} from '@carlinacms/domain-contracts/calendar-channel-capabilities';

/** Version of the deliberately smaller anonymous availability projection. */
export const BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION =
  'booking-public-availability-v1' as const;
export const BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION_V2 =
  'booking-public-availability-v2' as const;

/**
 * Maximum requested window accepted by the browser-safe contract. A shorter
 * bound than Core's publication source bound keeps synchronous projection
 * work and public payloads predictable.
 */
export const BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS = 550;

/** Maximum number of collapsed intervals returned to a browser. */
export const BOOKING_PUBLIC_AVAILABILITY_MAX_INTERVALS = 256;

export interface BookingPublicAvailabilityInterval {
  /** Inclusive civil start date. */
  readonly startDate: string;
  /** Exclusive civil end date. */
  readonly endDate: string;
}

export interface BookingPublicAvailabilityProjectionV1 {
  readonly contractVersion: typeof BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION;
  /** Inclusive civil start date of the requested window. */
  readonly rangeStartDate: string;
  /** Exclusive civil end date of the requested window. */
  readonly rangeEndDate: string;
  /** Canonical UTC instant at which the source snapshot was generated. */
  readonly generatedAt: string;
  readonly unavailableIntervals: readonly BookingPublicAvailabilityInterval[];
}

export interface BookingPublicNightlyRate {
  readonly date: string;
  readonly amountMinor: number;
}

export interface BookingPublicNightlyRates {
  /** The amount covers the resource's accommodation for one night only. */
  readonly basis: 'resource-nightly-accommodation';
  readonly currency: string;
  /** One entry for every civil night in the availability range, in order. */
  readonly rates: readonly BookingPublicNightlyRate[];
}

export interface BookingPublicAvailabilityProjectionV2 {
  readonly contractVersion: typeof BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION_V2;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
  readonly generatedAt: string;
  readonly unavailableIntervals: readonly BookingPublicAvailabilityInterval[];
  readonly nightlyRates: BookingPublicNightlyRates;
}

export type BookingPublicAvailabilityProjection =
  BookingPublicAvailabilityProjectionV1 | BookingPublicAvailabilityProjectionV2;

/** Alias emphasizing that this is a browser-safe public snapshot. */
export type BookingPublicAvailabilitySnapshot =
  BookingPublicAvailabilityProjection;

export interface BookingPublicNightlyRateSource {
  readonly currency: unknown;
  readonly rangeStartDate: unknown;
  readonly rangeEndDate: unknown;
  readonly rates: unknown;
}

interface CivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface ClippedInterval {
  readonly startDate: string;
  endDate: string;
  readonly startDay: number;
  endDay: number;
}

const civilDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCivilDate(value: unknown): CivilDate | undefined {
  if (typeof value !== 'string') return undefined;
  const match = civilDatePattern.exec(value);
  if (!match) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9_999 || month < 1 || month > 12 || day < 1) {
    return undefined;
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [
    31,
    leap ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ];
  return day <= monthDays[month - 1] ? { year, month, day } : undefined;
}

/** Howard Hinnant's Gregorian day count, with no local-time dependency. */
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
  return era * 146_097 + dayOfEra - 719_468;
}

function exactArrayShape(value: readonly unknown[]): boolean {
  try {
    if (Object.getPrototypeOf(value) !== Array.prototype) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== value.length + 1 || !ownKeys.includes('length')) {
      return false;
    }
    return value.every((_, index) => Object.hasOwn(value, String(index)));
  } catch {
    return false;
  }
}

/** Reject array decorations before Core's normalizer makes a defensive copy. */
function assertSnapshotContainerShape(value: unknown): void {
  if (
    !isRecord(value) ||
    !Array.isArray(value.entries) ||
    !exactArrayShape(value.entries)
  ) {
    throw new TypeError('Booking public availability snapshot is invalid.');
  }
}

function normalizeSnapshot(value: unknown): AvailabilityPublicationSnapshotV1 {
  try {
    assertSnapshotContainerShape(value);
    const normalized = normalizeAvailabilityPublicationResult({
      ok: true as const,
      value
    });
    if (!normalized.ok) {
      throw new TypeError('Booking public availability snapshot is invalid.');
    }
    return normalized.value;
  } catch {
    throw new TypeError('Booking public availability snapshot is invalid.');
  }
}

/**
 * Project one normalized Core publication snapshot for anonymous browser use.
 * Core's opaque identities and publication metadata are intentionally never
 * copied into the result.
 */
export function projectBookingPublicAvailability(
  value: unknown
): BookingPublicAvailabilityProjectionV1 {
  const snapshot = normalizeSnapshot(value);
  const rangeStart = parseCivilDate(snapshot.rangeStartDate);
  const rangeEnd = parseCivilDate(snapshot.rangeEndDate);
  if (!rangeStart || !rangeEnd) {
    throw new TypeError('Booking public availability snapshot is invalid.');
  }

  const rangeStartDay = daysFromCivil(rangeStart);
  const rangeEndDay = daysFromCivil(rangeEnd);
  const horizonDays = rangeEndDay - rangeStartDay;
  if (
    horizonDays <= 0 ||
    horizonDays > BOOKING_PUBLIC_AVAILABILITY_MAX_HORIZON_DAYS
  ) {
    throw new TypeError(
      'Booking public availability range exceeds its bounded horizon.'
    );
  }

  const clipped = snapshot.entries.flatMap((entry): ClippedInterval[] => {
    const entryStart = parseCivilDate(entry.startDate);
    const entryEnd = parseCivilDate(entry.endDate);
    if (!entryStart || !entryEnd) {
      throw new TypeError('Booking public availability snapshot is invalid.');
    }
    const entryStartDay = daysFromCivil(entryStart);
    const entryEndDay = daysFromCivil(entryEnd);
    const startDay = Math.max(entryStartDay, rangeStartDay);
    const endDay = Math.min(entryEndDay, rangeEndDay);
    if (startDay >= endDay) return [];
    return [
      {
        startDate:
          entryStartDay < rangeStartDay
            ? snapshot.rangeStartDate
            : entry.startDate,
        endDate:
          entryEndDay > rangeEndDay ? snapshot.rangeEndDate : entry.endDate,
        startDay,
        endDay
      }
    ];
  });

  clipped.sort(
    (left, right) =>
      left.startDay - right.startDay || left.endDay - right.endDay
  );
  const merged: ClippedInterval[] = [];
  for (const interval of clipped) {
    const previous = merged[merged.length - 1];
    if (!previous || interval.startDay > previous.endDay) {
      merged.push(interval);
      continue;
    }
    if (interval.endDay > previous.endDay) {
      previous.endDate = interval.endDate;
      previous.endDay = interval.endDay;
    }
  }

  if (merged.length > BOOKING_PUBLIC_AVAILABILITY_MAX_INTERVALS) {
    throw new TypeError(
      'Booking public availability interval output exceeds its bound.'
    );
  }

  const unavailableIntervals = Object.freeze(
    merged.map((interval) =>
      Object.freeze({
        startDate: interval.startDate,
        endDate: interval.endDate
      })
    )
  );
  return Object.freeze({
    contractVersion: BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION,
    rangeStartDate: snapshot.rangeStartDate,
    rangeEndDate: snapshot.rangeEndDate,
    generatedAt: snapshot.generatedAt,
    unavailableIntervals
  });
}

/**
 * Upgrade a safe date-only projection with accommodation-only nightly rates.
 * The copier accepts a private evaluator result but deliberately copies no
 * plan, rule, resource, or trace identity into the anonymous contract.
 */
export function attachBookingPublicNightlyRates(
  availability: BookingPublicAvailabilityProjectionV1,
  value: BookingPublicNightlyRateSource
): BookingPublicAvailabilityProjectionV2 {
  const rangeStart = parseCivilDate(availability.rangeStartDate);
  const rangeEnd = parseCivilDate(availability.rangeEndDate);
  if (
    !rangeStart ||
    !rangeEnd ||
    value.rangeStartDate !== availability.rangeStartDate ||
    value.rangeEndDate !== availability.rangeEndDate ||
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(value.currency) ||
    !Array.isArray(value.rates) ||
    !exactArrayShape(value.rates)
  ) {
    throw new TypeError('Booking public nightly-rate projection is invalid.');
  }
  const rangeStartDay = daysFromCivil(rangeStart);
  const horizonDays = daysFromCivil(rangeEnd) - rangeStartDay;
  if (value.rates.length !== horizonDays) {
    throw new TypeError(
      'Booking public nightly-rate projection is incomplete.'
    );
  }

  const rates = value.rates.map((candidate, index) => {
    if (
      !isRecord(candidate) ||
      Reflect.ownKeys(candidate).length !== 2 ||
      !Object.hasOwn(candidate, 'date') ||
      !Object.hasOwn(candidate, 'amountMinor') ||
      !Number.isSafeInteger(candidate.amountMinor) ||
      (candidate.amountMinor as number) < 0
    ) {
      throw new TypeError('Booking public nightly-rate projection is invalid.');
    }
    const date = parseCivilDate(candidate.date);
    if (!date || daysFromCivil(date) !== rangeStartDay + index) {
      throw new TypeError('Booking public nightly-rate dates are invalid.');
    }
    return Object.freeze({
      date: candidate.date as string,
      amountMinor: candidate.amountMinor as number
    });
  });

  return Object.freeze({
    contractVersion: BOOKING_PUBLIC_AVAILABILITY_CONTRACT_VERSION_V2,
    rangeStartDate: availability.rangeStartDate,
    rangeEndDate: availability.rangeEndDate,
    generatedAt: availability.generatedAt,
    unavailableIntervals: availability.unavailableIntervals,
    nightlyRates: Object.freeze({
      basis: 'resource-nightly-accommodation' as const,
      currency: value.currency,
      rates: Object.freeze(rates)
    })
  });
}
