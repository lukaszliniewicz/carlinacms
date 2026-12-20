import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { createOpenApiDocument } from '@carlinacms/agent/operations';
import { type ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';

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
  'navigation.read',
  'navigation.item.add',
  'navigation.item.update',
  'navigation.item.move',
  'navigation.item.remove',
  'locale.list',
  'locale.messages.read',
  'locale.create',
  'locale.update',
  'locale.messages.update',
  'redirect.list',
  'redirect.create',
  'redirect.update',
  'redirect.remove',
  'media.list',
  'media.read',
  'media.update',
  'media.delete',
  'media.openverse.search',
  'media.openverse.import',
  'user.list',
  'user.invite',
  'user.update',
  'editable-surface.list',
  'editable-surface.read',
  'editable-surface.translation-status',
  'editable-surface.validate',
  'editable-surface.update',
  'page.list',
  'page.read',
  'page.translation-status',
  'page.list-revisions',
  'page.read-revision',
  'page.preview-seo',
  'page.validate',
  'page.create',
  'page.translate',
  'page.update',
  'page.update-pair',
  'page.publish',
  'page.publish-pair',
  'page.unpublish',
  'page.change-slug',
  'page.schedule',
  'page.cancel-schedule',
  'page.delete-draft',
  'page.restore-revision',
  'page.revert-to-published',
  'collection.catalogue',
  'collection.list',
  'collection.read',
  'collection.create',
  'collection.translate',
  'collection.update',
  'collection.reorder',
  'collection.publish',
  'collection.unpublish',
  'collection.remove'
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
