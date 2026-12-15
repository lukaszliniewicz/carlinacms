// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';

import BookingAvailabilityPicker from '@carlinacms/module-booking/components/BookingAvailabilityPicker.svelte';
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
  selectedArrival: 'Selected arrival',
  selectedDeparture: 'Selected departure',
  availabilityUpdated: 'Availability updated',
  manualHint: 'Enter both dates.'
} as const;

let component: ReturnType<typeof mount> | undefined;

afterEach(async () => {
  if (component) await unmount(component);
  component = undefined;
  document.body.replaceChildren();
});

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

function pointerEvent(type: string, target: Element, pointerId = 1): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    pointerType: { value: 'mouse' },
    button: { value: 0 },
    isPrimary: { value: true },
    clientX: { value: 20 },
    clientY: { value: 20 }
  });
  target.dispatchEvent(event);
}

describe('Booking availability picker interaction', () => {
  it('allows a rejected range to be corrected without losing keyboard entry to the calendar', async () => {
    component = mount(BookingAvailabilityPicker, {
      target: document.body,
      props: {
        ...pickerProps(),
        arrivalValue: 'not-a-date',
        departureValue: '2026-09-10'
      }
    });
    await tick();
    expect(
      document
        .querySelector('[data-booking-date="2026-09-01"]')
        ?.getAttribute('tabindex')
    ).toBe('0');

    for (const date of ['2026-09-07', '2026-09-10']) {
      document
        .querySelector<HTMLButtonElement>(`[data-booking-date="${date}"]`)!
        .click();
      await tick();
    }
    expect(
      document.querySelector<HTMLInputElement>('input[name="arrival"]')?.value
    ).toBe('2026-09-07');
    expect(
      document.querySelector<HTMLInputElement>('input[name="departure"]')?.value
    ).toBe('2026-09-10');
    expect(document.body.textContent).toContain('3 nights');
  });

  it('supports two-click restart, mode switching, and pointer-drag ranges', async () => {
    component = mount(BookingAvailabilityPicker, {
      target: document.body,
      props: pickerProps()
    });
    await tick();

    const hiddenValue = (name: string) =>
      document.querySelector<HTMLInputElement>(
        `input[type="hidden"][name="${name}"]`
      )?.value;
    const date = (value: string) =>
      document.querySelector<HTMLButtonElement>(
        `[data-booking-date="${value}"]`
      )!;

    date('2026-09-07').click();
    await tick();
    expect(hiddenValue('arrival')).toBe('2026-09-07');
    expect(hiddenValue('departure')).toBe('');

    date('2026-09-10').click();
    await tick();
    expect(hiddenValue('arrival')).toBe('2026-09-07');
    expect(hiddenValue('departure')).toBe('2026-09-10');
    expect(document.body.textContent).toContain('3 nights');

    date('2026-09-14').click();
    await tick();
    expect(hiddenValue('arrival')).toBe('2026-09-14');
    expect(hiddenValue('departure')).toBe('');

    const manualMode = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '.booking-date-mode button'
      )
    ].find((button) => button.textContent?.includes(messages.compactMode));
    manualMode?.click();
    await tick();
    expect(
      document.querySelector('input[type="hidden"][name="arrival"]')
    ).toBeNull();
    expect(
      document.querySelector<HTMLInputElement>(
        'input[type="date"][name="arrival"]'
      )?.value
    ).toBe('2026-09-14');

    const calendarMode = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '.booking-date-mode button'
      )
    ].find((button) => button.textContent?.includes(messages.calendarMode));
    calendarMode?.click();
    await tick();

    const start = date('2026-09-14');
    const end = date('2026-09-18');
    const originalElementFromPoint = document.elementFromPoint;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => end
    });
    pointerEvent('pointerdown', start);
    pointerEvent('pointermove', start);
    pointerEvent('pointerup', start);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: originalElementFromPoint
    });
    await tick();

    expect(hiddenValue('arrival')).toBe('2026-09-14');
    expect(hiddenValue('departure')).toBe('2026-09-18');
    expect(document.body.textContent).toContain('4 nights');
  });
});
