import type { CorePageContent } from '@carlinacms/core/content-types';
import type { NewsLocaleMessages } from './messages';
import { newsArticlePath, newsIndexPath } from './paths';
import type { NewsConfiguration, NewsPageMetadata } from './types';

export type NewsArticlePage = CorePageContent<'article'> & NewsPageMetadata;

export function decorateNewsArticlePage(
  page: NewsArticlePage,
  configuration: NewsConfiguration,
  messages: NewsLocaleMessages
): NewsArticlePage {
  const publishedTime = page.firstPublishedAt ?? page.publishedAt;
  const modifiedTime = page.publishedAt ?? page.updatedAt;
  const href = newsArticlePath(page.locale, page.slug, configuration.slug);
  return {
    ...page,
    href,
    newsSlug: configuration.slug,
    seo: {
      ...page.seo,
      openGraph: {
        type: 'article',
        publishedTime,
        modifiedTime,
        author: page.author?.displayName ?? page.authorName
      },
      breadcrumbs: [
        {
          name: messages.news,
          path: newsIndexPath(page.locale, configuration.slug)
        },
        { name: page.h1, path: href }
      ],
      structuredData: {
        type: 'NewsArticle',
        idSuffix: 'article',
        nameProperty: 'headline',
        datePublished: publishedTime,
        dateModified: modifiedTime,
        author: page.author
          ? {
              name: page.author.displayName,
              url: page.author.url,
              image: page.author.image,
              description: page.author.biographyHtml
                ? page.author.biographyHtml
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                : undefined
            }
          : undefined,
        authorName: page.author?.displayName ?? page.authorName,
        publisherOrganization: true,
        mainEntityOfPage: true,
        image: page.hero
      }
    }
  };
}
