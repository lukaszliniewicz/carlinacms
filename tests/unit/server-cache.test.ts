import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  invalidateServerCache,
  memoizeServer,
  serverCacheSize
} from '@carlinacms/sveltekit/server/server-cache';

describe('bounded server cache', () => {
  beforeEach(() => {
    invalidateServerCache();
    vi.useRealTimers();
  });

  it('deduplicates concurrent and repeated loads until expiry', async () => {
    vi.useFakeTimers();
    const loader = vi.fn(async () => 'value');
    expect(
      await Promise.all([
        memoizeServer('a', 1000, loader),
        memoizeServer('a', 1000, loader)
      ])
    ).toEqual(['value', 'value']);
    expect(loader).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    expect(await memoizeServer('a', 1000, loader)).toBe('value');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('evicts rejected work and supports prefix invalidation', async () => {
    await expect(
      memoizeServer('settings:en', 1000, async () => {
        throw new Error('nope');
      })
    ).rejects.toThrow('nope');
    await memoizeServer('settings:en', 1000, async () => 'ok');
    await memoizeServer('navigation:en', 1000, async () => 'ok');
    invalidateServerCache('settings:');
    expect(serverCacheSize()).toBe(1);
  });
});
