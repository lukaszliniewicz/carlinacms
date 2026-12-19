import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import { createNewsApiRoutes } from '@carlinacms/module-news/server/rest';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import { createPeopleApiRoutes } from '@carlinacms/module-people/server/rest';
import { documentationCmsModule } from '@carlinacms/module-documentation/definition';
import { createDocumentationApiRoutes } from '@carlinacms/module-documentation/server/rest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { agentToolName } from '@carlinacms/core/site-definition';
import { getAgentCapabilities } from '@carlinacms/agent/capabilities';
import { invokeRestCommand } from '@carlinacms/agent/rest-handler';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { createOpenApiDocument } from '@carlinacms/agent/operations';
import {
  createServerOperationRegistry,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  createApiRouter,
  type ApiRoute,
  type ApiRouteEvent
} from '@carlinacms/agent/router';
import {
  createEngineApiRoutes,
  type ModuleApiRoutes
} from '@carlinacms/agent/routes';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from '@carlinacms/agent/openapi';
import { northstarSiteDefinition } from '$lib/site/definition';
import {
  noContactMcpApplication,
  noContactModuleApiRoutes,
  noContactOperationRegistry
} from '../fixtures/no-contact/application';
import {
  noPeopleModuleApiRoutes,
  noPeopleOperationRegistry
} from '../fixtures/no-people/application';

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

const handlerCalls = new Map<string, number>();

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const lockCheckedOperations = new Set([
  'news.article.update-metadata',
  'people.update',
  'documentation.page.update-metadata'
]);

function fakeHandler(operationId: string) {
  return async (input: unknown) => {
    handlerCalls.set(operationId, (handlerCalls.get(operationId) ?? 0) + 1);
    if (lockCheckedOperations.has(operationId)) {
      const candidate = asRecord(input);
      const nested = asRecord(candidate.input);
      const lockVersion = candidate.lockVersion ?? nested.lockVersion;
      if (lockVersion !== 2) {
        return {
          ok: false as const,
          status: 409,
          message: 'The record changed elsewhere.',
          details: { code: 'record.changed_elsewhere' }
        };
      }
    }
    return {
      ok: true as const,
      status: 200,
      data: { id: 'item-1', lockVersion: 3 }
    };
  };
}

const fakeCms = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [
    coreCmsModule,
    newsCmsModule,
    peopleCmsModule,
    documentationCmsModule
  ]
});
const fakeRegistry = createServerOperationRegistry(
  fakeCms,
  fakeCms.operations.map((definition) => ({
    id: definition.id,
    handler: fakeHandler(definition.id)
  }))
);
const moduleRoutes = [
  createNewsApiRoutes({ registry: fakeRegistry }),
  createPeopleApiRoutes({ registry: fakeRegistry }),
  createDocumentationApiRoutes({ registry: fakeRegistry })
];
const moduleRouter = createApiRouter(
  createEngineApiRoutes({
    registry: fakeRegistry,
    siteDefinition: northstarSiteDefinition,
    moduleRoutes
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

const moduleSpecs = [
  {
    name: 'news',
    operationId: 'news.article.update-metadata',
    queryPath: 'v1/articles',
    commandPath: 'v1/articles/group-1',
    validBody: { lockVersion: 2, featured: true },
    staleBody: { lockVersion: 1, featured: true },
    invalidBody: { lockVersion: 'two' }
  },
  {
    name: 'people',
    operationId: 'people.update',
    queryPath: 'v1/team?locale=en',
    commandPath: 'v1/team/person-1',
    validBody: { lockVersion: 2, name: 'Updated name' },
    staleBody: { lockVersion: 1, name: 'Updated name' },
    invalidBody: { lockVersion: 'two' }
  },
  {
    name: 'documentation',
    operationId: 'documentation.page.update-metadata',
    queryPath: 'v1/documentation?locale=en',
    commandPath: 'v1/documentation/group-1',
    validBody: { lockVersion: 2, sortOrder: 3 },
    staleBody: { lockVersion: 1, sortOrder: 3 },
    invalidBody: { lockVersion: 'two' }
  }
] as const;

for (const spec of moduleSpecs) {
  describe(`${spec.name} REST routes through the mounted router`, () => {
    const command = (
      body: unknown,
      token: string,
      idempotencyKey: string
    ): RequestInit => ({
      method: 'PATCH',
      headers: {
        ...bearer(token),
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey
      },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });

    it('answers 401 without a credential', async () => {
      const response = await moduleRouter.GET(apiEvent(spec.queryPath));
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'missing_token' }
      });
    });

    it('answers 403 when the credential lacks the operation scope', async () => {
      const response = await moduleRouter.GET(
        apiEvent(spec.queryPath, {
          headers: bearer('page-rest-limited')
        })
      );
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'insufficient_scope' }
      });
    });

    it('answers 400 for a body outside the operation contract', async () => {
      const response = await moduleRouter.PATCH(
        apiEvent(
          spec.commandPath,
          command(
            spec.invalidBody,
            'page-rest-valid',
            `${spec.name}-invalid-body`
          )
        )
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'invalid_request' }
      });
    });

    it('refuses a mutation without an Idempotency-Key', async () => {
      handlerCalls.set(spec.operationId, 0);
      const response = await moduleRouter.PATCH(
        apiEvent(spec.commandPath, {
          method: 'PATCH',
          headers: {
            ...bearer('page-rest-valid'),
            'content-type': 'application/json'
          },
          body: JSON.stringify(spec.validBody)
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: 'missing_idempotency_key' }
      });
      expect(handlerCalls.get(spec.operationId) ?? 0).toBe(0);
    });

    it('answers 200 for a query', async () => {
      const response = await moduleRouter.GET(
        apiEvent(spec.queryPath, {
          headers: bearer('page-rest-valid')
        })
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        id: 'item-1',
        lockVersion: 3
      });
    });

    it('answers 409 for a stale lockVersion', async () => {
      const response = await moduleRouter.PATCH(
        apiEvent(
          spec.commandPath,
          command(spec.staleBody, 'page-rest-valid', `${spec.name}-stale-lock`)
        )
      );
      expect(response.status).toBe(409);
    });

    it('replays an idempotent command without invoking it twice', async () => {
      handlerCalls.set(spec.operationId, 0);
      const init = command(
        spec.validBody,
        'page-rest-valid',
        `${spec.name}-replay-1`
      );
      const first = await moduleRouter.PATCH(apiEvent(spec.commandPath, init));
      const replay = await moduleRouter.PATCH(apiEvent(spec.commandPath, init));
      expect(first.status).toBe(200);
      expect(replay.status).toBe(200);
      expect(replay.headers.get('idempotency-replayed')).toBe('true');
      await expect(replay.json()).resolves.toEqual(await first.clone().json());
      expect(handlerCalls.get(spec.operationId)).toBe(1);
    });
  });
}

describe('the REST command envelope', () => {
  // `idempotency: 'none'` keeps the operation registry out of the way, so
  // only the REST wrapper can refuse the request.
  const registry = {
    has: () => true,
    get: () => ({
      definition: {
        policy: {
          audiences: ['staff', 'api'],
          scopes: ['content:write'],
          idempotency: 'none'
        }
      }
    })
  } as unknown as ServerOperationRegistry;

  it('refuses a command without an Idempotency-Key before it runs', async () => {
    const invoke = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { id: 'example-1' }
    }));
    const response = await invokeRestCommand(
      apiEvent('v1/examples/example-1', {
        method: 'PATCH',
        headers: {
          ...bearer('page-rest-valid'),
          'content-type': 'application/json'
        },
        body: JSON.stringify({ name: 'Changed' })
      }),
      registry,
      'example.update',
      z.object({ name: z.string() }),
      (body) => body,
      invoke,
      'The example could not be updated.'
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'missing_idempotency_key' }
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('moduleRoutes validation', () => {
  const emptyHandler = async () => new Response(null);
  const engineOptions = () => ({
    registry: fakeRegistry,
    siteDefinition: northstarSiteDefinition
  });

  it('refuses an inactive operation id', () => {
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [{ routes: [], operationIds: ['news.missing'] }]
      })
    ).toThrow('inactive operation "news.missing"');
  });

  it('refuses an operation id the engine already mounts', () => {
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [{ routes: [], operationIds: ['page.list'] }]
      })
    ).toThrow('already mounts');
  });

  it('refuses repeated operation ids across bundles', () => {
    const route = {
      path: 'v1/team/[id]',
      methods: { GET: emptyHandler }
    };
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [
          { routes: [route], operationIds: ['people.read'] },
          { routes: [route], operationIds: ['people.read'] }
        ]
      })
    ).toThrow('repeats "people.read"');
  });

  it('refuses an operation whose route does not mount its method and path', () => {
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [
          {
            routes: [{ path: 'v1/articles', methods: { POST: emptyHandler } }],
            operationIds: ['news.article.list']
          }
        ]
      })
    ).toThrow('none of the routes given for it mount');
  });

  it('refuses a route method none of the bundle operation ids mount', () => {
    const bundle = (routes: ModuleApiRoutes['routes']) => ({
      routes,
      operationIds: ['news.article.list']
    });
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [
          bundle([
            {
              path: 'v1/articles',
              methods: { GET: emptyHandler, DELETE: emptyHandler }
            }
          ])
        ]
      })
    ).toThrow(
      'declares route DELETE v1/articles, which none of its operation ids mount'
    );
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [
          bundle([
            { path: 'v1/articles', methods: { GET: emptyHandler } },
            { path: 'v1/extra', methods: { GET: emptyHandler } }
          ])
        ]
      })
    ).toThrow(
      'declares route GET v1/extra, which none of its operation ids mount'
    );
  });

  it('refuses an operation with no REST adapter', () => {
    const exampleOperation = {
      id: 'example.read',
      moduleId: 'example',
      kind: 'query',
      description: 'Read an example record.',
      policy: {
        audiences: ['staff', 'api'],
        role: 'editor',
        scopes: ['site:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'internal',
        automation: 'automatic'
      },
      adapters: {}
    } as const satisfies OperationDefinition;
    const exampleModule: CmsModule = {
      id: 'example',
      label: 'Example',
      version: '1.0.0',
      engineVersion: `^${CMS_ENGINE_VERSION}`,
      operations: [exampleOperation]
    };
    const customCms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, exampleModule]
    });
    const customRegistry = createServerOperationRegistry(
      customCms,
      customCms.operations.map((definition) => ({
        id: definition.id,
        handler: fakeHandler(definition.id)
      }))
    );
    expect(() =>
      createEngineApiRoutes({
        registry: customRegistry,
        siteDefinition: northstarSiteDefinition,
        moduleRoutes: [
          {
            routes: [{ path: 'v1/examples', methods: { GET: emptyHandler } }],
            operationIds: ['example.read']
          }
        ]
      })
    ).toThrow('has no REST adapter');
  });

  it('refuses two operations declared for the same method and path', () => {
    const policy = {
      audiences: ['staff', 'api'],
      role: 'editor',
      scopes: ['site:read'],
      sideEffect: 'none',
      idempotency: 'none',
      optimisticLock: false,
      dataClassification: 'internal',
      automation: 'automatic'
    } as const;
    const examples = (['first', 'second'] as const).map(
      (name) =>
        ({
          id: `example.${name}`,
          moduleId: 'example',
          kind: 'query',
          description: `Read the ${name} example.`,
          policy,
          adapters: {
            rest: {
              method: 'GET',
              path: '/api/v1/examples',
              operationId: `${name}Example`
            },
            omitted: { mcp: 'Examples are read through REST only.' }
          }
        }) as const satisfies OperationDefinition
    );
    const customCms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        {
          id: 'example',
          label: 'Example',
          version: '1.0.0',
          engineVersion: `^${CMS_ENGINE_VERSION}`,
          operations: examples
        }
      ]
    });
    const customRegistry = createServerOperationRegistry(
      customCms,
      customCms.operations.map((definition) => ({
        id: definition.id,
        handler: fakeHandler(definition.id)
      }))
    );
    expect(() =>
      createEngineApiRoutes({
        registry: customRegistry,
        siteDefinition: northstarSiteDefinition,
        moduleRoutes: [
          {
            routes: [{ path: 'v1/examples', methods: { GET: emptyHandler } }],
            operationIds: ['example.first', 'example.second']
          }
        ]
      })
    ).toThrow(
      'declares "example.second" and "example.first" for the same GET /api/v1/examples'
    );
  });

  it('refuses two bundles claiming the same path shape', () => {
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [
          {
            routes: [{ path: 'v1/team/[id]', methods: { GET: emptyHandler } }],
            operationIds: ['people.read']
          },
          {
            routes: [
              { path: 'v1/team/[id]', methods: { PATCH: emptyHandler } }
            ],
            operationIds: ['people.update']
          }
        ]
      })
    ).toThrow('claim the same path');
  });

  it('refuses an empty operation id', () => {
    expect(() =>
      createEngineApiRoutes({
        ...engineOptions(),
        moduleRoutes: [{ routes: [], operationIds: [''] }]
      })
    ).toThrow('empty operation ID');
  });
});

describe('module operation reachability', () => {
  const modules = [newsCmsModule, peopleCmsModule, documentationCmsModule];

  it('mounts every declared module REST operation and lists it in OpenAPI', () => {
    const routes = createEngineApiRoutes({
      registry: fakeRegistry,
      siteDefinition: northstarSiteDefinition,
      moduleRoutes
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
    const openApi = createOpenApiDocument(
      northstarSiteDefinition,
      fakeRegistry,
      {
        mountedOperationIds: [
          ...DEFAULT_PROFILE_REST_OPERATION_IDS,
          ...moduleRoutes.flatMap((bundle) => bundle.operationIds)
        ]
      }
    );
    for (const moduleDefinition of modules) {
      for (const operation of moduleDefinition.operations) {
        const rest = operation.adapters?.rest;
        if (!rest) continue;
        expect(
          mounted.has(`${rest.method} ${rest.path}`),
          `${operation.id} is declared for REST but not mounted`
        ).toBe(true);
        const documented =
          openApi.paths[rest.path]?.[rest.method.toLowerCase()];
        expect(documented?.operationId, operation.id).toBe(rest.operationId);
        expect(documented?.['x-carlinacms-operation-id'], operation.id).toBe(
          operation.id
        );
      }
    }
  });

  it('mounts the fixture bundles for News and People', () => {
    const routes = createEngineApiRoutes({
      registry: noContactOperationRegistry,
      siteDefinition: northstarSiteDefinition,
      moduleRoutes: noContactModuleApiRoutes
    });
    const mounted = new Set(
      routes
        .filter((route) => route.path.startsWith('v1/'))
        .flatMap((route) =>
          Object.keys(route.methods).map(
            (method) => `${method} ${openApiPath(route.path)}`
          )
        )
    );
    for (const operation of [
      ...newsCmsModule.operations,
      ...peopleCmsModule.operations
    ]) {
      const rest = operation.adapters?.rest;
      if (!rest) continue;
      expect(
        mounted.has(`${rest.method} ${rest.path}`),
        `${operation.id} is missing from the fixture composition`
      ).toBe(true);
    }
    const openApi = createOpenApiDocument(
      northstarSiteDefinition,
      noContactOperationRegistry,
      {
        mountedOperationIds: [
          ...DEFAULT_PROFILE_REST_OPERATION_IDS,
          ...noContactModuleApiRoutes.flatMap((bundle) => bundle.operationIds)
        ]
      }
    );
    expect(openApi.paths['/api/v1/articles']?.get?.operationId).toBe(
      'listArticles'
    );
    expect(openApi.paths['/api/v1/team']?.get?.operationId).toBe(
      'listTeamMembers'
    );
    expect(
      openApi.paths['/api/v1/pages/{id}/unpublish-article']?.post?.operationId
    ).toBe('unpublishArticle');
  });

  it('mounts only the News bundle in the no-people fixture', () => {
    expect(noPeopleOperationRegistry.has('people.list')).toBe(false);
    const routes = createEngineApiRoutes({
      registry: noPeopleOperationRegistry,
      siteDefinition: northstarSiteDefinition,
      moduleRoutes: noPeopleModuleApiRoutes
    });
    const mounted = new Set(
      routes.flatMap((route) =>
        Object.keys(route.methods).map(
          (method) => `${method} ${openApiPath(route.path)}`
        )
      )
    );
    expect(mounted.has('GET /api/v1/articles')).toBe(true);
    expect(mounted.has('GET /api/v1/team')).toBe(false);
  });

  it('advertises module endpoints in capabilities only when mounted ids are passed', async () => {
    const additionalOperationIds = moduleRoutes.flatMap(
      (bundle) => bundle.operationIds
    );
    const withModules = await getAgentCapabilities(
      northstarSiteDefinition,
      fakeRegistry,
      'overview',
      'agent',
      {},
      additionalOperationIds
    );
    const routes = createEngineApiRoutes({
      registry: fakeRegistry,
      siteDefinition: northstarSiteDefinition,
      moduleRoutes,
      mcp: { fetch: async () => new Response(null) }
    });
    const mountedPaths = new Set(
      routes.map((route) => openApiPath(route.path))
    );
    for (const [name, endpoint] of Object.entries(withModules.endpoints)) {
      expect(
        mountedPaths.has(endpoint),
        `${name} advertises unmounted endpoint ${endpoint}`
      ).toBe(true);
    }
    expect(withModules.endpoints['news.article.list']).toBe('/api/v1/articles');
    expect(withModules.endpoints['people.list']).toBe('/api/v1/team');
    expect(withModules.endpoints['documentation.page.list']).toBe(
      '/api/v1/documentation'
    );

    const withoutModules = await getAgentCapabilities(
      northstarSiteDefinition,
      fakeRegistry
    );
    expect(withoutModules.endpoints['news.article.list']).toBeUndefined();
  });

  it('derives advertised module endpoints from the MCP application bundles', async () => {
    const credential: ApiCredential = {
      id: 'module-rest-mcp-credential',
      kind: 'app-password',
      userId: 'module-rest-user',
      clientId: 'module-rest-mcp-credential',
      name: 'Module REST test',
      roles: ['admin'],
      isAdmin: true,
      canPublish: true,
      scopes: ['schema:read'],
      ipAddress: '127.0.0.1',
      token: 'page-rest-valid'
    };
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential,
      northstarSiteDefinition,
      noContactMcpApplication
    );
    const client = new Client({
      name: 'Module REST capabilities',
      version: '1'
    });
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const result = await client.callTool({
        name: agentToolName(northstarSiteDefinition.agent, 'explain_system'),
        arguments: { topic: 'overview', audience: 'agent' }
      });
      const structured = result.structuredContent as {
        data?: { endpoints?: Record<string, string> };
      };
      expect(structured.data?.endpoints?.['news.article.list']).toBe(
        '/api/v1/articles'
      );
      expect(structured.data?.endpoints?.['people.list']).toBe('/api/v1/team');
      expect(
        structured.data?.endpoints?.['documentation.page.list']
      ).toBeUndefined();
    } finally {
      await client.close();
      await server.close();
    }
  });
});
