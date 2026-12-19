import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableOutboxJob,
  type DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';
import { withLeaseHeartbeat } from '@carlinacms/sveltekit/server/lease-heartbeat';

const NOW = new Date('2026-08-28T10:00:00.000Z');

function job(leaseExpiresAt: Date | null): DurableOutboxJob {
  return { leaseExpiresAt } as DurableOutboxJob;
}

function context(
  leaseExpiresAt: Date | null,
  renewLease: DurableWorkHandlerContext['renewLease'] = vi.fn(
    async () => undefined
  )
): DurableWorkHandlerContext {
  return { job: job(leaseExpiresAt), renewLease };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe('durable-work lease heartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([null, new Date(NOW.getTime() - 1)])(
    'refuses a lease that is absent or expired (%s)',
    async (leaseExpiresAt) => {
      const renewLease = vi.fn(async () => undefined);
      const effect = vi.fn(async () => 'done');
      await expect(
        withLeaseHeartbeat(context(leaseExpiresAt, renewLease), effect)
      ).rejects.toBeInstanceOf(DurableWorkLeaseLostError);
      expect(renewLease).not.toHaveBeenCalled();
      expect(effect).not.toHaveBeenCalled();
    }
  );

  it('renews immediately and at a third of the remaining lease until the effect settles', async () => {
    const effect = deferred<string>();
    const renewLease = vi.fn(async () => undefined);
    const running = withLeaseHeartbeat(
      context(new Date(NOW.getTime() + 90), renewLease),
      () => effect.promise
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(renewLease).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29);
    expect(renewLease).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(renewLease).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30);
    expect(renewLease).toHaveBeenCalledTimes(3);

    effect.resolve('value');
    await expect(running).resolves.toBe('value');
    await vi.advanceTimersByTimeAsync(300);
    expect(renewLease).toHaveBeenCalledTimes(3);
  });

  it('measures the remaining lease with the supplied clock', async () => {
    const effect = deferred<string>();
    const renewLease = vi.fn(async () => undefined);
    const running = withLeaseHeartbeat(
      context(new Date(NOW.getTime() + 90), renewLease),
      () => effect.promise,
      { now: () => NOW.getTime() + 60 }
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(renewLease).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(9);
    expect(renewLease).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(renewLease).toHaveBeenCalledTimes(2);

    effect.resolve('value');
    await running;
  });

  it('waits for an in-flight renewal before surfacing a lost lease', async () => {
    const effect = deferred<string>();
    const leaseLost = new DurableWorkLeaseLostError();
    const renewLease = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(leaseLost);
    const running = withLeaseHeartbeat(
      context(new Date(NOW.getTime() + 90), renewLease),
      () => effect.promise
    );

    await vi.advanceTimersByTimeAsync(30);
    expect(renewLease).toHaveBeenCalledTimes(2);
    effect.resolve('value');
    await expect(running).rejects.toBe(leaseLost);
  });

  it('bounds a generic renewal failure as a handler failure', async () => {
    const effect = deferred<string>();
    const renewLease = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('provider-adjacent detail'));
    const running = withLeaseHeartbeat(
      context(new Date(NOW.getTime() + 90), renewLease),
      () => effect.promise
    );

    await vi.advanceTimersByTimeAsync(30);
    effect.resolve('value');
    await expect(running).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);
  });

  it('rethrows the effect failure after stopping renewals', async () => {
    const renewLease = vi.fn(async () => undefined);
    const failure = new Error('effect failed');
    await expect(
      withLeaseHeartbeat(
        context(new Date(NOW.getTime() + 90), renewLease),
        () => Promise.reject(failure)
      )
    ).rejects.toBe(failure);
    const renewals = renewLease.mock.calls.length;
    await vi.advanceTimersByTimeAsync(300);
    expect(renewLease).toHaveBeenCalledTimes(renewals);
  });
});
