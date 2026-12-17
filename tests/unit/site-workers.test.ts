import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteHandleAuth } from '@carlinacms/sveltekit/server/site-handle';

const fixture = vi.hoisted(() => ({
  databaseConfigured: true,
  pool: { end: vi.fn(async () => undefined) }
}));

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: null,
  pool: fixture.pool,
  get databaseConfigured() {
    return fixture.databaseConfigured;
  }
}));

import type { SiteWorkerQueue } from '@carlinacms/sveltekit/server/site-workers';

// The shared test setup has already loaded these modules with the real
// database module; load fresh copies that see the mock above.
vi.resetModules();
const {
  configureSiteWorkers,
  configuredSiteWorkers,
  defineSiteWorkers,
  inlineWorkersActive,
  inlineWorkersSettled,
  resolveSiteWorkerMode,
  startInlineWorkers,
  stopInlineWorkers,
  superviseInlineWorkers
} = await import('@carlinacms/sveltekit/server/site-workers');
const { createSiteHandle } =
  await import('@carlinacms/sveltekit/server/site-handle');

const quiet = { info: vi.fn(), error: vi.fn() };

/** A queue that polls until stopped, then finishes the job it holds. */
function pollingQueue(onStop: () => Promise<void> = async () => undefined) {
  const runs = { started: 0, finished: 0 };
  const queue: SiteWorkerQueue = async (signal) => {
    runs.started += 1;
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true })
    );
    await onStop();
    runs.finished += 1;
  };
  return { queue, runs };
}

afterEach(async () => {
  await stopInlineWorkers(1_000);
  delete process.env.CARLINACMS_WORKERS;
  fixture.databaseConfigured = true;
  vi.clearAllMocks();
});

describe('site worker declarations', () => {
  it('refuses an unknown mode, a bad queue name and a queue that is not a function', () => {
    expect(() =>
      defineSiteWorkers({ mode: 'both' as never, queues: {} })
    ).toThrow(/"inline" or "separate"/);
    expect(() =>
      defineSiteWorkers({ mode: 'inline', queues: { 'Media Jobs': vi.fn() } })
    ).toThrow(/short lower-case name/);
    expect(() =>
      defineSiteWorkers({
        mode: 'inline',
        queues: { media: 'run' as unknown as SiteWorkerQueue }
      })
    ).toThrow(/must be a function/);
    expect(() =>
      defineSiteWorkers({ mode: 'inline', queues: {}, shutdownTimeoutMs: 0 })
    ).toThrow(/positive whole milliseconds/);
  });

  it('lets CARLINACMS_WORKERS override the declared mode and rejects other values', () => {
    expect(resolveSiteWorkerMode('separate', undefined)).toBe('separate');
    expect(resolveSiteWorkerMode('separate', ' inline ')).toBe('inline');
    expect(resolveSiteWorkerMode('inline', 'separate')).toBe('separate');
    expect(resolveSiteWorkerMode('inline', '')).toBe('inline');
    expect(() => resolveSiteWorkerMode('inline', 'yes')).toThrow(
      /CARLINACMS_WORKERS must be/
    );
  });
});

describe('the inline worker supervisor', () => {
  it('restarts a queue that fails, with a growing delay, until it is stopped', async () => {
    let attempts = 0;
    const failing: SiteWorkerQueue = async (signal) => {
      attempts += 1;
      if (attempts < 3) throw new Error('The database is unreachable.');
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true })
      );
    };
    const supervisor = superviseInlineWorkers(
      { media: failing },
      { log: quiet, restartDelayMs: 5, maximumRestartDelayMs: 20 }
    );
    await vi.waitFor(() => expect(attempts).toBe(3));
    expect(quiet.error).toHaveBeenCalledTimes(2);
    expect(quiet.error.mock.calls[0]?.[0]).toContain(
      'Inline worker "media" stopped: The database is unreachable.'
    );
    await expect(supervisor.stop(1_000)).resolves.toEqual({ unfinished: [] });
  });

  it('leaves a queue that has nothing to run stopped', async () => {
    const idle = vi.fn(async () => undefined);
    const supervisor = superviseInlineWorkers(
      { 'durable-work': idle },
      { log: quiet, restartDelayMs: 5 }
    );
    await vi.waitFor(() =>
      expect(quiet.info).toHaveBeenCalledWith(
        'Inline worker "durable-work" has nothing to run and stopped.'
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(idle).toHaveBeenCalledTimes(1);
    await supervisor.stop(1_000);
  });

  it('waits for the job in hand on stop, and names a queue still busy at the timeout', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = pollingQueue(() => held);
    const quick = pollingQueue();
    const supervisor = superviseInlineWorkers(
      { media: slow.queue, publication: quick.queue },
      { log: quiet }
    );
    await vi.waitFor(() => expect(slow.runs.started).toBe(1));

    await expect(supervisor.stop(20)).resolves.toEqual({
      unfinished: ['media']
    });
    expect(quick.runs.finished).toBe(1);
    expect(slow.runs.finished).toBe(0);

    release();
    await expect(supervisor.stop(1_000)).resolves.toEqual({ unfinished: [] });
    expect(slow.runs.finished).toBe(1);
  });
});

describe('starting inline workers in the web process', () => {
  it('starts nothing in separate mode, or without a database', () => {
    const { queue, runs } = pollingQueue();
    configureSiteWorkers({ mode: 'separate', queues: { media: queue } });
    expect(startInlineWorkers({ log: quiet })).toEqual([]);

    process.env.CARLINACMS_WORKERS = 'inline';
    fixture.databaseConfigured = false;
    expect(startInlineWorkers({ log: quiet })).toEqual([]);
    expect(quiet.info).toHaveBeenCalledWith(
      'Inline workers are off: DATABASE_URL is not set.'
    );
    expect(runs.started).toBe(0);
    expect(stopInlineWorkers()).toBeUndefined();
  });

  it('starts the registered queues once per process and stops them', async () => {
    const media = pollingQueue();
    const publication = pollingQueue();
    configureSiteWorkers({
      mode: 'inline',
      queues: { media: media.queue, publication: publication.queue }
    });
    expect(configuredSiteWorkers()?.mode).toBe('inline');

    expect(startInlineWorkers({ log: quiet })).toEqual([
      'media',
      'publication'
    ]);
    // A second handle, as Vite creates when it reloads hooks, starts nothing.
    expect(startInlineWorkers({ log: quiet })).toEqual([]);
    await vi.waitFor(() => expect(media.runs.started).toBe(1));
    expect(publication.runs.started).toBe(1);

    await expect(stopInlineWorkers(1_000)).resolves.toEqual({
      unfinished: []
    });
    expect(media.runs.finished).toBe(1);
    expect(publication.runs.finished).toBe(1);
    expect(stopInlineWorkers()).toBeUndefined();
  });

  it('closes the database pool on shutdown only after the job in hand', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const media = pollingQueue(() => held);
    configureSiteWorkers({ mode: 'inline', queues: { media: media.queue } });
    const auth = {
      handler: vi.fn(),
      options: {},
      api: { getSession: vi.fn(async () => null) }
    } as unknown as SiteHandleAuth;

    createSiteHandle({ auth, building: true });
    expect(media.runs.started).toBe(0);
    createSiteHandle({ auth, building: false });
    await vi.waitFor(() => expect(media.runs.started).toBe(1));

    process.emit('sveltekit:shutdown' as never);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fixture.pool.end).not.toHaveBeenCalled();

    release();
    await vi.waitFor(() => expect(fixture.pool.end).toHaveBeenCalledTimes(1));
    expect(media.runs.finished).toBe(1);
  });

  it('keeps a job that outlasts the stop timeout running, and reports it', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const media = pollingQueue(() => held);
    configureSiteWorkers({ mode: 'inline', queues: { media: media.queue } });
    expect(startInlineWorkers({ log: quiet })).toEqual(['media']);
    expect(inlineWorkersActive()).toBe(true);

    await expect(stopInlineWorkers(10)).resolves.toEqual({
      unfinished: ['media']
    });
    // Still running: a worker must not close the pool under it.
    expect(inlineWorkersActive()).toBe(true);
    expect(startInlineWorkers({ log: quiet })).toEqual([]);

    release();
    await inlineWorkersSettled();
    expect(media.runs.finished).toBe(1);
    await vi.waitFor(() => expect(inlineWorkersActive()).toBe(false));
  });
});
