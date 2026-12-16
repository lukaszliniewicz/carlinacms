import { AsyncLocalStorage } from 'node:async_hooks';
import { db } from './index';

type Database = NonNullable<typeof db>;

/** The transaction handle the engine database client passes to a callback. */
export type AmbientTransaction = Parameters<
  Database['transaction']
>[0] extends (transaction: infer T) => unknown
  ? T
  : never;

const storage = new AsyncLocalStorage<AmbientTransaction>();

/**
 * Runs `perform` with `transaction` as the ambient transaction.
 *
 * The API idempotency envelope holds a pooled connection, inside a
 * transaction, while it runs an operation and stores the result. A service
 * that reads `currentDatabase()` joins that transaction instead of asking the
 * pool for a second connection, so its writes commit with the stored result
 * and concurrent calls cannot exhaust a small pool waiting on each other.
 */
export function withAmbientTransaction<T>(
  transaction: AmbientTransaction,
  perform: () => Promise<T>
): Promise<T> {
  return storage.run(transaction, perform);
}

/**
 * The ambient transaction when one is open, otherwise the engine database
 * client, or `null` when no database is configured.
 */
export function currentDatabase(): Database | AmbientTransaction | null {
  return storage.getStore() ?? db;
}
