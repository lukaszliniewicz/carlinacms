import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { composeSite } from '@carlinacms/sveltekit/server/composition';
import { siteDefinition } from '../definition';
import { siteCmsRegistry } from '../registry';
import { selectedContributions } from './selected-contributions';
import { getSiteDatabase } from './site-database';

let siteOperationRegistry: ServerOperationRegistry | undefined;

/**
 * `operations.ts` builds the site's operation registry from the composed
 * operations and hands it back here. The composition cannot import it: the
 * registry loads SvelteKit-only modules that the workers and scripts, which
 * import the composition, must not load.
 */
export function provideSiteOperationRegistry(
  registry: ServerOperationRegistry
): void {
  siteOperationRegistry = registry;
}

/**
 * The selected contributions, composed once. Importing this module checks
 * their declarations; a contribution reads its configuration and the database
 * when it is first used.
 */
export const siteComposition = composeSite({
  site: siteDefinition,
  registry: siteCmsRegistry,
  database: getSiteDatabase,
  contributions: selectedContributions,
  // Contributed screens invoke operations when they run, after the
  // administration route has imported `operations.ts`.
  operationRegistry: () => {
    if (!siteOperationRegistry) {
      throw new Error('The site operation registry is not built yet.');
    }
    return siteOperationRegistry;
  }
});
