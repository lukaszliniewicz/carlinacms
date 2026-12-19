/**
 * Database error classification shared by the engine and by modules.
 *
 * Drizzle 0.45 wraps every driver failure in a `DrizzleQueryError` and keeps
 * the mysql2 error on `.cause`, so the MySQL `code` and `errno` are never on
 * the error a service catches. Classify through this module instead of reading
 * `code` or `errno` from the caught value.
 */

/** Deepest `.cause` chain examined by default; real chains are one or two layers long. */
const MAX_CAUSE_DEPTH = 8;

const MYSQL_DUPLICATE_ENTRY_CODE = 'ER_DUP_ENTRY';
const MYSQL_DUPLICATE_ENTRY_ERRNO = 1062;

/** The fields a predicate may read from one layer of a caught error chain. */
export interface DatabaseErrorLayer {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly sqlState?: unknown;
  readonly sqlstate?: unknown;
  readonly message?: unknown;
  readonly sqlMessage?: unknown;
  readonly cause?: unknown;
}

/**
 * Whether one layer of a caught error's bounded `.cause` chain matches.
 *
 * Callers describe the driver failure they mean on one layer; this walks the
 * chain Drizzle builds and stops at `maxDepth` layers or at a repeated cause.
 * A caller whose retry policy differs from the engine's passes its own bound
 * and predicate rather than reading the caught value directly.
 */
export function someDatabaseErrorLayer(
  error: unknown,
  predicate: (candidate: DatabaseErrorLayer) => boolean,
  maxDepth = MAX_CAUSE_DEPTH
): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < maxDepth && current && typeof current === 'object';
    depth += 1
  ) {
    const layer = current as DatabaseErrorLayer;
    if (predicate(layer)) return true;
    if (layer.cause === current) return false;
    current = layer.cause;
  }
  return false;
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
  return someDatabaseErrorLayer(
    error,
    (candidate) =>
      candidate.code === MYSQL_DUPLICATE_ENTRY_CODE ||
      candidate.errno === MYSQL_DUPLICATE_ENTRY_ERRNO
  );
}
