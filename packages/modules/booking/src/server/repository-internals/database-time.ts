import { sql } from 'drizzle-orm';
import type { BookingDatabase } from '../database';

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

function utcDatabaseTimestamp(value: unknown): Date {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return new Date(value.getTime());
  }
  if (typeof value === 'string') {
    const match =
      /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/u.exec(
        value
      );
    if (match) {
      const milliseconds = (match[3] ?? '').padEnd(3, '0').slice(0, 3);
      const parsed = new Date(`${match[1]}T${match[2]}.${milliseconds}Z`);
      if (Number.isFinite(parsed.getTime())) return parsed;
    }
  }
  throw new Error('Booking database returned an invalid UTC timestamp.');
}

export async function bookingDatabaseNow(
  tx: BookingTransaction
): Promise<Date> {
  // UTC_TIMESTAMP is independent of the connection's session time_zone. The
  // mysql2 installation contract parses DATETIME values using UTC; the string
  // branch above preserves the same meaning for compatible test adapters.
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  const rows = (result as unknown as [Array<{ now: unknown }>, unknown])[0];
  return utcDatabaseTimestamp(rows?.[0]?.now);
}
