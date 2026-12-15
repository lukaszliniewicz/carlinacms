import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';

import BookingAvailabilityPicker from '@carlinacms/module-booking/components/BookingAvailabilityPicker.svelte';
import BookingQuantityControl from '@carlinacms/module-booking/components/BookingQuantityControl.svelte';
import {
  bookingCivilDateFromDay,
  bookingCivilDay,
  bookingDateIsUnavailable,
  bookingMonthDays,
  bookingStayIsAvailable,
  bookingStayNights
} from '@carlinacms/module-booking/components/booking-availability-calendar.ts';
import type { BookingPublicAvailabilityProjection } from '@carlinacms/module-booking/public';

const availability: BookingPublicAvailabilityProjection = {
  contractVersion: 'booking-public-availability-v1',
  rangeStartDate: '2026-09-01',
  rangeEndDate: '2027-03-01',
  generatedAt: '2026-08-30T17:00:00.000Z',
  unavailableIntervals: [
    { startDate: '2026-09-10', endDate: '2026-09-13' },
    { startDate: '2026-10-01', endDate: '2026-10-05' }
  ]
};

const messages = {
  calendarMode: 'Calendar',
  compactMode: 'Enter dates',
  arrival: 'Arrival',
  departure: 'Departure',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  chooseArrival: 'Choose arrival',
  chooseDeparture: 'Choose departure',
  clearDates: 'Clear dates',
  available: 'Available',
  unavailable: 'Unavailable',
  past: 'Date is in the past',
  selectedArrival: 'Selected arrival',
  selectedDeparture: 'Selected departure',
  availabilityUpdated: 'Availability updated',
  manualHint: 'Enter both dates.'
} as const;

function pickerProps() {
  return {
    availability,
    locale: 'en-GB',
    today: '2026-09-01',
    arrivalName: 'arrival',
    departureName: 'departure',
    minimumStayNights: 2,
    messages,
    formatNights: (count: number) => `${count} nights`
  };
}

describe('Booking availability picker date model', () => {
  it('round-trips Gregorian civil dates without local-time conversion', () => {
    for (const value of [
      '1970-01-01',
      '2024-02-29',
      '2026-10-25',
      '9999-12-31'
    ]) {
      const day = bookingCivilDay(value);
      expect(day).toBeTypeOf('number');
      expect(bookingCivilDateFromDay(day!)).toBe(value);
    }
    expect(bookingCivilDay('2026-02-29')).toBeUndefined();
  });

  it('builds a Monday-first month grid with exact civil cells', () => {
    const september = bookingMonthDays({ year: 2026, month: 9 }, 1);
    expect(september).toHaveLength(42);
    expect(september.slice(0, 3)).toEqual([
      undefined,
      '2026-09-01',
      '2026-09-02'
    ]);
    expect(september.filter(Boolean)).toHaveLength(30);
  });

  it('keeps unavailable intervals half-open for valid departure boundaries', () => {
    expect(
      bookingDateIsUnavailable('2026-09-10', availability.unavailableIntervals)
    ).toBe(true);
    expect(
      bookingDateIsUnavailable('2026-09-13', availability.unavailableIntervals)
    ).toBe(false);
    expect(
      bookingStayIsAvailable(
        '2026-09-07',
        '2026-09-10',
        availability.unavailableIntervals
      )
    ).toBe(true);
    expect(
      bookingStayIsAvailable(
        '2026-09-07',
        '2026-09-11',
        availability.unavailableIntervals
      )
    ).toBe(false);
    expect(
      bookingStayIsAvailable(
        '2026-09-13',
        '2026-09-15',
        availability.unavailableIntervals
      )
    ).toBe(true);
    expect(bookingStayNights('2026-09-07', '2026-09-10')).toBe(3);
  });
});

describe('Booking availability picker SSR', () => {
  it.each([
    ['not-a-date', '2026-09-10'],
    ['2026-09-07', 'not-a-date'],
    ['2026-02-30', '2026-09-10'],
    ['2026-09-07', '2026-09-31']
  ])(
    'preserves rejected dates %s / %s without formatting them as a range',
    (arrivalValue, departureValue) => {
      const { body } = render(BookingAvailabilityPicker, {
        props: { ...pickerProps(), arrivalValue, departureValue }
      });
      expect(body).toContain(`name="arrival" value="${arrivalValue}"`);
      expect(body).toContain(`name="departure" value="${departureValue}"`);
      expect(body).toContain('September 2026');
      expect(body).toMatch(
        /<p\b[^>]*aria-live="polite"[^>]*>Choose arrival<\/p>/u
      );
      expect(body).not.toContain('Invalid Date');
    }
  );

  it('renders canonical hidden fields plus the public-safe calendar projection', () => {
    const { body } = render(BookingAvailabilityPicker, {
      props: {
        ...pickerProps(),
        arrivalValue: '2026-09-07',
        departureValue: '2026-09-10'
      }
    });

    expect(body).toContain('name="arrival"');
    expect(body).toContain('name="departure"');
    expect(body).toContain('type="hidden"');
    expect(body).not.toContain('type="date"');
    expect(body).toContain('3 nights');
    expect(body).toContain('September 2026');
    expect(body).toContain('October 2026');
    expect(body).toContain('aria-disabled="true"');
    expect(body).toContain('data-booking-date="2026-09-10"');
    expect(body).not.toMatch(
      /publicationKey|resourceReference|snapshotHash|correlationId/iu
    );
  });

  it('renders native bounded date controls only in manual mode', () => {
    const { body } = render(BookingAvailabilityPicker, {
      props: { ...pickerProps(), initialMode: 'compact' }
    });
    expect(body).toContain('type="date"');
    expect(body).toContain('min="2026-09-01"');
    expect(body).not.toContain('data-booking-date=');
    expect(body).toContain(messages.manualHint);
  });

  it('marks elapsed dates as faint, inactive calendar context', () => {
    const { body } = render(BookingAvailabilityPicker, {
      props: { ...pickerProps(), today: '2026-09-03' }
    });
    expect(body).toMatch(
      /data-booking-date="2026-09-02"[^>]*class="[^"]*past/u
    );
    expect(body).toContain('Date is in the past');
    expect(body).toMatch(
      /data-booking-date="2026-09-03"[^>]*class="(?![^"]*past)/u
    );
  });

  it('renders optional v2 nightly accommodation rates without changing form fields', () => {
    const { body } = render(BookingAvailabilityPicker, {
      props: {
        ...pickerProps(),
        availability: {
          ...availability,
          contractVersion: 'booking-public-availability-v2' as const,
          nightlyRates: {
            basis: 'resource-nightly-accommodation' as const,
            currency: 'PLN',
            rates: Array.from({ length: 181 }, (_, index) => ({
              date: bookingCivilDateFromDay(
                bookingCivilDay('2026-09-01')! + index
              ),
              amountMinor: index === 0 ? 40_000 : 45_000
            }))
          }
        },
        messages: { ...messages, nightlyRate: 'Nightly accommodation price' },
        formatNightlyRate: (minor: number) => `${minor / 100} zł`
      }
    });
    expect(body).toContain('400 zł');
    expect(body).toContain('Nightly accommodation price');
    expect(body).toContain('name="arrival"');
    expect(body).not.toMatch(/planId|ruleId/iu);
  });

  it('renders a progressively enhanced bounded quantity field', () => {
    const { body } = render(BookingQuantityControl, {
      props: {
        name: 'adults',
        label: 'Adults',
        value: 2,
        minimum: 1,
        maximum: 12,
        decrementLabel: 'Remove one adult',
        incrementLabel: 'Add one adult'
      }
    });
    expect(body).toContain('name="adults"');
    expect(body).toContain('type="number"');
    expect(body).toContain('min="1"');
    expect(body).toContain('max="12"');
    expect(body).toContain('Remove one adult');
    expect(body).toContain('Add one adult');
  });
});
