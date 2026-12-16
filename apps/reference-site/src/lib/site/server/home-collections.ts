import { loadCollectionList } from '@carlinacms/sveltekit/server/collections/public';
import {
  northstarFaqs,
  northstarPosts,
  northstarTestimonials
} from '../collections';

/** The collections the home page shows: recent posts, quotes and questions. */
export async function loadHomeCollections(locale: string) {
  const [posts, testimonials, faqs] = await Promise.all([
    loadCollectionList(northstarPosts.id, locale, { pageSize: 3 }),
    loadCollectionList(northstarTestimonials.id, locale, { pageSize: 6 }),
    loadCollectionList(northstarFaqs.id, locale, { pageSize: 20 })
  ]);
  return {
    posts: posts?.items ?? [],
    testimonials: testimonials?.items ?? [],
    faqs: faqs?.items ?? []
  };
}
