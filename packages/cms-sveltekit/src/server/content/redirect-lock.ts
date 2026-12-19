import { db } from '../db';
import { withNamedLockTransaction } from '../db/named-lock';

type Database = NonNullable<typeof db>;
type Work<T> = Parameters<Database['transaction']>[0] extends (
  transaction: infer Handle
) => unknown
  ? (transaction: Handle) => Promise<T>
  : never;
type Config = Parameters<Database['transaction']>[1];

/**
 * Publishing a page and adding a redirect from its address each decide on
 * what the other has committed: the publication looks for a redirect, the
 * redirect for a live page. Both lock the rows they read, but with no
 * redirect at all there is no row to wait on, so the first redirect and a
 * publication could each miss the other and leave a live page behind a
 * redirect from its address. Writers that make either decision take this
 * lock for the whole of their transaction, so one finishes before the other
 * reads.
 */
export const REDIRECT_GUARD_LOCK = 'carlinacms:redirects:guard';

/**
 * A transaction that decides on redirects or live pages. `guarded: false`
 * runs an ordinary transaction, for the calls of one function that need the
 * lock only for some intents.
 */
export function redirectGuardedTransaction<T>(
  guarded: boolean,
  work: Work<T>,
  config?: Config
): Promise<T> {
  if (!db) throw new Error('The database is not configured.');
  return guarded
    ? withNamedLockTransaction(REDIRECT_GUARD_LOCK, work, { config })
    : db.transaction(work, config);
}
