import { describe, expect, it } from 'vitest';

import {
  CalendarChannelAdapterError,
  createCalendarChannelSyncCoordinator,
  type CalendarChannelAdapter,
  type CalendarChannelEvent
} from '@carlinacms/module-calendar/server/channel-sync';
import type {
  CalendarConnectionDetail,
  CalendarNormalizedEventRecord,
  CalendarRepository,
  CalendarSyncStateRecord
} from '@carlinacms/module-calendar/server/contracts';
import {
  calendarProtectedValueFingerprint,
  type CalendarProtectedValue,
  type CalendarProtectedValueCodec,
  type CalendarProtectedValuePurpose
} from '@carlinacms/module-calendar/server/protected-values';

const now = new Date('2026-08-30T10:00:00.000Z');
const connectionId = 'calendar-connection-1';

function protectedValue(
  purpose: CalendarProtectedValuePurpose,
  plaintext: string
): CalendarProtectedValue {
  return Object.freeze({
    keyId: 'test-key',
    ciphertext: Buffer.from(plaintext, 'utf8').toString('base64url'),
    fingerprint: calendarProtectedValueFingerprint(purpose, plaintext)
  });
}

const codec: CalendarProtectedValueCodec = {
  async protect(purpose, plaintext) {
    return protectedValue(purpose, plaintext);
  },
  async unprotect(_purpose, value) {
    return Buffer.from(value.ciphertext, 'base64url').toString('utf8');
  }
};

function syncState(
  overrides: Partial<CalendarSyncStateRecord> = {}
): CalendarSyncStateRecord {
  return Object.freeze({
    connectionId,
    status: 'never-synced',
    cursorPresent: false,
    consecutiveFailures: 0,
    version: 1,
    updatedAt: now.toISOString(),
    ...overrides
  });
}

function connection(sync: CalendarSyncStateRecord): CalendarConnectionDetail {
  return Object.freeze({
    id: connectionId,
    code: 'villa-google',
    label: 'Villa Google Calendar',
    providerKey: 'google-calendar',
    credentialReference: 'google-owner',
    resourceReference: 'seaside-villa',
    direction: 'bidirectional',
    timezone: 'Europe/Warsaw',
    state: 'active',
    stalenessThresholdSeconds: 900,
    version: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    sync
  });
}

function eventRecord(
  input: Parameters<CalendarRepository['upsertEvent']>[0],
  current?: CalendarNormalizedEventRecord
): CalendarNormalizedEventRecord {
  return Object.freeze({
    id: current?.id ?? 'event-row-1',
    connectionId,
    providerEventKey: input.providerEventKey,
    sequence: input.sequence,
    state: input.state,
    origin: input.origin,
    startDate: input.startDate,
    endDate: input.endDate,
    observedAt: input.observedAt.toISOString(),
    evidenceHash: input.evidenceHash,
    sourceRevision: current ? current.sourceRevision + 1 : 1,
    constraintDeliveryState: 'pending',
    version: current ? current.version + 1 : 1,
    updatedAt: now.toISOString(),
    providerEventReference: input.providerEventReference,
    ...(input.iCalendarUid ? { iCalendarUid: input.iCalendarUid } : {}),
    ...(input.providerEtag ? { providerEtag: input.providerEtag } : {})
  });
}

function repositoryHarness(
  initialSync = syncState(),
  initialEvent?: CalendarNormalizedEventRecord
) {
  let state = initialSync;
  let storedEvent = initialEvent;
  let completedCursor: CalendarProtectedValue | undefined;
  const transitions: string[] = [];
  const repository: CalendarRepository = {
    async listConnections() {
      return [connection(state)];
    },
    async readConnection(id) {
      return id === connectionId ? connection(state) : null;
    },
    async createConnection() {
      return { kind: 'unavailable' };
    },
    async findCompletedConnectionCreate() {
      return null;
    },
    async recordConnectionRefresh() {
      return { kind: 'unavailable' };
    },
    async updateConnection() {
      return { kind: 'unavailable' };
    },
    async setConnectionState() {
      return { kind: 'unavailable' };
    },
    async listEvents() {
      return storedEvent ? [storedEvent] : [];
    },
    async listPublications() {
      return [];
    },
    async readSyncState(id) {
      return id === connectionId ? state : null;
    },
    async readEventByProviderKey(id, key) {
      return id === connectionId && storedEvent?.providerEventKey === key
        ? storedEvent
        : null;
    },
    async listActiveEventsForSync(id) {
      return id === connectionId && storedEvent?.state === 'active'
        ? [storedEvent]
        : [];
    },
    async listActivePublicationsForSync(
      _connectionId,
      _rangeStartDate,
      _rangeEndDate,
      _limit
    ) {
      return [];
    },
    async beginSync(input) {
      if (
        state.status === 'running' ||
        input.expectedVersion !== state.version
      ) {
        return { kind: 'conflict' };
      }
      state = syncState({
        ...state,
        status: 'running',
        lastAttemptAt: now.toISOString(),
        version: state.version + 1
      });
      transitions.push(`begin:${input.mode}`);
      return { kind: 'ok', value: state, created: false, replayed: false };
    },
    async completeSync(input) {
      if (
        state.status !== 'running' ||
        input.expectedVersion !== state.version
      ) {
        return { kind: 'conflict' };
      }
      completedCursor = input.cursor;
      state = syncState({
        ...state,
        status: 'healthy',
        cursorPresent: input.cursor !== undefined,
        ...(input.cursor ? { cursor: input.cursor } : {}),
        lastSuccessAt: now.toISOString(),
        nextReconcileAt: input.nextReconcileAt.toISOString(),
        version: state.version + 1
      });
      transitions.push(`complete:${input.mode}`);
      return { kind: 'ok', value: state, created: false, replayed: false };
    },
    async failSync(input) {
      if (
        state.status !== 'running' ||
        input.expectedVersion !== state.version
      ) {
        return { kind: 'conflict' };
      }
      state = syncState({
        ...state,
        status: 'error',
        lastErrorCode: input.errorCode,
        version: state.version + 1
      });
      transitions.push(`fail:${input.errorCode}`);
      return { kind: 'ok', value: state, created: false, replayed: false };
    },
    async upsertEvent(input) {
      const unchanged =
        storedEvent &&
        storedEvent.evidenceHash === input.evidenceHash &&
        storedEvent.state === input.state;
      if (!unchanged) storedEvent = eventRecord(input, storedEvent);
      transitions.push(`observe:${input.state}`);
      return {
        kind: 'ok',
        value: storedEvent!,
        created: !initialEvent,
        replayed: false
      };
    },
    async recordConstraintDelivery(input) {
      if (
        !storedEvent ||
        storedEvent.id !== input.eventId ||
        storedEvent.version !== input.expectedVersion
      ) {
        return { kind: 'conflict' };
      }
      storedEvent = Object.freeze({
        ...storedEvent,
        constraintDeliveryState: input.deliveryState,
        ...(input.constraintReference
          ? { constraintReference: input.constraintReference }
          : {}),
        ...(input.constraintConsumerVersion
          ? { constraintConsumerVersion: input.constraintConsumerVersion }
          : {}),
        version: storedEvent.version + 1
      });
      transitions.push(`deliver:${input.deliveryState}`);
      return {
        kind: 'ok',
        value: storedEvent,
        created: false,
        replayed: false
      };
    },
    async upsertPublication() {
      return { kind: 'unavailable' };
    }
  };
  return {
    repository,
    transitions,
    state: () => state,
    storedEvent: () => storedEvent,
    completedCursor: () => completedCursor
  };
}

function activeEvent(): CalendarChannelEvent {
  const providerEventReference = 'google-event-1';
  return Object.freeze({
    state: 'active' as const,
    providerEventKey: calendarProtectedValueFingerprint(
      'provider-event-reference',
      providerEventReference
    ),
    providerEventReference,
    iCalendarUid: 'google-event-1@example.com',
    providerEtag: '"etag-1"',
    providerSequence: 1,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    observedAt: '2026-08-30T09:00:00.000Z',
    evidenceHash: 'a'.repeat(64)
  });
}

function coordinator(
  repository: CalendarRepository,
  adapter: CalendarChannelAdapter
) {
  return createCalendarChannelSyncCoordinator({
    connectionId,
    repository,
    protectedValues: codec,
    adapter,
    constraintConsumer: {
      async applyConstraint(observation) {
        return {
          ok: true as const,
          outcome: 'applied' as const,
          proof: {
            proofVersion: 'availability-constraint-proof-v1' as const,
            constraintReference: 'booking-block-1',
            consumerVersion: 1,
            ...observation
          }
        };
      }
    },
    systemActorId: 'calendar-sync-worker',
    clock: { now: () => now },
    idFactory: { next: () => 'generated-event-id' },
    nextReconcileSeconds: 900
  });
}

describe('Calendar channel sync coordinator', () => {
  it('persists protected provider evidence, applies one local revision, and commits the cursor last', async () => {
    const harness = repositoryHarness();
    let checkpoints = 0;
    const adapter: CalendarChannelAdapter = {
      async synchronize(request, context) {
        expect(request).toEqual({ mode: 'full' });
        await context.checkpoint();
        return {
          mode: 'full',
          coverage: 'delta',
          cursor: 'google-next-token',
          events: [activeEvent()]
        };
      }
    };
    const result = await coordinator(harness.repository, adapter).synchronize({
      runId: 'sync-run-1',
      context: {
        async checkpoint() {
          checkpoints += 1;
        }
      }
    });
    expect(result).toEqual({
      mode: 'full',
      observedEvents: 1,
      deliveredConstraints: 1,
      nextReconcileAt: '2026-08-30T10:15:00.000Z'
    });
    expect(harness.transitions).toEqual([
      'begin:full',
      'observe:active',
      'deliver:applied',
      'complete:full'
    ]);
    expect(checkpoints).toBeGreaterThanOrEqual(4);
    expect(harness.storedEvent()).toEqual(
      expect.objectContaining({
        sourceRevision: 1,
        constraintDeliveryState: 'applied',
        providerEventReference: expect.objectContaining({
          fingerprint: activeEvent().providerEventKey
        })
      })
    );
    expect(
      await codec.unprotect('sync-cursor', harness.completedCursor()!)
    ).toBe('google-next-token');
  });

  it('recovers an interrupted leased attempt, resets an expired incremental token, and applies a tombstone', async () => {
    const original = eventRecord({
      connectionId,
      providerEventKey: activeEvent().providerEventKey,
      providerEventReference: protectedValue(
        'provider-event-reference',
        activeEvent().providerEventReference
      ),
      iCalendarUid: protectedValue('ical-uid', 'google-event-1@example.com'),
      providerEtag: protectedValue('provider-etag', '"etag-old"'),
      sequence: 1,
      state: 'active',
      origin: 'remote',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      observedAt: new Date('2026-08-29T09:00:00.000Z'),
      evidenceHash: 'b'.repeat(64)
    });
    const cursor = protectedValue('sync-cursor', 'expired-google-token');
    const harness = repositoryHarness(
      syncState({
        status: 'running',
        cursorPresent: true,
        cursor,
        version: 4
      }),
      original
    );
    const modes: string[] = [];
    const cancelled = Object.freeze({
      state: 'cancelled' as const,
      providerEventKey: activeEvent().providerEventKey,
      providerEventReference: activeEvent().providerEventReference,
      providerSequence: 2,
      observedAt: '2026-08-30T09:30:00.000Z',
      evidenceHash: 'c'.repeat(64)
    });
    const adapter: CalendarChannelAdapter = {
      async synchronize(request) {
        modes.push(request.mode);
        if (request.mode === 'incremental') {
          expect(request.cursor).toBe('expired-google-token');
          throw new CalendarChannelAdapterError('full-sync-required', false);
        }
        return {
          mode: 'full',
          coverage: 'delta',
          cursor: 'replacement-token',
          events: [cancelled]
        };
      }
    };
    const result = await coordinator(harness.repository, adapter).synchronize({
      runId: 'sync-run-2',
      context: { async checkpoint() {} }
    });
    expect(result.mode).toBe('full');
    expect(modes).toEqual(['incremental', 'full']);
    expect(harness.transitions).toEqual([
      'fail:interrupted-attempt',
      'begin:incremental',
      'observe:cancelled',
      'deliver:applied',
      'complete:full'
    ]);
    expect(harness.storedEvent()).toEqual(
      expect.objectContaining({
        state: 'cancelled',
        startDate: '2026-09-10',
        endDate: '2026-09-12',
        iCalendarUid: original.iCalendarUid,
        providerEtag: original.providerEtag
      })
    );
  });

  it('records safe failure state when a consumer returns a proof for different evidence', async () => {
    const harness = repositoryHarness();
    const bad = createCalendarChannelSyncCoordinator({
      connectionId,
      repository: harness.repository,
      protectedValues: codec,
      adapter: {
        async synchronize() {
          return {
            mode: 'full',
            coverage: 'delta',
            cursor: 'next-token',
            events: [activeEvent()]
          };
        }
      },
      constraintConsumer: {
        async applyConstraint(observation) {
          return {
            ok: true as const,
            outcome: 'applied' as const,
            proof: {
              proofVersion: 'availability-constraint-proof-v1' as const,
              constraintReference: 'booking-block-1',
              consumerVersion: 1,
              ...observation,
              evidenceHash: 'f'.repeat(64)
            }
          };
        }
      },
      systemActorId: 'calendar-sync-worker',
      clock: { now: () => now },
      idFactory: { next: () => 'generated-event-id' }
    });
    await expect(
      bad.synchronize({
        runId: 'sync-run-3',
        context: { async checkpoint() {} }
      })
    ).rejects.toMatchObject({ code: 'invalid-response', retryable: false });
    expect(harness.state()).toEqual(
      expect.objectContaining({
        status: 'error',
        lastErrorCode: 'adapter-invalid-response'
      })
    );
    expect(harness.transitions).toEqual([
      'begin:full',
      'observe:active',
      'fail:adapter-invalid-response'
    ]);
  });

  it('turns an omitted active event into a cancellation only for a complete snapshot', async () => {
    const original = eventRecord({
      connectionId,
      providerEventKey: activeEvent().providerEventKey,
      providerEventReference: protectedValue(
        'provider-event-reference',
        activeEvent().providerEventReference
      ),
      iCalendarUid: protectedValue('ical-uid', 'google-event-1@example.com'),
      sequence: 1,
      state: 'active',
      origin: 'remote',
      startDate: '2026-09-10',
      endDate: '2026-09-12',
      observedAt: new Date('2026-08-29T09:00:00.000Z'),
      evidenceHash: 'b'.repeat(64)
    });
    const harness = repositoryHarness(syncState(), original);
    const result = await coordinator(harness.repository, {
      async synchronize() {
        return {
          mode: 'full',
          coverage: 'complete',
          snapshotHash: 'e'.repeat(64),
          events: []
        };
      }
    }).synchronize({
      runId: 'sync-run-4',
      context: { async checkpoint() {} }
    });
    expect(result.observedEvents).toBe(1);
    expect(harness.storedEvent()).toEqual(
      expect.objectContaining({
        state: 'cancelled',
        startDate: original.startDate,
        endDate: original.endDate,
        sourceRevision: 2,
        constraintDeliveryState: 'applied'
      })
    );
  });
});
