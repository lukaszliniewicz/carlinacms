import type { AdminScreen } from '@carlinacms/sveltekit/server/admin/router';
import type { ApiRoute, ApiRouteHandler } from '@carlinacms/agent/router';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { engineAdminScreenIds } from '@carlinacms/sveltekit/admin/screen-ids';
import {
  createMediaAdminActions,
  importOpenverseFromAdmin,
  listMediaForPicker,
  loadMediaAdmin,
  previewOpenverseFromAdmin,
  searchOpenverseFromAdmin,
  updateMediaFromAdmin,
  uploadMediaForPicker
} from './routes';

const handler =
  (registry: ServerOperationRegistry) =>
  (
    route: (
      event: any,
      registry: ServerOperationRegistry
    ) => Response | Promise<Response>
  ): ApiRouteHandler =>
  (event) =>
    route(event, registry);

/** The media library screen, mounted by the engine's administration router. */
export function createMediaAdminScreens(
  registry: ServerOperationRegistry
): AdminScreen[] {
  return [
    {
      id: engineAdminScreenIds.media,
      path: 'media',
      load: (event) => loadMediaAdmin(event),
      actions: createMediaAdminActions(registry) as AdminScreen['actions']
    }
  ];
}

/** The editor's media and Openverse endpoints, mounted by the API router. */
export function createMediaApiRoutes(
  registry: ServerOperationRegistry
): ApiRoute[] {
  const route = handler(registry);
  return [
    {
      path: 'admin/media',
      methods: {
        GET: route(listMediaForPicker),
        POST: route(uploadMediaForPicker)
      }
    },
    {
      path: 'admin/media/[id]',
      methods: { PATCH: route(updateMediaFromAdmin) }
    },
    {
      path: 'admin/media/openverse/search',
      methods: { POST: route(searchOpenverseFromAdmin) }
    },
    {
      path: 'admin/media/openverse/import',
      methods: { POST: route(importOpenverseFromAdmin) }
    },
    {
      path: 'admin/media/openverse/preview/[id]',
      methods: { GET: (event) => previewOpenverseFromAdmin(event as never) }
    }
  ];
}
