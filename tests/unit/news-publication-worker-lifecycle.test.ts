import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const state = {
    claims: [] as Array<() => Promise<unknown[]>>,
    txRows: [] as unknown[][],
    updates: [] as Array<Record<string, unknown>>,
    inserts: [] as Array<Record<string, unknown>>
  };
  const select = vi.fn(() => {
    const rows = state.claims.shift() ?? (async () => []);
    const builder = {
      from: () => builder,
      where: () => builder,
      orderBy: () => builder,
      limit: () => rows()
    };
    return builder;
  });
  const update = vi.fn(() => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        state.updates.push(values);
        return { affectedRows: 1 };
      }
    })
  }));
  const tx = {
    select: vi.fn(() => {
      const rows = state.txRows.shift() ?? [];
      const selected = Object.assign(Promise.resolve(rows), {
        for: async () => rows
      });
      const builder = {
        from: () => builder,
        where: () => builder,
        orderBy: () => builder,
        limit: () => selected
      };
      return builder;
    }),
    update,
    insert: vi.fn(() => ({
      values: (values: Record<string, unknown>) => {
        state.inserts.push(values);
        return { onDuplicateKeyUpdate: async () => undefined };
      }
    }))
  };
  const db = {
    select,
    update,
    transaction: vi.fn(
      async (callback: (transaction: typeof tx) => Promise<void>) =>
        callback(tx)
    )
  };
  const end = vi.fn(async () => undefined);
  return { state, db, tx, end };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: fixture.db,
  pool: { end: fixture.end }
}));

import {
  runNewsPublicationCycle,
  runNewsPublicationWorker
} from '../../packages/modules/news/src/server/publication-worker';

const schedule = {
  id: 'schedule-1',
  pageId: 'page-1',
  scheduledBy: 'editor-1',
  publishAt: new Date('2026-01-01T00:00:00Z'),
  snapshot: {
    kind: 'article',
    locale: 'en',
    slug: 'synthetic-article',
    lockVersion: 3,
    status: 'draft'
  }
};

function readyPublication() {
  // The worker locks the article before its schedule.
  fixture.state.txRows = [
    [{ id: 'page-1', pageGroupId: 'group-1', lockVersion: 3 }],
    [schedule],
    [{ revisionNumber: 2 }]
  ];
}

describe('News publication worker shutdown', () => {
  beforeEach(() => {
    fixture.state.claims = [];
    fixture.state.txRows = [];
    fixture.state.updates = [];
    fixture.state.inserts = [];
    fixture.db.select.mockClear();
    fixture.db.update.mockClear();
    fixture.db.transaction.mockClear();
    fixture.tx.select.mockClear();
    fixture.tx.update.mockClear();
    fixture.tx.insert.mockClear();
    fixture.end.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('skips an already-aborted cycle and closes the module pool once', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runNewsPublicationWorker({ signal: controller.signal })
    ).resolves.toBeUndefined();
    expect(fixture.db.select).not.toHaveBeenCalled();
    expect(fixture.end).toHaveBeenCalledOnce();
  });

  it('wakes from idle abort without leaving a timer or claiming again', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const running = runNewsPublicationWorker({
      signal: controller.signal,
      pollMs: 60_000
    });
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    expect(fixture.db.select).toHaveBeenCalledOnce();
    controller.abort();
    await running;
    expect(vi.getTimerCount()).toBe(0);
    expect(fixture.db.select).toHaveBeenCalledOnce();
    expect(fixture.end).toHaveBeenCalledOnce();
  });

  it('finishes a claim acquired during abort, then completes its publication', async () => {
    const controller = new AbortController();
    let release!: (rows: unknown[]) => void;
    fixture.state.claims.push(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    readyPublication();
    const events: string[] = [];
    fixture.end.mockImplementationOnce(async () => {
      events.push('pool closed');
    });
    const running = runNewsPublicationWorker({ signal: controller.signal });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    controller.abort();
    expect(fixture.end).not.toHaveBeenCalled();
    release([schedule]);
    await running;
    expect(fixture.db.transaction).toHaveBeenCalledOnce();
    expect(fixture.state.inserts).toHaveLength(3);
    expect(fixture.state.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          completedAt: expect.any(Date),
          claimedBy: null
        })
      ])
    );
    expect(fixture.db.select).toHaveBeenCalledOnce();
    expect(events).toEqual(['pool closed']);
    expect(fixture.end).toHaveBeenCalledOnce();
  });

  it('waits for an in-flight publication and records failure before closing', async () => {
    const controller = new AbortController();
    fixture.state.claims.push(async () => [schedule]);
    let rejectPublication!: (reason: Error) => void;
    fixture.db.transaction.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectPublication = reject;
        })
    );
    const running = runNewsPublicationWorker({ signal: controller.signal });
    await vi.waitFor(() => expect(rejectPublication).toBeTypeOf('function'));
    controller.abort();
    expect(fixture.end).not.toHaveBeenCalled();
    rejectPublication(new Error('synthetic publication failure'));
    await running;
    expect(fixture.state.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          claimedBy: null,
          error: 'synthetic publication failure'
        })
      ])
    );
    expect(fixture.db.select).toHaveBeenCalledOnce();
    expect(fixture.end).toHaveBeenCalledOnce();
  });

  it('preserves the once cycle without a poll timer when no signal is supplied', async () => {
    vi.useFakeTimers();
    await expect(runNewsPublicationCycle('worker-1')).resolves.toBe(0);
    await runNewsPublicationWorker({ once: true });
    expect(fixture.db.select).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(fixture.end).toHaveBeenCalledOnce();
  });
});
