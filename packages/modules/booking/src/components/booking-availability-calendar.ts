import type { BookingPublicAvailabilityInterval } from '../public/availability';

export interface BookingCivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface BookingCalendarMonth {
  readonly year: number;
  readonly month: number;
}

const civilDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;

export function parseBookingCivilDate(
  value: string
): BookingCivilDate | undefined {
  const match = civilDatePattern.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9_999 || month < 1 || month > 12 || day < 1)
    return undefined;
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

export function bookingCivilDay(value: string): number | undefined {
  const date = parseBookingCivilDate(value);
  if (!date) return undefined;
  const year = date.year - (date.month <= 2 ? 1 : 0);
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

export function bookingCivilDateFromDay(day: number): string {
  const value = day + 719_468;
  const era = Math.floor(value / 146_097);
  const dayOfEra = value - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1_460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365
  );
  let year = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  const civilDay = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  const month = monthPrime + (monthPrime < 10 ? 3 : -9);
  year += month <= 2 ? 1 : 0;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(civilDay).padStart(2, '0')}`;
}

export function bookingMonthFromDate(
  value: string
): BookingCalendarMonth | undefined {
  const date = parseBookingCivilDate(value);
  return date ? { year: date.year, month: date.month } : undefined;
}

export function offsetBookingMonth(
  month: BookingCalendarMonth,
  offset: number
): BookingCalendarMonth {
  const absolute = month.year * 12 + month.month - 1 + offset;
  return {
    year: Math.floor(absolute / 12),
    month: (((absolute % 12) + 12) % 12) + 1
  };
}

export function bookingMonthDays(
  month: BookingCalendarMonth,
  weekStartsOn: 0 | 1
): readonly (string | undefined)[] {
  const first = bookingCivilDay(
    `${String(month.year).padStart(4, '0')}-${String(month.month).padStart(2, '0')}-01`
  );
  if (first === undefined) return Object.freeze([]);
  // 1970-01-01 was Thursday (4 when Sunday is zero).
  const weekday = (((first + 4) % 7) + 7) % 7;
  const leading = (weekday - weekStartsOn + 7) % 7;
  const cells: (string | undefined)[] = Array.from(
    { length: 42 },
    () => undefined
  );
  for (let index = leading; index < 42; index += 1) {
    const date = bookingCivilDateFromDay(first + index - leading);
    const parsed = parseBookingCivilDate(date);
    if (!parsed || parsed.month !== month.month) break;
    cells[index] = date;
  }
  return Object.freeze(cells);
}

export function bookingDateIsUnavailable(
  value: string,
  intervals: readonly BookingPublicAvailabilityInterval[]
): boolean {
  const day = bookingCivilDay(value);
  if (day === undefined) return true;
  return intervals.some((interval) => {
    const start = bookingCivilDay(interval.startDate);
    const end = bookingCivilDay(interval.endDate);
    return (
      start !== undefined && end !== undefined && day >= start && day < end
    );
  });
}

export function bookingStayIsAvailable(
  arrival: string,
  departure: string,
  intervals: readonly BookingPublicAvailabilityInterval[]
): boolean {
  const arrivalDay = bookingCivilDay(arrival);
  const departureDay = bookingCivilDay(departure);
  if (
    arrivalDay === undefined ||
    departureDay === undefined ||
    arrivalDay >= departureDay
  ) {
    return false;
  }
  return !intervals.some((interval) => {
    const start = bookingCivilDay(interval.startDate);
    const end = bookingCivilDay(interval.endDate);
    return (
      start !== undefined &&
      end !== undefined &&
      arrivalDay < end &&
      departureDay > start
    );
  });
}

export function bookingStayNights(
  arrival: string,
  departure: string
): number | undefined {
  const arrivalDay = bookingCivilDay(arrival);
  const departureDay = bookingCivilDay(departure);
  if (
    arrivalDay === undefined ||
    departureDay === undefined ||
    departureDay <= arrivalDay
  ) {
    return undefined;
  }
  return departureDay - arrivalDay;
}
