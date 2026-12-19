import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import type { CrmAdminService } from '@carlinacms/module-crm/server/admin-service';
import { createCrmOperationRegistrations } from '@carlinacms/module-crm/server/operations';
import { crmMcpInputSchemas } from '@carlinacms/module-crm/server/mcp-schemas';
import { registerCrmMcpOperations } from '@carlinacms/module-crm/server/mcp';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { DEFAULT_AGENT_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TOOL_PREFIX = 'crmtest';
const KEY_1 = 'crm-mcp-key-0001';
const KEY_2 = 'crm-mcp-key-0002';
const KEY_3 = 'crm-mcp-key-0003';
const PARTY_INPUT = {
  kind: 'person',
  names: [{ display: 'Ada Lovelace' }],
  contactPoints: [{ kind: 'email', value: 'ada@example.test' }],
  addresses: []
};

const siteDefinition = {
  agent: {
    serverName: 'CRM test',
    apiName: 'CRM test',
    toolPrefix: TOOL_PREFIX,
    resourceScheme: 'crmtest',
    appPasswordHeader: 'x-crm-test'
  }
} as SiteDefinition;

const activeConnections: Array<{ client: Client; server: McpServer }> = [];

const crmOperations = crmCmsModule.operations ?? [];
const crmOperationIds = new Set(crmOperations.map(({ id }) => id));

const serviceMethodNames = [
  'list',
  'read',
  'findCandidates',
  'create',
  'update',
  'listInteractions',
  'createInteraction',
  'readAssociations',
  'replaceTags',
  'replaceRelationships',
  'prepareMerge',
  'applyMerge'
] as const;

function operationToolName(id: string) {
  return `${TOOL_PREFIX}_${id.replace(/[.-]/gu, '_')}`;
}

function credential(
  scopes: readonly ApiScope[],
  isAdmin = true
): ApiCredential {
  return {
    id: 'crm-mcp-test-credential',
    kind: 'app-password',
    userId: 'crm-mcp-admin',
    clientId: 'crm-mcp-client',
    name: 'CRM MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...scopes],
    ipAddress: '203.0.113.9',
    token: 'crm-mcp-test-token'
  };
}

function fakeCrmService() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const methods = new Map<string, ReturnType<typeof vi.fn>>();
  const implementation = Object.fromEntries(
    serviceMethodNames.map((name) => {
      const method = vi.fn(async (...args: unknown[]) => {
        calls.push({ method: name, args });
        return { ok: true, status: 200, data: { method: name } };
      });
      methods.set(name, method);
      return [name, method];
    })
  ) as unknown as CrmAdminService;
  return {
    service: implementation,
    calls,
    method(name: string) {
      return methods.get(name)!;
    }
  };
}

function operationRegistry(service: CrmAdminService) {
  const modules = [
    { ...coreCmsModule, operations: [] },
    { ...crmCmsModule, operations: crmOperations }
  ];
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  const registrations = createCrmOperationRegistrations(service).filter(
    (registration) => crmOperationIds.has(registration.id)
  );
  return createServerOperationRegistry(cmsRegistry, registrations);
}

async function openHarness(options: {
  readonly scopes: readonly ApiScope[];
  readonly isAdmin?: boolean;
}): Promise<{
  readonly client: Client;
  readonly server: McpServer;
  readonly service: ReturnType<typeof fakeCrmService>;
  readonly registry: ReturnType<typeof operationRegistry>;
}> {
  const apiCredential = credential(options.scopes, options.isAdmin);
  const service = fakeCrmService();
  const registry = operationRegistry(service.service);
  const server = new McpServer({ name: 'CRM MCP test', version: '1.0.0' });
  registerCrmMcpOperations(server, apiCredential, siteDefinition, registry);
  const client = new Client({ name: 'CRM MCP test client', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  activeConnections.push({ client, server });
  return { client, server, service, registry };
}

afterEach(async () => {
  await Promise.all(
    activeConnections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('CRM MCP operations', () => {
  it('discovers all 12 CRM operations with the write and privacy scopes', async () => {
    const { client } = await openHarness({
      scopes: ['crm:write', 'crm:privacy']
    });
    const names = (await client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const expectedOperationIds = crmOperations.map(({ id }) => id).sort();
    const schemaIds = Object.keys(crmMcpInputSchemas).sort();

    expect(crmOperations).toHaveLength(12);
    expect(schemaIds).toEqual(expectedOperationIds);
    expect(names).toEqual(expectedOperationIds.map(operationToolName).sort());
  });

  it('exposes queries with read scope and no CRM tools without the CRM scopes or an administrator', async () => {
    const readOnly = await openHarness({ scopes: ['crm:read'] });
    const readNames = (await readOnly.client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const queryIds = crmOperations
      .filter((operation) => operation.kind === 'query')
      .map(({ id }) => id);

    expect(queryIds).toHaveLength(5);
    expect(readNames).toEqual(queryIds.map(operationToolName).sort());
    expect(readNames).not.toContain(operationToolName('crm.party.create'));
    await readOnly.client.callTool({
      name: operationToolName('crm.party.list'),
      arguments: {}
    });
    expect(readOnly.service.calls.map(({ method }) => method)).toEqual([
      'list'
    ]);

    const writeOnly = await openHarness({ scopes: ['crm:write'] });
    const writeNames = (await writeOnly.client.listTools()).tools.map(
      ({ name }) => name
    );
    expect(writeNames).toContain(operationToolName('crm.party.create'));
    expect(writeNames).not.toContain(
      operationToolName('crm.party.merge.apply')
    );

    const defaults = await openHarness({ scopes: DEFAULT_AGENT_SCOPES });
    expect((await defaults.client.listTools()).tools).toEqual([]);

    const nonAdmin = await openHarness({
      scopes: ['crm:write', 'crm:privacy'],
      isAdmin: false
    });
    expect((await nonAdmin.client.listTools()).tools).toEqual([]);
  });

  it('dispatches reads and commands through the registry with the MCP actor and context idempotency key', async () => {
    const { client, service } = await openHarness({
      scopes: ['crm:write', 'crm:privacy']
    });
    const actor = {
      userId: 'crm-mcp-admin',
      ipAddress: '203.0.113.9',
      surface: 'mcp',
      credentialId: 'crm-mcp-test-credential'
    };

    const read = await client.callTool({
      name: operationToolName('crm.party.read'),
      arguments: { partyId: 'party-1' }
    });
    expect(read.structuredContent).toMatchObject({ ok: true });
    expect(service.method('read')).toHaveBeenCalledWith('party-1', actor);

    await client.callTool({
      name: operationToolName('crm.party.create'),
      arguments: { input: PARTY_INPUT, idempotencyKey: KEY_1 }
    });
    expect(service.method('create')).toHaveBeenCalledWith(
      PARTY_INPUT,
      KEY_1,
      actor
    );

    await client.callTool({
      name: operationToolName('crm.interaction.create'),
      arguments: {
        partyId: 'party-1',
        input: { title: 'Called', body: 'Discussed renewal.' },
        idempotencyKey: KEY_2
      }
    });
    expect(service.method('createInteraction')).toHaveBeenCalledWith(
      'party-1',
      { title: 'Called', body: 'Discussed renewal.' },
      KEY_2,
      actor
    );

    await client.callTool({
      name: operationToolName('crm.party.update'),
      arguments: {
        partyId: 'party-1',
        input: PARTY_INPUT,
        lockVersion: 4,
        idempotencyKey: KEY_3
      }
    });
    expect(service.method('update')).toHaveBeenCalledWith(
      'party-1',
      PARTY_INPUT,
      4,
      actor
    );

    await client.callTool({
      name: operationToolName('crm.party.tags.replace'),
      arguments: {
        partyId: 'party-1',
        lockVersion: 5,
        tagKeys: ['vip'],
        idempotencyKey: KEY_1
      }
    });
    expect(service.method('replaceTags')).toHaveBeenCalledWith(
      { partyId: 'party-1', lockVersion: 5, tagKeys: ['vip'] },
      actor
    );

    await client.callTool({
      name: operationToolName('crm.party.merge.prepare'),
      arguments: {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        idempotencyKey: KEY_2
      }
    });
    expect(service.method('prepareMerge')).toHaveBeenCalledWith(
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        requestId: KEY_2
      },
      actor
    );

    await client.callTool({
      name: operationToolName('crm.party.merge.apply'),
      arguments: {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        survivorExpectedVersion: 3,
        loserExpectedVersion: 2,
        planHash: 'a'.repeat(64),
        reviewToken: 'raw-review-token',
        idempotencyKey: KEY_3,
        operatorAttested: true
      }
    });
    expect(service.method('applyMerge')).toHaveBeenCalledWith(
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        survivorExpectedVersion: 3,
        loserExpectedVersion: 2,
        planHash: 'a'.repeat(64),
        reviewToken: 'raw-review-token',
        requestId: KEY_3
      },
      { ...actor, operatorAttested: true }
    );
  });

  it('refuses the attested merge tool without operatorAttested and rejects spoofed or keyless input', async () => {
    const { client, service } = await openHarness({
      scopes: ['crm:write', 'crm:privacy']
    });
    const advertisedNames = new Set(
      (await client.listTools()).tools.map(({ name }) => name)
    );
    const mergeArguments = {
      survivorPartyId: 'party-1',
      loserPartyId: 'party-2',
      survivorExpectedVersion: 3,
      loserExpectedVersion: 2,
      planHash: 'a'.repeat(64),
      reviewToken: 'raw-review-token',
      idempotencyKey: KEY_1
    };
    const invalidCalls = [
      {
        name: operationToolName('crm.party.merge.apply'),
        arguments: mergeArguments
      },
      {
        name: operationToolName('crm.party.merge.apply'),
        arguments: { ...mergeArguments, operatorAttested: false }
      },
      {
        name: operationToolName('crm.party.read'),
        arguments: { partyId: 'party-1', userId: 'spoofed-user' }
      },
      {
        name: operationToolName('crm.party.create'),
        arguments: { input: PARTY_INPUT }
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
    expect(service.calls).toHaveLength(0);
  });

  it('enforces registry authorization for guests, missing scopes and non-admin API credentials', async () => {
    const { registry, service } = await openHarness({
      scopes: ['crm:read']
    });
    const guest = operationContextFromGuest({
      guestId: 'guest-1',
      sessionId: 'session-1',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    await expect(
      registry.invoke('crm.party.list', {}, guest)
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
    await expect(
      registry.invoke(
        'crm.party.list',
        {},
        operationContextFromCredential(credential([], true), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'missing_scope' });
    await expect(
      registry.invoke(
        'crm.party.list',
        {},
        operationContextFromCredential(credential(['crm:write'], false), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
    expect(service.calls).toHaveLength(0);
  });
});

describe('CRM MCP text limits', () => {
  const create = (given: string, street = 'Main Street 1') =>
    crmMcpInputSchemas['crm.party.create'].safeParse({
      input: {
        kind: 'person',
        names: [{ given }],
        contactPoints: [{ kind: 'email', value: 'person@example.test' }],
        addresses: [{ street, countryCode: 'PL' }]
      },
      idempotencyKey: 'crm-create-0001'
    });

  it('counts characters after normalisation, as the service does', () => {
    // 61 decomposed characters are 122 UTF-16 units but 61 characters once
    // composed, within the 120-character limit.
    expect(create('é'.repeat(61)).success).toBe(true);
    expect(create('e'.repeat(121)).success).toBe(false);
  });

  it('accepts padding the service trims, and counts contact values without collapsing', () => {
    expect(create(' '.repeat(480) + 'Ada').success).toBe(true);
    const contact = (value: string) =>
      crmMcpInputSchemas['crm.party.create'].safeParse({
        input: {
          kind: 'person',
          names: [{ given: 'Ada' }],
          contactPoints: [{ kind: 'phone', value }],
          addresses: []
        },
        idempotencyKey: 'crm-create-0002'
      }).success;
    // 502 characters once trimmed; collapsing would make it three.
    expect(contact('1' + '  '.repeat(250) + '2')).toBe(false);
    expect(contact('+48 600 000 000')).toBe(true);
  });

  it('refuses blank required text', () => {
    expect(create('Ada', '   ').success).toBe(false);
  });
});
