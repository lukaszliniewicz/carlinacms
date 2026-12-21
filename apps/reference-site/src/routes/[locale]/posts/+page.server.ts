import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { collectionLabels } from '@carlinacms/core/collections';
import { loadCollectionList } from '@carlinacms/sveltekit/server/collections/public';
import { getSiteLocales } from '@carlinacms/sveltekit/server/locale';
import '#lib/site/application.ts';
import { northstarPosts, northstarPostsCopy } from '#lib/site/collections.ts';
import { collectionListSeo } from '#lib/site/server/collection-pages.ts';

export const load: PageServerLoad = async ({ params, url }) => {
  const requested = url.searchParams.get('page');
  // Only plain page numbers; anything else is not a page of this list.
  if (requested !== null && !/^[1-9][0-9]{0,6}$/u.test(requested))
    error(404, 'Not found.');
  const page = requested === null ? 1 : Number(requested);
  const tag = url.searchParams.get('tag')?.trim() || undefined;
  const [list, locales] = await Promise.all([
    loadCollectionList(northstarPosts.id, params.locale, {
      page,
      tag,
      pageSize: 10
    }),
    getSiteLocales()
  ]);
  if (!list || (page > 1 && !list.items.length)) error(404, 'Not found.');
  const title = collectionLabels(northstarPosts, list.locale).label;
  return {
    posts: list,
    tag,
    title,
    copy: northstarPostsCopy(list.locale),
    seo: collectionListSeo(
      (code) => `/${code}/${northstarPosts.route!.segment}`,
      list.locale,
      locales.map((item) => item.code),
      { title, description: northstarPosts.description ?? '' }
    )
  };
};
