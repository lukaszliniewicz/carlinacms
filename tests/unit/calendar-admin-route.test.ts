import { describe, expect, it, vi } from 'vitest';

import {
  createCalendarAdminActions,
  loadAdminCalendar
} from '@carlinacms/module-calendar/server/admin';
import type { CalendarConnectionDetail } from '@carlinacms/module-calendar/server/contracts';

const connection: CalendarConnectionDetail = {
  id: '00000000-0000-4000-8000-000000000001',
  code: 'villa-google',
  label: 'Villa property calendar',
  providerKey: 'google-calendar',
  credentialReference: 'server-only-google-credential',
  resourceReference: 'server-only-booking-resource',
  direction: 'bidirectional',
  timezone: 'Europe/Warsaw',
  state: 'active',
  stalenessThresholdSeconds: 10_800,
  version: 4,
  createdAt: '2026-08-30T08:00:00.000Z',
  updatedAt: '2026-08-30T08:00:00.000Z',
  sync: {
    connectionId: '00000000-0000-4000-8000-000000000001',
    status: 'healthy',
    cursorPresent: true,
    consecutiveFailures: 0,
    lastAttemptAt: '2026-08-30T08:00:00.000Z',
    lastSuccessAt: '2026-08-30T08:00:00.000Z',
    nextReconcileAt: '2026-08-30T09:00:00.000Z',
    lastErrorCode: undefined,
    version: 3,
    updatedAt: '2026-08-30T08:00:00.000Z'
  }
};

function adminEvent(form?: FormData) {
  return {
    locals: {
      user: { id: 'admin-1', role: 'admin' },
      session: { id: 'session-1' }
    },
    getClientAddress: () => '127.0.0.1',
    url: new URL(
      `http://localhost/admin/calendar?connectionId=${connection.id}`
    ),
    ...(form
      ? {
          request: new Request('http://localhost/admin/calendar', {
            method: 'POST',
            body: form
          })
        }
      : {})
  };
}

describe('Calendar administrator route adapter', () => {
  it('projects useful health without serializing protected or opaque evidence', async () => {
    const invoke = vi.fn(async (id: string) => {
      if (id === 'calendar.connection.list')
        return { ok: true, value: [connection] };
      if (id === 'calendar.connection.read')
        return { ok: true, value: connection };
      if (id === 'calendar.event.list')
        return {
          ok: true,
          value: [
            {
              id: 'event-1',
              connectionId: connection.id,
              providerEventKey: 'provider-event-key-hash',
              sequence: 1,
              state: 'active',
              origin: 'remote',
              startDate: '2026-09-10',
              endDate: '2026-09-13',
              observedAt: '2026-08-30T08:00:00.000Z',
              evidenceHash: 'event-evidence-hash',
              sourceRevision: 1,
              constraintDeliveryState: 'applied',
              constraintReference: 'private-booking-constraint',
              constraintConsumerVersion: 2,
              version: 3,
              updatedAt: '2026-08-30T08:00:00.000Z'
            }
          ]
        };
      if (id === 'calendar.publication.list')
        return {
          ok: true,
          value: [
            {
              id: 'publication-1',
              connectionId: connection.id,
              publicationKeyHash: 'publication-key-hash',
              sourceRevision: 4,
              state: 'active',
              evidenceHash: 'publication-evidence-hash',
              lastPublishedAt: '2026-08-30T08:00:00.000Z',
              version: 2,
              updatedAt: '2026-08-30T08:00:00.000Z'
            }
          ]
        };
      throw new Error(`Unexpected operation ${id}`);
    });
    const ids = ['update-request', 'state-request'][Symbol.iterator]();
    const data = await loadAdminCalendar(
      adminEvent() as never,
      { invoke } as never,
      {
        requestId: () => ids.next().value as string,
        providerActions: [
          {
            id: 'google-connect',
            label: 'Połącz Google',
            description: 'Bezpieczne przekierowanie OAuth.',
            href: '/admin/calendar/google/connect',
            primary: true
          }
        ]
      }
    );

    expect(data).not.toHaveProperty('locale');
    expect(data).not.toHaveProperty('messages');
    expect(data).toMatchObject({
      updateRequestId: 'update-request',
      stateRequestId: 'state-request',
      selected: {
        id: connection.id,
        label: connection.label,
        sync: { status: 'healthy' }
      },
      events: [{ startDate: '2026-09-10', constraintDeliveryState: 'applied' }],
      publications: [{ state: 'active' }]
    });
    expect(invoke).toHaveBeenCalledWith(
      'calendar.connection.list',
      { limit: 200 },
      expect.objectContaining({ surface: 'admin' })
    );
    const serialized = JSON.stringify(data);
    expect(serialized).not.toMatch(
      /server-only-google-credential|server-only-booking-resource|provider-event-key-hash|event-evidence-hash|private-booking-constraint|publication-key-hash|publication-evidence-hash/u
    );
  });

  it('re-reads the server-owned credential handle and ignores any browser replacement', async () => {
    const invoke = vi.fn(async (id: string, input: unknown) => {
      if (id === 'calendar.connection.read')
        return { ok: true, value: connection };
      if (id === 'calendar.connection.update')
        return {
          ok: true,
          value: { ...connection, ...(input as object), version: 5 }
        };
      throw new Error(`Unexpected operation ${id}`);
    });
    const form = new FormData();
    form.set('connectionId', connection.id);
    form.set('label', 'Updated calendar');
    form.set('credentialReference', 'attacker-controlled-handle');
    form.set('direction', 'import');
    form.set('timezone', 'Europe/Warsaw');
    form.set('stalenessMinutes', '180');
    form.set('lockVersion', '4');
    form.set('requestId', 'calendar-update-request-1');

    await expect(
      createCalendarAdminActions({ invoke } as never).update(
        adminEvent(form) as never
      )
    ).rejects.toMatchObject({
      status: 303,
      location: `/admin/calendar?connectionId=${encodeURIComponent(connection.id)}`
    });
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'calendar.connection.update',
      {
        connectionId: connection.id,
        label: 'Updated calendar',
        credentialReference: 'server-only-google-credential',
        direction: 'import',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 10_800,
        lockVersion: 4
      },
      expect.objectContaining({
        surface: 'admin',
        idempotencyKey: 'calendar-update-request-1'
      })
    );
    expect(JSON.stringify(vi.mocked(invoke).mock.calls)).not.toContain(
      'attacker-controlled-handle'
    );
  });

  it('reports a configured-channel mismatch with a conflict status and field message', async () => {
    const invoke = vi.fn(async (id: string) => {
      if (id === 'calendar.connection.read')
        return { ok: true, value: connection };
      if (id === 'calendar.connection.update')
        return {
          ok: false,
          error: {
            code: 'calendar.connection.configuration_mismatch',
            field: 'timezone'
          }
        };
      throw new Error(`Unexpected operation ${id}`);
    });
    const form = new FormData();
    form.set('connectionId', connection.id);
    form.set('label', 'Updated calendar');
    form.set('direction', 'bidirectional');
    form.set('timezone', 'Europe/London');
    form.set('stalenessMinutes', '180');
    form.set('lockVersion', '4');
    form.set('requestId', 'calendar-update-mismatch-1');

    await expect(
      createCalendarAdminActions({ invoke } as never).update(
        adminEvent(form) as never
      )
    ).resolves.toMatchObject({
      status: 409,
      data: {
        success: false,
        message:
          'The timezone must match the deployment-configured channel for this connection.'
      }
    });
  });

  it('requires an explicit permanent-revocation confirmation', async () => {
    const invoke = vi.fn();
    const form = new FormData();
    form.set('connectionId', connection.id);
    form.set('lockVersion', '4');
    form.set('requestId', 'calendar-revoke-request-1');
    const result = await createCalendarAdminActions({ invoke } as never).revoke(
      adminEvent(form) as never
    );
    expect(result).toMatchObject({ status: 400, data: { success: false } });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('rejects unsafe provider-owned setup links before rendering them', async () => {
    const invoke = vi.fn(async () => ({ ok: true, value: [] }));
    await expect(
      loadAdminCalendar(adminEvent() as never, { invoke } as never, {
        providerActions: [
          {
            id: 'unsafe',
            label: 'Unsafe',
            description: 'This must never render.',
            href: '//provider.example/steal'
          }
        ]
      })
    ).rejects.toThrow('Calendar provider actions are invalid.');
  });
});
