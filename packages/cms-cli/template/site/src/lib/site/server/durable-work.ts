import {
  durableWorkHandlerCollection,
  mergeDurableWorkHandlerRegistries,
  type DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';
import type { SiteComposition } from '@carlinacms/sveltekit/server/composition';
import { siteComposition } from './composition';

/**
 * Every durable work handler the selected contributions add. One worker runs
 * them all: a second worker would claim topics it cannot handle. Collecting
 * binds the contributions that add handlers, so it reads their configuration.
 */
export function selectedDurableWorkHandlers(
  composition: Pick<SiteComposition, 'collect'> = siteComposition
): DurableWorkHandlerRegistry {
  return mergeDurableWorkHandlerRegistries(
    ...composition.collect(durableWorkHandlerCollection)
  );
}
