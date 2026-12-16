import { AsyncLocalStorage } from 'node:async_hooks';
import type { db } from './index';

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
 * that reads `ambientTransaction()` joins that transaction instead of asking
 * the pool for a second connection, so its writes commit or roll back with
 * the stored result, and concurrent calls cannot exhaust a small pool waiting
 * on each other.
 */
export function withAmbientTransaction<T>(
  transaction: AmbientTransaction,
  perform: () => Promise<T>
): Promise<T> {
  return storage.run(transaction, perform);
}

/**
 * The envelope's transaction while an operation runs inside it, otherwise
 * `undefined`.
 *
 * Module databases share the engine's connection pool, so a module may run
 * its writes in it, as a savepoint. A deadlock inside it aborts the whole
 * transaction, so code that joins it must not retry on its own: the error
 * rolls the envelope back and the caller retries the request.
 */
export function ambientTransaction(): AmbientTransaction | undefined {
  return storage.getStore();
}
