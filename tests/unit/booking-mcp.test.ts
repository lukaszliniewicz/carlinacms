import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import type { BookingAdminService } from '@carlinacms/module-booking/server/contracts';
import type { BookingStaffCancellationBinding } from '@carlinacms/module-booking/server/cancellation-operations';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { bookingMcpInputSchemas } from '@carlinacms/module-booking/server/mcp-schemas';
import { registerBookingMcpOperations } from '@carlinacms/module-booking/server/mcp';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { DEFAULT_AGENT_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TOOL_PREFIX = 'bookingtest';
const COMMAND_ID_1 = '00000000-0000-4000-8000-000000000001';
const COMMAND_ID_2 = '00000000-0000-4000-8000-000000000002';
const COMMAND_ID_3 = '00000000-0000-4000-8000-000000000003';
const RESERVATION_ID = '00000000-0000-4000-8000-000000000010';
const RESOURCE_INPUT = {
  code: 'test-room',
  label: 'Test room',
  timezone: 'Europe/Warsaw',
  currency: 'PLN'
};

const siteDefinition = {
  agent: {
    serverName: 'Booking test',
    apiName: 'Booking test',
    toolPrefix: TOOL_PREFIX,
    resourceScheme: 'bookingtest',
    appPasswordHeader: 'x-booking-test'
  }
} as SiteDefinition;

const activeConnections: Array<{ client: Client; server: McpServer }> = [];

const bookingOperations = bookingCmsModule.operations.filter((operation) => {
  const audiences: readonly string[] = operation.policy?.audiences ?? [];
  return audiences.includes('api');
});
const bookingOperationIds = new Set(bookingOperations.map(({ id }) => id));

const serviceMethodNames = [
  'listResources',
  'readResource',
  'createResource',
  'updateResource',
  'archiveResource',
  'listBlocks',
  'createBlock',
  'releaseBlock',
  'listPricingPlans',
  'readPricingPlan',
  'createPricingPlanDraft',
  'replacePricingPlanRules',
  'previewPricingPlan',
  'publishPricingPlan',
  'retirePricingPlan',
  'listReservationPolicies',
  'readReservationPolicy',
  'createReservationPolicyDraft',
  'replaceReservationPolicy',
  'publishReservationPolicy',
  'retireReservationPolicy',
  'listQuotes',
  'readQuote',
  'issueQuote',
  'listHolds',
  'readHold',
  'createHold',
  'extendHold',
  'releaseHold',
  'listReservations',
  'readReservation',
  'confirmReservation',
  'checkInReservation',
  'completeReservation'
] as const;

function operationToolName(id: string) {
  return `${TOOL_PREFIX}_${id.replace(/[.-]/gu, '_')}`;
}

function credential(
  scopes: readonly ApiScope[],
  isAdmin = true
): ApiCredential {
  return {
    id: 'booking-mcp-test-credential',
    kind: 'app-password',
    userId: 'booking-mcp-admin',
    clientId: 'booking-mcp-client',
    name: 'Booking MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...scopes],
    ipAddress: '203.0.113.9',
    token: 'booking-mcp-test-token'
  };
}

function fakeBookingService(
  overrides: Record<string, (...args: unknown[]) => unknown> = {}
) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const methods = new Map<string, ReturnType<typeof vi.fn>>();
  const implementation = Object.fromEntries(
    serviceMethodNames.map((name) => {
      const method = vi.fn(async (...args: unknown[]) => {
        calls.push({ method: name, args });
        if (overrides[name]) return overrides[name](...args);
        return { ok: true, status: 200, data: { method: name } };
      });
      methods.set(name, method);
      return [name, method];
    })
  ) as unknown as BookingAdminService;
  return {
    service: implementation,
    calls,
    method(name: string) {
      return methods.get(name)!;
    }
  };
}

function operationRegistry(
  service: BookingAdminService,
  cancellation?: BookingStaffCancellationBinding
) {
  const modules = [
    { ...coreCmsModule, operations: [] },
    { ...crmCmsModule, operations: [] },
    { ...bookingCmsModule, operations: bookingOperations }
  ];
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  const bookingRegistrations = createBookingOperationRegistrations(service, {
    ...(cancellation
      ? { staffCancellation: { resolveBinding: () => cancellation } }
      : {})
  }).filter((registration) => bookingOperationIds.has(registration.id));
  return createServerOperationRegistry(cmsRegistry, bookingRegistrations);
}

async function openHarness(options: {
  readonly scopes: readonly ApiScope[];
  readonly isAdmin?: boolean;
  readonly cancellation?: BookingStaffCancellationBinding;
  readonly serviceOverrides?: Record<string, (...args: unknown[]) => unknown>;
}): Promise<{
  readonly client: Client;
  readonly server: McpServer;
  readonly service: ReturnType<typeof fakeBookingService>;
  readonly beforeInvoke: ReturnType<typeof vi.fn>;
}> {
  const apiCredential = credential(options.scopes, options.isAdmin);
  const service = fakeBookingService(options.serviceOverrides);
  const registry = operationRegistry(service.service, options.cancellation);
  const beforeInvoke = vi.fn(async () => undefined);
  const server = new McpServer({ name: 'Booking MCP test', version: '1.0.0' });
  registerBookingMcpOperations(
    server,
    apiCredential,
    siteDefinition,
    registry,
    { beforeInvoke }
  );
  const client = new Client({
    name: 'Booking MCP test client',
    version: '1.0.0'
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  activeConnections.push({ client, server });
  return { client, server, service, beforeInvoke };
}

afterEach(async () => {
  await Promise.all(
    activeConnections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('Booking MCP operations', () => {
  it('discovers all 38 private Booking operations and capabilities with write and attest scopes', async () => {
    const { client } = await openHarness({
      scopes: ['booking:write', 'booking:attest']
    });
    const names = (await client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const expectedOperationIds = bookingOperations.map(({ id }) => id).sort();
    const schemaIds = Object.keys(bookingMcpInputSchemas).sort();

    expect(bookingOperations).toHaveLength(38);
    expect(schemaIds).toEqual(expectedOperationIds);
    expect(names).toHaveLength(39);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      [
        ...expectedOperationIds.map(operationToolName),
        `${TOOL_PREFIX}_booking_capabilities`
      ].sort()
    );

    const capabilities = await client.callTool({
      name: `${TOOL_PREFIX}_booking_capabilities`,
      arguments: {}
    });
    expect(capabilities.structuredContent).toMatchObject({
      ok: true,
      data: { operations: expect.arrayContaining(expectedOperationIds) }
    });
  });

  it('withholds the operator-attested commands from a credential without booking:attest', async () => {
    const attestedIds = bookingOperations
      .filter(
        ({ policy }) =>
          (policy as { readonly attestation?: string }).attestation ===
          'operator'
      )
      .map(({ id }) => id);
    expect(attestedIds).toHaveLength(4);

    const writer = await openHarness({ scopes: ['booking:write'] });
    const writerNames = (await writer.client.listTools()).tools.map(
      ({ name }) => name
    );
    expect(writerNames).toHaveLength(35);
    for (const id of attestedIds)
      expect(writerNames).not.toContain(operationToolName(id));

    const attester = await openHarness({ scopes: ['booking:attest'] });
    const attesterNames = (await attester.client.listTools()).tools.map(
      ({ name }) => name
    );
    for (const id of attestedIds)
      expect(attesterNames).toContain(operationToolName(id));
    expect(attesterNames).not.toContain(
      operationToolName('booking.resource.create')
    );
  });

  it('exposes queries with read scope and no Booking tools without an administrator grant', async () => {
    const readOnly = await openHarness({ scopes: ['booking:read'] });
    const readNames = (await readOnly.client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const queryIds = bookingOperations
      .filter((operation) => operation.kind === 'query')
      .map(({ id }) => id);

    expect(readNames).toEqual(
      [
        ...queryIds.map(operationToolName),
        `${TOOL_PREFIX}_booking_capabilities`
      ].sort()
    );
    expect(readNames).not.toContain(
      operationToolName('booking.resource.create')
    );
    await readOnly.client.callTool({
      name: operationToolName('booking.resource.list'),
      arguments: {}
    });
    expect(readOnly.service.calls.map(({ method }) => method)).toEqual([
      'listResources'
    ]);

    const defaults = await openHarness({ scopes: DEFAULT_AGENT_SCOPES });
    const defaultNames = (await defaults.client.listTools()).tools.map(
      ({ name }) => name
    );
    expect(defaultNames).toEqual([]);

    const nonAdmin = await openHarness({
      scopes: ['booking:write'],
      isAdmin: false
    });
    expect((await nonAdmin.client.listTools()).tools).toEqual([]);
  });

  it('dispatches SDK reads and writes through the real registry with actor and command provenance', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['booking:write', 'booking:attest']
    });
    const actor = {
      userId: 'booking-mcp-admin',
      ipAddress: '203.0.113.9',
      surface: 'mcp'
    };

    const read = await client.callTool({
      name: operationToolName('booking.resource.read'),
      arguments: { resourceId: 'resource-1' }
    });
    expect(read.structuredContent).toMatchObject({ ok: true });
    expect(service.method('readResource')).toHaveBeenCalledWith(
      { resourceId: 'resource-1' },
      actor
    );

    const createInput = { input: RESOURCE_INPUT, requestId: COMMAND_ID_1 };
    await client.callTool({
      name: operationToolName('booking.resource.create'),
      arguments: createInput
    });
    await client.callTool({
      name: operationToolName('booking.resource.create'),
      arguments: createInput
    });
    expect(service.method('createResource')).toHaveBeenCalledTimes(2);
    expect(service.method('createResource')).toHaveBeenNthCalledWith(
      1,
      RESOURCE_INPUT,
      COMMAND_ID_1,
      actor
    );
    expect(service.method('createResource')).toHaveBeenNthCalledWith(
      2,
      RESOURCE_INPUT,
      COMMAND_ID_1,
      actor
    );

    await client.callTool({
      name: operationToolName('booking.resource.update'),
      arguments: {
        resourceId: 'resource-1',
        input: { ...RESOURCE_INPUT, label: 'Updated room' },
        lockVersion: 7,
        requestId: COMMAND_ID_2
      }
    });
    expect(service.method('updateResource')).toHaveBeenCalledWith(
      'resource-1',
      { ...RESOURCE_INPUT, label: 'Updated room' },
      7,
      COMMAND_ID_2,
      actor
    );

    await client.callTool({
      name: operationToolName('booking.reservation-policy.publish'),
      arguments: {
        policyId: 'policy-1',
        lockVersion: 8,
        requestId: COMMAND_ID_3,
        operatorAttested: true
      }
    });
    expect(service.method('publishReservationPolicy')).toHaveBeenCalledWith(
      {
        policyId: 'policy-1',
        lockVersion: 8,
        requestId: COMMAND_ID_3
      },
      COMMAND_ID_3,
      actor
    );

    await client.callTool({
      name: operationToolName('booking.reservation.check-in'),
      arguments: {
        reservationId: 'reservation-1',
        lockVersion: 9,
        requestId: COMMAND_ID_1,
        operatorAttested: true
      }
    });
    expect(service.method('checkInReservation')).toHaveBeenCalledWith(
      { reservationId: 'reservation-1', expectedVersion: 9 },
      COMMAND_ID_1,
      actor
    );
    expect(beforeInvoke).toHaveBeenCalledWith('booking.reservation.check-in', {
      reservationId: 'reservation-1',
      lockVersion: 9,
      requestId: COMMAND_ID_1
    });
  });

  it('rejects spoofed fields and missing command evidence before invoking the operation boundary', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['booking:write', 'booking:attest']
    });
    const advertisedNames = new Set(
      (await client.listTools()).tools.map(({ name }) => name)
    );
    const invalidCalls = [
      {
        name: operationToolName('booking.resource.read'),
        arguments: { resourceId: 'resource-1', userId: 'spoofed-user' }
      },
      {
        name: operationToolName('booking.resource.update'),
        arguments: {
          resourceId: 'resource-1',
          input: RESOURCE_INPUT,
          requestId: COMMAND_ID_1
        }
      },
      {
        name: operationToolName('booking.resource.create'),
        arguments: { input: RESOURCE_INPUT }
      },
      {
        name: operationToolName('booking.reservation.check-in'),
        arguments: {
          reservationId: 'reservation-1',
          lockVersion: 3,
          requestId: COMMAND_ID_1
        }
      },
      {
        name: operationToolName('booking.reservation.complete'),
        arguments: {
          reservationId: 'reservation-1',
          lockVersion: 3,
          requestId: COMMAND_ID_1,
          operatorAttested: false
        }
      },
      {
        name: operationToolName('booking.reservation.cancellation.request'),
        arguments: {
          reservationId: RESERVATION_ID,
          lockVersion: 3,
          requestId: COMMAND_ID_1,
          reviewedRefundBasisPoints: 2500
        }
      },
      {
        name: operationToolName('booking.reservation-policy.publish'),
        arguments: {
          policyId: 'policy-1',
          lockVersion: 3,
          requestId: COMMAND_ID_1
        }
      }
    ];

    expect(invalidCalls.every((call) => advertisedNames.has(call.name))).toBe(
      true
    );
    const denied = await Promise.all(
      invalidCalls.map(async (call) => {
        try {
          return (await client.callTool(call)).isError === true;
        } catch {
          return true;
        }
      })
    );

    expect(denied).toEqual(invalidCalls.map(() => true));
    expect(beforeInvoke).not.toHaveBeenCalled();
    expect(service.calls).toHaveLength(0);
  });

  it('passes cancellation review inputs to the durable binding and reports disabled workflows', async () => {
    const cancellation = {
      read: vi.fn(async (reservationId: string) => ({
        ok: true,
        status: 200,
        data: { reservationId }
      })),
      preview: vi.fn(async (input: Record<string, unknown>) => ({
        ok: true,
        status: 200,
        data: input
      })),
      request: vi.fn(
        async (
          input: Record<string, unknown>,
          actor: { userId: string; ipAddress: string; surface: string }
        ) => ({ ok: true, status: 202, data: { input, actor } })
      )
    } as unknown as BookingStaffCancellationBinding;
    const enabled = await openHarness({
      scopes: ['booking:write', 'booking:attest'],
      cancellation
    });
    const previewRequestId = '00000000-0000-4000-8000-000000000011';
    const cancellationRequestId = '00000000-0000-4000-8000-000000000012';

    await enabled.client.callTool({
      name: operationToolName('booking.reservation.cancellation.preview'),
      arguments: {
        reservationId: RESERVATION_ID,
        lockVersion: 5,
        requestId: previewRequestId
      }
    });
    expect(cancellation.preview).toHaveBeenCalledWith({
      reservationId: RESERVATION_ID,
      expectedVersion: 5,
      correlationId: `staff-cancellation:${previewRequestId}`
    });

    await enabled.client.callTool({
      name: operationToolName('booking.reservation.cancellation.request'),
      arguments: {
        reservationId: RESERVATION_ID,
        lockVersion: 6,
        requestId: cancellationRequestId,
        reviewedRefundBasisPoints: 3750,
        operatorAttested: true
      }
    });
    expect(cancellation.request).toHaveBeenCalledWith(
      {
        reservationId: RESERVATION_ID,
        expectedVersion: 6,
        requestId: cancellationRequestId,
        correlationId: `staff-cancellation:${cancellationRequestId}`,
        reviewedRefundBasisPoints: 3750
      },
      {
        userId: 'booking-mcp-admin',
        ipAddress: '203.0.113.9',
        surface: 'mcp'
      }
    );

    const disabled = await openHarness({
      scopes: ['booking:write', 'booking:attest']
    });
    const result = await disabled.client.callTool({
      name: operationToolName('booking.reservation.cancellation.preview'),
      arguments: {
        reservationId: RESERVATION_ID,
        lockVersion: 5,
        requestId: previewRequestId
      }
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: {
        ok: false,
        error: { code: 'disabled', status: 503 }
      }
    });
  });

  it('sanitizes unexpected errors and enforces registry authorization for guests and missing scopes', async () => {
    const { client, service: failingService } = await openHarness({
      scopes: ['booking:read'],
      serviceOverrides: {
        listResources: async () => {
          throw new Error('database-password=private-value');
        }
      }
    });
    const failure = await client.callTool({
      name: operationToolName('booking.resource.list'),
      arguments: {}
    });
    expect(failure).toMatchObject({
      isError: true,
      structuredContent: {
        ok: false,
        error: {
          code: 'server_error',
          status: 503,
          message: 'Booking operation is temporarily unavailable.'
        }
      }
    });
    expect(JSON.stringify(failure)).not.toContain('database-password');
    expect(failingService.method('listResources')).toHaveBeenCalledTimes(1);

    const registry = operationRegistry(fakeBookingService().service);
    const guest = operationContextFromGuest({
      guestId: 'guest-1',
      sessionId: 'session-1',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    await expect(
      registry.invoke('booking.resource.list', {}, guest)
    ).rejects.toMatchObject({
      status: 403,
      code: 'operation_forbidden'
    });
    await expect(
      registry.invoke(
        'booking.resource.list',
        {},
        operationContextFromCredential(credential([], true), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'missing_scope' });
    await expect(
      registry.invoke(
        'booking.resource.list',
        {},
        operationContextFromCredential(
          credential(['booking:write'], false),
          'mcp'
        )
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
  });
});
