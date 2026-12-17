import type { PageContent } from '@carlinacms/core/content-types';

/**
 * A page-shaped value for `SeoHead` on a collection's list route, in each
 * active language, so the list carries its canonical and alternate addresses.
 */
export function collectionListSeo(
  path: (locale: string) => string,
  locale: string,
  locales: readonly string[],
  copy: { title: string; description: string }
): { page: PageContent; alternates: PageContent[] } {
  const shaped = (code: string): PageContent => ({
    id: `collection-list:${code}`,
    seedKey: '',
    pageGroupId: 'collection-list',
    locale: code,
    slug: '',
    href: path(code),
    kind: 'collection-list',
    status: 'published',
    translationStatus: 'current',
    h1: copy.title,
    introduction: copy.description,
    bodyHtml: '',
    seo: { title: '', description: copy.description, socialImageAlt: '' },
    updatedAt: new Date(0).toISOString(),
    lockVersion: 1
  });
  return {
    page: shaped(locale),
    alternates: locales.filter((code) => code !== locale).map(shaped)
  };
}
