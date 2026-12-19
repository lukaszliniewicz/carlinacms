import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => {
  const updates: Array<Record<string, unknown>> = [];
  let selectCalls = 0;
  const db = {
    select: vi.fn(() => {
      selectCalls += 1;
      // One due schedule on the first poll, none on any later one: a cycle
      // that keeps looping after the hand-back shows as a second select.
      const candidates = selectCalls === 1 ? [{ id: 'schedule-1' }] : [];
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => candidates
              })
            })
          })
        })
      };
    }),
    update: vi.fn(() => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          updates.push(values);
          return [{ affectedRows: 1 }];
        }
      })
    }))
  };
  return {
    db,
    updates,
    selectCalls: () => selectCalls,
    reset: () => {
      updates.length = 0;
      selectCalls = 0;
    }
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: fixture.db,
  pool: null
}));
vi.mock('@carlinacms/sveltekit/server/site-workers', () => ({
  inlineWorkersActive: () => false
}));
vi.mock('@carlinacms/sveltekit/server/content/redirect-lock', async () => {
  const { NamedLockTimeoutError } =
    await import('@carlinacms/sveltekit/server/db/named-lock');
  return {
    redirectGuardedTransaction: async () => {
      throw new NamedLockTimeoutError('carlinacms:redirects:guard');
    }
  };
});

vi.resetModules();
const { runPagePublicationCycle } =
  await import('@carlinacms/sveltekit/server/page-publication-worker');

// A short spell of redirect-guard contention is not a failed publication.
// Waiting out the guard's own timeout must not cost the schedule its
// 15-minute lease: the worker hands the claim back and polls again.
describe('the page publication worker under guard contention', () => {
  beforeEach(() => {
    fixture.reset();
    vi.clearAllMocks();
  });

  it('hands the claim back at once when the redirect guard times out', async () => {
    const processed = await runPagePublicationCycle('worker-1', {
      kinds: ['standard']
    });
    expect(processed).toBe(0);
    // The claim, then the hand-back, and nothing else.
    expect(fixture.updates).toHaveLength(2);
    expect(fixture.updates[0]).toMatchObject({
      claimedBy: 'worker-1',
      claimedAt: expect.any(Date)
    });
    expect(fixture.updates[1]).toMatchObject({
      claimedAt: null,
      claimedBy: null,
      error: null
    });
    // It left the cycle instead of re-claiming the same schedule at once.
    expect(fixture.selectCalls()).toBe(1);
  });
});
