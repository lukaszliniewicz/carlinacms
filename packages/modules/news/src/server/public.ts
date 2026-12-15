import { error, redirect } from '@sveltejs/kit';
import type { CorePageContent, NavItem } from '@carlinacms/core/content-types';
import {
  fallbackNewsLocaleMessages,
  withNewsLocaleMessages
} from '../messages';
import {
  DEFAULT_NEWS_SLUG,
  isNewsModulePath,
  newsArticlePath,
  newsIndexPath
} from '../paths';
import { legacyNewsConfigurationFields } from '../configuration';
import { decorateNewsArticlePage } from '../seo';
import { resolveEditMode } from '@carlinacms/sveltekit/server/edit-mode';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';
import { getNewsConfiguration } from './configuration';
import { atomNewsFeed, jsonNewsFeed } from './news-feeds';
import { buildNewsIndexData } from './news-index';
import { getArticlePage, getArticleVariants } from './repository';
import type { NewsPersonProvider } from '../types';

type LayoutData = Record<string, any> & {
  locale: string;
  messages: Record<string, string | undefined>;
  navigation: NavItem[];
  settings: Record<string, unknown>;
};

export async function decorateNewsPublicLayout(
  layout: LayoutData
): Promise<LayoutData> {
  const configuration = await getNewsConfiguration();
  const news = {
    enabled: configuration.enabled,
    slug: configuration.slug
  };
  const configuredHref = newsIndexPath(layout.locale, configuration.slug);
  const legacyHref = newsIndexPath(layout.locale, DEFAULT_NEWS_SLUG);
  const messages = withNewsLocaleMessages(layout.messages, layout.locale);
  const navigation = configuration.enabled
    ? layout.navigation.map((item) => {
        if (
          item.external ||
          !isNewsModulePath(item.href, layout.locale, configuration.slug)
        ) {
          return item;
        }
        const suffix =
          item.href === legacyHref || item.href.startsWith(`${legacyHref}/`)
            ? item.href.slice(legacyHref.length)
            : item.href.slice(configuredHref.length);
        return {
          ...item,
          moduleId: 'news',
          href: `${configuredHref}${suffix}`
        };
      })
    : layout.navigation.filter(
        (item) =>
          item.external ||
          !isNewsModulePath(item.href, layout.locale, configuration.slug)
      );
  const visibleNavigation =
    !configuration.enabled ||
    navigation.some((item) => item.href === configuredHref)
      ? navigation
      : [
          ...navigation,
          {
            id: `builtin-news-${layout.locale}`,
            moduleId: 'news',
            locale: layout.locale,
            area: 'primary' as const,
            label: messages.news,
            href: configuredHref,
            order: Number.MAX_SAFE_INTEGER
          }
        ];

  return {
    ...layout,
    messages,
    navigation: visibleNavigation,
    settings: {
      ...layout.settings,
      ...legacyNewsConfigurationFields(news)
    },
    modules: {
      ...(layout.modules ?? {}),
      news
    }
  };
}

export async function loadNewsIndexRoute({
  locale,
  section,
  legacyDefaultSection = false,
  url,
  layout,
  user,
  editMode,
  interfaceLanguage,
  personProvider
}: {
  locale: string;
  section: string;
  legacyDefaultSection?: boolean;
  url: URL;
  layout: LayoutData;
  user: { role?: string | null } | null | undefined;
  editMode: boolean;
  interfaceLanguage?: string;
  personProvider?: NewsPersonProvider;
}) {
  const configuration = await getNewsConfiguration();
  if (!configuration.enabled) error(404, 'News is not available.');
  if (legacyDefaultSection && configuration.slug !== DEFAULT_NEWS_SLUG) {
    redirect(308, `${newsIndexPath(locale, configuration.slug)}${url.search}`);
  }
  if (section !== configuration.slug) error(404, 'Page not found.');
  return buildNewsIndexData({
    locale,
    url,
    layout,
    user,
    editMode,
    newsSlug: configuration.slug,
    interfaceLanguage,
    personProvider
  });
}

export async function loadNewsArticleRoute<TLayout extends LayoutData>({
  locale,
  slug,
  section,
  legacyDefaultSection = false,
  url,
  layout,
  user,
  cookies,
  interfaceLanguage,
  personProvider
}: {
  locale: string;
  slug: string;
  section: string;
  legacyDefaultSection?: boolean;
  url: URL;
  layout: TLayout;
  user: { role?: string | null } | null | undefined;
  cookies: Parameters<typeof resolveEditMode>[2];
  interfaceLanguage?: string;
  personProvider?: NewsPersonProvider;
}) {
  const configuration = await getNewsConfiguration();
  if (!configuration.enabled) error(404, 'Article not found.');
  if (legacyDefaultSection && configuration.slug !== DEFAULT_NEWS_SLUG) {
    redirect(
      308,
      `${newsArticlePath(locale, slug, configuration.slug)}${url.search}`
    );
  }
  if (section !== configuration.slug) error(404, 'Article not found.');

  const editMode = resolveEditMode(user, url, cookies);
  const loadedPage = await getArticlePage(
    locale,
    { slug },
    editMode,
    personProvider
  );
  if (!loadedPage || (!editMode && loadedPage.archivedAt))
    error(404, 'Article not found.');
  const messages = withNewsLocaleMessages(layout.messages, locale);
  const page = decorateNewsArticlePage(loadedPage, configuration, messages);
  const variants = (
    await getArticleVariants(page.pageGroupId, editMode, personProvider)
  ).map((variant) =>
    decorateNewsArticlePage(
      variant,
      configuration,
      withNewsLocaleMessages(layout.messages, variant.locale)
    )
  );
  const alternates = variants.filter((variant) => variant.id !== page.id);
  const requestedTarget = url.searchParams.get('target');
  const alternate =
    alternates.find((variant) => variant.locale === requestedTarget) ??
    variants.find((variant) => variant.id === page.sourcePageId) ??
    alternates[0];
  const roles = String(user?.role ?? '')
    .split(',')
    .map((role) => role.trim());
  const isAdmin = roles.includes('admin');
  const canPublish = isAdmin || roles.includes('publisher');
  const data = {
    page,
    alternate,
    alternates,
    variants,
    editMode,
    translationMode: false,
    isAdmin,
    canPublish,
    // Editor-only: the anonymous projector also strips this key, but a
    // signed-in editor's frontend edit view reads it from the load data.
    ...(user ? { interfaceLanguage } : {})
  };
  return user ? data : projectAnonymousPublicData(data);
}

export async function handleNewsFeedRoute({
  locale,
  section,
  format,
  legacyDefaultSection = false,
  personProvider
}: {
  locale: string;
  section: string;
  format: 'json' | 'xml';
  legacyDefaultSection?: boolean;
  personProvider?: NewsPersonProvider;
}) {
  const [localeDefinition, configuration] = await Promise.all([
    getSiteLocale(locale),
    getNewsConfiguration()
  ]);
  if (!localeDefinition || !configuration.enabled)
    error(404, 'Feed not found.');
  if (legacyDefaultSection && configuration.slug !== DEFAULT_NEWS_SLUG) {
    redirect(
      308,
      `${newsIndexPath(localeDefinition.code, configuration.slug)}/feed.${format}`
    );
  }
  if (section !== configuration.slug) error(404, 'Feed not found.');
  return format === 'json'
    ? jsonNewsFeed(localeDefinition.code, configuration.slug, personProvider)
    : atomNewsFeed(localeDefinition.code, configuration.slug, personProvider);
}

export async function decorateNewsPages<T extends CorePageContent<string>>(
  pages: readonly T[],
  messagesByLocale: (locale: string) => Record<string, string> = (locale) =>
    fallbackNewsLocaleMessages(locale),
  personProvider?: NewsPersonProvider
) {
  const configuration = await getNewsConfiguration();
  return Promise.all(
    pages.map(async (page) => {
      if (page.kind !== 'article') return page;
      const enriched = await getArticlePage(
        page.locale,
        { pageGroupId: page.pageGroupId },
        page.status !== 'published',
        personProvider
      );
      return decorateNewsArticlePage(
        (enriched ?? page) as T & { kind: 'article' },
        configuration,
        withNewsLocaleMessages(messagesByLocale(page.locale), page.locale)
      );
    })
  );
}
