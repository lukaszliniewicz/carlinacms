import { describe, expect, it, vi } from 'vitest';

import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import type { CalendarDatabase } from '@carlinacms/module-calendar/server/database';
import { createCalendarRepository } from '@carlinacms/module-calendar/server/repository';
import { createCalendarAdminService } from '@carlinacms/module-calendar/server/service';

const NOW = new Date('2026-10-14T12:00:00.000Z');
const CONNECTION_ID = '00000000-0000-4000-8000-000000000001';

function harness() {
  const inserted: Array<{
    readonly table: unknown;
    readonly value: Record<string, unknown>;
  }> = [];
  const insert = vi.fn((table: unknown) => ({
    values(value: Record<string, unknown>) {
      inserted.push({ table, value });
      return Promise.resolve();
    }
  }));
  const database = { insert } as unknown as CalendarDatabase;
  let idCounter = 0;
  const service = createCalendarAdminService({
    repository: createCalendarRepository({ database }),
    clock: { now: () => new Date(NOW) },
    idFactory: {
      next: () =>
        `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`
    }
  });
  return { service, inserted };
}

describe('Calendar refresh audit provenance', () => {
  it('records an MCP refresh request with its credential and attestation provenance', async () => {
    const harnessed = harness();

    await expect(
      harnessed.service.recordConnectionRefresh(
        { connectionId: CONNECTION_ID },
        'refresh-request-1',
        {
          surface: 'mcp',
          actorId: 'calendar-mcp-admin',
          credentialId: 'calendar-mcp-credential',
          operatorAttested: true
        }
      )
    ).resolves.toMatchObject({ ok: true });

    expect(harnessed.inserted).toHaveLength(1);
    expect(harnessed.inserted[0]).toEqual({
      table: auditEvents,
      value: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        actorId: 'calendar-mcp-admin',
        action: 'calendar.connection.refresh',
        entityType: 'calendar_connection',
        entityId: CONNECTION_ID,
        payload: {
          surface: 'mcp',
          credentialId: 'calendar-mcp-credential',
          operatorAttested: true,
          connectionId: CONNECTION_ID
        },
        ipAddress: null,
        createdAt: NOW
      }
    });
  });

  it('records an administrator refresh request as the admin surface', async () => {
    const harnessed = harness();

    await expect(
      harnessed.service.recordConnectionRefresh(
        { connectionId: CONNECTION_ID },
        'refresh-request-2',
        { surface: 'admin', actorId: 'admin-1' }
      )
    ).resolves.toMatchObject({ ok: true });

    const row = harnessed.inserted[0]?.value;
    expect(row).toMatchObject({
      actorId: 'admin-1',
      action: 'calendar.connection.refresh',
      entityType: 'calendar_connection',
      entityId: CONNECTION_ID,
      payload: { surface: 'admin', connectionId: CONNECTION_ID }
    });
    expect(row?.payload).not.toHaveProperty('credentialId');
    expect(row?.payload).not.toHaveProperty('operatorAttested');
  });
});
