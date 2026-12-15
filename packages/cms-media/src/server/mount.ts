import type { AdminScreen } from '@carlinacms/sveltekit/server/admin/router';
import type {
  ApiRoute,
  ApiRouteHandler
} from '@carlinacms/sveltekit/server/api/router';
import { engineAdminScreenIds } from '@carlinacms/sveltekit/admin/screen-ids';
import {
  importOpenverseFromAdmin,
  listMediaForPicker,
  loadMediaAdmin,
  mediaAdminActions,
  previewOpenverseFromAdmin,
  searchOpenverseFromAdmin,
  updateMediaFromAdmin,
  uploadMediaForPicker
} from './routes';

const handler = (
  route: (event: any) => Response | Promise<Response>
): ApiRouteHandler => route;

/** The media library screen, mounted by the engine's administration router. */
export function createMediaAdminScreens(): AdminScreen[] {
  return [
    {
      id: engineAdminScreenIds.media,
      path: 'media',
      load: (event) => loadMediaAdmin(event),
      actions: mediaAdminActions as AdminScreen['actions']
    }
  ];
}

/** The editor's media and Openverse endpoints, mounted by the API router. */
export function createMediaApiRoutes(): ApiRoute[] {
  return [
    {
      path: 'admin/media',
      methods: {
        GET: handler(listMediaForPicker),
        POST: handler(uploadMediaForPicker)
      }
    },
    {
      path: 'admin/media/[id]',
      methods: { PATCH: handler(updateMediaFromAdmin) }
    },
    {
      path: 'admin/media/openverse/search',
      methods: { POST: handler(searchOpenverseFromAdmin) }
    },
    {
      path: 'admin/media/openverse/import',
      methods: { POST: handler(importOpenverseFromAdmin) }
    },
    {
      path: 'admin/media/openverse/preview/[id]',
      methods: { GET: handler(previewOpenverseFromAdmin) }
    }
  ];
}
