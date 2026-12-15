import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { siteModule } from './module';
import { selectedCmsModules } from './selected-modules';

export const siteCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, siteModule, ...selectedCmsModules]
});

export function getCmsRegistry(): CmsRegistry {
  return siteCmsRegistry;
}
