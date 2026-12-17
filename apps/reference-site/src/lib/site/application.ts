import { configureCmsApplication } from '@carlinacms/core/application-context';
import { configureContentFallbackProvider } from '@carlinacms/sveltekit/server/content/fallback';
import { navigation, pageByKind, pageBySlug, pages, settings } from './content';
import { northstarSiteDefinition } from './definition';
import { northstarCmsRegistry } from './registry';
import './server/application-runtime';
import './server/workers';

export const northstarCmsApplication = configureCmsApplication({
  site: northstarSiteDefinition,
  registry: northstarCmsRegistry
});

export const northstarContentFallback = configureContentFallbackProvider({
  pages,
  navigation,
  settings,
  pageByKind,
  pageBySlug
});
