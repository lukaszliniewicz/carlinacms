import { error } from '@sveltejs/kit';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { CollectionDefinition } from '@carlinacms/core/collections';
import type { PageContent } from '@carlinacms/core/content-types';
import { loadCollectionRecord, type PublicCollectionDetail } from './public';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * A record's detail as the page-shaped value `SeoHead` and
 * `resolveSeoPresentation` read: its `href` carries the route, so the
 * canonical and alternate addresses are the collection's own. The route's
 * `seo` field paths supply the description and the social image.
 */
export function collectionSeoPages(
  collection: CollectionDefinition,
  detail: PublicCollectionDetail
): { page: PageContent; alternates: PageContent[] } {
  const { record } = detail;
  const seo = collection.route?.seo;
  const description = seo?.description
    ? text(record.values[seo.description])
    : '';
  const image = seo?.image ? record.values[seo.image] : undefined;
  const media =
    image && typeof image === 'object'
      ? (image as { mediaId?: unknown; alt?: unknown })
      : undefined;
  const imagePath =
    typeof media?.mediaId === 'string' ? `/media/${media.mediaId}` : undefined;
  const shaped = (locale: string, href: string): PageContent => ({
    id: `${record.id}:${locale}`,
    seedKey: '',
    pageGroupId: record.id,
    locale,
    slug: record.slug ?? '',
    href,
    kind: `collection:${collection.id}`,
    status: 'published',
    translationStatus: 'current',
    h1: record.title,
    introduction: description,
    bodyHtml: '',
    ...(imagePath
      ? { hero: imagePath, heroAlt: text(media?.alt) || record.title }
      : {}),
    seo: {
      title: '',
      description,
      socialImageAlt: text(media?.alt)
    },
    updatedAt: record.publishedAt,
    publishedAt: record.firstPublishedAt,
    lockVersion: 1
  });
  return {
    page: shaped(record.locale, detail.canonical),
    alternates: detail.alternates
      .filter((alternate) => alternate.locale !== record.locale)
      .map((alternate) => shaped(alternate.locale, alternate.href))
  };
}

/**
 * The `load` body of a collection detail route: the published record in the
 * reading language, with its SEO pages, or a 404.
 */
export async function loadCollectionRoute(
  collectionId: string,
  locale: string,
  slug: string,
  registry: Pick<CmsRegistry, 'getCollection'> = getConfiguredCmsRegistry()
) {
  const collection = registry.getCollection(collectionId);
  if (!collection?.route) error(404, 'Not found.');
  const detail = await loadCollectionRecord(
    collection.id,
    locale,
    slug,
    registry
  );
  if (!detail) error(404, 'Not found.');
  return { ...detail, seo: collectionSeoPages(collection, detail) };
}
