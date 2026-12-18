import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { createPageOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import type { CmsMcpApplication } from '@carlinacms/agent/mcp-server';

export const noNewsCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule]
});

export const noNewsOperationRegistry =
  createPageOperationRegistry(noNewsCmsRegistry);

export const noNewsApplicationRuntime = createApplicationRuntime([]);

export const noNewsMcpApplication: CmsMcpApplication = {
  operationRegistry: noNewsOperationRegistry
};
