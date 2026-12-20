import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import {
  createAdminPageDraftHandler,
  createAdminPagePairHandler
} from '@carlinacms/sveltekit/server/admin/pages';
import { listLinkTargets } from '@carlinacms/sveltekit/server/admin/link-targets';
import { listReferenceTargets } from '@carlinacms/sveltekit/server/admin/reference-targets';
import {
  createAdminPageRevisionHandler,
  createAdminPageRevisionRestoreHandler,
  createAdminPageRevertHandler,
  createAdminPageRevisionsHandler
} from '@carlinacms/sveltekit/server/admin/page-history';
import { handleSetInterfaceLanguage } from '@carlinacms/sveltekit/server/interface-language';
import {
  handleEditableSurfaceTranslationStatusRest,
  handleListEditableSurfacesRest,
  handleReadEditableSurfaceRest,
  handleUpdateEditableSurfaceRest,
  handleValidateEditableSurfaceRest
} from './editable-surface-rest';
import { createMcpEndpoint, type McpRequestHandler } from './mcp-endpoint';
import { createCollectionApiRoutes } from './collections/rest';
import {
  handleCreateLocaleRest,
  handleCreateNavigationItemRest,
  handleCreateRedirectRest,
  handleGetLocaleMessagesRest,
  handleListLocalesRest,
  handleListNavigationRest,
  handleListRedirectsRest,
  handleRemoveNavigationItemRest,
  handleRemoveRedirectRest,
  handleReorderNavigationRest,
  handleUpdateLocaleMessagesRest,
  handleUpdateLocaleRest,
  handleUpdateNavigationItemRest,
  handleUpdateRedirectRest
} from './site-configuration-rest';
import {
  handleDeleteMediaRest,
  handleImportOpenverseRest,
  handleListMediaRest,
  handleReadMediaRest,
  handleSearchOpenverseRest,
  handleUpdateMediaRest
} from './media-operation-rest';
import {
  handleCreatePageRest,
  handleCancelPageScheduleRest,
  handleChangePageSlugRest,
  handleCreateTranslationRest,
  handleDeletePageDraftRest,
  handleListPageRevisionsRest,
  handleListPagesRest,
  handlePageTranslationStatusRest,
  handlePreviewPageSeoRest,
  handlePublishPagePairRest,
  handlePublishPageRest,
  handleReadPageRest,
  handleReadPageRevisionRest,
  handleRestorePageRevisionRest,
  handleRevertPageRest,
  handleSchedulePageRest,
  handleUnpublishPageRest,
  handleUpdatePagePairRest,
  handleUpdatePageRest,
  handleValidatePageRest
} from './page-rest';
import {
  handleOpenApiDocument,
  DEFAULT_PROFILE_REST_OPERATION_IDS
} from './openapi';
import {
  createApiRouter,
  type ApiRoute,
  type ApiRouteEvent,
  type ApiRouteHandler
} from './router';
import {
  handleInviteUserRest,
  handleListThemeRevisionsRest,
  handleListUsersRest,
  handleReadBrandProfileRest,
  handleReadSiteSeoRest,
  handleReadThemeRest,
  handleRestoreThemeRevisionRest,
  handleSiteOverviewRest,
  handleUpdateBrandProfileRest,
  handleUpdateSiteSeoRest,
  handleUpdateThemeRest,
  handleUpdateUserAccessRest,
  handleValidateThemeRest
} from './site-operation-rest';

/**
 * REST routes a module factory built for the engine router, with the
 * operation ids those routes mount. `createEngineApiRoutes` validates each
 * id against the registry and the given routes before it advertises the
 * operation in OpenAPI.
 */
export interface ModuleApiRoutes {
  readonly routes: readonly ApiRoute[];
  readonly operationIds: readonly string[];
}

export interface EngineApiRouteOptions {
  readonly registry: ServerOperationRegistry;
  readonly siteDefinition: SiteDefinition;
  /** The installation's MCP server; `/api/mcp` is mounted when given. */
  readonly mcp?: McpRequestHandler;
  /**
   * REST operations the site mounts with its own routes. The OpenAPI
   * document includes them with the engine's.
   */
  readonly siteRestOperationIds?: readonly string[];
  /**
   * Module REST route bundles, such as the ones the News, People and
   * Documentation factories return. Their routes join the engine's, and
   * their operation ids join the OpenAPI manifest after the same checks
   * the site's own ids get.
   */
  readonly moduleRoutes?: readonly ModuleApiRoutes[];
}

/**
 * The OpenAPI manifest: the engine profile first, then validated module
 * operations, then the site's own REST operations. The registry is lazy for
 * the site's own ids, so those are checked against it when the document is
 * built, not here; module ids are checked when their routes are validated.
 */
function mountedRestOperationIds(
  siteRestOperationIds: readonly string[] | undefined,
  moduleOperationIds: readonly string[] = []
): readonly string[] {
  if (!siteRestOperationIds?.length && !moduleOperationIds.length)
    return DEFAULT_PROFILE_REST_OPERATION_IDS;
  const engineOperationIds = new Set<string>(
    DEFAULT_PROFILE_REST_OPERATION_IDS
  );
  const seen = new Set<string>(moduleOperationIds);
  for (const operationId of siteRestOperationIds ?? []) {
    if (operationId.length === 0) {
      throw new Error(
        'createEngineApiRoutes option "siteRestOperationIds" must not contain an empty operation ID.'
      );
    }
    if (engineOperationIds.has(operationId)) {
      throw new Error(
        `createEngineApiRoutes option "siteRestOperationIds" repeats "${operationId}", which the engine's REST profile already mounts.`
      );
    }
    if (seen.has(operationId)) {
      throw new Error(
        `createEngineApiRoutes option "siteRestOperationIds" repeats "${operationId}".`
      );
    }
    seen.add(operationId);
  }
  return Object.freeze([
    ...DEFAULT_PROFILE_REST_OPERATION_IDS,
    ...moduleOperationIds,
    ...(siteRestOperationIds ?? [])
  ]);
}

function routePathForRestPath(restPath: string): string {
  const withoutPrefix = restPath.startsWith('/api/')
    ? restPath.slice('/api/'.length)
    : restPath;
  return withoutPrefix.replace(/\{([^}]+)\}/g, '[$1]');
}

/**
 * Validate module route bundles against the registry: every declared id
 * must be an active operation with a REST adapter, and one of the routes
 * given beside it must mount that adapter's method and path. In the other
 * direction, every route method in the bundle must mount one of the ids
 * the bundle declares.
 */
function validatedModuleRoutes(
  registry: ServerOperationRegistry,
  moduleRoutes: readonly ModuleApiRoutes[] | undefined
): { routes: ApiRoute[]; operationIds: string[] } {
  const routes: ApiRoute[] = [];
  const operationIds: string[] = [];
  if (!moduleRoutes?.length) return { routes, operationIds };
  const engineOperationIds = new Set<string>(
    DEFAULT_PROFILE_REST_OPERATION_IDS
  );
  const seen = new Set<string>();
  // Method and path of every declared operation, across all bundles: two
  // operations on one slot would share a handler and one OpenAPI entry.
  const endpoints = new Map<string, string>();
  for (const entry of moduleRoutes) {
    if (!entry.operationIds.length) {
      throw new Error(
        'createEngineApiRoutes option "moduleRoutes" must declare at least one operation ID per entry.'
      );
    }
    const declaredForEntry = new Set<string>();
    for (const operationId of entry.operationIds) {
      if (operationId.length === 0) {
        throw new Error(
          'createEngineApiRoutes option "moduleRoutes" must not contain an empty operation ID.'
        );
      }
      if (engineOperationIds.has(operationId)) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" repeats "${operationId}", which the engine's REST profile already mounts.`
        );
      }
      if (seen.has(operationId)) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" repeats "${operationId}".`
        );
      }
      const operation = registry.get(operationId);
      if (!operation) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" references inactive operation "${operationId}".`
        );
      }
      const rest = operation.definition.adapters?.rest;
      if (!rest) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" declares "${operationId}", which has no REST adapter.`
        );
      }
      const expectedPath = routePathForRestPath(rest.path);
      const matched = entry.routes.some(
        (route) =>
          route.path === expectedPath &&
          route.methods[rest.method] !== undefined
      );
      if (!matched) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" declares "${operationId}" for ${rest.method} ${rest.path}, which none of the routes given for it mount.`
        );
      }
      const endpoint = `${rest.method} ${expectedPath}`;
      const claimedBy = endpoints.get(endpoint);
      if (claimedBy !== undefined) {
        throw new Error(
          `createEngineApiRoutes option "moduleRoutes" declares "${operationId}" and "${claimedBy}" for the same ${rest.method} ${rest.path}.`
        );
      }
      endpoints.set(endpoint, operationId);
      seen.add(operationId);
      operationIds.push(operationId);
      declaredForEntry.add(endpoint);
    }
    // The reverse check: a route method the bundle carries must mount one
    // of the operations the bundle declares, never an undeclared endpoint.
    for (const route of entry.routes) {
      for (const method of Object.keys(route.methods)) {
        if (!declaredForEntry.has(`${method} ${route.path}`)) {
          throw new Error(
            `createEngineApiRoutes option "moduleRoutes" declares route ${method} ${route.path}, which none of its operation ids mount.`
          );
        }
      }
    }
    routes.push(...entry.routes);
  }
  return { routes, operationIds };
}

/**
 * The editor JSON endpoints, the core REST profile, its OpenAPI document and
 * MCP, as `@carlinacms/sveltekit` owns them. Media endpoints come from
 * `@carlinacms/media`.
 */
export function createEngineApiRoutes(
  options: EngineApiRouteOptions
): ApiRoute[] {
  const { registry, siteDefinition } = options;
  const moduleMount = validatedModuleRoutes(registry, options.moduleRoutes);
  const mountedOperationIds = mountedRestOperationIds(
    options.siteRestOperationIds,
    moduleMount.operationIds
  );
  const rest =
    (
      handler: (
        event: any,
        registry: ServerOperationRegistry
      ) => Response | Promise<Response>
    ): ApiRouteHandler =>
    (event: ApiRouteEvent) =>
      handler(event, registry);
  const handler = (
    route: (event: any) => Response | Promise<Response>
  ): ApiRouteHandler => route;

  const routes: ApiRoute[] = [
    {
      // Unauthenticated on purpose: a preference cookie, offered on the
      // sign-in page too. The API router has no blanket auth gate; each
      // REST handler below authenticates itself, this one does not.
      path: 'interface-language',
      methods: { POST: handler(handleSetInterfaceLanguage) }
    },
    {
      path: 'admin/pages/[id]',
      methods: { PATCH: handler(createAdminPageDraftHandler(registry)) }
    },
    {
      path: 'admin/page-groups/[pageGroupId]',
      methods: { PATCH: handler(createAdminPagePairHandler(registry)) }
    },
    {
      path: 'admin/link-targets',
      methods: { GET: handler(listLinkTargets) }
    },
    {
      path: 'admin/reference-targets',
      methods: { GET: handler((event) => listReferenceTargets(event)) }
    },
    {
      path: 'admin/pages/[id]/revisions',
      methods: { GET: handler(createAdminPageRevisionsHandler(registry)) }
    },
    {
      path: 'admin/pages/[id]/revisions/[revisionId]',
      methods: { GET: handler(createAdminPageRevisionHandler(registry)) }
    },
    {
      path: 'admin/pages/[id]/revisions/[revisionId]/restore',
      methods: {
        POST: handler(createAdminPageRevisionRestoreHandler(registry))
      }
    },
    {
      path: 'admin/pages/[id]/revert',
      methods: { POST: handler(createAdminPageRevertHandler(registry)) }
    },
    {
      path: 'v1/openapi.json',
      methods: {
        GET: () =>
          handleOpenApiDocument(siteDefinition, registry, mountedOperationIds)
      }
    },
    { path: 'v1/site', methods: { GET: rest(handleSiteOverviewRest) } },
    {
      path: 'v1/site/brand',
      methods: {
        GET: rest(handleReadBrandProfileRest),
        PUT: rest(handleUpdateBrandProfileRest)
      }
    },
    {
      path: 'v1/site/seo',
      methods: {
        GET: rest(handleReadSiteSeoRest),
        PUT: rest(handleUpdateSiteSeoRest)
      }
    },
    {
      path: 'v1/site/theme',
      methods: {
        GET: rest(handleReadThemeRest),
        PUT: rest(handleUpdateThemeRest)
      }
    },
    {
      path: 'v1/site/theme/validate',
      methods: { POST: rest(handleValidateThemeRest) }
    },
    {
      path: 'v1/site/theme/revisions',
      methods: { GET: rest(handleListThemeRevisionsRest) }
    },
    {
      path: 'v1/site/theme/revisions/[revisionId]/restore',
      methods: { POST: rest(handleRestoreThemeRevisionRest) }
    },
    {
      path: 'v1/site/navigation',
      methods: { GET: rest(handleListNavigationRest) }
    },
    {
      path: 'v1/site/navigation/items',
      methods: { POST: rest(handleCreateNavigationItemRest) }
    },
    {
      path: 'v1/site/navigation/items/[id]',
      methods: {
        PATCH: rest(handleUpdateNavigationItemRest),
        DELETE: rest(handleRemoveNavigationItemRest)
      }
    },
    {
      path: 'v1/site/navigation/order',
      methods: { PUT: rest(handleReorderNavigationRest) }
    },
    {
      path: 'v1/site/locales',
      methods: {
        GET: rest(handleListLocalesRest),
        POST: rest(handleCreateLocaleRest)
      }
    },
    {
      path: 'v1/site/locales/[code]',
      methods: { PATCH: rest(handleUpdateLocaleRest) }
    },
    {
      path: 'v1/site/locales/[code]/messages',
      methods: {
        GET: rest(handleGetLocaleMessagesRest),
        PUT: rest(handleUpdateLocaleMessagesRest)
      }
    },
    {
      path: 'v1/site/redirects',
      methods: {
        GET: rest(handleListRedirectsRest),
        POST: rest(handleCreateRedirectRest)
      }
    },
    {
      path: 'v1/site/redirects/[id]',
      methods: {
        PATCH: rest(handleUpdateRedirectRest),
        DELETE: rest(handleRemoveRedirectRest)
      }
    },
    {
      path: 'v1/media',
      methods: { GET: rest(handleListMediaRest) }
    },
    {
      path: 'v1/media/[id]',
      methods: {
        GET: rest(handleReadMediaRest),
        PATCH: rest(handleUpdateMediaRest),
        DELETE: rest(handleDeleteMediaRest)
      }
    },
    {
      path: 'v1/media/openverse/search',
      methods: { GET: rest(handleSearchOpenverseRest) }
    },
    {
      path: 'v1/media/openverse/imports',
      methods: { POST: rest(handleImportOpenverseRest) }
    },
    {
      path: 'v1/users',
      methods: {
        GET: rest(handleListUsersRest),
        POST: rest(handleInviteUserRest)
      }
    },
    {
      path: 'v1/users/[id]',
      methods: { PATCH: rest(handleUpdateUserAccessRest) }
    },
    {
      path: 'v1/editable-surfaces',
      methods: { GET: rest(handleListEditableSurfacesRest) }
    },
    {
      path: 'v1/pages/[id]/editable-surfaces/[surfaceId]',
      methods: {
        GET: rest(handleReadEditableSurfaceRest),
        PATCH: rest(handleUpdateEditableSurfaceRest)
      }
    },
    {
      path: 'v1/pages/[id]/editable-surfaces/[surfaceId]/translation-status',
      methods: { GET: rest(handleEditableSurfaceTranslationStatusRest) }
    },
    {
      path: 'v1/pages/[id]/editable-surfaces/[surfaceId]/validate',
      methods: { POST: rest(handleValidateEditableSurfaceRest) }
    },
    { path: 'v1/pages', methods: { GET: rest(handleListPagesRest) } },
    {
      path: 'v1/page-groups',
      methods: { POST: rest(handleCreatePageRest) }
    },
    {
      path: 'v1/pages/[id]',
      methods: {
        GET: rest(handleReadPageRest),
        PATCH: rest(handleUpdatePageRest),
        DELETE: rest(handleDeletePageDraftRest)
      }
    },
    {
      path: 'v1/pages/[id]/translation-status',
      methods: { GET: rest(handlePageTranslationStatusRest) }
    },
    {
      path: 'v1/pages/[id]/translations',
      methods: { POST: rest(handleCreateTranslationRest) }
    },
    {
      path: 'v1/pages/[id]/validate',
      methods: { POST: rest(handleValidatePageRest) }
    },
    {
      path: 'v1/pages/[id]/revisions',
      methods: { GET: rest(handleListPageRevisionsRest) }
    },
    {
      path: 'v1/pages/[id]/revisions/[revisionId]',
      methods: { GET: rest(handleReadPageRevisionRest) }
    },
    {
      path: 'v1/pages/[id]/revisions/[revisionId]/restore',
      methods: { POST: rest(handleRestorePageRevisionRest) }
    },
    {
      path: 'v1/pages/[id]/seo-preview',
      methods: { GET: rest(handlePreviewPageSeoRest) }
    },
    {
      path: 'v1/pages/[id]/publish',
      methods: { POST: rest(handlePublishPageRest) }
    },
    {
      path: 'v1/pages/[id]/unpublish',
      methods: { POST: rest(handleUnpublishPageRest) }
    },
    {
      path: 'v1/pages/[id]/revert',
      methods: { POST: rest(handleRevertPageRest) }
    },
    {
      path: 'v1/pages/[id]/slug',
      methods: { PUT: rest(handleChangePageSlugRest) }
    },
    {
      path: 'v1/pages/[id]/publication-schedule',
      methods: {
        PUT: rest(handleSchedulePageRest),
        DELETE: rest(handleCancelPageScheduleRest)
      }
    },
    {
      path: 'v1/page-groups/[pageGroupId]',
      methods: { PATCH: rest(handleUpdatePagePairRest) }
    },
    {
      path: 'v1/page-groups/[pageGroupId]/publish',
      methods: { POST: rest(handlePublishPagePairRest) }
    }
  ];
  routes.push(...createCollectionApiRoutes(registry));
  routes.push(...moduleMount.routes);
  if (options.mcp) {
    routes.push({
      path: 'mcp',
      methods: createMcpEndpoint({
        handler: options.mcp,
        appPasswordHeader: siteDefinition.agent.appPasswordHeader
      })
    });
  }
  // Compile the routes now so a module bundle that claims a path shape the
  // engine or another bundle already mounts fails at composition time,
  // not on the first request.
  createApiRouter(routes);
  return routes;
}
