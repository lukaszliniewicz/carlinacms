import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableWorkHandlerContext
} from './durable-work';

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}

export interface LeaseHeartbeatOptions {
  /**
   * The current time in milliseconds. Pass a trusted clock when the handler
   * already has one; it decides how much of the lease remains and therefore
   * the renewal interval. Defaults to `Date.now`.
   */
  readonly now?: () => number;
}

/**
 * Keep a claimed durable-work job fenced while a slow effect runs. The lease
 * is renewed once immediately and then at a conservative fraction of the time
 * that remained when the effect started. A renewal failure is surfaced only
 * after the effect settles, so an effect that cannot be cancelled is never
 * abandoned unobserved; a lost lease is rethrown as itself and any other
 * renewal failure becomes a non-retryable `handler_failed`.
 */
export async function withLeaseHeartbeat<T>(
  context: DurableWorkHandlerContext,
  effect: () => Promise<T>,
  options: LeaseHeartbeatOptions = {}
): Promise<T> {
  const now = options.now ?? (() => Date.now());
  if (!validDate(context.job.leaseExpiresAt))
    throw new DurableWorkLeaseLostError();
  const remainingMs = context.job.leaseExpiresAt.getTime() - now();
  if (!Number.isSafeInteger(remainingMs) || remainingMs <= 0) {
    throw new DurableWorkLeaseLostError();
  }
  await context.renewLease();
  const heartbeatMs = Math.max(1, Math.floor(remainingMs / 3));
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activeRenewal: Promise<void> | undefined;
  let leaseFailure: unknown;

  const schedule = (): void => {
    if (stopped || leaseFailure !== undefined) return;
    timer = setTimeout(() => {
      if (stopped || leaseFailure !== undefined) return;
      activeRenewal = context
        .renewLease()
        .catch((error: unknown) => {
          leaseFailure = error;
        })
        .then(() => undefined)
        .finally(() => {
          activeRenewal = undefined;
          schedule();
        });
    }, heartbeatMs);
  };
  schedule();

  let result: T | undefined;
  let effectFailure: unknown;
  try {
    result = await effect();
  } catch (error) {
    effectFailure = error;
  } finally {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    if (activeRenewal) await activeRenewal;
  }
  if (leaseFailure !== undefined) {
    if (leaseFailure instanceof DurableWorkLeaseLostError) throw leaseFailure;
    throw safeFailure();
  }
  if (effectFailure !== undefined) throw effectFailure;
  return result as T;
}
