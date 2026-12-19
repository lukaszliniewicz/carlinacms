import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  durablePayloadHash,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import {
  CALENDAR_CHANNEL_DURABLE_OWNER,
  CALENDAR_PUBLICATION_DURABLE_TOPIC,
  CALENDAR_SYNC_DURABLE_TOPIC,
  createCalendarChannelDeliveryHandlerRegistry,
  planCalendarPublicationDelivery,
  planCalendarSyncDelivery
} from '@carlinacms/module-calendar/server/channel-delivery';
import { CalendarChannelAdapterError } from '@carlinacms/module-calendar/server/channel-sync';

const NOW = new Date('2026-08-30T10:00:00.000Z');
const CONNECTION_ID = '00000000-0000-4000-8000-000000000001';

function job(
  plan: ReturnType<
    typeof planCalendarSyncDelivery | typeof planCalendarPublicationDelivery
  >
): DurableOutboxJob {
  return {
    id: '00000000-0000-4000-8000-000000000010',
    owner: plan.owner,
    topic: plan.topic,
    payload: plan.payload,
    payloadClassification: plan.payloadClassification,
    payloadHash: durablePayloadHash(plan.payload),
    deduplicationKey: plan.deduplicationKey,
    status: 'processing',
    attempts: 1,
    maxAttempts: plan.maxAttempts ?? 8,
    availableAt: plan.availableAt ?? NOW,
    retentionExpiresAt: plan.retentionExpiresAt,
    payloadRedactedAt: null,
    leaseOwner: 'calendar-worker-1',
    leaseToken: '00000000-0000-4000-8000-000000000011',
    leaseExpiresAt: new Date('2026-08-30T10:05:00.000Z'),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: plan.correlationId ?? null,
    inboxReceiptId: null,
    createdAt: NOW,
    updatedAt: NOW
  };
}

function options(overrides: Record<string, unknown> = {}) {
  return {
    resolveSyncCoordinator: vi.fn(async () => ({
      synchronize: vi.fn(async ({ context }) => {
        await context.checkpoint();
        return {
          mode: 'full' as const,
          observedEvents: 1,
          deliveredConstraints: 1,
          nextReconcileAt: '2026-08-30T10:15:00.000Z'
        };
      })
    })),
    resolvePublicationCoordinator: vi.fn(async () => ({
      publish: vi.fn(async ({ context }) => {
        await context.checkpoint();
        return {
          snapshotHash: 'a'.repeat(64),
          published: 1,
          cancelled: 0,
          suppressed: 0
        };
      })
    })),
    clock: { now: () => NOW },
    ...overrides
  };
}

describe('Calendar durable channel delivery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plans strict restricted sync and publication work with correlation-scoped dedupe', () => {
    const common = {
      connectionId: CONNECTION_ID,
      correlationId: 'calendar-run-2026-08-30-1',
      retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z'),
      maxAttempts: 5
    };
    const sync = planCalendarSyncDelivery(common);
    const publication = planCalendarPublicationDelivery({
      ...common,
      rangeStartDate: '2026-08-30',
      rangeEndDate: '2027-08-30'
    });
    expect(sync).toMatchObject({
      owner: CALENDAR_CHANNEL_DURABLE_OWNER,
      topic: CALENDAR_SYNC_DURABLE_TOPIC,
      payloadClassification: 'restricted',
      correlationId: common.correlationId,
      payload: {
        contractVersion: 'calendar-channel-sync-v1',
        connectionId: CONNECTION_ID
      }
    });
    expect(publication).toMatchObject({
      owner: CALENDAR_CHANNEL_DURABLE_OWNER,
      topic: CALENDAR_PUBLICATION_DURABLE_TOPIC,
      payload: {
        contractVersion: 'calendar-channel-publication-v1',
        connectionId: CONNECTION_ID,
        rangeStartDate: '2026-08-30',
        rangeEndDate: '2027-08-30'
      }
    });
    expect(sync.deduplicationKey).not.toBe(publication.deduplicationKey);
    expect(() =>
      planCalendarPublicationDelivery({
        ...common,
        rangeStartDate: '2026-08-30',
        rangeEndDate: '2026-08-30'
      })
    ).toThrow('Calendar publication delivery input is invalid.');
  });

  it('renews the durable lease around and through sync execution', async () => {
    const plan = planCalendarSyncDelivery({
      connectionId: CONNECTION_ID,
      correlationId: 'calendar-sync-run-1',
      retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z')
    });
    const dependencies = options();
    const registry = createCalendarChannelDeliveryHandlerRegistry(dependencies);
    const renewLease = vi.fn(async () => undefined);
    await registry['carlinacms.calendar:synchronize-channel']!({
      job: job(plan),
      renewLease
    });
    expect(dependencies.resolveSyncCoordinator).toHaveBeenCalledWith(
      CONNECTION_ID
    );
    expect(renewLease).toHaveBeenCalledTimes(3);
  });

  it('hands the job signal to the coordinator, so a shutdown reaches the provider call', async () => {
    const shutdown = new AbortController();
    const received: Array<AbortSignal | undefined> = [];
    const dependencies = options({
      resolveSyncCoordinator: vi.fn(async () => ({
        synchronize: vi.fn(async ({ context }) => {
          received.push(context.signal);
          return {
            mode: 'full' as const,
            observedEvents: 0,
            deliveredConstraints: 0,
            nextReconcileAt: '2026-08-30T10:15:00.000Z'
          };
        })
      })),
      resolvePublicationCoordinator: vi.fn(async () => ({
        publish: vi.fn(async ({ context }) => {
          received.push(context.signal);
          return {
            snapshotHash: 'a'.repeat(64),
            published: 0,
            cancelled: 0,
            suppressed: 0
          };
        })
      }))
    });
    const registry = createCalendarChannelDeliveryHandlerRegistry(dependencies);
    await registry['carlinacms.calendar:synchronize-channel']!({
      job: job(
        planCalendarSyncDelivery({
          connectionId: CONNECTION_ID,
          correlationId: 'calendar-sync-signal',
          retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z')
        })
      ),
      renewLease: vi.fn(async () => undefined),
      signal: shutdown.signal
    });
    await registry['carlinacms.calendar:publish-channel']!({
      job: job(
        planCalendarPublicationDelivery({
          connectionId: CONNECTION_ID,
          correlationId: 'calendar-publication-signal',
          rangeStartDate: '2026-08-30',
          rangeEndDate: '2027-08-30',
          retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z')
        })
      ),
      renewLease: vi.fn(async () => undefined),
      signal: shutdown.signal
    });
    expect(received).toEqual([shutdown.signal, shutdown.signal]);
  });

  it('delivers an exact server-owned publication range', async () => {
    const plan = planCalendarPublicationDelivery({
      connectionId: CONNECTION_ID,
      correlationId: 'calendar-publication-run-1',
      rangeStartDate: '2026-08-30',
      rangeEndDate: '2027-08-30',
      retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z')
    });
    const dependencies = options();
    const registry = createCalendarChannelDeliveryHandlerRegistry(dependencies);
    await registry['carlinacms.calendar:publish-channel']!({
      job: job(plan),
      renewLease: vi.fn(async () => undefined)
    });
    const coordinator = await vi.mocked(
      dependencies.resolvePublicationCoordinator
    ).mock.results[0]!.value;
    expect(coordinator?.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'calendar-publication-run-1',
        rangeStartDate: '2026-08-30',
        rangeEndDate: '2027-08-30'
      })
    );
  });

  it('fails closed on payload drift and maps retryable provider failures safely', async () => {
    const plan = planCalendarSyncDelivery({
      connectionId: CONNECTION_ID,
      correlationId: 'calendar-sync-run-2',
      retentionExpiresAt: new Date('2026-08-31T10:00:00.000Z')
    });
    const original = job(plan);
    const driftedPayload = {
      ...(original.payload as Record<string, unknown>),
      unexpected: true
    };
    const drifted = {
      ...original,
      payload: driftedPayload,
      payloadHash: durablePayloadHash(driftedPayload)
    } as DurableOutboxJob;
    const registry = createCalendarChannelDeliveryHandlerRegistry(options());
    await expect(
      registry['carlinacms.calendar:synchronize-channel']!({
        job: drifted,
        renewLease: vi.fn(async () => undefined)
      })
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    });

    const retryable = options({
      resolveSyncCoordinator: vi.fn(async () => ({
        synchronize: vi.fn(async () => {
          throw new CalendarChannelAdapterError('rate-limited', true);
        })
      }))
    });
    const retryRegistry =
      createCalendarChannelDeliveryHandlerRegistry(retryable);
    await expect(
      retryRegistry['carlinacms.calendar:synchronize-channel']!({
        job: job(plan),
        renewLease: vi.fn(async () => undefined)
      })
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_unavailable'
    });
  });
});
