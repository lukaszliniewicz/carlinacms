import { describe, expect, it, vi } from 'vitest';

import {
  operationContextFromCredential,
  operationContextFromEditor,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { createBookingStaffCancellationRegistrations } from '@carlinacms/module-booking/server/cancellation-operations';
import type { BookingAdminService } from '@carlinacms/module-booking/server/contracts';
import { createCrmOperationRegistrations } from '@carlinacms/module-crm/server/operations';
import type { CrmAdminService } from '@carlinacms/module-crm/server/admin-service';
import { createConsentCatalogueAdminOperationRegistrations } from '@carlinacms/module-consent/server/catalogue-admin-operations';
import type { ConsentCatalogueAdminService } from '@carlinacms/module-consent/server/contracts';
import { createCalendarOperationRegistrations } from '@carlinacms/module-calendar/server/operations';
import type { CalendarAdminService } from '@carlinacms/module-calendar/server/contracts';

/**
 * Pins each module's administrator derivation: the actor record its services
 * receive and the message its operations throw for a non-administrator. The
 * five modules share the guard but keep different actor shapes on purpose.
 */

const admin = operationContextFromEditor(
  { user: { id: 'admin-1' }, isAdmin: true },
  '192.0.2.10'
);
const nonAdmin = operationContextFromEditor(
  { user: { id: 'editor-1' }, isAdmin: false },
  '192.0.2.11'
);
const mcp = operationContextFromCredential(
  {
    id: 'credential-1',
    kind: 'oauth',
    userId: 'api-admin-1',
    clientId: 'client-1',
    name: 'operator',
    roles: ['admin'],
    isAdmin: true,
    canPublish: true,
    scopes: ['schema:read'],
    ipAddress: '192.0.2.12',
    token: 'token-1'
  },
  'mcp',
  undefined,
  { operatorAttested: true }
);

function handler(
  registrations: readonly {
    id: string;
    handler: (input: never, context: OperationContext) => unknown;
  }[],
  id: string
) {
  const registration = registrations.find((entry) => entry.id === id);
  if (!registration) throw new Error(`Missing operation ${id}.`);
  return registration.handler;
}

function bookingHandlers(listResources: ReturnType<typeof vi.fn>) {
  return createBookingOperationRegistrations({
    listResources
  } as unknown as BookingAdminService);
}

function crmHandlers(list: ReturnType<typeof vi.fn>) {
  return createCrmOperationRegistrations({
    list
  } as unknown as CrmAdminService);
}

function consentHandlers(
  listCatalogue: ReturnType<typeof vi.fn<(actor: unknown) => Promise<unknown>>>
) {
  return createConsentCatalogueAdminOperationRegistrations({
    listCatalogue
  } as unknown as ConsentCatalogueAdminService);
}

function calendarHandlers(listConnections: ReturnType<typeof vi.fn>) {
  return createCalendarOperationRegistrations({
    service: { listConnections } as unknown as CalendarAdminService,
    channels: {} as never,
    scheduler: {} as never
  });
}

describe('module administrator derivation', () => {
  it('passes Booking its userId, address and surface from both administrator surfaces', async () => {
    const listResources = vi.fn(async () => ({ ok: true }));
    const list = handler(
      bookingHandlers(listResources),
      'booking.resource.list'
    );
    await list({} as never, admin);
    await list({} as never, mcp);
    expect(listResources.mock.calls).toEqual([
      [{}, { userId: 'admin-1', ipAddress: '192.0.2.10', surface: 'admin' }],
      [{}, { userId: 'api-admin-1', ipAddress: '192.0.2.12', surface: 'mcp' }]
    ]);
    expect(() => list({} as never, nonAdmin)).toThrow(
      'Booking administration requires an authenticated administrator.'
    );
  });

  it('guards the staff cancellation registrations with the same Booking actor', async () => {
    const registrations = createBookingStaffCancellationRegistrations({
      resolveBinding: () => undefined
    });
    const preview = handler(
      registrations,
      'booking.reservation.cancellation.preview'
    );
    await expect(preview({} as never, admin)).resolves.toEqual({
      ok: false,
      code: 'disabled'
    });
    await expect(preview({} as never, mcp)).resolves.toEqual({
      ok: false,
      code: 'disabled'
    });
    await expect(preview({} as never, nonAdmin)).rejects.toThrow(
      'Booking administration requires an authenticated administrator.'
    );
  });

  it('passes CRM the credential and attestation of an MCP administrator', async () => {
    const list = vi.fn(async () => ({ ok: true }));
    const partyList = handler(crmHandlers(list), 'crm.party.list');
    await partyList({} as never, admin);
    await partyList({} as never, mcp);
    expect(list.mock.calls).toEqual([
      [
        {},
        {
          userId: 'admin-1',
          ipAddress: '192.0.2.10',
          surface: 'admin'
        }
      ],
      [
        {},
        {
          userId: 'api-admin-1',
          ipAddress: '192.0.2.12',
          surface: 'mcp',
          credentialId: 'credential-1',
          operatorAttested: true
        }
      ]
    ]);
    expect(() => partyList({} as never, nonAdmin)).toThrow(
      'CRM administration requires an authenticated administrator on the admin surface or through MCP.'
    );
  });

  it('passes Consent a frozen catalogue actor and rejects other callers', async () => {
    const listCatalogue = vi.fn(async (_actor: unknown) => ({ ok: true }));
    const read = handler(
      consentHandlers(listCatalogue),
      'consent.catalogue.read'
    );
    await read({} as never, mcp);
    const actor = listCatalogue.mock.calls[0]![0] as Record<string, unknown>;
    expect(actor).toEqual({
      userId: 'api-admin-1',
      ipAddress: '192.0.2.12',
      surface: 'mcp',
      credentialId: 'credential-1',
      operatorAttested: true
    });
    expect(Object.isFrozen(actor)).toBe(true);
    expect(() => read({} as never, nonAdmin)).toThrow(
      'Consent catalogue administration requires an authenticated administrator.'
    );
  });

  it('passes Calendar its actorId and rejects other callers', async () => {
    const listConnections = vi.fn(async () => ({ ok: true }));
    const list = handler(
      calendarHandlers(listConnections),
      'calendar.connection.list'
    );
    await list({} as never, admin);
    await list({} as never, mcp);
    expect(listConnections.mock.calls).toEqual([
      [{}, { surface: 'admin', actorId: 'admin-1' }],
      [
        {},
        {
          surface: 'mcp',
          actorId: 'api-admin-1',
          credentialId: 'credential-1',
          operatorAttested: true
        }
      ]
    ]);
    expect(() => list({} as never, nonAdmin)).toThrow(
      'Calendar administration requires an authenticated administrator.'
    );
  });
});
