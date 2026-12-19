import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_WRITE_ADMISSION_MAX_WAIT_MS,
  API_WRITE_ADMISSION_WAIT_MS,
  createWriteAdmission,
  WriteAdmissionAbortedError,
  WriteAdmissionReentryError,
  WriteAdmissionTimeoutError,
  writeAdmissionLimit
} from '@carlinacms/sveltekit/server/db/write-admission';

// The idempotency envelope holds one pooled connection for its whole
// transaction and the guarded work inside it takes a second one. Admission
// control bounds how many envelopes run at once, so that a connection is
// always left for the work inside one. These tests hold the module to the
// limit, the wait, and the release on every exit.

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** The rejection of a captured outcome, or undefined when it fulfilled. */
function failureOf(outcome: { value: string } | { error: unknown }): unknown {
  return 'error' in outcome ? outcome.error : undefined;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('writeAdmissionLimit', () => {
  it('sizes the limit from the pool and keeps a connection free', () => {
    const limits = [2, 3, 4, 5, 10, 50].map(writeAdmissionLimit);
    expect(limits).toEqual([1, 1, 2, 2, 5, 25]);
    for (const poolSize of [2, 3, 4, 5, 10, 50])
      expect(writeAdmissionLimit(poolSize)).toBeLessThan(poolSize);
  });

  it('refuses a pool that cannot have a connection', () => {
    expect(() => writeAdmissionLimit(0)).toThrow(RangeError);
    expect(() => writeAdmissionLimit(1.5)).toThrow(RangeError);
  });
});

describe('createWriteAdmission', () => {
  it('runs one slot at a time, in the order the requests arrived', async () => {
    const admission = createWriteAdmission({ limit: 1 });
    const order: string[] = [];
    const first = admission.withSlot(async () => {
      order.push('first:start');
      await sleep(30);
      order.push('first:end');
    });
    await sleep(5);
    const second = admission.withSlot(async () => {
      order.push('second');
    });
    const third = admission.withSlot(async () => {
      order.push('third');
    });
    await Promise.all([first, second, third]);
    expect(order).toEqual(['first:start', 'first:end', 'second', 'third']);
  });

  it('never runs more work at once than its limit', async () => {
    const admission = createWriteAdmission({ limit: 2 });
    let running = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        admission.withSlot(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await sleep(10);
          running -= 1;
        })
      )
    );
    expect(peak).toBe(2);
    expect(running).toBe(0);
  });

  it('gives the slot back when the work throws', async () => {
    const admission = createWriteAdmission({ limit: 1 });
    await expect(
      admission.withSlot(async () => {
        throw new Error('The work failed.');
      })
    ).rejects.toThrow('The work failed.');
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('refuses a waiter after the wait, without losing the held slot', async () => {
    vi.useFakeTimers();
    const admission = createWriteAdmission({ limit: 1 });
    const held = deferred();
    const holder = admission.withSlot(() => held.promise);
    const waited = admission.withSlot(async () => 'never');
    const settled = vi.fn();
    void waited.then(settled, settled);
    await vi.advanceTimersByTimeAsync(API_WRITE_ADMISSION_WAIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const failure = await waited.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteAdmissionTimeoutError);
    expect((failure as WriteAdmissionTimeoutError).waitMs).toBe(
      API_WRITE_ADMISSION_WAIT_MS
    );
    held.resolve();
    await holder;
    // The refused waiter held nothing, and the holder's slot is free again.
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('hands a slot to a waiter when the release lands before its timer', async () => {
    vi.useFakeTimers();
    const admission = createWriteAdmission({ limit: 1 });
    const held = deferred();
    const holder = admission.withSlot(() => held.promise);
    const waiter = admission.withSlot(async () => 'handed');
    await vi.advanceTimersByTimeAsync(0);
    held.resolve();
    await holder;
    // The timer would have fired by now, so the waiter kept the slot.
    await vi.advanceTimersByTimeAsync(API_WRITE_ADMISSION_WAIT_MS);
    await expect(waiter).resolves.toBe('handed');
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('does not leak a slot when the timer fires before the release', async () => {
    vi.useFakeTimers();
    const admission = createWriteAdmission({ limit: 1 });
    const held = deferred();
    const holder = admission.withSlot(() => held.promise);
    const waiter = admission
      .withSlot(async () => 'never')
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
    await vi.advanceTimersByTimeAsync(API_WRITE_ADMISSION_WAIT_MS);
    expect(failureOf(await waiter)).toBeInstanceOf(WriteAdmissionTimeoutError);
    held.resolve();
    await holder;
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('lets an aborted waiter leave without taking a slot', async () => {
    const admission = createWriteAdmission({ limit: 1 });
    const held = deferred();
    const holder = admission.withSlot(() => held.promise);
    const controller = new AbortController();
    const waiter = admission.withSlot(async () => 'never', controller.signal);
    const outcome = waiter.then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    controller.abort(new Error('The client went away.'));
    const failure = failureOf(await outcome);
    expect(failure).toBeInstanceOf(WriteAdmissionAbortedError);
    expect((failure as WriteAdmissionAbortedError).cause).toEqual(
      new Error('The client went away.')
    );
    held.resolve();
    await holder;
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('refuses an already-aborted request without taking a slot', async () => {
    const admission = createWriteAdmission({ limit: 1 });
    const controller = new AbortController();
    controller.abort();
    const work = vi.fn(async () => 'never');
    await expect(admission.withSlot(work, controller.signal)).rejects.toThrow();
    expect(work).not.toHaveBeenCalled();
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('refuses a wait that Node cannot schedule faithfully', () => {
    expect(() =>
      createWriteAdmission({
        limit: 1,
        waitMs: API_WRITE_ADMISSION_MAX_WAIT_MS + 1
      })
    ).toThrow(RangeError);
    expect(() =>
      createWriteAdmission({ limit: 1, waitMs: 2_147_483_648 })
    ).toThrow(RangeError);
    expect(() =>
      createWriteAdmission({
        limit: 1,
        waitMs: API_WRITE_ADMISSION_MAX_WAIT_MS
      })
    ).not.toThrow();
  });

  it.each([
    ['null', null],
    ['NaN', Number.NaN],
    ['an AbortError', new DOMException('The client went away.', 'AbortError')]
  ])(
    'identifies an admission cancellation whose reason is %s',
    async (_label, reason) => {
      const admission = createWriteAdmission({ limit: 1 });
      const held = deferred();
      const holder = admission.withSlot(() => held.promise);
      const controller = new AbortController();
      const waiter = admission.withSlot(async () => 'never', controller.signal);
      const outcome = waiter.then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
      controller.abort(reason);
      const failure = failureOf(await outcome);
      expect(failure).toBeInstanceOf(WriteAdmissionAbortedError);
      // The reason stays available, however unusual it is, but the class is
      // what the envelope recognises.
      expect((failure as WriteAdmissionAbortedError).cause).toBe(reason);
      held.resolve();
      await holder;
      await expect(admission.withSlot(async () => 'next')).resolves.toBe(
        'next'
      );
    }
  );

  it('refuses an already-aborted request with no reason as the same class', async () => {
    const admission = createWriteAdmission({ limit: 1 });
    const controller = new AbortController();
    controller.abort(null);
    const work = vi.fn(async () => 'never');
    const failure = await admission
      .withSlot(work, controller.signal)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteAdmissionAbortedError);
    expect((failure as WriteAdmissionAbortedError).cause).toBeNull();
    expect(work).not.toHaveBeenCalled();
  });

  it('refuses a waiter whose deadline passed before the slot was handed over', async () => {
    vi.useFakeTimers();
    // The callback is delayed past the deadline, as a busy event loop does:
    // time moves, but the timer does not fire.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    const admission = createWriteAdmission({ limit: 1, waitMs: 100 });
    const held = deferred();
    const holder = admission.withSlot(() => held.promise);
    const waiter = admission
      .withSlot(async () => 'never')
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
    clock.mockReturnValue(150);
    held.resolve();
    await holder;
    const failure = failureOf(await waiter);
    expect(failure).toBeInstanceOf(WriteAdmissionTimeoutError);
    expect((failure as WriteAdmissionTimeoutError).waitMs).toBe(100);
    clock.mockRestore();
    // The slot went back instead of being lost with the expired waiter.
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });

  it('refuses an envelope entered inside another one, at once', async () => {
    const admission = createWriteAdmission({ limit: 1, waitMs: 60_000 });
    const started = Date.now();
    const failure = await admission
      .withSlot(() => admission.withSlot(async () => 'inner'))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteAdmissionReentryError);
    // The inner call threw instead of waiting for the slot it would never get.
    expect(Date.now() - started).toBeLessThan(1_000);
    // The outer slot was given back on the way out.
    await expect(admission.withSlot(async () => 'next')).resolves.toBe('next');
  });
});
