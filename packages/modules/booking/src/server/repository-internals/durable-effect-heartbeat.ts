import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';
function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}
export async function withBookingDurableEffectHeartbeat<T>(
  context: DurableWorkHandlerContext,
  effect: () => Promise<T>
): Promise<T> {
  if (!validDate(context.job.leaseExpiresAt))
    throw new DurableWorkLeaseLostError();
  const remainingMs = context.job.leaseExpiresAt.getTime() - Date.now();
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
