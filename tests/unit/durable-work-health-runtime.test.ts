import { describe, expect, it } from 'vitest';
import {
  createDurableWorkHealthRuntime,
  durableWorkHealthRuntime,
  type DurableWorkHealth
} from '@carlinacms/sveltekit/server/durable-work';

function health(overrides: Partial<DurableWorkHealth> = {}): DurableWorkHealth {
  return {
    queued: 0,
    processing: 0,
    completed: 0,
    dead: 0,
    staleLeases: 0,
    oldestAvailableAt: null,
    ...overrides
  };
}

type DurableWorkHealthRuntime = ReturnType<
  typeof createDurableWorkHealthRuntime
>;

async function readHealth(runtime: DurableWorkHealthRuntime) {
  const contribution = runtime.health;
  if (!contribution) throw new Error('the runtime has no health contribution');
  return contribution();
}

describe('durable work health runtime', () => {
  it('reports an idle queue as ok', async () => {
    const runtime = createDurableWorkHealthRuntime(async () => health());

    await expect(readHealth(runtime)).resolves.toEqual([
      {
        id: 'core.durable-work',
        status: 'ok',
        summary:
          'The durable work queue is available; worker liveness is not asserted here.',
        details: {
          queued: 0,
          processing: 0,
          completed: 0,
          dead: 0,
          staleLeases: 0
        }
      }
    ]);
  });

  it('contributes nothing when the site has no database', async () => {
    const runtime = createDurableWorkHealthRuntime(async () => null);

    await expect(readHealth(runtime)).resolves.toEqual([]);
  });

  it('passes the bounded counts through', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({ queued: 4, processing: 2, completed: 96 })
    );

    const contributions = await readHealth(runtime);
    expect(contributions[0]?.details).toEqual({
      queued: 4,
      processing: 2,
      completed: 96,
      dead: 0,
      staleLeases: 0
    });
  });

  it('warns when dead jobs need operator attention', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({ dead: 1 })
    );

    const contributions = await readHealth(runtime);
    expect(contributions[0]?.status).toBe('warning');
    expect(contributions[0]?.summary).toBe(
      'The durable work queue is available, but jobs need operator attention; worker liveness is not asserted here.'
    );
    expect(contributions[0]?.details).toEqual({
      queued: 0,
      processing: 0,
      completed: 0,
      dead: 1,
      staleLeases: 0
    });
  });

  it('warns when stale leases need operator attention', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({ staleLeases: 3 })
    );

    const contributions = await readHealth(runtime);
    expect(contributions[0]?.status).toBe('warning');
    expect(contributions[0]?.details).toEqual({
      queued: 0,
      processing: 0,
      completed: 0,
      dead: 0,
      staleLeases: 3
    });
  });

  it('bounds negative, fractional and non-numeric counts to zero', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({
        queued: -3,
        processing: 1.5,
        completed: Number.NaN,
        dead: Number.POSITIVE_INFINITY,
        staleLeases: Number.MAX_SAFE_INTEGER + 1
      })
    );

    const contributions = await readHealth(runtime);
    // Every one of those values is not a safe integer, so each counts as zero.
    expect(contributions[0]?.status).toBe('ok');
    expect(contributions[0]?.details).toEqual({
      queued: 0,
      processing: 0,
      completed: 0,
      dead: 0,
      staleLeases: 0
    });
  });

  it('clamps huge safe counts to one hundred thousand', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({ queued: 1_000_000_000, completed: 100_001 })
    );

    const contributions = await readHealth(runtime);
    expect(contributions[0]?.details).toEqual({
      queued: 100_000,
      processing: 0,
      completed: 100_000,
      dead: 0,
      staleLeases: 0
    });
  });

  it('never reports the oldest available job time', async () => {
    const runtime = createDurableWorkHealthRuntime(async () =>
      health({ queued: 2, oldestAvailableAt: new Date('2026-01-01T00:00:00Z') })
    );

    const contributions = await readHealth(runtime);
    const details = contributions[0]?.details ?? {};
    expect(Object.keys(details)).toEqual([
      'queued',
      'processing',
      'completed',
      'dead',
      'staleLeases'
    ]);
    expect(JSON.stringify(contributions)).not.toContain('2026-01-01');
  });

  it('reports error without details when the read rejects', async () => {
    const runtime = createDurableWorkHealthRuntime(async () => {
      throw new Error('the queue table is missing');
    });

    const contributions = await readHealth(runtime);
    expect(contributions).toEqual([
      {
        id: 'core.durable-work',
        status: 'error',
        summary: 'The durable work queue is unavailable.'
      }
    ]);
    expect(contributions[0]).not.toHaveProperty('details');
    expect(JSON.stringify(contributions)).not.toContain('queue table');
  });

  it('freezes the runtime, its array and its contribution', async () => {
    const runtime = createDurableWorkHealthRuntime(async () => health());

    const contributions = await readHealth(runtime);
    expect(Object.isFrozen(runtime)).toBe(true);
    expect(Object.isFrozen(contributions)).toBe(true);
    expect(Object.isFrozen(contributions[0])).toBe(true);
    expect(Object.isFrozen(contributions[0]?.details)).toBe(true);
  });

  it('publishes the default runtime for the site composition', () => {
    expect(durableWorkHealthRuntime.moduleId).toBe('core.durable-work');
    expect(durableWorkHealthRuntime.health).toBeTypeOf('function');
  });
});
