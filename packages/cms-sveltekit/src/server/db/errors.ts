/**
 * Database error classification shared by the engine and by modules.
 *
 * Drizzle 0.45 wraps every driver failure in a `DrizzleQueryError` and keeps
 * the mysql2 error on `.cause`, so the MySQL `code` and `errno` are never on
 * the error a service catches. Classify through this module instead of reading
 * `code` or `errno` from the caught value.
 */

/** Deepest `.cause` chain examined; real chains are one or two layers long. */
const MAX_CAUSE_DEPTH = 8;

const MYSQL_DUPLICATE_ENTRY_CODE = 'ER_DUP_ENTRY';
const MYSQL_DUPLICATE_ENTRY_ERRNO = 1062;

interface DatabaseErrorLayer {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly cause?: unknown;
}

/**
 * Whether a caught error is, or wraps within a bounded `.cause` chain, a
 * MySQL/MariaDB duplicate-key failure (`ER_DUP_ENTRY`, errno 1062).
 *
 * This identifies the failure class only. It does not say which unique key
 * was violated; a caller that must tell keys apart reads the driver message
 * itself, as the Booking, Calendar and Payments repositories do.
 */
export function isDuplicateKeyError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && current && typeof current === 'object';
    depth += 1
  ) {
    const layer = current as DatabaseErrorLayer;
    if (
      layer.code === MYSQL_DUPLICATE_ENTRY_CODE ||
      layer.errno === MYSQL_DUPLICATE_ENTRY_ERRNO
    )
      return true;
    if (layer.cause === current) return false;
    current = layer.cause;
  }
  return false;
}
