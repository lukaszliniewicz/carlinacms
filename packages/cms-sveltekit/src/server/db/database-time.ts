import { sql, type SQL } from 'drizzle-orm';

/** A transaction or database handle that runs one statement. */
export interface UtcTimestampQuery {
  readonly execute: (query: SQL) => Promise<unknown>;
}

const DATETIME =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/u;

/**
 * Read the database's UTC clock cell from `SELECT UTC_TIMESTAMP(6)`.
 *
 * `UTC_TIMESTAMP` is independent of the connection's session `time_zone`, so
 * writers in one transaction share the instant the schema defaults and the
 * other writers use. The value is returned unparsed: a caller chooses between
 * {@link parseDatabaseUtcTimestamp} and a parser of its own, and decides
 * whether an unparseable value throws or becomes a fallback.
 */
export async function selectDatabaseUtcNow(
  tx: UtcTimestampQuery
): Promise<unknown> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  return (result as unknown as [Array<{ now: unknown }>, unknown])[0]?.[0]?.now;
}

/**
 * Parse a `DATETIME(6)`/`TIMESTAMP` value from the database clock as UTC.
 *
 * mysql2 parses those columns into `Date` values under the installation
 * contract; the string branch preserves the same meaning for compatible test
 * adapters. A `Date` result is a copy, so a caller may store or adjust it
 * without touching the value it was given. Anything else returns `null`.
 */
export function parseDatabaseUtcTimestamp(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
  }
  if (typeof value !== 'string') return null;
  const match = DATETIME.exec(value);
  if (!match) return null;
  const milliseconds = (match[3] ?? '').padEnd(3, '0').slice(0, 3);
  const parsed = new Date(`${match[1]}T${match[2]}.${milliseconds}Z`);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}
