import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeDatabase = vi.hoisted(() => ({
  transaction: vi.fn(),
  update: vi.fn()
}));

vi.mock('../../packages/cms-sveltekit/src/server/db', () => ({
  db: fakeDatabase
}));

import {
  createDurableWorkWorker,
  DurableWorkDeferral,
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  runDurableWorkLoop
} from '../../packages/cms-sveltekit/src/server/durable-work';

describe('durable-work worker runner', () => {
  beforeEach(() => {
    fakeDatabase.transaction.mockReset();
    fakeDatabase.update.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates positive poll intervals and bounded maintenance batches', async () => {
    const dependencies = {
      workOnce: vi.fn(async () => false),
      reconcile: vi.fn(async () => undefined)
    };

    await expect(
      runDurableWorkLoop(dependencies, { pollIntervalMs: 0 })
    ).rejects.toThrow('pollIntervalMs must be a positive integer.');
    await expect(
      runDurableWorkLoop(dependencies, { pollIntervalMs: 1.5 })
    ).rejects.toThrow('pollIntervalMs must be a positive integer.');
    await expect(
      runDurableWorkLoop(dependencies, { maintenanceBatchSize: 1_001 })
    ).rejects.toThrow('maintenanceBatchSize may not exceed 1000.');
    expect(dependencies.reconcile).not.toHaveBeenCalled();
  });

  it('reconciles at startup and clean shutdown, with the configured bounded batch', async () => {
    const controller = new AbortController();
    const events: string[] = [];
    const run = runDurableWorkLoop(
      {
        reconcile: async (batchSize) => {
          events.push(`reconcile:${batchSize}`);
        },
        workOnce: async () => {
          events.push('work');
          controller.abort();
          return false;
        }
      },
      {
        maintenanceBatchSize: 17,
        signal: controller.signal
      }
    );

    await run;
    expect(events).toEqual(['reconcile:17', 'work', 'reconcile:17']);
  });

  it('drains claimed work sequentially without polling between items', async () => {
    const controller = new AbortController();
    const events: string[] = [];
    let active = 0;
    let maximumActive = 0;
    let calls = 0;
    const run = runDurableWorkLoop(
      {
        reconcile: async () => {
          events.push('reconcile');
        },
        workOnce: async () => {
          active += 1;
          maximumActive = Math.max(maximumActive, active);
          calls += 1;
          events.push(`work:${calls}`);
          await Promise.resolve();
          active -= 1;
          if (calls === 3) controller.abort();
          return true;
        }
      },
      {
        pollIntervalMs: 60_000,
        signal: controller.signal
      }
    );

    await run;
    expect(events).toEqual([
      'reconcile',
      'work:1',
      'work:2',
      'work:3',
      'reconcile'
    ]);
    expect(maximumActive).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels an idle poll sleep immediately when aborted', async () => {
    const controller = new AbortController();
    let idleStarted!: () => void;
    const idle = new Promise<void>((resolve) => {
      idleStarted = resolve;
    });
    const workOnce = vi.fn(async () => {
      idleStarted();
      return false;
    });
    const run = runDurableWorkLoop(
      {
        reconcile: async () => undefined,
        workOnce
      },
      {
        pollIntervalMs: 60_000,
        signal: controller.signal
      }
    );

    await idle;
    await Promise.resolve();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await run;
    expect(workOnce).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects concurrent runs of one worker and permits a run after failure cleanup', async () => {
    let releaseStartup!: () => void;
    const startup = new Promise<void>((resolve) => {
      releaseStartup = resolve;
    });
    fakeDatabase.transaction
      .mockImplementationOnce(() => startup)
      .mockResolvedValue(undefined);
    const controller = new AbortController();
    const worker = createDurableWorkWorker({
      handlers: {},
      signal: controller.signal,
      workerId: 'runner-test'
    });

    const first = worker.run();
    await expect(worker.run()).rejects.toThrow('already running');
    controller.abort();
    releaseStartup();
    await first;

    fakeDatabase.transaction.mockRejectedValueOnce(
      new Error('database unavailable')
    );
    await expect(worker.run()).rejects.toThrow('database unavailable');

    controller.abort();
    fakeDatabase.transaction.mockResolvedValue(undefined);
    await expect(worker.run()).resolves.toBeUndefined();
  });

  function abandonedJob(at: Date) {
    return {
      id: 'job-1',
      owner: 'example',
      topic: 'deliver',
      payload: null,
      payloadClassification: 'none',
      payloadHash: 'hash',
      deduplicationKey: 'key',
      status: 'processing',
      attempts: 3,
      maxAttempts: 3,
      availableAt: at,
      retentionExpiresAt: new Date('2027-01-17T12:00:00Z'),
      payloadRedactedAt: null,
      leaseOwner: 'runner-test',
      leaseToken: 'lease-1',
      leaseExpiresAt: new Date('2026-12-17T12:01:00Z'),
      completedAt: null,
      deadLetteredAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      correlationId: null,
      inboxReceiptId: null,
      createdAt: at,
      updatedAt: at
    };
  }

  function stoppingWorker(at: Date, failure: () => Error) {
    // The claim answers with the job; a later transaction would be the
    // failure path.
    fakeDatabase.transaction.mockResolvedValueOnce(abandonedJob(at));
    const set = vi.fn(() => ({
      where: vi.fn(async () => [{ affectedRows: 1 }])
    }));
    fakeDatabase.update.mockReturnValue({ set });
    const controller = new AbortController();
    const received: { signal?: AbortSignal } = {};
    const worker = createDurableWorkWorker({
      handlers: {
        'example:deliver': async ({ signal }) => {
          received.signal = signal;
          controller.abort();
          throw failure();
        }
      },
      signal: controller.signal,
      workerId: 'runner-test',
      now: () => at
    });
    return { worker, set, controller, received };
  }

  const handedBack = (at: Date) =>
    expect.objectContaining({
      status: 'queued',
      attempts: 2,
      availableAt: at,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null
    });

  it('passes the stop signal to handlers and hands an abandoned job back without its attempt', async () => {
    const at = new Date('2026-12-17T12:00:00Z');
    const { worker, set, controller, received } = stoppingWorker(
      at,
      () => new Error('Stopped by the signal.')
    );

    await expect(worker.workOnce()).resolves.toBe(true);
    expect(received.signal).toBe(controller.signal);
    expect(fakeDatabase.transaction).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(handedBack(at));
  });

  it('queues a job again for later when its handler asks to wait', async () => {
    const at = new Date('2026-12-17T12:00:00Z');
    fakeDatabase.transaction.mockResolvedValueOnce(abandonedJob(at));
    const set = vi.fn(() => ({
      where: vi.fn(async () => [{ affectedRows: 1 }])
    }));
    fakeDatabase.update.mockReturnValue({ set });
    const worker = createDurableWorkWorker({
      handlers: {
        'example:deliver': async () => new DurableWorkDeferral(90_000)
      },
      workerId: 'runner-test',
      now: () => at
    });

    await expect(worker.workOnce()).resolves.toBe(true);
    expect(fakeDatabase.transaction).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: 'queued',
        attempts: 0,
        availableAt: new Date(at.getTime() + 90_000),
        leaseToken: null,
        lastErrorCode: null
      })
    );
  });

  it('hands back a job whose lease ran out while stopping', async () => {
    const at = new Date('2026-12-17T12:00:00Z');
    const { worker, set } = stoppingWorker(
      at,
      () => new DurableWorkLeaseLostError()
    );

    await expect(worker.workOnce()).resolves.toBe(true);
    expect(fakeDatabase.transaction).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(handedBack(at));
  });

  it('keeps a permanent failure while stopping instead of handing the job back', async () => {
    const at = new Date('2026-12-17T12:00:00Z');
    const { worker, set } = stoppingWorker(
      at,
      () => new DurableWorkHandlerError('handler_failed', { retryable: false })
    );

    await expect(worker.workOnce()).resolves.toBe(true);
    expect(fakeDatabase.transaction).toHaveBeenCalledTimes(2);
    expect(set).not.toHaveBeenCalled();
  });
});
