import { describe, expect, it } from 'vitest';
import { selectBookingLifecycleTimezones } from '../../scripts/verification/booking-lifecycle-timezones';

const civilDateAt = (instant: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    calendar: 'iso8601',
    numberingSystem: 'latn',
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(instant);
  const dateParts = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );
  const year = dateParts.year;
  const month = dateParts.month;
  const day = dateParts.day;
  if (!year || !month || !day)
    throw new Error('Test could not calculate a civil date.');
  return `${year.padStart(4, '0')}-${month}-${day}`;
};

const assertSelection = (instant: Date) => {
  const selection = selectBookingLifecycleTimezones(instant, civilDateAt);
  const lookahead = new Date(instant.getTime() + 15 * 60_000);
  const midpoint = new Date(instant.getTime() + 7.5 * 60_000);
  const bookedNow = civilDateAt(instant, selection.bookedTimezone);
  const bookedMidpoint = civilDateAt(midpoint, selection.bookedTimezone);
  const bookedLookahead = civilDateAt(lookahead, selection.bookedTimezone);

  expect(selection.bookedTimezone).not.toBe(selection.alternateTimezone);
  expect(bookedMidpoint).toBe(bookedNow);
  expect(bookedLookahead).toBe(bookedNow);
  for (const point of [instant, midpoint, lookahead]) {
    expect(civilDateAt(point, selection.alternateTimezone)).not.toBe(
      civilDateAt(point, selection.bookedTimezone)
    );
  }

  return selection;
};

describe('Booking lifecycle timezone fixture', () => {
  it('selects stable, distinct dates at the previously failing instant', () => {
    const selection = assertSelection(new Date('2026-10-12T21:59:25.165Z'));

    expect(selection).toEqual({
      bookedTimezone: 'Pacific/Kiritimati',
      alternateTimezone: 'Pacific/Pago_Pago'
    });
  });

  it('keeps the selected civil dates valid across leap, month, year, and DST boundaries', () => {
    const boundaryDates = [
      '2024-02-29',
      '2026-03-29',
      '2026-10-25',
      '2026-12-31',
      '2026-10-12'
    ];

    for (const date of boundaryDates) {
      const dayStart = new Date(`${date}T00:00:00.000Z`);
      for (let quarterHour = 0; quarterHour < 24 * 4; quarterHour += 1) {
        assertSelection(
          new Date(dayStart.getTime() + quarterHour * 15 * 60_000)
        );
      }
    }
  });

  it('chooses each booked candidate when the other timezone crosses midnight', () => {
    const cases = [
      {
        instant: '2026-10-12T09:45:00.000Z',
        bookedTimezone: 'Pacific/Pago_Pago',
        alternateTimezone: 'Pacific/Kiritimati'
      },
      {
        instant: '2026-10-12T09:59:00.000Z',
        bookedTimezone: 'Pacific/Pago_Pago',
        alternateTimezone: 'Pacific/Kiritimati'
      },
      {
        instant: '2026-10-12T10:45:00.000Z',
        bookedTimezone: 'Pacific/Kiritimati',
        alternateTimezone: 'Pacific/Pago_Pago'
      },
      {
        instant: '2026-10-12T10:59:00.000Z',
        bookedTimezone: 'Pacific/Kiritimati',
        alternateTimezone: 'Pacific/Pago_Pago'
      }
    ];

    for (const testCase of cases) {
      expect(assertSelection(new Date(testCase.instant))).toEqual({
        bookedTimezone: testCase.bookedTimezone,
        alternateTimezone: testCase.alternateTimezone
      });
    }
  });

  it('throws a bounded error when neither candidate yields distinct stable dates', () => {
    expect(() =>
      selectBookingLifecycleTimezones(
        new Date('2026-10-12T00:00:00.000Z'),
        () => '2026-10-12'
      )
    ).toThrow(
      'Booking lifecycle fixture could not select distinct stable timezones.'
    );
  });
});
