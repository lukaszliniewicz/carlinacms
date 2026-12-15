export const DEFAULT_NEWS_SLUG = 'news';
export const NEWS_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const normalizeNewsSlug = (value: unknown) => {
  const slug = String(value ?? '')
    .trim()
    .toLowerCase();
  return NEWS_SLUG_PATTERN.test(slug) && slug.length <= 180
    ? slug
    : DEFAULT_NEWS_SLUG;
};

export const newsIndexPath = (locale: string, newsSlug = DEFAULT_NEWS_SLUG) =>
  `/${locale}/${normalizeNewsSlug(newsSlug)}`;

export const newsArticlePath = (
  locale: string,
  articleSlug: string,
  newsSlug = DEFAULT_NEWS_SLUG
) => `${newsIndexPath(locale, newsSlug)}/${articleSlug}`;

export const isNewsModulePath = (
  href: string,
  locale: string,
  newsSlug = DEFAULT_NEWS_SLUG
) => {
  const prefixes = new Set([
    newsIndexPath(locale, newsSlug),
    newsIndexPath(locale, DEFAULT_NEWS_SLUG)
  ]);
  return [...prefixes].some(
    (prefix) => href === prefix || href.startsWith(`${prefix}/`)
  );
};
