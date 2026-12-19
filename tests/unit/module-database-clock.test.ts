import { describe, expect, it } from 'vitest';

import { bookingDatabaseNow } from '../../packages/modules/booking/src/server/repository-internals/database-time';
import { databaseNow as scheduledDatabaseNow } from '@carlinacms/module-booking/server/scheduled-communication-source';
import { timestamp as paymentsTimestamp } from '@carlinacms/module-payments/server/collection-resolution-evidence';

/**
 * Pins each module's database-clock parser over the same fixed inputs: the
 * strict DATETIME(6) grammar, the two lenient string forms, and what an
 * unparseable value becomes (an exception with the caller's message, or null).
 */

type Executor = Parameters<typeof bookingDatabaseNow>[0];

function txReturning(value: unknown) {
  return {
    execute: async () => [[{ now: value }], []]
  } as unknown as Executor;
}

function txWithoutRow() {
  return {
    execute: async () => [[], []]
  } as unknown as Executor;
}

describe('Booking database clock', () => {
  it('keeps the strict UTC DATETIME(6) grammar', async () => {
    await expect(
      bookingDatabaseNow(txReturning('2026-08-28 12:00:00.123456'))
    ).resolves.toEqual(new Date('2026-08-28T12:00:00.123Z'));
    await expect(
      bookingDatabaseNow(txReturning('2026-08-28T12:00:00.1'))
    ).resolves.toEqual(new Date('2026-08-28T12:00:00.1Z'));
    await expect(
      bookingDatabaseNow(txReturning('2026-08-28 12:00:00'))
    ).resolves.toEqual(new Date('2026-08-28T12:00:00.000Z'));
    const date = new Date('2026-08-28T12:00:00.123Z');
    const parsed = await bookingDatabaseNow(txReturning(date));
    expect(parsed).toEqual(date);
    expect(parsed).not.toBe(date);
  });

  it('rejects other string forms and a missing value with its own message', async () => {
    for (const value of [
      '2026-08-28T12:00:00.123Z',
      '2026-08-28',
      '2026-08-28 12:00:00.1234567',
      'not a timestamp',
      null,
      undefined,
      1_787_000_000_000,
      new Date('invalid')
    ]) {
      await expect(bookingDatabaseNow(txReturning(value))).rejects.toThrow(
        'Booking database returned an invalid UTC timestamp.'
      );
    }
    await expect(bookingDatabaseNow(txWithoutRow())).rejects.toThrow(
      'Booking database returned an invalid UTC timestamp.'
    );
  });

  it('keeps the scheduled source clock lenient about an ISO suffix and its own message', async () => {
    await expect(
      scheduledDatabaseNow(txReturning('2026-08-28 12:00:00.123456'))
    ).resolves.toEqual(new Date('2026-08-28T12:00:00.123Z'));
    const date = new Date('2026-08-28T12:00:00.123Z');
    await expect(scheduledDatabaseNow(txReturning(date))).resolves.toBe(date);
    await expect(
      scheduledDatabaseNow(txReturning('2026-08-28'))
    ).resolves.toEqual(new Date('2026-08-28T00:00:00.000Z'));
    for (const value of [
      '2026-08-28T12:00:00.123Z',
      null,
      undefined,
      1_787_000_000_000
    ]) {
      await expect(scheduledDatabaseNow(txReturning(value))).rejects.toThrow(
        'Booking scheduled database time is invalid.'
      );
    }
    await expect(scheduledDatabaseNow(txWithoutRow())).rejects.toThrow(
      'Booking scheduled database time is invalid.'
    );
  });
});

describe('Payments database clock', () => {
  it('parses UTC DATETIME(6) and returns null for anything else', () => {
    expect(paymentsTimestamp('2026-08-28 12:00:00.123456')).toEqual(
      new Date('2026-08-28T12:00:00.123Z')
    );
    expect(paymentsTimestamp('2026-08-28T12:00:00.1')).toEqual(
      new Date('2026-08-28T12:00:00.1Z')
    );
    expect(paymentsTimestamp('2026-08-28 12:00:00')).toEqual(
      new Date('2026-08-28T12:00:00.000Z')
    );
    const date = new Date('2026-08-28T12:00:00.123Z');
    expect(paymentsTimestamp(date)).toBe(date);
    for (const value of [
      '2026-08-28T12:00:00.123Z',
      '2026-08-28',
      'not a timestamp',
      null,
      undefined,
      1_787_000_000_000,
      new Date('invalid')
    ]) {
      expect(paymentsTimestamp(value)).toBeNull();
    }
  });
});
