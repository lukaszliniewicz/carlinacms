import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const heartbeats: Array<Record<string, unknown>> = [];
  const builder = {
    from: () => builder,
    innerJoin: () => builder,
    where: () => builder,
    orderBy: () => builder,
    limit: async () => []
  };
  const db = {
    select: vi.fn(() => builder),
    insert: vi.fn(() => ({
      values: (values: Record<string, unknown>) => ({
        onDuplicateKeyUpdate: async () => {
          heartbeats.push(values);
        }
      })
    }))
  };
  return {
    db,
    heartbeats,
    end: vi.fn(async () => undefined),
    inlineActive: false
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: fixture.db,
  pool: { end: fixture.end }
}));
vi.mock('@carlinacms/sveltekit/server/site-workers', () => ({
  inlineWorkersActive: () => fixture.inlineActive
}));

vi.resetModules();
const { runPagePublicationWorker } =
  await import('@carlinacms/sveltekit/server/page-publication-worker');

describe('the page publication worker loop', () => {
  beforeEach(() => {
    fixture.heartbeats.length = 0;
    fixture.inlineActive = false;
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it('records a heartbeat on every poll, naming its queue and runtime', async () => {
    await runPagePublicationWorker({
      once: true,
      workerId: 'host:1:abc',
      queue: 'news-publication',
      kinds: ['article'],
      runtime: 'inline',
      closePool: false
    });
    expect(fixture.heartbeats).toEqual([
      {
        queue: 'news-publication',
        workerId: 'host:1:abc',
        runtime: 'inline',
        seenAt: expect.any(Date)
      }
    ]);
    expect(fixture.end).not.toHaveBeenCalled();
  });

  it('does nothing once aborted, and closes the pool it owns once', async () => {
    const controller = new AbortController();
    controller.abort();
    await runPagePublicationWorker({ signal: controller.signal });
    expect(fixture.db.select).not.toHaveBeenCalled();
    expect(fixture.end).toHaveBeenCalledOnce();
  });

  it('leaves the pool open while inline workers run, whatever closePool says', async () => {
    fixture.inlineActive = true;
    await runPagePublicationWorker({
      once: true,
      closePool: true,
      kinds: ['standard']
    });
    expect(fixture.end).not.toHaveBeenCalled();
  });

  it('wakes from an idle poll on abort without leaving a timer', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const running = runPagePublicationWorker({
      signal: controller.signal,
      pollMs: 60_000,
      kinds: ['standard'],
      closePool: false
    });
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    controller.abort();
    await running;
    expect(vi.getTimerCount()).toBe(0);
    expect(fixture.heartbeats).toHaveLength(1);
  });
});
