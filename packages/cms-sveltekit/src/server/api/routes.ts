import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import {
  createAdminPageDraftHandler,
  createAdminPagePairHandler
} from '@carlinacms/sveltekit/server/admin/pages';
import { listLinkTargets } from '@carlinacms/sveltekit/server/admin/link-targets';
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
import {
  handleOpenApiDocument,
  DEFAULT_PROFILE_REST_OPERATION_IDS
} from './openapi';
import type { ApiRoute, ApiRouteEvent, ApiRouteHandler } from './router';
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
}

/**
 * The OpenAPI manifest: the engine profile first, then the site's own REST
 * operations. The registry is lazy, so an id is checked against it when the
 * document is built, not here.
 */
function mountedRestOperationIds(
  siteRestOperationIds: readonly string[] | undefined
): readonly string[] {
  if (!siteRestOperationIds?.length) return DEFAULT_PROFILE_REST_OPERATION_IDS;
  const engineOperationIds = new Set<string>(
    DEFAULT_PROFILE_REST_OPERATION_IDS
  );
  const seen = new Set<string>();
  for (const operationId of siteRestOperationIds) {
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
    ...siteRestOperationIds
  ]);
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
  const mountedOperationIds = mountedRestOperationIds(
    options.siteRestOperationIds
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
    }
  ];
  if (options.mcp) {
    routes.push({
      path: 'mcp',
      methods: createMcpEndpoint({
        handler: options.mcp,
        appPasswordHeader: siteDefinition.agent.appPasswordHeader
      })
    });
  }
  return routes;
}
