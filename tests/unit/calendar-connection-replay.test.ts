import { describe, expect, it, vi } from 'vitest';

import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import type { CalendarDatabase } from '@carlinacms/module-calendar/server/database';
import type { CalendarConnectionCreateInput } from '@carlinacms/module-calendar/server/contracts';
import {
  calendarCommandReceipts,
  calendarConnections,
  calendarSyncStates,
  calendarTransitionAudits
} from '@carlinacms/module-calendar/server/db-schema';
import { createCalendarRepository } from '@carlinacms/module-calendar/server/repository';
import { createCalendarAdminService } from '@carlinacms/module-calendar/server/service';

const NOW = new Date('2026-10-14T12:00:00.000Z');
const mcpActor = {
  surface: 'mcp',
  actorId: 'calendar-mcp-admin',
  credentialId: 'calendar-mcp-credential'
} as const;
const preparedInput: CalendarConnectionCreateInput = {
  code: 'airbnb',
  label: 'Airbnb availability',
  providerKey: 'icalendar-availability',
  providerCalendarKey: 'a'.repeat(64),
  credentialReference: 'feed-main',
  resourceReference: 'example-stay',
  direction: 'import',
  timezone: 'Europe/Warsaw',
  stalenessThresholdSeconds: 10_800
};

function harness() {
  const receipts: unknown[] = [];
  const connections: unknown[] = [];
  const syncStates: unknown[] = [];
  const transitionAudits: unknown[] = [];
  const coreAudits: unknown[] = [];
  let idCounter = 0;

  const insert = vi.fn((table: unknown) => ({
    values(value: Record<string, unknown>) {
      if (table === calendarCommandReceipts) receipts.push(value);
      else if (table === calendarConnections) connections.push(value);
      else if (table === calendarSyncStates)
        syncStates.push({
          cursorKeyId: null,
          cursorCiphertext: null,
          cursorFingerprint: null,
          lastFullSyncAt: null,
          lastIncrementalSyncAt: null,
          lastAttemptAt: null,
          lastSuccessAt: null,
          nextReconcileAt: null,
          lastErrorCode: null,
          ...value
        });
      else if (table === calendarTransitionAudits) transitionAudits.push(value);
      else if (table === auditEvents) coreAudits.push(value);
      else throw new Error('Unexpected Calendar repository insert.');
      return Promise.resolve();
    }
  }));
  const select = vi.fn(() => ({
    from(table: unknown) {
      const result =
        table === calendarCommandReceipts
          ? receipts
          : table === calendarConnections
            ? connections
            : table === calendarSyncStates
              ? syncStates
              : table === calendarTransitionAudits
                ? transitionAudits
                : table === auditEvents
                  ? coreAudits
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
  }));
  const tx = { select, insert };
  const database = {
    select,
    insert,
    transaction: vi.fn(
      async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx)
    )
  } as unknown as CalendarDatabase;
  const repository = createCalendarRepository({ database });
  const service = createCalendarAdminService({
    repository,
    clock: { now: () => new Date(NOW) },
    idFactory: {
      next: () =>
        `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`
    }
  });
  return { service, insert, receipts, connections, transitionAudits };
}

describe('Calendar connection create replay lookup', () => {
  it('returns the stored result for the same actor, key and request hash without writing again', async () => {
    const harnessed = harness();
    const created = await harnessed.service.createConnection(
      preparedInput,
      'create-request-1',
      mcpActor
    );
    expect(created).toMatchObject({
      ok: true,
      value: { code: 'airbnb', direction: 'import' }
    });
    if (!created.ok) throw new Error('Calendar connection was not created.');
    const insertsAfterCreate = harnessed.insert.mock.calls.length;

    const replay = await harnessed.service.findCompletedConnectionCreate(
      { code: 'airbnb' },
      'create-request-1',
      mcpActor
    );
    expect(replay).toMatchObject({
      ok: true,
      replayed: true,
      value: { id: created.value.id, code: 'airbnb' }
    });
    expect(harnessed.insert).toHaveBeenCalledTimes(insertsAfterCreate);

    await expect(
      harnessed.service.findCompletedConnectionCreate(
        { code: 'airbnb' },
        'create-request-1',
        { surface: 'admin', actorId: 'admin-2' }
      )
    ).resolves.toEqual({ ok: false, error: { code: 'conflict' } });
    await expect(
      harnessed.service.findCompletedConnectionCreate(
        { code: 'other-channel' },
        'create-request-1',
        mcpActor
      )
    ).resolves.toEqual({ ok: false, error: { code: 'conflict' } });
    await expect(
      harness().service.findCompletedConnectionCreate(
        { code: 'airbnb' },
        'create-request-2',
        mcpActor
      )
    ).resolves.toBeNull();
  });

  it('replays a create even after the connection was edited', async () => {
    const harnessed = harness();
    const created = await harnessed.service.createConnection(
      preparedInput,
      'create-request-3',
      mcpActor
    );
    if (!created.ok) throw new Error('Calendar connection was not created.');
    // An update changes fields the create's request hash covered.
    Object.assign(harnessed.connections[0] as Record<string, unknown>, {
      label: 'Renamed availability',
      stalenessThresholdSeconds: 3_600
    });

    const replay = await harnessed.service.findCompletedConnectionCreate(
      { code: 'airbnb' },
      'create-request-3',
      mcpActor
    );
    expect(replay).toMatchObject({
      ok: true,
      replayed: true,
      value: { id: created.value.id, label: 'Renamed availability' }
    });
  });
});

describe('Calendar stale versions', () => {
  async function created() {
    const harnessed = harness();
    const result = await harnessed.service.createConnection(
      preparedInput,
      'create-stale-1',
      mcpActor
    );
    if (!result.ok) throw new Error('Calendar connection was not created.');
    // The harness answers every receipt lookup with all receipts; forget the
    // create's so each call below is a first request.
    harnessed.receipts.length = 0;
    return { harnessed, connection: result.value };
  }

  it('answers a stale version with its own retryable code and a refused state with a conflict', async () => {
    const { harnessed, connection } = await created();
    const update = {
      connectionId: connection.id,
      label: 'Renamed',
      credentialReference: 'feed-main',
      direction: 'import',
      timezone: 'Europe/Warsaw',
      stalenessThresholdSeconds: 10_800
    };

    await expect(
      harnessed.service.updateConnection(
        { ...update, lockVersion: connection.version + 1 },
        'update-stale-1',
        mcpActor
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'calendar.changed_elsewhere', status: 409 }
    });
    await expect(
      harnessed.service.setConnectionState(
        {
          connectionId: connection.id,
          state: 'paused',
          lockVersion: connection.version + 1
        },
        'state-stale-1',
        mcpActor
      )
    ).resolves.toEqual({
      ok: false,
      error: { code: 'calendar.changed_elsewhere', status: 409 }
    });

    // A revoked connection refuses every change whatever version is sent.
    Object.assign(harnessed.connections[0] as Record<string, unknown>, {
      state: 'revoked'
    });
    await expect(
      harnessed.service.updateConnection(
        { ...update, lockVersion: connection.version + 1 },
        'update-revoked-1',
        mcpActor
      )
    ).resolves.toEqual({ ok: false, error: { code: 'conflict' } });
  });
});
