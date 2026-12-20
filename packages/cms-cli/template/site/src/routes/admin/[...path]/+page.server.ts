import { createAgentAccessAdminScreens } from '@carlinacms/agent/admin/agent-access';
import { createMediaAdminScreens } from '@carlinacms/media/server/mount';
import { createAdminRouter } from '@carlinacms/sveltekit/server/admin/router';
import { createEngineAdminScreens } from '@carlinacms/sveltekit/server/admin/screens';
import { siteDefinition } from '$lib/site/definition';
import { siteCmsRegistry } from '$lib/site/registry';
import { applicationRuntime } from '$lib/site/server/application-runtime';
import { siteComposition } from '$lib/site/server/composition';
import { getOperationRegistry } from '$lib/site/server/operations';

export const { load, actions } = createAdminRouter(
  [
    ...createEngineAdminScreens({
      registry: getOperationRegistry(),
      runtime: applicationRuntime
    }),
    ...createMediaAdminScreens(getOperationRegistry()),
    ...createAgentAccessAdminScreens(siteDefinition, getOperationRegistry()),
    ...siteComposition.adminScreens
  ],
  { registry: siteCmsRegistry }
);
