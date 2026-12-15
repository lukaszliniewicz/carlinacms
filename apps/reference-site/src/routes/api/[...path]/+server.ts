import { createMediaApiRoutes } from '@carlinacms/media/server/mount';
import { createApiRouter } from '@carlinacms/sveltekit/server/api/router';
import { createEngineApiRoutes } from '@carlinacms/sveltekit/server/api/routes';
import { northstarSiteDefinition } from '$lib/site/definition';
import { createNorthstarCmsMcpHandler } from '$lib/site/server/mcp';
import { getOperationRegistry } from '$lib/site/server/operations';

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = createApiRouter([
  ...createEngineApiRoutes({
    registry: getOperationRegistry(),
    siteDefinition: northstarSiteDefinition,
    mcp: createNorthstarCmsMcpHandler(northstarSiteDefinition)
  }),
  ...createMediaApiRoutes()
]);
