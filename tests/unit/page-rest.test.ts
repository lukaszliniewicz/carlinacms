import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { agentToolName } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { getAgentCapabilities } from '@carlinacms/agent/capabilities';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { createOpenApiDocument } from '@carlinacms/agent/operations';
import {
  createServerOperationRegistry,
  OperationInvocationError
} from '@carlinacms/sveltekit/server/operations';
import {
  createApiRouter,
  type ApiRoute,
  type ApiRouteEvent
} from '@carlinacms/agent/router';
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from '@carlinacms/agent/openapi';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';
import { getOperationRegistry } from '$lib/site/server/operations';

/**
 * The real credential lookup needs a database. These fakes keep its
 * contract instead: no token is 401, a token whose scopes do not cover
 * the operation is 403, and each other known token gets exactly the
 * scopes the operation requires. Idempotency is kept in memory, keyed
 * by credential, key, method, path and body, like the stored version.
 */
vi.mock('@carlinacms/sveltekit/server/api/auth', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@carlinacms/sveltekit/server/api/auth')
    >();
  const idempotentResponses = new Map<
    string,
    { status: number; body: unknown }
  >();
  const errorResponse = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status });
  return {
    ...actual,
    authenticateApiRequest: async (
      request: Request,
      ipAddress: string,
      requiredScopes: ApiScope[] = []
    ) => {
      const token =
        request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ??
        request.headers.get('x-northstar-app-password') ??
        undefined;
      if (!token) {
        return {
          ok: false as const,
          response: errorResponse(
            401,
            'missing_token',
            'Authenticate with OAuth or a scoped app password.'
          )
        };
      }
      if (token !== 'page-rest-valid' && token !== 'page-rest-limited') {
        return {
          ok: false as const,
          response: errorResponse(
            401,
            'invalid_token',
            'The credential is invalid, expired, revoked, or intended for another resource.'
          )
        };
      }
      const scopes: ApiScope[] =
        token === 'page-rest-limited'
          ? []
          : [...new Set([...requiredScopes, 'content:read' as ApiScope])];
      const missing = requiredScopes.filter((scope) => !scopes.includes(scope));
      if (missing.length) {
        return {
          ok: false as const,
          response: errorResponse(
            403,
            'insufficient_scope',
            `Missing scope: ${missing.join(', ')}.`
          )
        };
      }
      const credential: ApiCredential = {
        id: 'page-rest-credential',
        kind: 'app-password',
        userId: 'page-rest-user',
        clientId: 'page-rest-credential',
        name: 'Page REST test',
        roles: ['admin'],
        isAdmin: true,
        canPublish: true,
        scopes,
        ipAddress,
        token
      };
      return { ok: true as const, credential };
    },
    runIdempotentOperation: async (
      credential: ApiCredential,
      key: string | undefined,
      fingerprint: string,
      perform: () => Promise<{ status: number; body: unknown }>
    ) => {
      const stored = key
        ? idempotentResponses.get(`${credential.id}\n${key}\n${fingerprint}`)
        : undefined;
      if (stored) return { ok: true as const, ...stored, replayed: true };
      const result = await perform();
      if (key) {
        idempotentResponses.set(
          `${credential.id}\n${key}\n${fingerprint}`,
          result
        );
      }
      return { ok: true as const, ...result, replayed: false };
    }
  };
});

let pageUpdateCalls = 0;
let lastPageUpdateInput: unknown;
let lastPageValidateInput: unknown;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

function fakeHandler(operationId: string) {
  return async (input: unknown) => {
    if (operationId === 'page.read') {
      const candidate = asRecord(input);
      if (candidate.pageId === 'forbidden-page') {
        // What the registry throws before a handler runs when the
        // credential lacks the role the operation requires.
        throw new OperationInvocationError(
          403,
          'operation_forbidden',
          'Operation "page.read" requires administrator access.'
        );
      }
    }
    if (operationId === 'page.list') {
      return {
        ok: true as const,
        status: 200,
        pages: [{ id: 'page-1', h1: 'Page one' }],
        nextCursor: null
      };
    }
    if (operationId === 'page.validate') {
      lastPageValidateInput = input;
    }
    if (operationId === 'page.update') {
      pageUpdateCalls += 1;
      lastPageUpdateInput = input;
      const candidate = asRecord(input);
      const nested = asRecord(candidate.input);
      const lockVersion = candidate.lockVersion ?? nested.lockVersion;
      if (lockVersion !== 2) {
        return {
          ok: false as const,
          status: 409,
          body: {
            success: false,
            code: 'page.changed_elsewhere',
            message: 'The draft changed elsewhere.'
          }
        };
      }
      return {
        ok: true as const,
        status: 200,
        body: {
          success: true,
          page: { id: candidate.pageId, lockVersion: 3 }
        }
      };
    }
    return {
      ok: true as const,
      status: 200,
      data: { id: 'page-1' },
      body: { success: true },
      page: { id: 'page-1' },
      pages: [],
      nextCursor: null,
      preview: { pageId: 'page-1' },
      validation: { valid: true }
    };
  };
}

const fakeCms = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule]
});
const fakeRegistry = createServerOperationRegistry(
  fakeCms,
  fakeCms.operations.map((definition) => ({
    id: definition.id,
    handler: fakeHandler(definition.id)
  }))
);
const pageRouter = createApiRouter(
  createEngineApiRoutes({
    registry: fakeRegistry,
    siteDefinition: northstarSiteDefinition
  })
);

function apiEvent(path: string, init: RequestInit = {}): ApiRouteEvent {
  const url = new URL(`https://example.test/api/${path}`);
  return {
    params: { path: path.split('?')[0] },
    route: { id: '/api/[...path]' },
    url,
    request: new Request(url, init),
    getClientAddress: () => '127.0.0.1'
  } as unknown as ApiRouteEvent;
}

const bearer = (token: string) => ({
  authorization: `Bearer ${token}`
});

const openApiPath = (routePath: string) =>
  `/api/${routePath.replace(/\[([A-Za-z]+)\]/g, '{$1}')}`;

describe('page REST routes through the mounted router', () => {
  it('answers 401 without a credential', async () => {
    const response = await pageRouter.GET(apiEvent('v1/pages'));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'missing_token' }
    });
  });

  it('answers 403 when the credential lacks the operation scope', async () => {
    const response = await pageRouter.GET(
      apiEvent('v1/pages', { headers: bearer('page-rest-limited') })
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'insufficient_scope' }
    });
  });

  it('answers 400 for a body outside the page contract', async () => {
    const response = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json',
          'idempotency-key': 'page-rest-invalid-body'
        },
        body: JSON.stringify({ lockVersion: 'two' })
      })
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'invalid_request' }
    });
  });

  it('refuses a page update without an Idempotency-Key', async () => {
    pageUpdateCalls = 0;
    const response = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json'
        },
        body: JSON.stringify({ lockVersion: 2, h1: 'Not saved' })
      })
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'missing_idempotency_key' }
    });
    expect(pageUpdateCalls).toBe(0);
  });

  it('answers 200 for a page list query', async () => {
    const response = await pageRouter.GET(
      apiEvent('v1/pages?locale=en&limit=5', {
        headers: bearer('page-rest-valid')
      })
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      pages: [{ id: 'page-1', h1: 'Page one' }],
      nextCursor: null
    });
  });

  it('maps a registry refusal of a query to its status and code, not 500', async () => {
    const response = await pageRouter.GET(
      apiEvent('v1/pages/forbidden-page', {
        headers: bearer('page-rest-valid')
      })
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'operation_forbidden',
        message: 'Operation "page.read" requires administrator access.'
      }
    });
  });

  it('answers 409 for a stale lockVersion', async () => {
    const response = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json',
          'idempotency-key': 'page-rest-stale-lock'
        },
        body: JSON.stringify({ lockVersion: 1, h1: 'Updated heading' })
      })
    );
    expect(response.status).toBe(409);
  });

  it('validates without saving when an update asks for a dry run', async () => {
    pageUpdateCalls = 0;
    const response = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json'
        },
        body: JSON.stringify({ lockVersion: 2, h1: 'Changed', dryRun: true })
      })
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      dryRun: true,
      validation: { valid: true }
    });
    expect(pageUpdateCalls).toBe(0);
    expect(lastPageValidateInput).toEqual({
      pageId: 'page-1',
      input: { lockVersion: 2, h1: 'Changed' }
    });
  });

  it('saves an update that declines a dry run, without passing the flag on', async () => {
    pageUpdateCalls = 0;
    const response = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json',
          'idempotency-key': 'page-rest-no-dry-run'
        },
        body: JSON.stringify({ lockVersion: 2, h1: 'Changed', dryRun: false })
      })
    );
    expect(response.status).toBe(200);
    expect(pageUpdateCalls).toBe(1);
    expect(lastPageUpdateInput).toEqual({
      pageId: 'page-1',
      input: { lockVersion: 2, h1: 'Changed' },
      lockVersion: 2
    });
  });

  it('replays an idempotent command without invoking it twice', async () => {
    pageUpdateCalls = 0;
    const body = JSON.stringify({ lockVersion: 2, h1: 'Updated heading' });
    const headers = {
      ...bearer('page-rest-valid'),
      'content-type': 'application/json',
      'idempotency-key': 'page-rest-replay-1'
    };
    const first = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', { method: 'PATCH', headers, body })
    );
    const replay = await pageRouter.PATCH(
      apiEvent('v1/pages/page-1', { method: 'PATCH', headers, body })
    );
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.headers.get('idempotency-replayed')).toBe('true');
    await expect(replay.json()).resolves.toEqual(await first.clone().json());
    expect(pageUpdateCalls).toBe(1);
  });
});

describe('core operation reachability', () => {
  it('mounts every core REST operation and lists it in OpenAPI', () => {
    const registry = getOperationRegistry();
    const routes = createEngineApiRoutes({
      registry,
      siteDefinition: northstarSiteDefinition
    });
    const mounted = new Set(
      routes
        .filter((route: ApiRoute) => route.path.startsWith('v1/'))
        .flatMap((route) =>
          Object.keys(route.methods).map(
            (method) => `${method} ${openApiPath(route.path)}`
          )
        )
    );
    const openApi = createOpenApiDocument(northstarSiteDefinition, registry, {
      mountedOperationIds: DEFAULT_PROFILE_REST_OPERATION_IDS
    });
    for (const operation of coreCmsModule.operations) {
      const rest = operation.adapters?.rest;
      if (!rest) continue;
      expect(
        mounted.has(`${rest.method} ${rest.path}`),
        `${operation.id} is declared for REST but not mounted`
      ).toBe(true);
      expect(
        DEFAULT_PROFILE_REST_OPERATION_IDS.includes(
          operation.id as (typeof DEFAULT_PROFILE_REST_OPERATION_IDS)[number]
        ),
        `${operation.id} is mounted but missing from the OpenAPI manifest`
      ).toBe(true);
      const documented = openApi.paths[rest.path]?.[rest.method.toLowerCase()];
      expect(documented?.operationId, operation.id).toBe(rest.operationId);
      expect(documented?.['x-carlinacms-operation-id'], operation.id).toBe(
        operation.id
      );
    }
  });

  it('registers a tool for every core MCP operation', async () => {
    const credential: ApiCredential = {
      id: 'page-rest-mcp-credential',
      kind: 'app-password',
      userId: 'page-rest-user',
      clientId: 'page-rest-mcp-credential',
      name: 'Page REST test',
      roles: ['admin'],
      isAdmin: true,
      canPublish: true,
      scopes: [...API_SCOPES],
      ipAddress: '127.0.0.1',
      token: 'page-rest-valid'
    };
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential,
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Page REST reachability', version: '1' });
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const names = new Set(
        (await client.listTools()).tools.map(({ name }) => name)
      );
      const declaresCollections =
        northstarMcpApplication.operationRegistry.cmsRegistry.collections
          .length > 0;
      for (const operation of coreCmsModule.operations) {
        const mcp = operation.adapters?.mcp;
        if (!mcp) continue;
        // Collection tools exist only on a site that declares a collection.
        if (operation.id.startsWith('collection.') && !declaresCollections)
          continue;
        expect(
          names.has(agentToolName(northstarSiteDefinition.agent, mcp.name)),
          `${operation.id} is declared for MCP but registers no tool`
        ).toBe(true);
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('capabilities endpoints', () => {
  it('advertises only endpoints the engine routes mount', async () => {
    const registry = getOperationRegistry();
    const capabilities = await getAgentCapabilities(
      northstarSiteDefinition,
      registry
    );
    const routes = createEngineApiRoutes({
      registry,
      siteDefinition: northstarSiteDefinition,
      mcp: { fetch: async () => new Response(null) }
    });
    const mountedPaths = new Set(
      routes.map((route) => openApiPath(route.path))
    );
    for (const [name, endpoint] of Object.entries(capabilities.endpoints)) {
      expect(
        mountedPaths.has(endpoint),
        `${name} advertises unmounted endpoint ${endpoint}`
      ).toBe(true);
    }
    const advertised = Object.keys(capabilities.endpoints);
    for (const name of [
      'media',
      'navigation',
      'redirects',
      'locales',
      'articles'
    ]) {
      expect(advertised).not.toContain(name);
    }
  });
});
