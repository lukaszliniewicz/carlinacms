import type { PageServerLoad } from './$types';
import { loadCollectionRoute } from '@carlinacms/sveltekit/server/collections/route';
import '$lib/site/application';
import { northstarPosts } from '$lib/site/collections';

export const load: PageServerLoad = async ({ params }) => ({
  post: await loadCollectionRoute(northstarPosts.id, params.locale, params.slug)
});
