import type { EntryGenerator, PageServerLoad } from './$types';
import { loadPublicPage } from '$lib/site/server/load-public-page';
import { staticPageEntries } from '$lib/site/server/static-entries';
import { staticTier } from '$lib/site/server/tier';

// Every published home page, so none depends on a link to be prerendered.
export const entries: EntryGenerator | undefined = staticTier
  ? () =>
      staticPageEntries()
        .filter((entry) => !entry.slug)
        .map(({ locale }) => ({ locale }))
  : undefined;

export const load: PageServerLoad = async (event) =>
  loadPublicPage(event.params.locale, '', event);
