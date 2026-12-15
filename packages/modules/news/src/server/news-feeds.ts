import { newsArticlePath, newsIndexPath } from '../paths';
import { getLocaleMessages } from '@carlinacms/sveltekit/server/locale';
import { getArticles } from './repository';
import { withNewsLocaleMessages } from '../messages';
import type { NewsPersonProvider } from '../types';

/**
 * Resolves a feed link against the public site URL. News's server runtime also
 * loads in standalone workers, which cannot resolve SvelteKit's `$env`, so the
 * URL comes from the server environment, as the engine's own server code reads it.
 */
const absoluteUrl = (path: string) =>
  new URL(
    path,
    process.env.PUBLIC_SITE_URL ?? 'http://127.0.0.1:5173'
  ).toString();

const escapeXml = (value: string) =>
  value.replace(
    /[<>&"']/g,
    (character) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;'
      })[character]!
  );

export async function jsonNewsFeed(
  locale: string,
  newsSlug: string,
  personProvider?: NewsPersonProvider
) {
  const [articles, rawMessages] = await Promise.all([
    getArticles(locale, { limit: 50, personProvider }),
    getLocaleMessages(locale)
  ]);
  const messages = withNewsLocaleMessages(rawMessages, locale);
  const indexPath = newsIndexPath(locale, newsSlug);
  const body = {
    version: 'https://jsonfeed.org/version/1.1',
    title: messages.news,
    description: messages.newsIntroduction,
    home_page_url: absoluteUrl(indexPath),
    feed_url: absoluteUrl(`${indexPath}/feed.json`),
    language: locale,
    items: articles.items.map((article) => {
      const url = absoluteUrl(
        newsArticlePath(article.locale, article.slug, newsSlug)
      );
      return {
        id: url,
        url,
        title: article.title,
        summary: article.introduction,
        content_text: article.introduction,
        date_published: article.firstPublishedAt,
        date_modified: article.publishedAt,
        authors: article.author
          ? [
              {
                name: article.author.displayName,
                url: article.author.url,
                avatar: article.author.image
                  ? absoluteUrl(article.author.image)
                  : undefined
              }
            ]
          : undefined,
        image: article.hero ? absoluteUrl(article.hero) : undefined
      };
    })
  };
  return Response.json(body, {
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=900'
    }
  });
}

export async function atomNewsFeed(
  locale: string,
  newsSlug: string,
  personProvider?: NewsPersonProvider
) {
  const [articles, rawMessages] = await Promise.all([
    getArticles(locale, { limit: 50, personProvider }),
    getLocaleMessages(locale)
  ]);
  const messages = withNewsLocaleMessages(rawMessages, locale);
  const indexPath = newsIndexPath(locale, newsSlug);
  const feedUrl = absoluteUrl(`${indexPath}/feed.xml`);
  const pageUrl = absoluteUrl(indexPath);
  const updated = articles.items.reduce(
    (latest, article) =>
      article.publishedAt > latest ? article.publishedAt : latest,
    new Date(0).toISOString()
  );
  const entries = articles.items
    .map((article) => {
      const url = absoluteUrl(
        newsArticlePath(article.locale, article.slug, newsSlug)
      );
      return `<entry><id>${escapeXml(url)}</id><title>${escapeXml(article.title)}</title><link href="${escapeXml(url)}"/><updated>${escapeXml(article.publishedAt)}</updated><published>${escapeXml(article.firstPublishedAt)}</published>${article.author ? `<author><name>${escapeXml(article.author.displayName)}</name>${article.author.url ? `<uri>${escapeXml(article.author.url)}</uri>` : ''}</author>` : ''}<summary>${escapeXml(article.introduction)}</summary></entry>`;
    })
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(locale)}"><id>${escapeXml(pageUrl)}</id><title>${escapeXml(messages.news)}</title><subtitle>${escapeXml(messages.newsIntroduction)}</subtitle><link href="${escapeXml(feedUrl)}" rel="self"/><link href="${escapeXml(pageUrl)}"/><updated>${escapeXml(updated)}</updated>${entries}</feed>`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=900'
    }
  });
}
