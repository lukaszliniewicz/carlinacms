import { describe, expect, it } from 'vitest';
import { SlidingWindowLimit } from '@carlinacms/sveltekit/server/sliding-window-limit';

describe('SlidingWindowLimit', () => {
  it('limits within the window and expires retained keys', () => {
    const limit = new SlidingWindowLimit(1_000, 2);
    expect(limit.record('client', 0).allowed).toBe(true);
    expect(limit.record('client', 100).allowed).toBe(true);
    expect(limit.record('client', 200).allowed).toBe(false);
    limit.prune(1_101);
    expect(limit.size).toBe(0);
    expect(limit.record('client', 1_101).allowed).toBe(true);
  });

  it('bounds unique retained keys', () => {
    const limit = new SlidingWindowLimit(10_000, 2, 2);
    limit.record('first', 0);
    limit.record('second', 1);
    limit.record('third', 2);
    expect(limit.size).toBe(2);
  });
});
