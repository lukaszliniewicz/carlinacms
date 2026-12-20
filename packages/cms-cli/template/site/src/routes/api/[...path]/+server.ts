import { createMediaApiRoutes } from '@carlinacms/media/server/mount';
import { createApiRouter } from '@carlinacms/agent/router';
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
import { siteDefinition } from '$lib/site/definition';
import { createSiteMcpHandler } from '$lib/site/server/mcp';
import { getOperationRegistry } from '$lib/site/server/operations';

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = createApiRouter([
  ...createEngineApiRoutes({
    registry: getOperationRegistry(),
    siteDefinition,
    mcp: createSiteMcpHandler(siteDefinition)
  }),
  ...createMediaApiRoutes(getOperationRegistry())
]);
