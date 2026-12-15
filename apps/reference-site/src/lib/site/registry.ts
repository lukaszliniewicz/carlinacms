import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { northstarSiteModule } from './module';

export const northstarCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, northstarSiteModule]
});

export function getCmsRegistry(): CmsRegistry {
  return northstarCmsRegistry;
}
