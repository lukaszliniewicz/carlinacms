import { createAgentAccessAdminScreens } from '@carlinacms/agent/admin/agent-access';
import { createMediaAdminScreens } from '@carlinacms/media/server/mount';
import { createAdminRouter } from '@carlinacms/sveltekit/server/admin/router';
import { createEngineAdminScreens } from '@carlinacms/sveltekit/server/admin/screens';
import { northstarSiteDefinition } from '#lib/site/definition.ts';
import { northstarApplicationRuntime } from '#lib/site/server/application-runtime.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';

type NorthstarEditorData = {
  modules?: { northstar?: { featureGrid?: unknown } };
};

export const { load, actions } = createAdminRouter([
  ...createEngineAdminScreens({
    registry: getOperationRegistry(),
    runtime: northstarApplicationRuntime,
    pageEditor: {
      dynamicBlock: (data) =>
        (data as NorthstarEditorData).modules?.northstar?.featureGrid
    }
  }),
  ...createMediaAdminScreens(getOperationRegistry()),
  ...createAgentAccessAdminScreens(
    northstarSiteDefinition,
    getOperationRegistry()
  )
]);
