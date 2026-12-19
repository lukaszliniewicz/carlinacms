import {
  parseDatabaseUtcTimestamp,
  selectDatabaseUtcNow
} from '@carlinacms/sveltekit/server/db/database-time';
import type { BookingDatabase } from '../database';

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

export async function bookingDatabaseNow(
  tx: BookingTransaction
): Promise<Date> {
  // UTC_TIMESTAMP is independent of the connection's session time_zone. The
  // mysql2 installation contract parses DATETIME values using UTC; the string
  // branch of the parser preserves the same meaning for compatible adapters.
  const value = parseDatabaseUtcTimestamp(await selectDatabaseUtcNow(tx));
  if (!value)
    throw new Error('Booking database returned an invalid UTC timestamp.');
  return value;
}
