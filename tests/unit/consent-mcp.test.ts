import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import type { ConsentCatalogueAdminService } from '@carlinacms/module-consent/server/contracts';
import { createConsentCatalogueAdminOperationRegistrations } from '@carlinacms/module-consent/server/catalogue-admin-operations';
import { consentMcpInputSchemas } from '@carlinacms/module-consent/server/mcp-schemas';
import { registerConsentMcpOperations } from '@carlinacms/module-consent/server/mcp';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { DEFAULT_AGENT_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The idempotency record, as the API envelope keeps it per credential and key.
const receipts = vi.hoisted(
  () =>
    new Map<string, { fingerprint: string; status: number; body: unknown }>()
);

vi.mock('@carlinacms/sveltekit/server/api/auth', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@carlinacms/sveltekit/server/api/auth')
  >()),
  runIdempotentOperation: async (
    credential: { id: string },
    key: string | undefined,
    fingerprint: string,
    perform: () => Promise<{ status: number; body: unknown }>
  ) => {
    if (!key) return { ok: true, ...(await perform()), replayed: false };
    const id = `${credential.id}:${key}`;
    const stored = receipts.get(id);
    if (stored)
      return stored.fingerprint === fingerprint
        ? { ok: true, status: stored.status, body: stored.body, replayed: true }
        : {
            ok: false,
            status: 409,
            code: 'idempotency_conflict',
            message: 'This idempotency key was already used.'
          };
    // A thrown failure leaves no record, as the envelope's rollback does.
    const result = await perform();
    receipts.set(id, { fingerprint, ...result });
    return { ok: true, ...result, replayed: false };
  }
}));

const TOOL_PREFIX = 'consenttest';
const IDEMPOTENCY_KEY = 'consent-command-1';
const VERSION_ID = '00000000-0000-4000-8000-000000000010';
const DOCUMENT_ID = '00000000-0000-4000-8000-000000000011';
const LOCALIZATION_ID = '00000000-0000-4000-8000-000000000012';

const siteDefinition = {
  agent: {
    serverName: 'Consent test',
    apiName: 'Consent test',
    toolPrefix: TOOL_PREFIX,
    resourceScheme: 'consenttest',
    appPasswordHeader: 'x-consent-test'
  }
} as SiteDefinition;

const activeConnections: Array<{ client: Client; server: McpServer }> = [];

const consentOperations = consentCmsModule.operations.filter((operation) => {
  const audiences: readonly string[] = operation.policy?.audiences ?? [];
  return audiences.includes('api');
});
const consentOperationIds = new Set(consentOperations.map(({ id }) => id));

const serviceMethodNames = [
  'listCatalogue',
  'writeDocument',
  'createDraftVersion',
  'writeDraftLocalization',
  'publishVersion',
  'retireVersion'
] as const;

function operationToolName(id: string) {
  return `${TOOL_PREFIX}_${id.replace(/[.-]/gu, '_')}`;
}

function credential(
  scopes: readonly ApiScope[],
  isAdmin = true
): ApiCredential {
  return {
    id: 'consent-mcp-test-credential',
    kind: 'app-password',
    userId: 'consent-mcp-admin',
    clientId: 'consent-mcp-client',
    name: 'Consent MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...scopes],
    ipAddress: '203.0.113.9',
    token: 'consent-mcp-test-token'
  };
}

function fakeConsentService() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const methods = new Map<string, ReturnType<typeof vi.fn>>();
  const implementation = Object.fromEntries(
    serviceMethodNames.map((name) => {
      const method = vi.fn(async (...args: unknown[]) => {
        calls.push({ method: name, args });
        return {
          ok: true,
          status: 200,
          data: { method: name },
          replayed: false
        };
      });
      methods.set(name, method);
      return [name, method];
    })
  ) as unknown as ConsentCatalogueAdminService;
  return {
    service: implementation,
    calls,
    method(name: string) {
      return methods.get(name)!;
    }
  };
}

function operationRegistry(service: ConsentCatalogueAdminService) {
  const modules = [
    { ...coreCmsModule, operations: [] },
    { ...consentCmsModule, operations: consentOperations }
  ];
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  const registrations = createConsentCatalogueAdminOperationRegistrations(
    service
  ).filter((registration) => consentOperationIds.has(registration.id));
  return createServerOperationRegistry(cmsRegistry, registrations);
}

async function openHarness(options: {
  readonly scopes: readonly ApiScope[];
  readonly isAdmin?: boolean;
}) {
  const apiCredential = credential(options.scopes, options.isAdmin);
  const service = fakeConsentService();
  const registry = operationRegistry(service.service);
  const beforeInvoke = vi.fn(async () => undefined);
  const server = new McpServer({ name: 'Consent MCP test', version: '1.0.0' });
  registerConsentMcpOperations(
    server,
    apiCredential,
    siteDefinition,
    registry,
    {
      beforeInvoke
    }
  );
  const client = new Client({
    name: 'Consent MCP test client',
    version: '1.0.0'
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  activeConnections.push({ client, server });
  return { client, server, service, registry, beforeInvoke };
}

afterEach(async () => {
  receipts.clear();
  await Promise.all(
    activeConnections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('Consent MCP operations', () => {
  it('exposes every catalogue tool to an administrator credential with the write and publish scopes', async () => {
    const { client } = await openHarness({
      scopes: ['consent:write', 'consent:publish']
    });
    const names = (await client.listTools()).tools
      .map(({ name }) => name)
      .sort();
    const expectedOperationIds = consentOperations.map(({ id }) => id).sort();
    const schemaIds = Object.keys(consentMcpInputSchemas).sort();

    expect(consentOperations).toHaveLength(7);
    expect(schemaIds).toEqual(expectedOperationIds);
    expect(names).toEqual(expectedOperationIds.map(operationToolName).sort());
  });

  it('exposes only the read tool with the read scope and no tools without an administrator grant', async () => {
    const readOnly = await openHarness({ scopes: ['consent:read'] });
    const readNames = (await readOnly.client.listTools()).tools.map(
      ({ name }) => name
    );
    expect(readNames).toEqual([operationToolName('consent.catalogue.read')]);

    const defaults = await openHarness({ scopes: DEFAULT_AGENT_SCOPES });
    expect((await defaults.client.listTools()).tools).toEqual([]);

    const nonAdmin = await openHarness({
      scopes: ['consent:write', 'consent:publish'],
      isAdmin: false
    });
    expect((await nonAdmin.client.listTools()).tools).toEqual([]);
  });

  it('dispatches reads and writes through the registry with the mcp actor and stripped transport fields', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['consent:write', 'consent:publish']
    });
    const actor = {
      userId: 'consent-mcp-admin',
      ipAddress: '203.0.113.9',
      surface: 'mcp',
      credentialId: 'consent-mcp-test-credential'
    };

    const read = await client.callTool({
      name: operationToolName('consent.catalogue.read'),
      arguments: {}
    });
    expect(read.structuredContent).toMatchObject({ ok: true });
    expect(service.method('listCatalogue')).toHaveBeenCalledWith(actor);

    await client.callTool({
      name: operationToolName('consent.document.create'),
      arguments: {
        id: DOCUMENT_ID,
        code: 'privacy-notice',
        kind: 'privacy-notice',
        enabled: true,
        idempotencyKey: 'consent-command-create'
      }
    });
    expect(service.method('writeDocument')).toHaveBeenCalledWith(
      {
        id: DOCUMENT_ID,
        code: 'privacy-notice',
        kind: 'privacy-notice',
        enabled: true
      },
      actor
    );

    await client.callTool({
      name: operationToolName('consent.document-localization.save'),
      arguments: {
        versionId: VERSION_ID,
        input: {
          id: LOCALIZATION_ID,
          locale: 'pl',
          title: 'Polityka prywatności',
          bodyHtml: '<p>Treść dokumentu.</p>'
        },
        lockVersion: null,
        idempotencyKey: 'consent-command-localization'
      }
    });
    expect(service.method('writeDraftLocalization')).toHaveBeenCalledWith(
      VERSION_ID,
      {
        id: LOCALIZATION_ID,
        locale: 'pl',
        title: 'Polityka prywatności',
        bodyHtml: '<p>Treść dokumentu.</p>',
        expectedLockVersion: undefined
      },
      actor
    );

    await client.callTool({
      name: operationToolName('consent.document-version.publish'),
      arguments: {
        versionId: VERSION_ID,
        lockVersion: 3,
        effectiveAt: '2026-09-01T00:00:00.000Z',
        idempotencyKey: IDEMPOTENCY_KEY,
        operatorAttested: true
      }
    });
    const publishCall = service.method('publishVersion').mock.calls[0];
    expect(publishCall?.[0]).toMatchObject({
      versionId: VERSION_ID,
      lockVersion: 3,
      expectedLockVersion: 3,
      effectiveAt: new Date('2026-09-01T00:00:00.000Z')
    });
    expect(publishCall?.[0]).not.toHaveProperty('operatorAttested');
    expect(publishCall?.[0]).not.toHaveProperty('idempotencyKey');
    expect(publishCall?.[1]).toEqual({ ...actor, operatorAttested: true });
    expect(beforeInvoke).toHaveBeenCalledWith(
      'consent.document-version.publish',
      {
        versionId: VERSION_ID,
        lockVersion: 3,
        effectiveAt: '2026-09-01T00:00:00.000Z'
      }
    );
  });

  it('returns the stored result to an identical retry and refuses a reused key', async () => {
    const { client, service } = await openHarness({
      scopes: ['consent:read', 'consent:write']
    });
    const create = {
      name: operationToolName('consent.document.create'),
      arguments: {
        id: DOCUMENT_ID,
        code: 'privacy-notice',
        kind: 'privacy-notice',
        enabled: true,
        idempotencyKey: IDEMPOTENCY_KEY
      }
    };

    const first = await client.callTool(create);
    const retry = await client.callTool(create);
    expect(first.structuredContent).toMatchObject({ ok: true });
    expect(retry.structuredContent).toMatchObject({
      ok: true,
      meta: { replayed: true }
    });
    expect(service.method('writeDocument')).toHaveBeenCalledTimes(1);

    const reused = await client.callTool({
      ...create,
      arguments: { ...create.arguments, code: 'terms' }
    });
    expect(reused.structuredContent).toMatchObject({
      ok: false,
      error: { code: 'idempotency_conflict' }
    });
    expect(service.method('writeDocument')).toHaveBeenCalledTimes(1);
  });

  it('runs a command again after a failure a retry may fix', async () => {
    const { client, service } = await openHarness({
      scopes: ['consent:read', 'consent:write']
    });
    service
      .method('writeDocument')
      .mockRejectedValueOnce(new Error('connection lost'));
    const create = {
      name: operationToolName('consent.document.create'),
      arguments: {
        id: DOCUMENT_ID,
        code: 'privacy-notice',
        kind: 'privacy-notice',
        enabled: true,
        idempotencyKey: IDEMPOTENCY_KEY
      }
    };

    const failed = await client.callTool(create);
    expect(failed.structuredContent).toMatchObject({
      ok: false,
      error: { status: 503 }
    });
    const retried = await client.callTool(create);
    expect(retried.structuredContent).toMatchObject({ ok: true });
    expect(retried.structuredContent).not.toHaveProperty('meta.replayed');
    expect(service.method('writeDocument')).toHaveBeenCalledTimes(2);
  });

  it('refuses attested tools without operatorAttested before invoking the operation', async () => {
    const { client, service, beforeInvoke } = await openHarness({
      scopes: ['consent:publish']
    });
    const invalidCalls = [
      {
        name: operationToolName('consent.document-version.publish'),
        arguments: {
          versionId: VERSION_ID,
          lockVersion: 3,
          idempotencyKey: IDEMPOTENCY_KEY
        }
      },
      {
        name: operationToolName('consent.document-version.retire'),
        arguments: {
          versionId: VERSION_ID,
          lockVersion: 3,
          idempotencyKey: IDEMPOTENCY_KEY,
          operatorAttested: false
        }
      }
    ];
    const denied = await Promise.all(
      invalidCalls.map(async (call) => {
        try {
          return (await client.callTool(call)).isError === true;
        } catch {
          return true;
        }
      })
    );

    expect(denied).toEqual([true, true]);
    expect(beforeInvoke).not.toHaveBeenCalled();
    expect(service.calls).toHaveLength(0);
  });

  it('refuses guest, missing-scope and non-admin API principals at the registry', async () => {
    const { registry } = await openHarness({ scopes: ['consent:read'] });

    const guest = operationContextFromGuest({
      guestId: 'guest-1',
      sessionId: 'session-1',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    await expect(
      registry.invoke('consent.catalogue.read', {}, guest)
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });

    await expect(
      registry.invoke(
        'consent.catalogue.read',
        {},
        operationContextFromCredential(credential([], true), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'missing_scope' });

    await expect(
      registry.invoke(
        'consent.catalogue.read',
        {},
        operationContextFromCredential(
          credential(['consent:read'], false),
          'mcp'
        )
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
  });
});
