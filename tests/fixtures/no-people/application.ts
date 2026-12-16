import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import { newsApplicationRuntime } from '@carlinacms/module-news/server/runtime';
import { newsContentTypeLifecycle } from '@carlinacms/module-news/server/lifecycle';
import { newsOperationRegistrations } from '@carlinacms/module-news/server/operations';
import {
  createPageOperationRegistrations,
  createServerOperationRegistry
} from '@carlinacms/agent/operations';
import type { CmsMcpApplication } from '@carlinacms/agent/mcp-server';
import { registerNewsMcpOperations } from '@carlinacms/module-news/server/mcp';
import { createNewsApiRoutes } from '@carlinacms/module-news/server/rest';

export const noPeopleCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, newsCmsModule]
});

export const noPeopleApplicationRuntime = createApplicationRuntime([
  newsApplicationRuntime
]);

export const noPeopleOperationRegistry = createServerOperationRegistry(
  noPeopleCmsRegistry,
  [
    ...createPageOperationRegistrations(
      newsContentTypeLifecycle,
      (page) => noPeopleApplicationRuntime.decoratePage(page),
      undefined,
      noPeopleCmsRegistry
    ),
    ...newsOperationRegistrations
  ]
);

export const noPeopleModuleApiRoutes = [
  createNewsApiRoutes({ registry: noPeopleOperationRegistry })
];

export const noPeopleMcpApplication: CmsMcpApplication = {
  operationRegistry: noPeopleOperationRegistry,
  restOperationIds: noPeopleModuleApiRoutes.flatMap(
    (moduleRoutes) => moduleRoutes.operationIds
  ),
  blocks: [],
  registerModuleOperations(
    server,
    credential,
    siteDefinition,
    registry,
    phase
  ) {
    if (
      phase === 'read' ||
      phase === 'write' ||
      phase === 'publish' ||
      phase === 'configuration'
    ) {
      registerNewsMcpOperations(
        server,
        credential,
        siteDefinition,
        registry,
        phase
      );
    }
  }
};
