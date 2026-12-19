import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { calendarCmsModule } from '@carlinacms/module-calendar/definition';
import type { CalendarAdminService } from '@carlinacms/module-calendar/server/contracts';
import { createCalendarOperationRegistrations } from '@carlinacms/module-calendar/server/operations';
import { calendarMcpInputSchemas } from '@carlinacms/module-calendar/server/mcp-schemas';
import { registerCalendarMcpOperations } from '@carlinacms/module-calendar/server/mcp';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { DEFAULT_AGENT_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TOOL_PREFIX = 'calendartest';
const IDEMPOTENCY_KEY = 'calendar-command-1';
const CONNECTION_ID = '00000000-0000-4000-8000-000000000001';

const siteDefinition = {
  agent: {
    serverName: 'Calendar test',
    apiName: 'Calendar test',
    toolPrefix: TOOL_PREFIX,
    resourceScheme: 'calendartest',
    appPasswordHeader: 'x-calendar-test'
  }
} as SiteDefinition;

const activeConnections: Array<{ client: Client; server: McpServer }> = [];

const calendarOperations = calendarCmsModule.operations.filter((operation) => {
  const audiences: readonly string[] = operation.policy?.audiences ?? [];
  return audiences.includes('api');
});
const calendarOperationIds = new Set(calendarOperations.map(({ id }) => id));

const serviceMethodNames = [
  'listConnections',
  'readConnection',
  'createConnection',
  'findCompletedConnectionCreate',
  'recordConnectionRefresh',
  'updateConnection',
  'setConnectionState',
  'listEvents',
  'listPublications'
] as const;

const preparedInput = {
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

const configuredChannels = [
  {
    code: 'airbnb',
    label: 'Airbnb availability',
    provider: 'icalendar',
    providerLabel: 'iCalendar feed',
    direction: 'import',
    timezone: 'Europe/Warsaw',
    installed: false
  }
] as const;

function operationToolName(id: string) {
  return `${TOOL_PREFIX}_${id.replace(/[.-]/gu, '_')}`;
}

function credential(
  scopes: readonly ApiScope[],
  isAdmin = true
): ApiCredential {
  return {
    id: 'calendar-mcp-test-credential',
    kind: 'app-password',
    userId: 'calendar-mcp-admin',
    clientId: 'calendar-mcp-client',
    name: 'Calendar MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...scopes],
    ipAddress: '203.0.113.9',
    token: 'calendar-mcp-test-token'
  };
}

function fakeCalendarService() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const methods = new Map<string, ReturnType<typeof vi.fn>>();
  const implementation = Object.fromEntries(
    serviceMethodNames.map((name) => {
      const method = vi.fn(async (...args: unknown[]) => {
        calls.push({ method: name, args });
        if (name === 'findCompletedConnectionCreate') return null;
        return { ok: true, value: { method: name } };
      });
      methods.set(name, method);
      return [name, method];
    })
  ) as unknown as CalendarAdminService;
  return {
    service: implementation,
    calls,
    method(name: string) {
      return methods.get(name)!;
    }
  };
}

function fakeChannels() {
  return {
    listConfigured: vi.fn(async () => configuredChannels),
    prepare: vi.fn(async () => preparedInput)
  };
}

function fakeScheduler() {
  return {
    schedule: vi.fn(async () => ({ syncJobs: 1, publicationJobs: 0 }))
  };
}

function operationRegistry(
  service: CalendarAdminService,
  channels: ReturnType<typeof fakeChannels>,
  scheduler: ReturnType<typeof fakeScheduler>
) {
  const modules = [
    { ...coreCmsModule, operations: [] },
    { ...calendarCmsModule, operations: calendarOperations }
  ];
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  const registrations = createCalendarOperationRegistrations({
    service,
    channels,
    scheduler
  }).filter((registration) => calendarOperationIds.has(registration.id));
  return createServerOperationRegistry(cmsRegistry, registrations);
}

async function openHarness(options: {
  readonly scopes: readonly ApiScope[];
  readonly isAdmin?: boolean;
}) {
  const apiCredential = credential(options.scopes, options.isAdmin);
  const service = fakeCalendarService();
  const channels = fakeChannels();
  const scheduler = fakeScheduler();
  const registry = operationRegistry(service.service, channels, scheduler);
  const beforeInvoke = vi.fn(async () => undefined);
  const server = new McpServer({
    name: 'Calendar MCP test',
    version: '1.0.0'
  });
  registerCalendarMcpOperations(
    server,
    apiCredential,
    siteDefinition,
    registry,
    { beforeInvoke }
  );
  const client = new Client({
    name: 'Calendar MCP test client',
    version: '1.0.0'
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  activeConnections.push({ client, server });
  return {
    client,
    server,
    service,
    channels,
    scheduler,
    registry,
    beforeInvoke
  };
}

afterEach(async () => {
  await Promise.all(
    activeConnections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('Calendar MCP operations', () => {
  it('exposes every connection and channel tool to an administrator credential with the write scope', async () => {
    const { client } = await openHarness({ scopes: ['calendar:write'] });
    const names = (await client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const expectedOperationIds = calendarOperations.map(({ id }) => id).sort();
    const schemaIds = Object.keys(calendarMcpInputSchemas).sort();

    expect(calendarOperations).toHaveLength(9);
    expect(schemaIds).toEqual(expectedOperationIds);
    expect(names).toEqual(expectedOperationIds.map(operationToolName).sort());
  });

  it('exposes only queries with the read scope and no tools without an administrator grant', async () => {
    const readOnly = await openHarness({ scopes: ['calendar:read'] });
    const readNames = (await readOnly.client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const queryIds = calendarOperations
      .filter((operation) => operation.kind === 'query')
      .map(({ id }) => id);

    expect(readNames).toEqual(queryIds.map(operationToolName).sort());
    expect(readNames).not.toContain(
      operationToolName('calendar.connection.create')
    );

    const defaults = await openHarness({ scopes: DEFAULT_AGENT_SCOPES });
    expect((await defaults.client.listTools()).tools).toEqual([]);

    const nonAdmin = await openHarness({
      scopes: ['calendar:write'],
      isAdmin: false
    });
    expect((await nonAdmin.client.listTools()).tools).toEqual([]);
  });

  it('dispatches reads and writes through the registry with the mcp actor and the key in the context', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['calendar:write']
    });
    const actor = {
      surface: 'mcp',
      actorId: 'calendar-mcp-admin',
      credentialId: 'calendar-mcp-test-credential'
    };

    const read = await client.callTool({
      name: operationToolName('calendar.connection.list'),
      arguments: { limit: 10 }
    });
    expect(read.structuredContent).toMatchObject({ ok: true });
    expect(service.method('listConnections')).toHaveBeenCalledWith(
      { limit: 10 },
      actor
    );

    // The credential handle is server-owned: the tool refuses one, and the
    // operation keeps the stored handle.
    const handleRefused = await client.callTool({
      name: operationToolName('calendar.connection.update'),
      arguments: {
        connectionId: CONNECTION_ID,
        label: 'Updated calendar',
        credentialReference: 'other-feed',
        direction: 'bidirectional',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 3_600,
        lockVersion: 2,
        idempotencyKey: IDEMPOTENCY_KEY
      }
    });
    expect(handleRefused.isError).toBe(true);
    expect(service.method('updateConnection')).not.toHaveBeenCalled();
    service.method('readConnection').mockResolvedValueOnce({
      ok: true,
      value: { credentialReference: 'feed-main' }
    });
    await client.callTool({
      name: operationToolName('calendar.connection.update'),
      arguments: {
        connectionId: CONNECTION_ID,
        label: 'Updated calendar',
        direction: 'bidirectional',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 3_600,
        lockVersion: 2,
        idempotencyKey: IDEMPOTENCY_KEY
      }
    });
    expect(service.method('updateConnection')).toHaveBeenCalledWith(
      {
        connectionId: CONNECTION_ID,
        label: 'Updated calendar',
        credentialReference: 'feed-main',
        direction: 'bidirectional',
        timezone: 'Europe/Warsaw',
        stalenessThresholdSeconds: 3_600,
        lockVersion: 2
      },
      IDEMPOTENCY_KEY,
      actor
    );
    expect(service.method('readConnection')).toHaveBeenCalledWith(
      { connectionId: CONNECTION_ID },
      actor
    );
    expect(beforeInvoke).toHaveBeenCalledWith('calendar.connection.update', {
      connectionId: CONNECTION_ID,
      label: 'Updated calendar',
      direction: 'bidirectional',
      timezone: 'Europe/Warsaw',
      stalenessThresholdSeconds: 3_600,
      lockVersion: 2
    });
  });

  it('creates a connection end to end from a configured channel code', async () => {
    const { client, service, channels } = await openHarness({
      scopes: ['calendar:write']
    });

    await client.callTool({
      name: operationToolName('calendar.connection.create'),
      arguments: { code: 'airbnb', idempotencyKey: IDEMPOTENCY_KEY }
    });

    expect(channels.prepare).toHaveBeenCalledWith('airbnb');
    expect(service.method('createConnection')).toHaveBeenCalledWith(
      preparedInput,
      IDEMPOTENCY_KEY,
      {
        surface: 'mcp',
        actorId: 'calendar-mcp-admin',
        credentialId: 'calendar-mcp-test-credential'
      }
    );
    expect(
      service.method('findCompletedConnectionCreate')
    ).toHaveBeenCalledWith({ code: 'airbnb' }, IDEMPOTENCY_KEY, {
      surface: 'mcp',
      actorId: 'calendar-mcp-admin',
      credentialId: 'calendar-mcp-test-credential'
    });
  });

  it('replays a completed create before verifying the provider again', async () => {
    const { client, service, channels } = await openHarness({
      scopes: ['calendar:write']
    });
    service.method('findCompletedConnectionCreate').mockResolvedValueOnce({
      ok: true,
      value: { id: CONNECTION_ID, code: 'airbnb' },
      replayed: true
    });
    channels.prepare.mockRejectedValueOnce(new Error('Provider unavailable.'));

    const result = await client.callTool({
      name: operationToolName('calendar.connection.create'),
      arguments: { code: 'airbnb', idempotencyKey: IDEMPOTENCY_KEY }
    });

    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      ok: true,
      data: {
        ok: true,
        value: { id: CONNECTION_ID, code: 'airbnb' },
        replayed: true
      }
    });
    expect(channels.prepare).not.toHaveBeenCalled();
    expect(service.method('createConnection')).not.toHaveBeenCalled();
  });

  it('lists configured channels and queues a forced refresh through the registry', async () => {
    const { client, service, channels, scheduler } = await openHarness({
      scopes: ['calendar:write']
    });

    const listed = await client.callTool({
      name: operationToolName('calendar.channel.list'),
      arguments: {}
    });
    expect(listed.structuredContent).toMatchObject({ ok: true });
    expect(channels.listConfigured).toHaveBeenCalledOnce();
    expect(service.calls).toHaveLength(0);

    await client.callTool({
      name: operationToolName('calendar.connection.refresh'),
      arguments: {
        connectionId: CONNECTION_ID,
        idempotencyKey: IDEMPOTENCY_KEY
      }
    });
    expect(scheduler.schedule).toHaveBeenCalledWith({
      force: true,
      connectionId: CONNECTION_ID,
      requestId: IDEMPOTENCY_KEY
    });
    expect(service.method('recordConnectionRefresh')).toHaveBeenCalledWith(
      { connectionId: CONNECTION_ID },
      IDEMPOTENCY_KEY,
      {
        surface: 'mcp',
        actorId: 'calendar-mcp-admin',
        credentialId: 'calendar-mcp-test-credential'
      }
    );
  });

  it('refuses the attested set-state tool without operatorAttested before invoking the operation', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['calendar:write']
    });

    const denied = await client
      .callTool({
        name: operationToolName('calendar.connection.set-state'),
        arguments: {
          connectionId: CONNECTION_ID,
          state: 'revoked',
          lockVersion: 2,
          idempotencyKey: IDEMPOTENCY_KEY
        }
      })
      .then(
        (result) => result.isError === true,
        () => true
      );
    expect(denied).toBe(true);
    expect(service.method('setConnectionState')).not.toHaveBeenCalled();
    expect(beforeInvoke).not.toHaveBeenCalled();

    await client.callTool({
      name: operationToolName('calendar.connection.set-state'),
      arguments: {
        connectionId: CONNECTION_ID,
        state: 'paused',
        lockVersion: 2,
        idempotencyKey: IDEMPOTENCY_KEY,
        operatorAttested: true
      }
    });
    expect(service.method('setConnectionState')).toHaveBeenCalledWith(
      { connectionId: CONNECTION_ID, state: 'paused', lockVersion: 2 },
      IDEMPOTENCY_KEY,
      {
        surface: 'mcp',
        actorId: 'calendar-mcp-admin',
        credentialId: 'calendar-mcp-test-credential',
        operatorAttested: true
      }
    );
  });

  it('refuses guest, missing-scope and non-admin API principals at the registry', async () => {
    const { registry } = await openHarness({ scopes: ['calendar:read'] });

    const guest = operationContextFromGuest({
      guestId: 'guest-1',
      sessionId: 'session-1',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    await expect(
      registry.invoke('calendar.connection.list', {}, guest)
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });

    await expect(
      registry.invoke(
        'calendar.connection.list',
        {},
        operationContextFromCredential(credential([], true), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'missing_scope' });

    await expect(
      registry.invoke(
        'calendar.connection.list',
        {},
        operationContextFromCredential(
          credential(['calendar:read'], false),
          'mcp'
        )
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
  });
});
