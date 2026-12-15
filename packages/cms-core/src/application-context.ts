import type { CmsRegistry } from './cms-registry';
import { validateSiteDefinition, type SiteDefinition } from './site-definition';

export interface CmsApplicationContext {
  readonly site: SiteDefinition;
  readonly registry: CmsRegistry;
}

let activeContext: CmsApplicationContext | undefined;

/**
 * Installs the immutable code-owned application composition for this process.
 * A consumer must configure the context before importing request handlers,
 * workers, or other server integrations that need the active site.
 */
export function configureCmsApplication(
  context: CmsApplicationContext
): CmsApplicationContext {
  if (
    activeContext &&
    (activeContext.site.id !== context.site.id ||
      activeContext.registry !== context.registry)
  ) {
    throw new Error(
      `CMS application context is already configured for "${activeContext.site.id}".`
    );
  }
  validateSiteDefinition(context.site);
  activeContext = Object.freeze(context);
  return activeContext;
}

export function getCmsApplicationContext(): CmsApplicationContext {
  if (!activeContext) {
    throw new Error(
      'CMS application context is not configured. Import the site application bootstrap before using server integrations.'
    );
  }
  return activeContext;
}

export function getConfiguredSiteDefinition(): SiteDefinition {
  return getCmsApplicationContext().site;
}

export function getConfiguredCmsRegistry(): CmsRegistry {
  return getCmsApplicationContext().registry;
}
