import { someDatabaseErrorLayer } from '@carlinacms/sveltekit/server/db/errors';
import { retryTransaction } from '@carlinacms/sveltekit/server/db/transaction-retry';

/** The caught error and at most three causes below it are examined. */
const CAUSE_DEPTH = 4;

export interface BookingRetryOptions {
  readonly allowDuplicateRace?: boolean;
}

/**
 * Retry only bounded transaction failures known to be transient on MariaDB or
 * MySQL. Duplicate-key retry is opt-in because ordinary constraint failures
 * must fail closed; command transactions enable it only for idempotent races.
 */
export function isRetryableBookingTransactionError(
  error: unknown,
  options: BookingRetryOptions = {}
): boolean {
  return someDatabaseErrorLayer(
    error,
    (candidate) => {
      const duplicate =
        candidate.code === 'ER_DUP_ENTRY' || candidate.errno === 1062;
      return (
        (options.allowDuplicateRace && duplicate) ||
        candidate.code === 'ER_LOCK_DEADLOCK' ||
        candidate.code === 'ER_LOCK_WAIT_TIMEOUT' ||
        candidate.code === 'ER_CHECKREAD' ||
        candidate.errno === 1213 ||
        candidate.errno === 1205 ||
        candidate.errno === 1020 ||
        candidate.sqlState === '40001' ||
        candidate.sqlstate === '40001'
      );
    },
    CAUSE_DEPTH
  );
}

/**
 * Run one whole idempotent Booking transaction with the bounded transient
 * retry policy shared by resource, privacy, and payment aggregates. Callers
 * must not perform externally visible work inside the callback.
 */
export function retryBookingTransaction<T>(
  action: () => Promise<T>,
  options: BookingRetryOptions = {}
): Promise<T> {
  return retryTransaction(action, {
    isRetryable: (error) => isRetryableBookingTransactionError(error, options)
  });
}
