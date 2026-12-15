import { describe, expect, it } from 'vitest';

import type { CalendarDatabase } from '@carlinacms/module-calendar/server/database';
import type {
  CalendarCommandContext,
  CalendarPublicationObservationInput
} from '@carlinacms/module-calendar/server/contracts';
import {
  calendarCommandReceipts,
  calendarConnections,
  calendarPublications,
  calendarTransitionAudits
} from '@carlinacms/module-calendar/server/db-schema';
import { createCalendarRepository } from '@carlinacms/module-calendar/server/repository';

const now = new Date('2026-10-12T10:00:00.000Z');
const publicationKeyHash = 'a'.repeat(64);
const evidenceHash = 'b'.repeat(64);

function command(): CalendarCommandContext {
  return {
    requestId: 'range-test-request',
    requestHash: 'c'.repeat(64),
    correlationId: 'range-test',
    actor: { surface: 'system', systemActorId: 'calendar-worker' },
    now,
    idFactory: { next: () => 'range-test-audit' }
  };
}

function observation(
  range: Partial<
    Pick<CalendarPublicationObservationInput, 'startDate' | 'endDate'>
  > = {}
): CalendarPublicationObservationInput {
  return {
    connectionId: 'calendar-connection',
    publicationKeyHash,
    sourceRevision: 4,
    state: 'active',
    evidenceHash,
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    ...range
  };
}

function repositoryHarness(startDate: string | null, endDate: string | null) {
  const row = {
    id: 'publication-1',
    connectionId: 'calendar-connection',
    publicationKeyHash,
    sourceRevision: 4,
    state: 'active',
    evidenceHash,
    startDate,
    endDate,
    providerEventKeyId: null,
    providerEventCiphertext: null,
    providerEventFingerprint: null,
    providerEtagKeyId: null,
    providerEtagCiphertext: null,
    providerEtagFingerprint: null,
    lastPublishedAt: now,
    lastObservedAt: now,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now
  };
  let transactions = 0;
  let updates = 0;
  let audits = 0;
  const connection = {
    id: 'calendar-connection',
    state: 'active',
    direction: 'export'
  };
  const tx = {
    select() {
      return {
        from(table: unknown) {
          const result =
            table === calendarCommandReceipts
              ? []
              : table === calendarConnections
                ? [connection]
                : table === calendarPublications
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
            then(resolve: (value: unknown[]) => unknown) {
              return Promise.resolve(result).then(resolve);
            }
          };
          return query;
        }
      };
    },
    update(table: unknown) {
      expect(table).toBe(calendarPublications);
      return {
        set(values: Record<string, unknown>) {
          return {
            where() {
              updates += 1;
              Object.assign(row, values);
              return Promise.resolve();
            }
          };
        }
      };
    },
    insert(table: unknown) {
      return {
        values() {
          expect([calendarCommandReceipts, calendarTransitionAudits]).toContain(
            table
          );
          audits += 1;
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
    counts: () => ({ transactions, updates, audits })
  };
}

describe('Calendar publication interval evidence', () => {
  it('fills unknown legacy interval once for the identical revision, evidence, and state', async () => {
    const harness = repositoryHarness(null, null);
    const result = await harness.repository.upsertPublication(
      observation(),
      command()
    );
    expect(result).toMatchObject({
      kind: 'ok',
      created: false,
      replayed: false,
      value: { startDate: '2026-10-01', endDate: '2026-10-03', version: 2 }
    });
    expect(harness.row.startDate).toBe('2026-10-01');
    expect(harness.row.endDate).toBe('2026-10-03');
    expect(harness.counts()).toEqual({
      transactions: 1,
      updates: 1,
      audits: 2
    });
  });

  it('rejects conflicting known dates at the same source revision without writes', async () => {
    const harness = repositoryHarness('2026-10-01', '2026-10-03');
    const result = await harness.repository.upsertPublication(
      observation({ startDate: '2026-10-02', endDate: '2026-10-04' }),
      command()
    );
    expect(result).toEqual({ kind: 'conflict' });
    expect(harness.counts()).toEqual({
      transactions: 1,
      updates: 0,
      audits: 0
    });
  });

  it('accepts the unchanged known interval at the same source revision', async () => {
    const harness = repositoryHarness('2026-10-01', '2026-10-03');
    const result = await harness.repository.upsertPublication(
      observation(),
      command()
    );
    expect(result).toMatchObject({
      kind: 'ok',
      created: false,
      replayed: false,
      value: { startDate: '2026-10-01', endDate: '2026-10-03', version: 1 }
    });
    expect(harness.counts()).toEqual({
      transactions: 1,
      updates: 0,
      audits: 2
    });
  });

  it('rejects stale revisions even when the matching publication was outside the sync query', async () => {
    const harness = repositoryHarness('2026-10-01', '2026-10-03');
    const result = await harness.repository.upsertPublication(
      { ...observation(), sourceRevision: 3 },
      command()
    );
    expect(result).toEqual({ kind: 'conflict' });
    expect(harness.counts()).toEqual({
      transactions: 1,
      updates: 0,
      audits: 0
    });
  });

  it.each([
    { startDate: undefined, endDate: '2026-10-03' },
    { startDate: '2026-10-01', endDate: undefined },
    { startDate: '2026-10-03', endDate: '2026-10-03' },
    { startDate: '2026-10-04', endDate: '2026-10-03' },
    { startDate: '2026-02-30', endDate: '2026-03-01' }
  ])('rejects invalid range inputs before a transaction: %o', async (range) => {
    const harness = repositoryHarness(null, null);
    const result = await harness.repository.upsertPublication(
      { ...observation(), ...range } as CalendarPublicationObservationInput,
      command()
    );
    expect(result).toEqual({ kind: 'conflict' });
    expect(harness.counts()).toEqual({
      transactions: 0,
      updates: 0,
      audits: 0
    });
  });
});
