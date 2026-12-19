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

interface DriverFailure {
  readonly code: string;
  readonly errno: number;
}

const DUPLICATE_ENTRY: readonly DriverFailure[] = [
  { code: 'ER_DUP_ENTRY', errno: 1062 }
];

/**
 * Failures the server raises when another transaction got in the way: the
 * record changed since this transaction read it (1020), the transaction chose
 * it as a deadlock victim (1213), or it waited too long for a lock (1205).
 * The first two roll the whole transaction back; the third, by default, only
 * the statement that waited.
 */
const CONCURRENT_CHANGE: readonly DriverFailure[] = [
  { code: 'ER_CHECKREAD', errno: 1020 },
  { code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205 },
  { code: 'ER_LOCK_DEADLOCK', errno: 1213 }
];

const LOST_SAVEPOINT: readonly DriverFailure[] = [
  { code: 'ER_SP_DOES_NOT_EXIST', errno: 1305 }
];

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

function containsDriverFailure(
  error: unknown,
  failures: readonly DriverFailure[]
): boolean {
  return someDatabaseErrorLayer(error, (layer) =>
    failures.some(
      (failure) => layer.code === failure.code || layer.errno === failure.errno
    )
  );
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
  return containsDriverFailure(error, DUPLICATE_ENTRY);
}

/**
 * Whether a caught error is, or wraps within a bounded `.cause` chain, a
 * concurrent-change failure: `ER_CHECKREAD` (1020), a deadlock (1213) or a
 * lock-wait timeout (1205). This classifies contention only. After a 1205
 * the transaction's earlier writes are still pending, so a caller rolls the
 * whole transaction back before it runs the operation again; the API
 * envelope does, by letting the error leave its transaction.
 */
export function isConcurrentChangeError(error: unknown): boolean {
  return containsDriverFailure(error, CONCURRENT_CHANGE);
}

/**
 * Whether a caught error is, or wraps, `ER_SP_DOES_NOT_EXIST` (1305): a
 * savepoint is gone. Drizzle names its savepoints and rolls back only to one
 * it has not released, so inside its transactions this means the server
 * rolled the whole transaction back (after a deadlock or a changed-record
 * error), and the `ROLLBACK TO SAVEPOINT` failed in place of the error that
 * caused it.
 */
export function isLostSavepointError(error: unknown): boolean {
  return containsDriverFailure(error, LOST_SAVEPOINT);
}
