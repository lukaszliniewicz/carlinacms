import { configureCmsApplication } from '@carlinacms/core/application-context';
import { configureContentFallbackProvider } from '@carlinacms/sveltekit/server/content/fallback';
import { navigation, pageByKind, pageBySlug, pages, settings } from './content';
import { siteDefinition } from './definition';
import { siteCmsRegistry } from './registry';
import './server/application-runtime';
import './server/workers';

export const cmsApplication = configureCmsApplication({
  site: siteDefinition,
  registry: siteCmsRegistry
});

export const contentFallback = configureContentFallbackProvider({
  pages,
  navigation,
  settings,
  pageByKind,
  pageBySlug
});
