import type { PageServerLoad } from './$types';
import { loadPublicPage } from '$lib/site/server/load-public-page';

export const load: PageServerLoad = async (event) =>
  loadPublicPage(event.params.locale, event.params.slug, event);
