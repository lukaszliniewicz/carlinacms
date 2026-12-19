import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Admission control for the API's idempotency envelope.
 *
 * An envelope holds one pooled connection for its whole transaction, and a
 * guarded service inside it takes a second one for its own transaction. Left
 * unbounded, enough concurrent envelopes take every connection while each
 * waits for another to run: the pool hangs for good, and no lock timeout ever
 * fires, because none of the waiters has reached its lock.
 *
 * So an envelope waits here first, in memory and holding nothing, for one of
 * `limit` slots. The slot is taken before the envelope asks the pool for a
 * connection and given back after its transaction has ended, on every path.
 * A waiter that waits too long is refused, and the caller answers a retryable
 * `busy`.
 *
 * A slot also carries the connection budget for work inside it: the envelope
 * holds one connection itself, so at most one further connection may be
 * checked out for a nested named lock. That allowance lives on the slot, so
 * concurrent sibling calls share it and a third checkout is refused before it
 * reaches the pool.
 */

/** How long a request may wait for a slot before it is refused. */
export const API_WRITE_ADMISSION_WAIT_MS = 15_000;

/**
 * The largest delay `setTimeout` schedules faithfully. A larger one wraps and
 * fires almost at once in Node, so a wait is refused rather than shortened.
 */
export const API_WRITE_ADMISSION_MAX_WAIT_MS = 2_147_483_647;

export class WriteAdmissionTimeoutError extends Error {
  constructor(readonly waitMs: number) {
    super(`No admission slot was free within ${waitMs} ms.`);
    this.name = 'WriteAdmissionTimeoutError';
  }
}

/**
 * The caller's request was aborted before a slot was granted, so nothing ran.
 * It is its own class rather than the abort reason, which a caller may set to
 * anything (`abort(null)`, `abort(NaN)`): the envelope recognises the class
 * instead of comparing reasons, and the reason remains available as `cause`.
 */
export class WriteAdmissionAbortedError extends Error {
  constructor(readonly reason: unknown) {
    super('The request was aborted while waiting for an admission slot.', {
      cause: reason
    });
    this.name = 'WriteAdmissionAbortedError';
  }
}

/**
 * An envelope was entered inside another one. The inner call would wait for a
 * slot its own call chain is holding, so it is refused at once: the work
 * belongs in the outer operation.
 */
export class WriteAdmissionReentryError extends Error {
  constructor() {
    super(
      'An idempotency envelope was entered inside another one. Run the work in the outer operation instead of nesting an envelope inside it.'
    );
    this.name = 'WriteAdmissionReentryError';
  }
}

/** The state an admitted slot carries through its async call chain. */
interface AdmittedSlot {
  /** Whether the one nested named-lock checkout is outstanding. */
  nestedLockCheckout: boolean;
}

/**
 * Marks the async call chain of work running in an admitted slot, across
 * every admission instance: an envelope inside an envelope is refused, and
 * `named-lock` lets a lock nest only here, within its checkout allowance.
 */
const inSlot = new AsyncLocalStorage<AdmittedSlot>();

/**
 * Whether the current call chain runs inside an admitted envelope. Only an
 * admitted envelope may hold one pooled connection while it asks for
 * another: the admission limit keeps a connection free for it.
 */
export function insideAdmittedWrite(): boolean {
  return inSlot.getStore() !== undefined;
}

/**
 * Takes the slot's one nested named-lock checkout, or returns undefined when
 * it is already outstanding or the call chain is not in an admitted slot.
 * The returned function gives the allowance back and is safe to call twice.
 * A caller refuses the second concurrent or deeper checkout before it asks
 * the pool for a connection.
 */
export function claimNestedLockCheckout(): (() => void) | undefined {
  const slot = inSlot.getStore();
  if (!slot || slot.nestedLockCheckout) return undefined;
  slot.nestedLockCheckout = true;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    slot.nestedLockCheckout = false;
  };
}

const abortFailure = (signal: AbortSignal) =>
  new WriteAdmissionAbortedError(signal.reason);

/**
 * `K = max(1, floor(poolSize / 2))`, and never more than `poolSize - 1` when
 * the pool has two connections or more: at least one connection stays free
 * for the guarded work an admitted envelope runs inside itself.
 */
export function writeAdmissionLimit(poolSize: number): number {
  if (!Number.isInteger(poolSize) || poolSize < 1)
    throw new RangeError(
      `The pool size must be a positive integer, not ${poolSize}.`
    );
  const half = Math.max(1, Math.floor(poolSize / 2));
  return Math.min(half, Math.max(1, poolSize - 1));
}

type Release = () => void;

interface Waiter {
  settled: boolean;
  /** The monotonic instant (`performance.now()`) this waiter is too late at. */
  readonly deadline: number;
  readonly resolve: (release: Release) => void;
  readonly reject: (error: unknown) => void;
  timer?: ReturnType<typeof setTimeout>;
  stopListening?: () => void;
}

export interface WriteAdmissionOptions {
  readonly limit: number;
  readonly waitMs?: number;
}

/**
 * A FIFO limit on concurrent envelopes. `withSlot` runs its work while
 * holding a slot and gives the slot back when the work settles, however it
 * settles. A caller may pass a signal; an aborted waiter leaves the queue
 * without taking a slot, and a slot handed over at the same moment stays with
 * the caller that received it, which releases it as usual.
 */
export function createWriteAdmission({
  limit,
  waitMs = API_WRITE_ADMISSION_WAIT_MS
}: WriteAdmissionOptions) {
  if (!Number.isInteger(limit) || limit < 1)
    throw new RangeError(
      `The admission limit must be a positive integer, not ${limit}.`
    );
  if (
    !Number.isFinite(waitMs) ||
    waitMs < 1 ||
    waitMs > API_WRITE_ADMISSION_MAX_WAIT_MS
  )
    throw new RangeError(
      `The admission wait must be between 1 and ${API_WRITE_ADMISSION_MAX_WAIT_MS} milliseconds, not ${waitMs}.`
    );
  let active = 0;
  const waiting: Waiter[] = [];

  const releaseOnce = (): Release => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      handOver();
    };
  };

  /**
   * The slot of a finished holder goes straight to the first waiter still
   * waiting, without becoming free in between: a waiter already refused (its
   * timer fired, or its request aborted) is skipped, and so is one whose
   * deadline has passed while the event loop delayed its timer. When none is
   * left the slot is given back.
   */
  function handOver() {
    while (waiting.length) {
      const waiter = waiting.shift()!;
      if (waiter.settled) continue;
      if (performance.now() >= waiter.deadline) {
        // The timer callback is not the deadline: a busy event loop can delay
        // it past the wait, so the deadline is checked here too.
        settle(waiter);
        waiter.reject(new WriteAdmissionTimeoutError(waitMs));
        continue;
      }
      settle(waiter);
      waiter.resolve(releaseOnce());
      return;
    }
    active -= 1;
  }

  function settle(waiter: Waiter) {
    waiter.settled = true;
    if (waiter.timer) clearTimeout(waiter.timer);
    waiter.stopListening?.();
  }

  function abandon(waiter: Waiter, error: unknown) {
    if (waiter.settled) return;
    settle(waiter);
    const index = waiting.indexOf(waiter);
    if (index !== -1) waiting.splice(index, 1);
    waiter.reject(error);
  }

  function admit(signal?: AbortSignal): Promise<Release> {
    if (signal?.aborted) return Promise.reject(abortFailure(signal));
    if (active < limit) {
      active += 1;
      return Promise.resolve(releaseOnce());
    }
    return new Promise<Release>((resolve, reject) => {
      const waiter: Waiter = {
        settled: false,
        deadline: performance.now() + waitMs,
        resolve,
        reject
      };
      waiter.timer = setTimeout(
        () => abandon(waiter, new WriteAdmissionTimeoutError(waitMs)),
        waitMs
      );
      if (signal) {
        const onAbort = () => abandon(waiter, abortFailure(signal));
        signal.addEventListener('abort', onAbort, { once: true });
        waiter.stopListening = () =>
          signal.removeEventListener('abort', onAbort);
      }
      waiting.push(waiter);
    });
  }

  async function withSlot<T>(
    work: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    if (inSlot.getStore()) throw new WriteAdmissionReentryError();
    const release = await admit(signal);
    try {
      return await inSlot.run({ nestedLockCheckout: false }, work);
    } finally {
      release();
    }
  }

  return { limit, withSlot };
}

export type WriteAdmission = ReturnType<typeof createWriteAdmission>;
