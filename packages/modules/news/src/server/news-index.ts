import type { CorePageContent } from '@carlinacms/core/content-types';
import type { NewsPageMetadata } from '../types';
import type { NewsPersonProvider } from '../types';
import { newsIndexPath } from '../paths';
import { withNewsLocaleMessages } from '../messages';
import { getLocaleMessages } from '@carlinacms/sveltekit/server/locale';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';
import { getArticles } from './repository';

export async function buildNewsIndexData({
  locale,
  url,
  layout,
  user,
  editMode,
  newsSlug,
  interfaceLanguage,
  personProvider
}: {
  locale: string;
  url: URL;
  layout: Record<string, any>;
  user: { role?: string | null } | null | undefined;
  editMode: boolean;
  newsSlug: string;
  interfaceLanguage?: string;
  personProvider?: NewsPersonProvider;
}) {
  const result = await getArticles(locale, {
    limit: 10,
    cursor: url.searchParams.get('cursor'),
    includeDrafts: editMode,
    personProvider
  });
  const makeIndexPage = (
    pageLocale: string,
    inputMessages = layout.messages
  ): CorePageContent<string> & NewsPageMetadata => {
    const messages = withNewsLocaleMessages(inputMessages, pageLocale);
    return {
      id: `news-index:${pageLocale}`,
      seedKey: 'news-index',
      pageGroupId: 'news-index',
      locale: pageLocale,
      slug: newsSlug,
      href: newsIndexPath(pageLocale, newsSlug),
      kind: 'standard',
      status: 'published',
      translationStatus: 'current',
      h1: messages.news,
      introduction: messages.newsIntroduction,
      bodyHtml: '',
      seo: {
        title: `${messages.news} | ${layout.settings.siteName}`,
        description: messages.newsIntroduction,
        socialImageAlt: messages.news
      },
      updatedAt: result.items[0]?.publishedAt ?? new Date(0).toISOString(),
      lockVersion: 1,
      newsSlug
    };
  };
  const listingPage = makeIndexPage(locale);
  const alternateLocales = layout.locales.filter(
    (item: { code: string }) => item.code !== locale
  );
  const alternateMessages = await Promise.all(
    alternateLocales.map((item: { code: string }) =>
      getLocaleMessages(item.code)
    )
  );
  const alternates = alternateLocales.map(
    (item: { code: string }, index: number) =>
      makeIndexPage(item.code, alternateMessages[index])
  );
  const roles = String(user?.role ?? '')
    .split(',')
    .map((role) => role.trim());
  const isAdmin = roles.includes('admin');
  const canPublish = isAdmin || roles.includes('publisher');
  const data = {
    ...result,
    listingPage,
    alternates,
    newsSlug,
    editMode,
    isAdmin,
    canPublish,
    moduleView: 'news.index' as const,
    // Editor-only: the anonymous projector also strips this key, but a
    // signed-in editor's frontend edit view reads it from the load data.
    ...(user ? { interfaceLanguage } : {})
  };
  return user ? data : projectAnonymousPublicData(data);
}
