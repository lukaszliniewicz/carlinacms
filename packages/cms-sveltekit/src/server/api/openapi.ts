import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  createOpenApiDocument,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

/**
 * Operations mounted by the generated core REST profile. Implementations
 * append module operation IDs only when their matching routes are mounted.
 */
export const DEFAULT_PROFILE_REST_OPERATION_IDS = Object.freeze([
  'site.overview',
  'brand.read',
  'brand.update',
  'theme.read',
  'theme.validate',
  'theme.update',
  'theme.list-revisions',
  'theme.restore',
  'site-seo.read',
  'site-seo.update',
  'user.list',
  'user.invite',
  'user.update',
  'editable-surface.list',
  'editable-surface.read',
  'editable-surface.translation-status',
  'editable-surface.validate',
  'editable-surface.update'
] as const);

export function handleOpenApiDocument(
  site: SiteDefinition,
  registry: ServerOperationRegistry,
  mountedOperationIds: readonly string[] = DEFAULT_PROFILE_REST_OPERATION_IDS
) {
  return Response.json(
    createOpenApiDocument(site, registry, {
      mountedOperationIds
    }),
    {
      headers: {
        'cache-control': 'public, max-age=300, stale-while-revalidate=3600'
      }
    }
  );
}
