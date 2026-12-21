import type { PageLoad } from './$types';
import { loadSiteView } from '#lib/site/load-site-view.ts';

export const load: PageLoad = async ({ data }) => ({
  ...data,
  View: await loadSiteView(data)
});
