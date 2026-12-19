import { AsyncLocalStorage } from 'node:async_hooks';
import type { PoolConnection } from 'mysql2/promise';
import { pool, databaseOn } from './index';
import type { db } from './index';
import {
  claimNestedLockCheckout,
  insideAdmittedWrite
} from './write-admission';

type Database = NonNullable<typeof db>;
type TransactionWork<T> = Parameters<Database['transaction']>[0] extends (
  transaction: infer Handle
) => unknown
  ? (transaction: Handle) => Promise<T>
  : never;
type TransactionConfig = Parameters<Database['transaction']>[1];

/** Another process held the lock for the whole of its timeout. */
export class NamedLockTimeoutError extends Error {
  constructor(readonly lockName: string) {
    super(`The lock "${lockName}" was not free in time.`);
    this.name = 'NamedLockTimeoutError';
  }
}

/**
 * The same async call chain asked for a lock it already holds. Waiting for it
 * would wait on itself forever, so the call is refused at once: the work
 * belongs inside the lock that is already taken.
 */
export class NamedLockReentryError extends Error {
  constructor(readonly lockName: string) {
    super(
      `The lock "${lockName}" is already held by this operation. A named lock cannot be taken again on the same call chain; run the work inside the lock that is held.`
    );
    this.name = 'NamedLockReentryError';
  }
}

/**
 * A second connection would be needed for a different lock while this call
 * chain holds one: either outside an admitted API envelope, or as a second
 * concurrent (or deeper) checkout inside one. Each lock holds a pooled
 * connection, so enough callers doing this would each hold one while waiting
 * for another, and the pool would hang for good. Only the envelope, whose
 * admission limit keeps one connection free and whose slot allows one nested
 * checkout at a time, may nest a guarded service.
 */
export class NamedLockNestingError extends Error {
  constructor(
    readonly lockName: string,
    readonly heldLockNames: readonly string[],
    readonly nestedCheckoutOutstanding = false
  ) {
    super(
      nestedCheckoutOutstanding
        ? `The lock "${lockName}" was asked for while "${heldLockNames.join('", "')}" is held and another nested lock checkout is still outstanding. Inside an admitted API write only one further connection may be taken at a time; let the lock you hold return before taking another.`
        : `The lock "${lockName}" was asked for while "${heldLockNames.join('", "')}" is held outside an admitted API write. Take one lock at a time, or run the work through the API's idempotency envelope.`
    );
    this.name = 'NamedLockNestingError';
  }
}

/** The named locks the current async call chain holds. */
const heldLocks = new AsyncLocalStorage<ReadonlySet<string>>();

/**
 * The database name and the lock name, encoded so the pair is unambiguous:
 * a separator neither may contain keeps `('site', 'ab')` from hashing like
 * `('sitea', 'b')`. Named locks are server-wide, so the two would otherwise
 * wait on each other.
 */
const lockKey = 'SHA2(CONCAT(DATABASE(), CHAR(0), ?), 256)';

/**
 * Runs `work` in a transaction while holding a MariaDB/MySQL named lock.
 *
 * `GET_LOCK` belongs to a connection, not to a transaction: it survives
 * commit and rollback, and only the connection that took it can release it.
 * So the lock is taken on the connection the transaction then runs on, before
 * the transaction begins, and released on that same connection after it has
 * committed or rolled back. Released earlier, inside the transaction, a
 * waiting writer would be let in before this one's rows are visible; kept
 * beyond it, a pooled connection would carry the lock to its next user.
 *
 * Each call has its own connection and its own transaction: a guarded service
 * called inside another one (the idempotency envelope, say) reads with a
 * snapshot taken after it holds its guard, and its writes commit on their own.
 * That keeps a decision about rows that may not exist yet honest, at the cost
 * of a second connection. The API's idempotency envelope is admitted against
 * a limit smaller than the pool for exactly this reason (see
 * `write-admission`).
 *
 * A lock this call chain already holds is a programming error, not a wait:
 * taking it again throws `NamedLockReentryError` before a connection is asked
 * for. A different lock inside one is allowed only inside an admitted API
 * envelope, and then only one at a time (`NamedLockNestingError` otherwise),
 * for the reason above. Locks held elsewhere are waited for, up to the
 * timeout.
 *
 * A transaction that failed for any reason (its work, COMMIT or ROLLBACK), and
 * an error from `GET_LOCK` itself, destroy the connection rather than return
 * it: that drops the lock and any half-ended transaction, so no pooled
 * connection can carry either to its next user.
 *
 * Use it where a decision rests on rows that may not exist yet, so there is
 * no row to lock (a redirect that does not exist, a first record). Keep the
 * work short: every other holder waits.
 */
export async function withNamedLockTransaction<T>(
  name: string,
  work: TransactionWork<T>,
  options: { timeoutSeconds?: number; config?: TransactionConfig } = {}
): Promise<T> {
  const outer = heldLocks.getStore();
  if (outer?.has(name)) throw new NamedLockReentryError(name);
  const heldNames = outer ? [...outer] : [];
  const nested = heldNames.length > 0;
  if (nested && !insideAdmittedWrite())
    throw new NamedLockNestingError(name, heldNames);
  const active = pool;
  if (!active) throw new Error('The database is not configured.');
  // The allowance is taken before the pool is asked, and given back on every
  // way out: a sibling call that asks for another lock while this one is
  // outstanding is refused above the pool, where it could otherwise hold the
  // slot's spare connection and wait for one more.
  const releaseCheckout = nested ? claimNestedLockCheckout() : undefined;
  if (nested && !releaseCheckout)
    throw new NamedLockNestingError(name, heldNames, true);
  const timeoutSeconds = options.timeoutSeconds ?? 30;
  try {
    const connection = await active.getConnection();
    // `untaken` covers a GET_LOCK error, where the session may be unusable.
    let state: 'untaken' | 'timeout' | 'taken' | 'committed' = 'untaken';
    try {
      if (!(await takeLock(connection, name, timeoutSeconds))) {
        state = 'timeout';
        throw new NamedLockTimeoutError(name);
      }
      state = 'taken';
      const held = new Set(outer);
      held.add(name);
      const result = await heldLocks.run(held, () =>
        databaseOn(connection).transaction(
          (tx) => work(tx as never),
          options.config
        )
      );
      state = 'committed';
      return result;
    } finally {
      switch (state) {
        case 'committed':
          try {
            await releaseLock(connection, name);
            connection.release();
          } catch {
            connection.destroy();
          }
          break;
        case 'timeout':
          // Nothing was taken, and the session is healthy.
          connection.release();
          break;
        default:
          // The transaction ended badly, or GET_LOCK errored: destroy the
          // connection, which drops the lock and any open transaction.
          connection.destroy();
      }
    }
  } finally {
    releaseCheckout?.();
  }
}

/**
 * Takes `name` on `connection`, or returns false when it was not free within
 * `timeoutSeconds`. `GET_LOCK` answers NULL for an error (a killed session,
 * say) and 0 for a timeout; `Number(null)` would read the first as the
 * second, so the error throws a plain error naming the lock instead.
 */
async function takeLock(
  connection: PoolConnection,
  name: string,
  timeoutSeconds: number
): Promise<boolean> {
  const [result] = await connection.query(
    {
      sql: `SELECT GET_LOCK(${lockKey}, ?) AS acquired`,
      // A pool configured with `rowsAsArray` would otherwise answer `[1]`,
      // and `.acquired` would read undefined as an error.
      rowsAsArray: false
    },
    [name, timeoutSeconds]
  );
  const acquired = (result as Array<{ acquired: unknown }>)[0]?.acquired;
  if (acquired === null || acquired === undefined)
    throw new Error(
      `The lock "${name}" could not be taken: the database reported an error.`
    );
  return Number(acquired) === 1;
}

/**
 * Releases `name` on `connection`. A lock this session no longer holds (NULL,
 * as a duplicate release of a name taken twice reports it) has nothing left to
 * leak; another session holding it is an accounting error and destroys the
 * connection with the other failures.
 */
async function releaseLock(connection: PoolConnection, name: string) {
  const [result] = await connection.query(
    {
      sql: `SELECT RELEASE_LOCK(${lockKey}) AS released`,
      rowsAsArray: false
    },
    [name]
  );
  const released = (result as Array<{ released: unknown }>)[0]?.released;
  if (released === null || released === undefined) return;
  if (Number(released) !== 1)
    throw new Error(`The lock "${name}" was not released.`);
}
