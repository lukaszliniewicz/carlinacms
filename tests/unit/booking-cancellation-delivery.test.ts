import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DurableWorkDeferral,
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import {
  BOOKING_CANCELLATION_CONTRACT,
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  type BookingCancellationAdvanceResult,
  type BookingCancellationRequestResult
} from '../../packages/modules/booking/src/server/cancellation-requests';
import {
  BOOKING_CANCELLATION_HANDLER_KEY,
  createBookingCancellationHandlerRegistry as createRegistry
} from '../../packages/modules/booking/src/server/cancellation-delivery';

const cancellationId = '11111111-1111-4111-8111-111111111111';
const reservationId = '22222222-2222-4222-8222-222222222222';
const now = new Date('2026-09-28T10:00:00.000Z');
const collectionStoppedAt = '2026-09-28T10:00:00.000Z';

function cancellationResult(
  id: string,
  state: 'requested' | 'collection-stopped' | 'completed' = 'collection-stopped'
): BookingCancellationRequestResult {
  return {
    ok: true,
    value: {
      id,
      reservationId,
      state,
      version:
        state === 'completed' ? 3 : state === 'collection-stopped' ? 2 : 1,
      requestedAt: '2026-09-28T09:59:00.000Z',
      collectionStoppedAt: state !== 'requested' ? collectionStoppedAt : null,
      cancellationComplete: state === 'completed',
      completedAt: state === 'completed' ? now.toISOString() : null
    }
  };
}

function job(overrides: Partial<DurableOutboxJob> = {}): DurableOutboxJob {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    owner: BOOKING_CANCELLATION_OWNER,
    topic: BOOKING_CANCELLATION_TOPIC,
    payload: {
      contractVersion: BOOKING_CANCELLATION_CONTRACT,
      cancellationId
    },
    payloadClassification: 'internal',
    payloadHash: 'a'.repeat(64),
    deduplicationKey: `booking:cancellation:${cancellationId}`,
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: now,
    retentionExpiresAt: new Date('2027-09-28T10:00:00.000Z'),
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: '44444444-4444-4444-8444-444444444444',
    leaseExpiresAt: new Date(now.getTime() + 60_000),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: 'booking-cancellation:test',
    inboxReceiptId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

function handlerFor(
  advanceCancellation: (id: string) => Promise<BookingCancellationAdvanceResult>
) {
  const registry = createRegistry({ advanceCancellation });
  return registry[BOOKING_CANCELLATION_HANDLER_KEY]!;
}

describe('Booking cancellation durable delivery', () => {
  it('accepts a fully completed cancellation', async () => {
    await expect(
      handlerFor(async (id) => cancellationResult(id, 'completed'))({
        job: job(),
        renewLease: async () => {}
      })
    ).resolves.toBeUndefined();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renews a valid processing job lease before advancing its cancellation', async () => {
    const order: string[] = [];
    const advanceCancellation = vi.fn(async (id: string) => {
      order.push('advance');
      return cancellationResult(id);
    });
    const renewLease = vi.fn(async () => {
      order.push('renew');
    });
    const handler = handlerFor(advanceCancellation);

    await expect(handler({ job: job(), renewLease })).resolves.toBeUndefined();

    expect(order).toEqual(['renew', 'advance']);
    expect(advanceCancellation).toHaveBeenCalledExactlyOnceWith(cancellationId);
    expect(renewLease).toHaveBeenCalledTimes(1);
  });

  const invalidJobs: readonly {
    defect: string;
    overrides: Partial<DurableOutboxJob>;
  }[] = [
    { defect: 'owner', overrides: { owner: 'wrong-owner' } },
    { defect: 'topic', overrides: { topic: 'wrong-topic' } },
    { defect: 'status', overrides: { status: 'queued' as const } },
    {
      defect: 'missing payload',
      overrides: { payload: null }
    },
    {
      defect: 'payload contract',
      overrides: {
        payload: { contractVersion: 'wrong-contract', cancellationId }
      }
    },
    {
      defect: 'payload keys',
      overrides: {
        payload: {
          contractVersion: BOOKING_CANCELLATION_CONTRACT,
          cancellationId,
          unexpected: 'value'
        }
      }
    },
    {
      defect: 'payload identity',
      overrides: {
        payload: {
          contractVersion: BOOKING_CANCELLATION_CONTRACT,
          cancellationId: 'not-a-uuid'
        },
        deduplicationKey: 'booking:cancellation:not-a-uuid'
      }
    },
    {
      defect: 'deduplication key',
      overrides: { deduplicationKey: 'wrong-deduplication-key' }
    }
  ];

  it.each(invalidJobs)(
    'rejects invalid $defect before renewal or cancellation effect',
    async ({ overrides }) => {
      const advanceCancellation = vi.fn(async (id: string) =>
        cancellationResult(id)
      );
      const renewLease = vi.fn(async () => undefined);
      const handler = handlerFor(advanceCancellation);

      await expect(
        handler({ job: job(overrides), renewLease })
      ).rejects.toMatchObject({
        name: 'DurableWorkHandlerError',
        code: 'handler_failed'
      } satisfies Partial<DurableWorkHandlerError>);
      expect(advanceCancellation).not.toHaveBeenCalled();
      expect(renewLease).not.toHaveBeenCalled();
    }
  );

  it('fails closed when advancing the cancellation returns a failure', async () => {
    const advanceCancellation = vi.fn(async () => ({
      ok: false as const,
      code: 'unavailable' as const
    }));
    const renewLease = vi.fn(async () => undefined);
    const handler = handlerFor(advanceCancellation);

    await expect(handler({ job: job(), renewLease })).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(advanceCancellation).toHaveBeenCalledExactlyOnceWith(cancellationId);
  });

  it.each([
    [2_000, 30_000],
    [10 * 60_000, 5 * 60_000],
    [5 * 24 * 60 * 60_000, 60 * 60_000]
  ])(
    'waits for a refund that has taken %i ms without failing',
    async (age, delay) => {
      const handler = handlerFor(async () => ({
        ok: false,
        code: 'refund-pending',
        requestedAt: new Date(now.getTime() - age).toISOString()
      }));
      await expect(
        handler({ job: job(), renewLease: async () => undefined })
      ).resolves.toEqual(new DurableWorkDeferral(delay));
    }
  );

  it('does not retry a refund the provider ended', async () => {
    const handler = handlerFor(async () => ({
      ok: false,
      code: 'refund-failed'
    }));
    await expect(
      handler({ job: job(), renewLease: async () => undefined })
    ).rejects.toMatchObject({ code: 'handler_failed', retryable: false });
  });

  it('fails closed when the advance result has not stopped collection', async () => {
    const advanceCancellation = vi.fn(async (id: string) =>
      cancellationResult(id, 'requested')
    );
    const renewLease = vi.fn(async () => undefined);
    const handler = handlerFor(advanceCancellation);

    await expect(handler({ job: job(), renewLease })).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(advanceCancellation).toHaveBeenCalledExactlyOnceWith(cancellationId);
  });

  it('does not renew or advance when the processing lease has expired', async () => {
    const advanceCancellation = vi.fn(async (id: string) =>
      cancellationResult(id)
    );
    const renewLease = vi.fn(async () => undefined);
    const handler = handlerFor(advanceCancellation);

    await expect(
      handler({
        job: job({ leaseExpiresAt: new Date(now.getTime()) }),
        renewLease
      })
    ).rejects.toBeInstanceOf(DurableWorkLeaseLostError);
    expect(renewLease).not.toHaveBeenCalled();
    expect(advanceCancellation).not.toHaveBeenCalled();
  });
});
