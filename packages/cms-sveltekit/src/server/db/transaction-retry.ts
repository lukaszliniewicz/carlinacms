/**
 * Bounded retry for one whole transaction.
 *
 * Every CarlinaCMS module opens a transaction per attempt and classifies its
 * own driver failures, so this driver carries no policy of its own: the caller
 * passes its transient classifier, an optional second condition it retries
 * only under its own guard (a known duplicate-key receipt race), and the
 * attempt count it has always used.
 *
 * The engine's ambient transaction must not be retried here. A deadlock
 * aborts the whole envelope transaction, so a caller that may join it checks
 * `ambientTransaction()` first and runs its work once.
 */

export interface TransactionRetryPolicy {
  /** Classifies one caught error as a transient failure worth repeating. */
  readonly isRetryable: (error: unknown) => boolean;
  /** An additional condition that only some callers retry, such as a receipt race. */
  readonly isRetryableRace?: (error: unknown) => boolean;
  /** Total attempts including the first; defaults to three. */
  readonly attempts?: number;
}

/**
 * Runs `work` until it succeeds, the classifier refuses the error, or the
 * attempts are spent; then rethrows the last error.
 *
 * `work` must contain the complete transaction, because a repeat starts a new
 * one, and must not perform externally visible work.
 */
export async function retryTransaction<T>(
  work: () => Promise<T>,
  policy: TransactionRetryPolicy
): Promise<T> {
  const attempts = Math.max(1, policy.attempts ?? 3);
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      last = error;
      const retry =
        policy.isRetryable(error) || (policy.isRetryableRace?.(error) ?? false);
      if (!retry || attempt + 1 === attempts) throw error;
    }
  }
  throw last;
}
