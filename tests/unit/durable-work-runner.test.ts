import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeDatabase = vi.hoisted(() => ({
  transaction: vi.fn()
}));

vi.mock('../../packages/cms-sveltekit/src/server/db', () => ({
  db: fakeDatabase
}));

import {
  createDurableWorkWorker,
  runDurableWorkLoop
} from '../../packages/cms-sveltekit/src/server/durable-work';

describe('durable-work worker runner', () => {
  beforeEach(() => {
    fakeDatabase.transaction.mockReset();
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
});
