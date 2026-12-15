import type {
  ApplicationModuleRuntime,
  PublicIndexRouteContext
} from '@carlinacms/core/application-runtime';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { getLocaleMessages } from '@carlinacms/sveltekit/server/locale';
import { getSiteLocales } from '@carlinacms/sveltekit/server/locale';
import { withNewsLocaleMessages } from '../messages';
import { decorateNewsArticlePage } from '../seo';
import { getNewsConfiguration } from './configuration';
import { getNewsHealth } from './health';
import { loadNewsIndexRoute, decorateNewsPublicLayout } from './public';
import { enrichArticlePage, getPublishedArticlePages } from './repository';
import { newsArticlePath } from '../paths';
import type { NewsPersonProvider } from '../types';
import { db } from '@carlinacms/sveltekit/server/db';
import { eq } from 'drizzle-orm';
import { newsAuthors } from './db-schema';

async function resolvePublicIndex(
  context: PublicIndexRouteContext,
  personProvider?: NewsPersonProvider
) {
  const configuration = await getNewsConfiguration();
  if (context.slug !== configuration.slug) return undefined;
  return loadNewsIndexRoute({
    locale: context.locale,
    section: context.slug,
    url: context.url,
    layout: context.layout,
    user: context.user,
    editMode: context.editMode,
    interfaceLanguage: context.interfaceLanguage,
    personProvider
  });
}

async function decoratePage(
  page: CorePageContent<string>,
  personProvider?: NewsPersonProvider
): Promise<CorePageContent<string>> {
  if (page.kind !== 'article') return page;
  const article = await enrichArticlePage(page, undefined, personProvider);
  if (!article) return page;
  const [configuration, rawMessages] = await Promise.all([
    getNewsConfiguration(),
    getLocaleMessages(page.locale)
  ]);
  return decorateNewsArticlePage(
    article,
    configuration,
    withNewsLocaleMessages(rawMessages, page.locale)
  );
}

async function adminNavigation() {
  const configuration = await getNewsConfiguration();
  return configuration.enabled
    ? [
        {
          id: 'news.admin.navigation',
          moduleId: 'news',
          label: 'News',
          labels: { pl: 'Aktualności', de: 'Aktuelles' },
          href: '/admin/news',
          icon: 'newspaper',
          role: 'editor' as const
        }
      ]
    : [];
}

async function sitemapEntries(personProvider?: NewsPersonProvider) {
  const [configuration, locales] = await Promise.all([
    getNewsConfiguration(),
    getSiteLocales()
  ]);
  if (!configuration.enabled) return [];
  const pages = await getPublishedArticlePages(undefined, personProvider);
  const byGroup = new Map<string, Array<(typeof pages)[number]>>();
  for (const page of pages) {
    const variants = byGroup.get(page.pageGroupId) ?? [];
    variants.push(page);
    byGroup.set(page.pageGroupId, variants);
  }
  const indexAlternates = locales.map((locale) => ({
    locale: locale.code,
    location: `/${locale.code}/${configuration.slug}`
  }));
  const indexEntries = indexAlternates.map((alternate) => ({
    location: alternate.location,
    alternates: indexAlternates
  }));
  const articleEntries = pages
    .filter((page) => !page.seo.excludeFromSearch)
    .map((page) => ({
      location: newsArticlePath(page.locale, page.slug, configuration.slug),
      lastModified: page.updatedAt.slice(0, 10),
      alternates: (byGroup.get(page.pageGroupId) ?? []).map((variant) => ({
        locale: variant.locale,
        location: newsArticlePath(
          variant.locale,
          variant.slug,
          configuration.slug
        )
      }))
    }));
  return [...indexEntries, ...articleEntries];
}

async function publicPaths() {
  const [configuration, locales] = await Promise.all([
    getNewsConfiguration(),
    getSiteLocales()
  ]);
  if (!configuration.enabled) return [];
  return locales.flatMap((locale) => {
    const index = `/${locale.code}/${configuration.slug}`;
    return [index, `${index}/feed.xml`, `${index}/feed.json`];
  });
}

export function createNewsApplicationRuntime(
  options: {
    personProvider?: NewsPersonProvider;
  } = {}
): ApplicationModuleRuntime {
  return {
    moduleId: 'news',
    decoratePublicLayout: decorateNewsPublicLayout,
    resolvePublicIndex: (context) =>
      resolvePublicIndex(context, options.personProvider),
    decoratePage: (page) => decoratePage(page, options.personProvider),
    adminNavigation,
    sitemapEntries: () => sitemapEntries(options.personProvider),
    publicPaths,
    health: getNewsHealth,
    async mediaUsages(mediaId) {
      if (!db) return [];
      const records = await db
        .select({ id: newsAuthors.id })
        .from(newsAuthors)
        .where(eq(newsAuthors.portraitMediaId, mediaId));
      return records.map((record) => ({
        moduleId: 'news',
        providerId: 'news.media.author-portrait',
        ownerType: 'news_author',
        ownerId: record.id,
        field: 'portrait'
      }));
    }
  };
}

export const newsApplicationRuntime = createNewsApplicationRuntime();
