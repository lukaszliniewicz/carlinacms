const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const LOCAL_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/u;
const TIMEZONE = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/u;
const SCAN_RADIUS = 48 * 60 * 60 * 1000;
const SCAN_STEP = 30 * 60 * 1000;

export function validBookingCivilDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = CIVIL_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999) return false;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

export function addBookingCivilDays(date: string, days: number): string {
  if (
    !validBookingCivilDate(date) ||
    !Number.isSafeInteger(days) ||
    Math.abs(days) > 366
  ) {
    throw new TypeError('Booking civil date or offset is invalid.');
  }
  const [year, month, day] = date.split('-').map(Number) as [
    number,
    number,
    number
  ];
  const value = new Date(0);
  value.setUTCHours(0, 0, 0, 0);
  value.setUTCFullYear(year, month - 1, day + days);
  const result = value.toISOString().slice(0, 10);
  if (!validBookingCivilDate(result))
    throw new TypeError('Booking civil date is out of bounds.');
  return result;
}

export function validBookingLocalTime(value: unknown): value is string {
  return typeof value === 'string' && LOCAL_TIME.test(value);
}

export function resolveBookingCivilInstant(
  date: string,
  localTime: string,
  timezone: string
): Date {
  if (
    !validBookingCivilDate(date) ||
    !validBookingLocalTime(localTime) ||
    typeof timezone !== 'string' ||
    timezone.length > 64 ||
    !TIMEZONE.test(timezone)
  ) {
    throw new TypeError('Booking civil time input is invalid.');
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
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
    if (formatter.resolvedOptions().timeZone !== timezone) throw new Error();
  } catch {
    throw new TypeError('Booking IANA timezone is invalid.');
  }
  const [year, month, day] = date.split('-').map(Number) as [
    number,
    number,
    number
  ];
  const [hour, minute] = localTime.split(':').map(Number) as [number, number];
  const wall = new Date(0);
  wall.setUTCHours(0, 0, 0, 0);
  wall.setUTCFullYear(year, month - 1, day);
  wall.setUTCHours(hour, minute, 0, 0);
  const target = wall.getTime();
  const partsAt = (millis: number): number[] => {
    const parts = new Map(
      formatter
        .formatToParts(new Date(millis))
        .map((part) => [part.type, part.value])
    );
    return (['year', 'month', 'day', 'hour', 'minute', 'second'] as const).map(
      (part) => Number(parts.get(part))
    );
  };
  const offsets = new Set<number>();
  for (
    let millis = target - SCAN_RADIUS;
    millis <= target + SCAN_RADIUS;
    millis += SCAN_STEP
  ) {
    const [y, m, d, h, min, s] = partsAt(millis) as [
      number,
      number,
      number,
      number,
      number,
      number
    ];
    const represented = new Date(0);
    represented.setUTCHours(0, 0, 0, 0);
    represented.setUTCFullYear(y, m - 1, d);
    represented.setUTCHours(h, min, s, 0);
    offsets.add(represented.getTime() - millis);
  }
  const matches = [...offsets]
    .map((offset) => target - offset)
    .filter((millis) => {
      const [y, m, d, h, min, s] = partsAt(millis);
      return (
        y === year &&
        m === month &&
        d === day &&
        h === hour &&
        min === minute &&
        s === 0
      );
    });
  if (matches.length !== 1 || !Number.isFinite(matches[0])) {
    throw new TypeError('Booking local instant is nonexistent or ambiguous.');
  }
  return new Date(matches[0]);
}
