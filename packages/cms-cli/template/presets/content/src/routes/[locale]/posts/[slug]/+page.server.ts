import type { PageServerLoad } from './$types';
import { loadCollectionRoute } from '@carlinacms/sveltekit/server/collections/route';
import '#lib/site/application.ts';
import { sitePosts } from '#lib/site/collections.ts';

export const load: PageServerLoad = async ({ params }) => ({
  post: await loadCollectionRoute(sitePosts.id, params.locale, params.slug)
});
