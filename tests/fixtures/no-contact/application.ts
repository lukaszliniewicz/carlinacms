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
import { registerNewsMcpOperations } from '@carlinacms/module-news/server/mcp';
import { createNewsApiRoutes } from '@carlinacms/module-news/server/rest';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import { createPeopleApplicationRuntime } from '@carlinacms/module-people/server/runtime';
import { peopleOperationRegistrations } from '@carlinacms/module-people/server/operations';
import { registerPeopleMcpOperations } from '@carlinacms/module-people/server/mcp';
import { createPeopleApiRoutes } from '@carlinacms/module-people/server/rest';
import {
  createPageOperationRegistrations,
  createServerOperationRegistry
} from '@carlinacms/agent/operations';
import type { CmsMcpApplication } from '@carlinacms/agent/mcp-server';

const emptyPeopleQuery = {
  async list() {
    return [];
  }
};

export const noContactCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, newsCmsModule, peopleCmsModule]
});

export const noContactApplicationRuntime = createApplicationRuntime([
  newsApplicationRuntime,
  createPeopleApplicationRuntime(emptyPeopleQuery)
]);

export const noContactOperationRegistry = createServerOperationRegistry(
  noContactCmsRegistry,
  [
    ...createPageOperationRegistrations(
      newsContentTypeLifecycle,
      (page) => noContactApplicationRuntime.decoratePage(page),
      undefined,
      noContactCmsRegistry
    ),
    ...newsOperationRegistrations,
    ...peopleOperationRegistrations
  ]
);

export const noContactModuleApiRoutes = [
  createNewsApiRoutes({ registry: noContactOperationRegistry }),
  createPeopleApiRoutes({ registry: noContactOperationRegistry })
];

export const noContactMcpApplication: CmsMcpApplication = {
  operationRegistry: noContactOperationRegistry,
  restOperationIds: noContactModuleApiRoutes.flatMap(
    (moduleRoutes) => moduleRoutes.operationIds
  ),
  blocks: noContactCmsRegistry.blocks.filter((block) => block.managed),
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
      phase === 'translation' ||
      phase === 'publish'
    ) {
      registerPeopleMcpOperations(
        server,
        credential,
        siteDefinition,
        registry,
        phase
      );
    }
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
