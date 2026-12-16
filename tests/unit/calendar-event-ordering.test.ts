import { describe, expect, it } from 'vitest';

import type { CalendarDatabase } from '@carlinacms/module-calendar/server/database';
import type {
  CalendarCommandContext,
  CalendarEventObservationInput
} from '@carlinacms/module-calendar/server/contracts';
import {
  calendarCommandReceipts,
  calendarConnections,
  calendarEvents,
  calendarTransitionAudits
} from '@carlinacms/module-calendar/server/db-schema';
import { createCalendarRepository } from '@carlinacms/module-calendar/server/repository';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';

const connectionId = 'calendar-connection';
const providerEventKey = 'a'.repeat(64);
const currentEvidenceHash = 'b'.repeat(64);
const nextEvidenceHash = 'c'.repeat(64);
const observedAt = new Date('2026-10-14T12:00:00.000Z');

function command(
  actor: CalendarCommandContext['actor'] = {
    surface: 'system',
    systemActorId: 'calendar-worker'
  }
): CalendarCommandContext {
  return {
    requestId: 'calendar-ordering-request',
    requestHash: 'd'.repeat(64),
    correlationId: 'calendar-ordering',
    actor,
    now: observedAt,
    idFactory: { next: () => 'calendar-ordering-audit' }
  };
}

function observation(
  overrides: Partial<CalendarEventObservationInput> = {}
): CalendarEventObservationInput {
  return {
    connectionId,
    providerEventKey,
    providerEventReference: {
      keyId: 'test-key',
      ciphertext: 'encrypted-provider-event',
      fingerprint: providerEventKey
    },
    sequence: 5,
    state: 'active',
    origin: 'remote',
    startDate: '2026-10-20',
    endDate: '2026-10-21',
    observedAt: new Date(observedAt),
    evidenceHash: currentEvidenceHash,
    ...overrides
  };
}

function repositoryHarness() {
  const row = {
    id: 'calendar-event-1',
    connectionId,
    providerEventKey,
    providerEventKeyId: 'test-key',
    providerEventCiphertext: 'encrypted-provider-event',
    providerEventFingerprint: providerEventKey,
    iCalendarUidKeyId: null,
    iCalendarUidCiphertext: null,
    iCalendarUidFingerprint: null,
    providerEtagKeyId: null,
    providerEtagCiphertext: null,
    providerEtagFingerprint: null,
    recurrenceKey: null,
    sequence: 5,
    state: 'active',
    origin: 'remote',
    startDate: '2026-10-20',
    endDate: '2026-10-21',
    observedAt: new Date(observedAt),
    evidenceHash: currentEvidenceHash,
    sourceRevision: 7,
    constraintDeliveryState: 'applied',
    constraintReference: 'booking-constraint',
    constraintConsumerVersion: 3,
    constraintErrorCode: null,
    lockVersion: 3,
    createdAt: new Date(observedAt),
    updatedAt: new Date(observedAt)
  };
  const connection = {
    id: connectionId,
    state: 'active',
    direction: 'bidirectional'
  };
  let transactions = 0;
  let eventInserts = 0;
  let eventUpdates = 0;
  let receipts = 0;
  let audits = 0;
  const auditRows: unknown[] = [];
  const coreAuditRows: unknown[] = [];

  const tx = {
    select() {
      return {
        from(table: unknown) {
          const result =
            table === calendarCommandReceipts
              ? []
              : table === calendarConnections
                ? [connection]
                : table === calendarEvents
                  ? [row]
                  : [];
          const query = {
            where() {
              return query;
            },
            limit() {
              return query;
            },
            for() {
              return query;
            },
            then(
              resolve: (value: unknown[]) => unknown,
              reject?: (reason: unknown) => unknown
            ) {
              return Promise.resolve(result).then(resolve, reject);
            }
          };
          return query;
        }
      };
    },
    update(table: unknown) {
      expect(table).toBe(calendarEvents);
      return {
        set(values: Record<string, unknown>) {
          return {
            where() {
              eventUpdates += 1;
              Object.assign(row, values);
              return Promise.resolve();
            }
          };
        }
      };
    },
    insert(table: unknown) {
      return {
        values(value?: unknown) {
          if (table === calendarEvents) eventInserts += 1;
          else if (table === calendarCommandReceipts) receipts += 1;
          else if (table === calendarTransitionAudits) {
            audits += 1;
            auditRows.push(value);
          } else if (table === auditEvents) {
            coreAuditRows.push(value);
          } else throw new Error('Unexpected Calendar repository insert.');
          return Promise.resolve();
        }
      };
    }
  };
  const database = {
    async transaction<T>(work: (transaction: typeof tx) => Promise<T>) {
      transactions += 1;
      return work(tx);
    }
  } as unknown as CalendarDatabase;

  return {
    repository: createCalendarRepository({ database }),
    row,
    auditRows,
    coreAuditRows,
    counts: () => ({
      transactions,
      eventInserts,
      eventUpdates,
      receipts,
      audits
    })
  };
}

describe('Calendar provider event ordering', () => {
  it.each([
    { label: 'at the same timestamp', observedAt },
    {
      label: 'at a later timestamp',
      observedAt: new Date(observedAt.getTime() + 60_000)
    }
  ])(
    'rejects a lower provider sequence $label without writes',
    async (case_) => {
      const harness = repositoryHarness();
      const result = await harness.repository.upsertEvent(
        observation({
          sequence: 4,
          state: 'cancelled',
          evidenceHash: nextEvidenceHash,
          observedAt: case_.observedAt
        }),
        command()
      );

      expect(result).toEqual({ kind: 'conflict' });
      expect(harness.counts()).toEqual({
        transactions: 1,
        eventInserts: 0,
        eventUpdates: 0,
        receipts: 0,
        audits: 0
      });
      expect(harness.row).toMatchObject({ sequence: 5, state: 'active' });
    }
  );

  it('accepts a cancellation at the same sequence when its timestamp is newer', async () => {
    const harness = repositoryHarness();
    const result = await harness.repository.upsertEvent(
      observation({
        state: 'cancelled',
        evidenceHash: nextEvidenceHash,
        observedAt: new Date(observedAt.getTime() + 60_000)
      }),
      command()
    );

    expect(result).toMatchObject({
      kind: 'ok',
      created: false,
      replayed: false,
      value: {
        sequence: 5,
        state: 'cancelled',
        sourceRevision: 8,
        version: 4
      }
    });
    expect(harness.counts()).toEqual({
      transactions: 1,
      eventInserts: 0,
      eventUpdates: 1,
      receipts: 1,
      audits: 1
    });
  });

  it('accepts a higher sequence at a newer timestamp and advances the local revision', async () => {
    const harness = repositoryHarness();
    const result = await harness.repository.upsertEvent(
      observation({
        sequence: 6,
        evidenceHash: nextEvidenceHash,
        observedAt: new Date(observedAt.getTime() + 60_000)
      }),
      command()
    );

    expect(result).toMatchObject({
      kind: 'ok',
      created: false,
      replayed: false,
      value: {
        sequence: 6,
        state: 'active',
        sourceRevision: 8,
        version: 4
      }
    });
    expect(harness.counts()).toEqual({
      transactions: 1,
      eventInserts: 0,
      eventUpdates: 1,
      receipts: 1,
      audits: 1
    });
  });

  it('keeps the plain audit actor id and writes MCP provenance to a core audit event', async () => {
    const observationInput = () =>
      observation({
        sequence: 6,
        evidenceHash: nextEvidenceHash,
        observedAt: new Date(observedAt.getTime() + 60_000)
      });

    const attested = repositoryHarness();
    await attested.repository.upsertEvent(
      observationInput(),
      command({
        surface: 'mcp',
        actorId: 'calendar-mcp-admin',
        credentialId: 'calendar-mcp-test-credential',
        operatorAttested: true
      })
    );
    expect(attested.auditRows).toEqual([
      expect.objectContaining({
        actorKind: 'admin',
        actorId: 'calendar-mcp-admin'
      })
    ]);
    expect(attested.coreAuditRows).toEqual([
      expect.objectContaining({
        actorId: 'calendar-mcp-admin',
        action: 'calendar.event.observe',
        entityType: 'calendar_event',
        entityId: 'calendar-event-1',
        payload: {
          surface: 'mcp',
          credentialId: 'calendar-mcp-test-credential',
          operatorAttested: true,
          transitionAuditId: 'calendar-ordering-audit'
        }
      })
    ]);

    const unattested = repositoryHarness();
    await unattested.repository.upsertEvent(
      observationInput(),
      command({
        surface: 'mcp',
        actorId: 'calendar-mcp-admin',
        credentialId: 'calendar-mcp-test-credential'
      })
    );
    expect(unattested.auditRows).toEqual([
      expect.objectContaining({
        actorKind: 'admin',
        actorId: 'calendar-mcp-admin'
      })
    ]);
    expect(unattested.coreAuditRows).toEqual([
      expect.objectContaining({
        actorId: 'calendar-mcp-admin',
        payload: {
          surface: 'mcp',
          credentialId: 'calendar-mcp-test-credential',
          transitionAuditId: 'calendar-ordering-audit'
        }
      })
    ]);
    expect(
      (
        unattested.coreAuditRows[0] as {
          payload: Record<string, unknown>;
        }
      ).payload
    ).not.toHaveProperty('operatorAttested');

    const admin = repositoryHarness();
    await admin.repository.upsertEvent(
      observationInput(),
      command({ surface: 'admin', actorId: 'admin-1' })
    );
    expect(admin.auditRows).toEqual([
      expect.objectContaining({ actorKind: 'admin', actorId: 'admin-1' })
    ]);
    expect(admin.coreAuditRows).toEqual([]);
  });

  it('keeps rejecting an older observation even when the provider sequence is higher', async () => {
    const harness = repositoryHarness();
    const result = await harness.repository.upsertEvent(
      observation({
        sequence: 6,
        evidenceHash: nextEvidenceHash,
        observedAt: new Date(observedAt.getTime() - 60_000)
      }),
      command()
    );

    expect(result).toEqual({ kind: 'conflict' });
    expect(harness.counts()).toEqual({
      transactions: 1,
      eventInserts: 0,
      eventUpdates: 0,
      receipts: 0,
      audits: 0
    });
    expect(harness.row).toMatchObject({ sequence: 5, state: 'active' });
  });

  it('deduplicates an unchanged observation without changing the local revision', async () => {
    const harness = repositoryHarness();
    const result = await harness.repository.upsertEvent(
      observation(),
      command()
    );

    expect(result).toMatchObject({
      kind: 'ok',
      created: false,
      replayed: false,
      value: { sequence: 5, state: 'active', sourceRevision: 7, version: 3 }
    });
    expect(harness.counts()).toEqual({
      transactions: 1,
      eventInserts: 0,
      eventUpdates: 0,
      receipts: 1,
      audits: 1
    });
  });
});
