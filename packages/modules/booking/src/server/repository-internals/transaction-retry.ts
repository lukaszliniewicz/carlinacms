const MAX_TRANSACTION_ATTEMPTS = 3;

interface BookingDatabaseErrorLayer {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly sqlState?: unknown;
  readonly sqlstate?: unknown;
  readonly cause?: unknown;
}

export interface BookingRetryOptions {
  readonly allowDuplicateRace?: boolean;
}

function someBookingErrorLayer(
  error: unknown,
  predicate: (candidate: BookingDatabaseErrorLayer) => boolean
): boolean {
  let current = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as BookingDatabaseErrorLayer;
    if (predicate(candidate)) {
      return true;
    }
    if (!candidate.cause || candidate.cause === current) {
      return false;
    }
    current = candidate.cause;
  }
  return false;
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
  return someBookingErrorLayer(error, (candidate) => {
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
  });
}

/**
 * Run one whole idempotent Booking transaction with the bounded transient
 * retry policy shared by resource, privacy, and payment aggregates. Callers
 * must not perform externally visible work inside the callback.
 */
export async function retryBookingTransaction<T>(
  action: () => Promise<T>,
  options: BookingRetryOptions = {}
): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      last = error;
      if (
        !isRetryableBookingTransactionError(error, options) ||
        attempt + 1 === MAX_TRANSACTION_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
  throw last;
}
