import { describe, expect, it } from 'vitest';
import {
  addBookingCivilDays,
  resolveBookingCivilInstant,
  validBookingCivilDate,
  validBookingLocalTime
} from '../../packages/modules/booking/src/server/booking-civil-time';

describe('Booking civil time', () => {
  it('uses calendar days across month and leap-year boundaries', () => {
    expect(addBookingCivilDays('2026-03-01', -2)).toBe('2026-02-27');
    expect(addBookingCivilDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(validBookingCivilDate('2026-02-29')).toBe(false);
    expect(validBookingLocalTime('09:30')).toBe(true);
    expect(validBookingLocalTime('9:30')).toBe(false);
  });

  it('resolves a unique Warsaw local time using the actual IANA offset', () => {
    expect(
      resolveBookingCivilInstant(
        '2026-10-25',
        '03:30',
        'Europe/Warsaw'
      ).toISOString()
    ).toBe('2026-10-25T02:30:00.000Z');
    expect(
      resolveBookingCivilInstant(
        '2026-04-01',
        '10:00',
        'Europe/Warsaw'
      ).toISOString()
    ).toBe('2026-04-01T08:00:00.000Z');
    expect(
      resolveBookingCivilInstant('2026-04-01', '10:00', 'UTC').toISOString()
    ).toBe('2026-04-01T10:00:00.000Z');
  });

  it('fails closed for both Warsaw DST gaps and overlaps', () => {
    expect(() =>
      resolveBookingCivilInstant('2026-03-29', '02:30', 'Europe/Warsaw')
    ).toThrow();
    expect(() =>
      resolveBookingCivilInstant('2026-10-25', '02:30', 'Europe/Warsaw')
    ).toThrow();
    expect(() =>
      resolveBookingCivilInstant('2026-04-01', '10:00', 'Not/AZone')
    ).toThrow();
  });
});
