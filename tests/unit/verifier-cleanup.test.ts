import { describe, expect, it } from 'vitest';
import { finishVerification } from '../../scripts/verifier-cleanup.mjs';

async function captureThrown(operation: () => Promise<void>): Promise<unknown> {
  let didThrow = false;
  let thrown: unknown;
  try {
    await operation();
  } catch (error) {
    didThrow = true;
    thrown = error;
  }
  expect(didThrow).toBe(true);
  return thrown;
}

describe('finishVerification', () => {
  it('runs cleanup before every closer and resolves when all succeed', async () => {
    const calls: string[] = [];

    await expect(
      finishVerification({
        cleanup: async () => {
          calls.push('cleanup');
        },
        close: [
          async () => {
            calls.push('first closer');
          },
          async () => {
            calls.push('second closer');
          }
        ]
      })
    ).resolves.toBeUndefined();

    expect(calls).toEqual(['cleanup', 'first closer', 'second closer']);
  });

  it('preserves the primary failure identity and still cleans up and closes', async () => {
    const primary = new Error('verification failed');
    const calls: string[] = [];

    const thrown = await captureThrown(() =>
      finishVerification({
        failure: { error: primary },
        cleanup: async () => {
          calls.push('cleanup');
        },
        close: [
          async () => {
            calls.push('first closer');
          },
          async () => {
            calls.push('second closer');
          }
        ]
      })
    );

    expect(thrown).toBe(primary);
    expect(calls).toEqual(['cleanup', 'first closer', 'second closer']);
  });

  it('throws the cleanup failure itself when cleanup is the only failure', async () => {
    const cleanupFailure = new Error('cleanup failed');
    let closed = false;

    const thrown = await captureThrown(() =>
      finishVerification({
        cleanup: async () => {
          throw cleanupFailure;
        },
        close: [
          async () => {
            closed = true;
          }
        ]
      })
    );

    expect(thrown).toBe(cleanupFailure);
    expect(closed).toBe(true);
  });

  it('throws the closer failure itself when it is the only failure', async () => {
    const closeFailure = new Error('close failed');

    const thrown = await captureThrown(() =>
      finishVerification({
        cleanup: async () => {},
        close: [
          async () => {
            throw closeFailure;
          }
        ]
      })
    );

    expect(thrown).toBe(closeFailure);
  });

  it('attempts later closers after a synchronous closer throw', async () => {
    const closeFailure = new Error('synchronous close failed');
    let laterCloserRan = false;
    const synchronousCloser: () => Promise<void> = () => {
      throw closeFailure;
    };

    const thrown = await captureThrown(() =>
      finishVerification({
        cleanup: async () => {},
        close: [
          synchronousCloser,
          async () => {
            laterCloserRan = true;
          }
        ]
      })
    );

    expect(thrown).toBe(closeFailure);
    expect(laterCloserRan).toBe(true);
  });

  it('aggregates cleanup and closer failures in order with the first as cause', async () => {
    const cleanupFailure = new Error('cleanup failed');
    const firstCloseFailure = new Error('first close failed');
    const secondCloseFailure = new Error('second close failed');

    const thrown = await captureThrown(() =>
      finishVerification({
        cleanup: async () => {
          throw cleanupFailure;
        },
        close: [
          async () => {
            throw firstCloseFailure;
          },
          async () => {
            throw secondCloseFailure;
          }
        ]
      })
    );

    if (!(thrown instanceof AggregateError)) {
      throw new Error('Expected aggregate cleanup and closer failures.');
    }
    expect(thrown.message).toBe('Database verification or cleanup failed.');
    expect(thrown.cause).toBe(cleanupFailure);
    expect(thrown.errors).toEqual([
      cleanupFailure,
      firstCloseFailure,
      secondCloseFailure
    ]);
  });

  it('preserves undefined and zero as primary failure values', async () => {
    for (const value of [undefined, 0]) {
      const thrown = await captureThrown(() =>
        finishVerification({
          failure: { error: value },
          cleanup: async () => {},
          close: []
        })
      );

      expect(thrown).toBe(value);
    }
  });

  it('preserves undefined and zero as cleanup failure values', async () => {
    for (const value of [undefined, 0]) {
      const thrown = await captureThrown(() =>
        finishVerification({
          cleanup: async () => {
            throw value;
          },
          close: []
        })
      );

      expect(thrown).toBe(value);
    }
  });

  it('aggregates the primary, cleanup, and both closer failures in order', async () => {
    const primary = new Error('verification failed');
    const cleanupFailure = new Error('cleanup failed');
    const firstCloseFailure = new Error('first close failed');
    const secondCloseFailure = new Error('second close failed');

    const thrown = await captureThrown(() =>
      finishVerification({
        failure: { error: primary },
        cleanup: async () => {
          throw cleanupFailure;
        },
        close: [
          async () => {
            throw firstCloseFailure;
          },
          async () => {
            throw secondCloseFailure;
          }
        ]
      })
    );

    if (!(thrown instanceof AggregateError)) {
      throw new Error('Expected aggregate verification and cleanup failures.');
    }
    expect(thrown.message).toBe('Database verification or cleanup failed.');
    expect(thrown.cause).toBe(primary);
    expect(thrown.errors).toEqual([
      primary,
      cleanupFailure,
      firstCloseFailure,
      secondCloseFailure
    ]);
  });
});
