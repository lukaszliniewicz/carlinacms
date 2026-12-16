import { readFile } from 'node:fs/promises';
import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import {
  createAdminScreenLoad,
  engineAdminScreenComponents,
  engineAdminScreenIds
} from '@carlinacms/sveltekit/admin/screens';
import {
  createAdminRouter,
  type AdminScreenActionEvent,
  type AdminScreenLoadEvent
} from '@carlinacms/sveltekit/server/admin/router';
import {
  createApiRouter,
  type ApiRouteEvent
} from '@carlinacms/sveltekit/server/api/router';
import { createEngineAdminScreens } from '@carlinacms/sveltekit/server/admin/screens';
import { createEngineApiRoutes } from '@carlinacms/sveltekit/server/api/routes';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from '@carlinacms/sveltekit/server/api/openapi';
import { createMediaAdminScreens } from '@carlinacms/media/server/mount';
import { createAgentAccessAdminScreens } from '@carlinacms/agent/admin/agent-access';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarApplicationRuntime } from '$lib/site/server/application-runtime';
import { getOperationRegistry } from '$lib/site/server/operations';

const depends = vi.fn();

function loadEvent(path: string): AdminScreenLoadEvent {
  return {
    params: { path },
    route: { id: '/admin/[...path]' },
    url: new URL(`https://example.test/admin/${path}`),
    locals: {},
    depends
  } as unknown as AdminScreenLoadEvent;
}

function actionEvent(path: string): AdminScreenActionEvent {
  return loadEvent(path) as unknown as AdminScreenActionEvent;
}

async function rejection(promise: unknown) {
  try {
    await promise;
  } catch (cause) {
    return cause;
  }
  throw new Error('Expected a rejection.');
}

function thrown(callback: () => unknown) {
  try {
    callback();
  } catch (cause) {
    return cause;
  }
  throw new Error('Expected a throw.');
}

describe('administration router', () => {
  const router = createAdminRouter([
    { id: 'test.dashboard', path: '', load: () => ({ heading: 'Dashboard' }) },
    {
      id: 'test.editor',
      path: 'edit/[locale]/[slug]',
      load: (event) => ({
        locale: event.params.locale,
        slug: event.params.slug,
        route: event.route.id,
        tracked: event.depends === depends
      }),
      actions: {
        save: (event) => ({ saved: event.params.slug }),
        unpublish: (event) => ({ unpublished: event.params.slug })
      }
    },
    {
      id: 'test.new',
      path: 'edit/[locale]/new',
      load: () => ({ creating: true })
    },
    {
      id: 'test.pages',
      path: 'pages',
      actions: { unpublish: () => ({ list: true }) }
    }
  ]);

  it('answers a screen with its id and gives its loader the screen params', async () => {
    await expect(router.load(loadEvent(''))).resolves.toEqual({
      heading: 'Dashboard',
      adminScreen: 'test.dashboard'
    });
    await expect(router.load(loadEvent('edit/en/about'))).resolves.toEqual({
      locale: 'en',
      slug: 'about',
      route: '/admin/edit/[locale]/[slug]',
      tracked: true,
      adminScreen: 'test.editor'
    });
    await expect(router.load(loadEvent('pages'))).resolves.toEqual({
      adminScreen: 'test.pages'
    });
  });

  it('prefers a static segment over a parameter, as SvelteKit does', async () => {
    await expect(router.load(loadEvent('edit/en/new'))).resolves.toEqual({
      creating: true,
      adminScreen: 'test.new'
    });
  });

  it('answers 404 for an unknown or malformed path', async () => {
    for (const path of ['nope', 'edit/en', 'edit//about', 'pages/extra']) {
      const cause = await rejection(router.load(loadEvent(path)));
      expect(isHttpError(cause, 404)).toBe(true);
    }
  });

  it('exposes the union of named actions and runs only the current screen’s', async () => {
    expect(Object.keys(router.actions)).toEqual(['save', 'unpublish']);
    expect(router.actions.save!(actionEvent('edit/en/about'))).toEqual({
      saved: 'about'
    });
    expect(router.actions.unpublish!(actionEvent('edit/en/about'))).toEqual({
      unpublished: 'about'
    });
    expect(router.actions.unpublish!(actionEvent('pages'))).toEqual({
      list: true
    });
    expect(
      isHttpError(
        thrown(() => router.actions.save!(actionEvent('pages'))),
        404
      )
    ).toBe(true);
    expect(
      isHttpError(
        thrown(() => router.actions.save!(actionEvent('nope'))),
        404
      )
    ).toBe(true);
  });

  it('refuses a default action, a duplicate id or path, and an unsupported segment', () => {
    expect(() =>
      createAdminRouter([
        { id: 'a', path: 'a', actions: { default: () => undefined } }
      ])
    ).toThrow('default form action');
    expect(() =>
      createAdminRouter([
        { id: 'a', path: 'a' },
        { id: 'a', path: 'b' }
      ])
    ).toThrow('mounted twice');
    expect(() =>
      createAdminRouter([
        { id: 'a', path: 'edit/[locale]' },
        { id: 'b', path: 'edit/[language]' }
      ])
    ).toThrow('claim the same path');
    expect(() => createAdminRouter([{ id: 'a', path: '[...rest]' }])).toThrow(
      'unsupported path segment'
    );
  });

  it('mounts a module screen at the path of its registered contribution', async () => {
    const registry = {
      getContribution: (id: string) =>
        id === 'crm.admin.screen'
          ? {
              id,
              moduleId: 'crm',
              kind: 'admin-screen' as const,
              description: 'CRM',
              path: '/admin/crm'
            }
          : id === 'crm.admin.navigation'
            ? {
                id,
                moduleId: 'crm',
                kind: 'admin-navigation' as const,
                description: 'CRM',
                path: '/admin/crm'
              }
            : undefined
    };
    const contributed = createAdminRouter(
      [{ contribution: 'crm.admin.screen', load: () => ({ parties: 3 }) }],
      { registry }
    );
    await expect(contributed.load(loadEvent('crm'))).resolves.toEqual({
      parties: 3,
      adminScreen: 'crm.admin.screen'
    });
    expect(() =>
      createAdminRouter([{ contribution: 'crm.admin.screen' }])
    ).toThrow('has no registry');
    expect(() =>
      createAdminRouter([{ contribution: 'crm.admin.navigation' }], {
        registry
      })
    ).toThrow('not a registered admin-screen contribution');
    expect(() =>
      createAdminRouter([{ contribution: 'people.admin.screen' }], {
        registry
      })
    ).toThrow('not a registered admin-screen contribution');
  });

  it('mounts every engine screen with a component and named actions only', () => {
    const screens = [
      ...createEngineAdminScreens({
        registry: getOperationRegistry(),
        runtime: northstarApplicationRuntime
      }),
      ...createMediaAdminScreens(),
      ...createAgentAccessAdminScreens(
        northstarSiteDefinition,
        getOperationRegistry()
      )
    ];
    const mounted = createAdminRouter(screens);
    expect(screens.map((screen) => screen.id).sort()).toEqual(
      Object.values(engineAdminScreenIds).sort()
    );
    expect(Object.keys(engineAdminScreenComponents).sort()).toEqual(
      Object.values(engineAdminScreenIds).sort()
    );
    expect(Object.keys(mounted.actions)).not.toContain('default');
    expect(
      Object.fromEntries(screens.map((screen) => [screen.id, screen.path]))
    ).toMatchObject({
      'admin.dashboard': '',
      'admin.page-editor': 'edit/[locale]/[slug]',
      'admin.revisions': 'revisions/[pageId]',
      'admin.media': 'media',
      'admin.agent-access': 'api-keys',
      'admin.oauth-consent': 'oauth/consent',
      'admin.change-password': 'change-password'
    });
  });

  it('resolves the screen component in the universal load', async () => {
    const component = () => undefined;
    const load = createAdminScreenLoad({
      'crm.admin.screen': async () => ({ default: component as never })
    });
    await expect(
      load({ data: { adminScreen: 'crm.admin.screen', parties: 3 } })
    ).resolves.toEqual({
      adminScreen: 'crm.admin.screen',
      parties: 3,
      adminScreenComponent: component
    });
    await expect(load({ data: { adminScreen: 'unknown' } })).rejects.toThrow(
      'No component is registered'
    );
  });
});

describe('API router', () => {
  const handler = (name: string) => (event: ApiRouteEvent) =>
    Response.json({ name, params: event.params, route: event.route.id });
  const api = createApiRouter([
    {
      path: 'v1/users',
      methods: { GET: handler('list'), POST: handler('invite') }
    },
    { path: 'v1/users/[id]', methods: { PATCH: handler('update') } },
    { path: 'v1/users/me', methods: { GET: handler('me') } }
  ]);
  const event = (path: string) =>
    ({
      params: { path },
      route: { id: '/api/[...path]' }
    }) as unknown as ApiRouteEvent;

  it('dispatches by path and method with the endpoint’s params', async () => {
    await expect((await api.GET(event('v1/users'))).json()).resolves.toEqual({
      name: 'list',
      params: {},
      route: '/api/v1/users'
    });
    await expect(
      (await api.PATCH(event('v1/users/u-1'))).json()
    ).resolves.toEqual({
      name: 'update',
      params: { id: 'u-1' },
      route: '/api/v1/users/[id]'
    });
    await expect((await api.GET(event('v1/users/me'))).json()).resolves.toEqual(
      { name: 'me', params: {}, route: '/api/v1/users/me' }
    );
  });

  it('answers 405 with Allow, as SvelteKit does, and 404 for an unknown path', async () => {
    const response = await api.DELETE(event('v1/users'));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, POST, HEAD');
    for (const path of ['v1/nope', 'v1/users/', 'v1/users/a/b', '']) {
      expect(
        isHttpError(
          thrown(() => api.GET(event(path))),
          404
        )
      ).toBe(true);
    }
  });

  it('refuses two endpoints with the same path shape', () => {
    expect(() =>
      createApiRouter([
        { path: 'v1/users/[id]', methods: { GET: handler('a') } },
        { path: 'v1/users/[userId]', methods: { PATCH: handler('b') } }
      ])
    ).toThrow('claim the same path');
  });

  it('mounts MCP only when the installation supplies its server', () => {
    const options = {
      registry: getOperationRegistry(),
      siteDefinition: northstarSiteDefinition
    };
    const paths = (routes: { path: string }[]) =>
      routes.map((route) => route.path);
    expect(paths(createEngineApiRoutes(options))).not.toContain('mcp');
    expect(
      paths(
        createEngineApiRoutes({
          ...options,
          mcp: { fetch: async () => new Response(null) }
        })
      )
    ).toContain('mcp');
  });

  it('adds a site’s own REST operation to the OpenAPI document', async () => {
    const engineIds: readonly string[] = DEFAULT_PROFILE_REST_OPERATION_IDS;
    const siteOperation = {
      id: 'example.read',
      moduleId: 'example',
      kind: 'query',
      description: 'Read an example site record.',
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
      adapters: {
        rest: {
          method: 'GET',
          path: '/api/v1/examples',
          operationId: 'getExample'
        }
      }
    } as const satisfies OperationDefinition;
    const siteModule: CmsModule = {
      id: 'example',
      label: 'Example',
      version: '1.0.0',
      engineVersion: `^${CMS_ENGINE_VERSION}`,
      operations: [siteOperation]
    };
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, siteModule]
    });
    const registry = createServerOperationRegistry(
      cms,
      cms.operations.map((definition) => ({
        id: definition.id,
        handler: async () => ({ ok: true })
      }))
    );
    const rest = siteOperation.adapters.rest;

    const document = async (routes: ReturnType<typeof createEngineApiRoutes>) =>
      (await (
        await createApiRouter(routes).GET(event('v1/openapi.json'))
      ).json()) as {
        paths: Record<string, Record<string, { operationId: string }>>;
      };

    const plain = await document(
      createEngineApiRoutes({
        registry,
        siteDefinition: northstarSiteDefinition
      })
    );
    expect(plain.paths[rest.path]).toBeUndefined();

    const withSite = await document(
      createEngineApiRoutes({
        registry,
        siteDefinition: northstarSiteDefinition,
        siteRestOperationIds: [siteOperation.id]
      })
    );
    expect(
      withSite.paths[rest.path]?.[rest.method.toLowerCase()]?.operationId
    ).toBe(rest.operationId);
    for (const engineId of engineIds) {
      const engineRest = registry.get(engineId)?.definition.adapters?.rest;
      if (!engineRest) throw new Error(`${engineId} has no REST adapter.`);
      expect(withSite.paths[engineRest.path]).toBeDefined();
    }
  });

  it('refuses empty, repeated and already mounted site REST operation ids', () => {
    const options = {
      registry: getOperationRegistry(),
      siteDefinition: northstarSiteDefinition
    };
    expect(() =>
      createEngineApiRoutes({ ...options, siteRestOperationIds: [''] })
    ).toThrow('siteRestOperationIds');
    expect(() =>
      createEngineApiRoutes({
        ...options,
        siteRestOperationIds: ['custom.one', 'custom.one']
      })
    ).toThrow('repeats "custom.one"');
    expect(() =>
      createEngineApiRoutes({
        ...options,
        siteRestOperationIds: ['site.overview']
      })
    ).toThrow('already mounts');
  });
});

describe('engine sign-in screens', () => {
  const component = (name: string) =>
    readFile(
      `packages/cms-sveltekit/src/components/admin/${name}.svelte`,
      'utf8'
    );

  it('keep the recovery, sign-in and temporary-password contracts', async () => {
    const [login, recovery, changePassword, accountText, screens] =
      await Promise.all([
        component('AdminLogin'),
        component('AdminForgotPassword'),
        component('AdminChangePassword'),
        readFile(
          'packages/cms-sveltekit/src/components/admin/account.text.ts',
          'utf8'
        ),
        readFile('packages/cms-sveltekit/src/server/admin/screens.ts', 'utf8')
      ]);
    expect(login).toContain('authClient.getSession()');
    expect(accountText).toContain(
      'Your password was accepted, but the editor session could not be started.'
    );
    expect(recovery).toContain('requestPasswordReset');
    expect(changePassword).toContain('action="?/change"');
    expect(accountText).toContain('Your temporary password was accepted.');
    expect(changePassword).not.toContain('currentPassword');
    expect(screens).toContain('completeTemporaryPasswordChange');
    expect(screens).toContain('sessionId: access.session.id');
    expect(screens).not.toContain('currentPassword');
  });
});
