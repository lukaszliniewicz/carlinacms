import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  createInMemoryDurableWorkStore,
  DurableWorkCollisionError,
  DurableWorkDeferral,
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  durableWorkFailure,
  durablePayloadHash,
  mergeDurableWorkHandlerRegistries,
  type DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';

function fixture(now: Date) {
  return {
    owner: 'booking',
    topic: 'payment.confirmed',
    payload: { payment: { id: 'pay_1' }, amount: 100 },
    deduplicationKey: 'payment:pay_1',
    maxAttempts: 2,
    availableAt: now,
    retentionExpiresAt: new Date('2027-08-21T00:00:00.000Z'),
    payloadClassification: 'personal'
  } as const;
}

describe('durable work canonical payloads', () => {
  it('hashes JSON deterministically regardless of object key order', () => {
    expect(canonicalJson({ z: [true, null], a: { c: 2, b: 1 } })).toBe(
      '{"a":{"b":1,"c":2},"z":[true,null]}'
    );
    expect(durablePayloadHash({ b: 2, a: 1 })).toBe(
      durablePayloadHash({ a: 1, b: 2 })
    );
  });

  it('rejects cyclic, non-finite, and unsupported values', () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => canonicalJson(cycle as never)).toThrow(/cyclic/);
    expect(() => canonicalJson({ value: Number.NaN } as never)).toThrow(
      /non-finite/
    );
    expect(() => canonicalJson({ value: undefined } as never)).toThrow(
      /unsupported/
    );
  });

  it('persists only deliberate safe failure diagnostics', () => {
    const secret = 'customer@example.test stripe_secret=super-secret';
    expect(durableWorkFailure(new Error(secret))).toEqual({
      code: 'handler_failed',
      diagnostic: 'The handler failed without a safe diagnostic.'
    });
    expect(
      durableWorkFailure(new DurableWorkHandlerError('handler_unavailable'))
    ).toEqual({
      code: 'handler_unavailable',
      diagnostic:
        'No registered handler is available for this durable-work topic.'
    });
    expect(new DurableWorkHandlerError('handler_failed').retryable).toBe(true);
    expect(
      new DurableWorkHandlerError('handler_failed', { retryable: false })
        .retryable
    ).toBe(false);
  });
});

describe('durable work handler registries', () => {
  const firstHandler = async () => undefined;
  const secondHandler = async () => undefined;

  it('merges unique registries, including an empty input, for worker lookup', () => {
    const empty = mergeDurableWorkHandlerRegistries();
    expect(Object.getPrototypeOf(empty)).toBeNull();
    expect(Reflect.ownKeys(empty)).toEqual([]);

    const first: DurableWorkHandlerRegistry = Object.freeze({
      'booking:payment.confirmed': firstHandler
    });
    const second: DurableWorkHandlerRegistry = Object.freeze({
      'crm:contact.created': secondHandler
    });
    const merged = mergeDurableWorkHandlerRegistries(first, second);

    expect(merged['booking:payment.confirmed']).toBe(firstHandler);
    expect(merged['crm:contact.created']).toBe(secondHandler);
    const job = { owner: 'booking', topic: 'payment.confirmed' };
    expect(merged[`${job.owner}:${job.topic}`]).toBe(firstHandler);
  });

  it('rejects invalid keys without exposing handler values', () => {
    const secretHandler = 'handler body containing a secret';
    expect(() =>
      mergeDurableWorkHandlerRegistries({
        'Booking:payment.confirmed': firstHandler
      } as DurableWorkHandlerRegistry)
    ).toThrow('registries[0] contains an invalid durable-work handler key.');
    expect(() =>
      mergeDurableWorkHandlerRegistries({
        'booking:payment:confirmed': firstHandler
      } as DurableWorkHandlerRegistry)
    ).toThrow('registries[0] contains an invalid durable-work handler key.');
    expect(() =>
      mergeDurableWorkHandlerRegistries({
        'booking:payment.confirmed': secretHandler
      } as unknown as DurableWorkHandlerRegistry)
    ).toThrow('registries[0].booking:payment.confirmed must be callable.');
    try {
      mergeDurableWorkHandlerRegistries({
        'booking:payment.confirmed': secretHandler
      } as unknown as DurableWorkHandlerRegistry);
      throw new Error('Expected non-callable handler validation to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).not.toContain(secretHandler);
    }
  });

  it('rejects duplicate keys even when the handler reference is identical', () => {
    const registry: DurableWorkHandlerRegistry = {
      'booking:payment.confirmed': firstHandler
    };
    expect(() => mergeDurableWorkHandlerRegistries(registry, registry)).toThrow(
      'Duplicate durable-work handler key "booking:payment.confirmed".'
    );
    expect(() =>
      mergeDurableWorkHandlerRegistries(registry, {
        'booking:payment.confirmed': firstHandler
      })
    ).toThrow(
      'Duplicate durable-work handler key "booking:payment.confirmed".'
    );
  });

  it('rejects dangerous prototype keys', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const registry = Object.create(null) as Record<string, unknown>;
      Object.defineProperty(registry, key, {
        configurable: true,
        enumerable: true,
        value: firstHandler,
        writable: true
      });
      expect(() =>
        mergeDurableWorkHandlerRegistries(
          registry as DurableWorkHandlerRegistry
        )
      ).toThrow('registries[0] contains an invalid durable-work handler key.');
    }
  });

  it('returns an immutable exact registry', () => {
    const merged = mergeDurableWorkHandlerRegistries({
      'booking:payment.confirmed': firstHandler
    });

    expect(Object.isFrozen(merged)).toBe(true);
    expect(Object.getPrototypeOf(merged)).toBeNull();
    expect(Reflect.ownKeys(merged)).toEqual(['booking:payment.confirmed']);
    expect(
      Object.getOwnPropertyDescriptor(merged, 'booking:payment.confirmed')
    ).toMatchObject({
      configurable: false,
      enumerable: true,
      writable: false,
      value: firstHandler
    });
    expect(() =>
      Object.defineProperty(merged, 'crm:contact.created', {
        value: secondHandler
      })
    ).toThrow(TypeError);
  });
});

describe('durable inbox/outbox delivery invariants', () => {
  it('deduplicates exact work and fails closed on a key collision', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const first = store.enqueue(fixture(now));
    expect(store.enqueue(fixture(now))).toMatchObject({
      duplicate: true,
      job: { id: first.job.id }
    });
    expect(() =>
      store.enqueue({
        ...fixture(now),
        payload: { payment: { id: 'pay_2' }, amount: 100 }
      })
    ).toThrow(DurableWorkCollisionError);
    expect(() =>
      store.enqueue({ ...fixture(now), payloadClassification: 'restricted' })
    ).toThrow(DurableWorkCollisionError);
    expect(() =>
      store.enqueue({ ...fixture(now), owner: 'booking:unsafe' })
    ).toThrow(/identifier/);
    expect(() =>
      store.enqueue({
        ...fixture(now),
        payloadClassification: 'public' as never
      })
    ).toThrow(/payloadClassification/);
  });

  it('rejects an already-expired retention deadline even when work is available earlier', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    expect(() =>
      store.enqueue({
        ...fixture(now),
        availableAt: new Date('2026-08-20T10:00:00.000Z'),
        retentionExpiresAt: new Date('2026-08-20T11:00:00.000Z')
      })
    ).toThrow(/trusted runtime time/);
    expect(() =>
      store.receive({
        source: 'stripe',
        externalEventId: 'evt_stale',
        eventType: 'stale',
        payload: { id: 'evt_stale' },
        payloadClassification: 'restricted',
        retentionExpiresAt: new Date('2026-08-20T11:00:00.000Z'),
        work: fixture(now)
      })
    ).toThrow(/trusted runtime time/);
  });

  it('uses an immutable trusted time for default availability and retention admission', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const retentionExpiresAt = new Date('2026-08-21T11:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const result = store.enqueue({
      ...fixture(now),
      availableAt: undefined,
      retentionExpiresAt
    });
    expect(result.job.availableAt).toEqual(now);

    now.setUTCFullYear(2030);
    retentionExpiresAt.setUTCFullYear(2030);
    expect(result.job.availableAt).toEqual(
      new Date('2026-08-21T10:00:00.000Z')
    );
    expect(result.job.retentionExpiresAt).toEqual(
      new Date('2026-08-21T11:00:00.000Z')
    );

    const invalidClockStore = createInMemoryDurableWorkStore(
      () => new Date(Number.NaN)
    );
    expect(() =>
      invalidClockStore.enqueue({
        ...fixture(new Date('2026-08-21T10:00:00.000Z')),
        availableAt: undefined
      })
    ).toThrow(/runtime\.now\(\).*valid date/);
  });

  it('records one provider receipt and normalized job, while replay collisions fail closed', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const input = {
      source: 'stripe',
      externalEventId: 'evt_1',
      eventType: 'payment_intent.succeeded',
      payload: { id: 'evt_1' },
      payloadClassification: 'restricted',
      retentionExpiresAt: new Date('2027-08-21T00:00:00.000Z'),
      work: fixture(now)
    } as const;
    const first = store.receive(input);
    expect(first.duplicate).toBe(false);
    expect(first.job?.inboxReceiptId).toBe(first.receipt.id);
    expect(store.receive(input)).toMatchObject({ duplicate: true, job: null });
    expect(() =>
      store.receive({ ...input, payload: { id: 'evt_1', altered: true } })
    ).toThrow(DurableWorkCollisionError);
    expect(() =>
      store.receive({ ...input, payloadClassification: 'personal' })
    ).toThrow(DurableWorkCollisionError);
  });

  it('claims once, recovers expired leases after restart, and rejects a stale worker completion', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    store.enqueue(fixture(now));
    const first = store.claim('worker-a', 1_000)!;
    expect(store.claim('worker-b', 1_000)).toBeNull();
    now = new Date('2026-08-21T10:00:01.001Z');
    const reclaimed = store.claim('worker-b', 1_000)!;
    expect(reclaimed.id).toBe(first.id);
    expect(reclaimed.attempts).toBe(2);
    expect(() => store.complete(first, 'worker-a')).toThrow(
      DurableWorkLeaseLostError
    );
  });

  it('does not let an expired owner renew, complete, or reschedule work', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    store.enqueue(fixture(now));
    const claimed = store.claim('worker-a', 1_000)!;
    now = new Date('2026-08-21T10:00:01.000Z');
    expect(() => store.renew(claimed, 'worker-a')).toThrow(
      DurableWorkLeaseLostError
    );
    expect(() => store.complete(claimed, 'worker-a')).toThrow(
      DurableWorkLeaseLostError
    );
    expect(store.fail(claimed, 'worker-a', new Error('too late'))).toBe(false);
    expect(store.getJob(claimed.id)).toMatchObject({
      status: 'processing',
      attempts: 1
    });
  });

  it('rejects the linked receipt when an exhausted lease expires', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const received = store.receive({
      source: 'stripe',
      externalEventId: 'evt_expired',
      eventType: 'processing',
      payload: { id: 'evt_expired' },
      payloadClassification: 'restricted',
      retentionExpiresAt: new Date('2027-08-21T00:00:00.000Z'),
      work: { ...fixture(now), maxAttempts: 1 }
    });
    store.claim('worker-a', 1_000);
    now = new Date('2026-08-21T10:00:01.000Z');
    expect(store.claim('worker-b')).toBeNull();
    expect(store.getJob(received.job!.id)).toMatchObject({ status: 'dead' });
    expect(store.getReceipt(received.receipt.id)).toMatchObject({
      status: 'rejected'
    });
  });

  it("waits at a handler's request without spending attempts, until retention ends", () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    store.enqueue(fixture(now));
    for (let round = 0; round < 5; round += 1) {
      const claimed = store.claim('worker-a')!;
      expect(claimed.attempts).toBe(1);
      store.defer(claimed, 'worker-a', new DurableWorkDeferral(60_000));
      expect(store.getJob(claimed.id)).toMatchObject({
        status: 'queued',
        attempts: 0,
        leaseToken: null,
        lastErrorCode: null
      });
      expect(store.claim('worker-a')).toBeNull();
      now = new Date(now.getTime() + 60_000);
    }
    const stale = store.claim('worker-a')!;
    now = new Date(now.getTime() + 10 * 60_000);
    expect(() =>
      store.defer(stale, 'worker-a', new DurableWorkDeferral(1))
    ).toThrow(DurableWorkLeaseLostError);
    now = new Date('2027-08-21T00:00:00.000Z');
    expect(store.claim('worker-a')).toBeNull();
    expect(store.getJob(stale.id)).toMatchObject({
      status: 'dead',
      lastErrorCode: 'retention_expired'
    });
  });

  it('bounds how long a handler may ask to wait', () => {
    for (const delay of [0, -1, 1.5, Number.NaN, 8 * 24 * 60 * 60_000])
      expect(() => new DurableWorkDeferral(delay)).toThrow(RangeError);
  });

  it('backs off deterministically, dead-letters at the attempt limit, and resolves linked inboxes', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const received = store.receive({
      source: 'stripe',
      externalEventId: 'evt_2',
      eventType: 'failed',
      payload: { id: 'evt_2' },
      payloadClassification: 'restricted',
      retentionExpiresAt: new Date('2027-08-21T00:00:00.000Z'),
      work: fixture(now)
    });
    const first = store.claim('worker-a')!;
    expect(
      store.fail(first, 'worker-a', new Error('retry'), 1_000, 10_000)
    ).toBe(true);
    expect(store.getJob(first.id)?.availableAt).toEqual(
      new Date('2026-08-21T10:00:01.000Z')
    );
    now = new Date('2026-08-21T10:00:01.000Z');
    const second = store.claim('worker-a')!;
    store.fail(second, 'worker-a', new Error('final'));
    expect(store.getJob(second.id)).toMatchObject({ status: 'dead' });
    expect(store.getReceipt(received.receipt.id)).toMatchObject({
      status: 'rejected'
    });
    expect(store.health()).toMatchObject({
      dead: 1,
      queued: 0,
      staleLeases: 0
    });
    expect(store.requeue(second.id)).toBe(true);
    expect(store.getJob(second.id)).toMatchObject({
      status: 'queued',
      attempts: 0,
      deadLetteredAt: null
    });
    expect(store.getReceipt(received.receipt.id)).toMatchObject({
      status: 'accepted',
      rejectedAt: null
    });
    expect(store.claim('worker-b')).toMatchObject({
      id: second.id,
      attempts: 1
    });
  });

  it('marks linked provider work processed only after owned completion', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const received = store.receive({
      source: 'stripe',
      externalEventId: 'evt_3',
      eventType: 'ok',
      payload: { id: 'evt_3' },
      payloadClassification: 'restricted',
      retentionExpiresAt: new Date('2027-08-21T00:00:00.000Z'),
      work: fixture(now)
    });
    const job = store.claim('worker-a')!;
    store.renew(job, 'worker-a');
    store.complete(store.getJob(job.id)!, 'worker-a');
    expect(store.getReceipt(received.receipt.id)).toMatchObject({
      status: 'processed'
    });
  });

  it('redacts expired raw payloads, preserves tombstone dedupe, and never requeues expired work', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const input = {
      source: 'stripe',
      externalEventId: 'evt_retention',
      eventType: 'payment_intent.succeeded',
      payload: { email: 'guest@example.test', secret: 'provider-secret' },
      payloadClassification: 'restricted' as const,
      retentionExpiresAt: new Date('2026-08-21T10:00:01.000Z'),
      work: {
        ...fixture(now),
        retentionExpiresAt: new Date('2026-08-21T10:00:01.000Z')
      }
    };
    const received = store.receive(input);
    now = new Date('2026-08-21T10:00:01.000Z');
    expect(store.claim('worker-a')).toBeNull();
    expect(store.getJob(received.job!.id)).toMatchObject({
      status: 'dead',
      payload: null,
      payloadRedactedAt: now,
      lastErrorCode: 'retention_expired'
    });
    expect(store.getReceipt(received.receipt.id)).toMatchObject({
      status: 'rejected',
      payload: null,
      payloadRedactedAt: now
    });
    expect(store.receive(input)).toMatchObject({ duplicate: true, job: null });
    expect(store.requeue(received.job!.id)).toBe(false);
  });

  it('does not persist secret exception text in a failed job', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const job = store.enqueue(fixture(now)).job;
    const claimed = store.claim('worker-a')!;
    store.fail(
      claimed,
      'worker-a',
      new Error('token=very-secret email=guest@example.test')
    );
    expect(store.getJob(job.id)).toMatchObject({
      lastErrorCode: 'handler_failed',
      lastErrorDiagnostic: 'The handler failed without a safe diagnostic.'
    });
  });

  it('dead-letters a terminal handler failure on the first attempt and retries ordinary failures', () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const terminal = store.enqueue({
      ...fixture(now),
      deduplicationKey: 'payment:terminal',
      maxAttempts: 3
    }).job;
    const terminalLease = store.claim('worker-a')!;

    expect(
      store.fail(
        terminalLease,
        'worker-a',
        new DurableWorkHandlerError('handler_failed', { retryable: false })
      )
    ).toBe(true);
    expect(store.getJob(terminal.id)).toMatchObject({
      status: 'dead',
      attempts: 1,
      deadLetteredAt: now,
      lastErrorCode: 'handler_failed',
      lastErrorDiagnostic: 'The handler failed without a safe diagnostic.'
    });

    const retryable = store.enqueue({
      ...fixture(now),
      deduplicationKey: 'payment:retryable',
      maxAttempts: 3
    }).job;
    const retryableLease = store.claim('worker-a')!;
    expect(
      store.fail(
        retryableLease,
        'worker-a',
        new Error('temporary provider outage'),
        1_000,
        10_000
      )
    ).toBe(true);
    expect(store.getJob(retryable.id)).toMatchObject({
      status: 'queued',
      attempts: 1,
      deadLetteredAt: null,
      availableAt: new Date('2026-08-21T10:00:01.000Z'),
      lastErrorCode: 'handler_failed',
      lastErrorDiagnostic: 'The handler failed without a safe diagnostic.'
    });
  });

  it('terminalizes and redacts queued, dead, and completed jobs while retaining tombstones', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const queued = store.enqueue(fixture(now)).job;
    expect(store.terminalizeAndRedact(queued.id)).toEqual({
      jobId: queued.id,
      outcome: 'terminalized'
    });
    expect(store.getJob(queued.id)).toMatchObject({
      id: queued.id,
      status: 'completed',
      payload: null,
      payloadRedactedAt: now,
      payloadHash: queued.payloadHash,
      deduplicationKey: queued.deduplicationKey,
      correlationId: queued.correlationId,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      deadLetteredAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null
    });
    expect(store.terminalizeAndRedact(queued.id)).toEqual({
      jobId: queued.id,
      outcome: 'already-terminalized'
    });
    expect(store.requeue(queued.id)).toBe(false);

    const dead = store.enqueue({
      ...fixture(now),
      deduplicationKey: 'payment:dead'
    }).job;
    const deadLease = store.claim('worker-a')!;
    store.fail(deadLease, 'worker-a', new Error('failed'));
    expect(store.getJob(dead.id)).toMatchObject({ status: 'queued' });
    now = new Date('2026-08-21T10:00:01.000Z');
    const deadLeaseAgain = store.claim('worker-a')!;
    store.fail(deadLeaseAgain, 'worker-a', new Error('failed'));
    expect(store.getJob(dead.id)).toMatchObject({ status: 'dead' });
    expect(store.terminalizeAndRedact(dead.id)).toMatchObject({
      outcome: 'terminalized'
    });
    expect(store.getJob(dead.id)).toMatchObject({
      status: 'completed',
      payload: null,
      deadLetteredAt: null
    });

    const completed = store.enqueue({
      ...fixture(now),
      deduplicationKey: 'payment:completed'
    }).job;
    const completedLease = store.claim('worker-a')!;
    store.complete(completedLease, 'worker-a');
    expect(store.terminalizeAndRedact(completed.id)).toMatchObject({
      outcome: 'terminalized'
    });
    expect(store.getJob(completed.id)).toMatchObject({
      status: 'completed',
      payload: null
    });
  });

  it('refuses to terminalize a processing lease, including an expired one', () => {
    let now = new Date('2026-08-21T10:00:00.000Z');
    const store = createInMemoryDurableWorkStore(() => now);
    const queued = store.enqueue(fixture(now)).job;
    const claimed = store.claim('worker-a', 1_000)!;
    expect(store.terminalizeAndRedact(queued.id)).toEqual({
      jobId: queued.id,
      outcome: 'processing'
    });
    now = new Date('2026-08-21T10:00:02.000Z');
    expect(store.terminalizeAndRedact(queued.id)).toEqual({
      jobId: queued.id,
      outcome: 'processing'
    });
    expect(store.getJob(claimed.id)).toMatchObject({
      status: 'processing',
      payload: queued.payload
    });
  });
});
