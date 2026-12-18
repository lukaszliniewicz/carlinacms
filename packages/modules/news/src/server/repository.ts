import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import type {
  CorePageContent,
  LocaleCode
} from '@carlinacms/core/content-types';
import type {
  ArticleSummary,
  NewsPageMetadata,
  NewsPersonProvider
} from '../types';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { contentEntries } from './db-schema';
import {
  pagePublications,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';
import {
  decodeFeaturedDateIdCursor,
  encodeFeaturedDateIdCursor
} from '@carlinacms/sveltekit/server/keyset-cursor';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { resolveResponsiveImageSource } from '@carlinacms/sveltekit/server/responsive-media';
import {
  normalizeAttributionMode,
  resolveNewsAuthorAttribution,
  resolveNewsAuthorAttributions
} from './authors';

export type ArticlePage = CorePageContent<'article'> & NewsPageMetadata;

async function withArticleHeroMedia(
  article: ArticleSummary
): Promise<ArticleSummary> {
  const heroMedia = await resolveResponsiveImageSource(article.hero);
  return heroMedia ? { ...article, heroMedia } : article;
}

export async function enrichArticlePage(
  page: CorePageContent<string>,
  publicationDate?: Date,
  personProvider?: NewsPersonProvider
): Promise<ArticlePage | undefined> {
  if (page.kind !== 'article') return undefined;
  if (!db) return { ...page, kind: 'article', contentType: 'article' };
  const database = db;
  const entry = await memoizeRequest(
    `news:content-entry:${page.pageGroupId}`,
    async () => {
      const [row] = await database
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.pageGroupId, page.pageGroupId))
        .limit(1);
      return row;
    }
  );
  if (!entry || entry.contentType !== 'article') return undefined;
  const author = await resolveNewsAuthorAttribution(
    entry,
    page.locale,
    personProvider
  );
  return {
    ...page,
    kind: 'article',
    contentType: 'article',
    attributionMode: normalizeAttributionMode(
      entry.attributionMode,
      entry.authorName ? 'byline' : 'none'
    ),
    authorName: author?.displayName,
    author,
    firstPublishedAt: entry.firstPublishedAt?.toISOString(),
    publishedAt: publicationDate?.toISOString() ?? page.publishedAt,
    featured: entry.featured,
    archivedAt: entry.archivedAt?.toISOString()
  };
}

export async function getArticlePage(
  locale: LocaleCode,
  selector: { slug?: string; seedKey?: string; pageGroupId?: string },
  includeDrafts = false,
  personProvider?: NewsPersonProvider
) {
  const page = await getPage(
    locale,
    { ...selector, kind: 'article' },
    includeDrafts
  );
  return page ? enrichArticlePage(page, undefined, personProvider) : undefined;
}

export async function getArticleVariants(
  pageGroupId: string,
  includeDrafts = false,
  personProvider?: NewsPersonProvider
) {
  const variants = await getPageVariants(pageGroupId, includeDrafts);
  const enriched = await Promise.all(
    variants.map((page) => enrichArticlePage(page, undefined, personProvider))
  );
  return enriched.filter((page): page is ArticlePage => Boolean(page));
}

export async function getArticles(
  locale: LocaleCode,
  options: {
    limit?: number;
    cursor?: string | null;
    includeDrafts?: boolean;
    personProvider?: NewsPersonProvider;
  } = {}
): Promise<{ items: ArticleSummary[]; nextCursor?: string }> {
  if (!db) return { items: [] };
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
  const cursor = decodeFeaturedDateIdCursor(options.cursor);
  if (options.includeDrafts) {
    const conditions = [
      eq(pages.locale, locale),
      eq(pages.kind, 'article'),
      eq(contentEntries.contentType, 'article'),
      isNull(contentEntries.archivedAt)
    ];
    if (cursor) {
      const datePosition = or(
        lt(pages.updatedAt, cursor.at),
        and(eq(pages.updatedAt, cursor.at), lt(pages.id, cursor.id))
      )!;
      conditions.push(
        cursor.featured
          ? or(
              and(eq(contentEntries.featured, true), datePosition),
              eq(contentEntries.featured, false)
            )!
          : and(eq(contentEntries.featured, false), datePosition)!
      );
    }
    const rows = await db
      .select({ page: pages, entry: contentEntries })
      .from(pages)
      .innerJoin(
        contentEntries,
        eq(contentEntries.pageGroupId, pages.pageGroupId)
      )
      .where(and(...conditions))
      .orderBy(
        desc(contentEntries.featured),
        desc(pages.updatedAt),
        desc(pages.id)
      )
      .limit(limit + 1);
    const visible = rows.slice(0, limit);
    const authors = await resolveNewsAuthorAttributions(
      visible.map(({ page, entry }) => ({
        source: entry,
        locale: page.locale
      })),
      options.personProvider
    );
    const items: ArticleSummary[] = visible.map(({ page, entry }, index) => {
      const author = authors[index];
      return {
        id: page.id,
        pageGroupId: page.pageGroupId,
        locale: page.locale,
        slug: page.slug,
        title: page.h1,
        introduction: page.introduction,
        hero: page.heroMediaId ? `/media/${page.heroMediaId}` : undefined,
        heroAlt: page.heroAlt ?? undefined,
        attributionMode: normalizeAttributionMode(
          entry.attributionMode,
          entry.authorName ? 'byline' : 'none'
        ),
        authorName: author?.displayName,
        author,
        firstPublishedAt: (
          entry.firstPublishedAt ??
          page.publishedAt ??
          page.createdAt
        ).toISOString(),
        publishedAt: (page.publishedAt ?? page.updatedAt).toISOString(),
        featured: entry.featured
      };
    });
    return {
      items: await Promise.all(items.map(withArticleHeroMedia)),
      nextCursor:
        rows.length > limit && visible.length
          ? encodeFeaturedDateIdCursor({
              featured: visible.at(-1)!.entry.featured,
              at: visible.at(-1)!.page.updatedAt,
              id: visible.at(-1)!.page.id
            })
          : undefined
    };
  }

  const conditions = [
    eq(pagePublications.locale, locale),
    eq(pagePublications.kind, 'article'),
    eq(contentEntries.contentType, 'article'),
    isNull(contentEntries.archivedAt)
  ];
  if (cursor) {
    const datePosition = or(
      lt(pagePublications.publishedAt, cursor.at),
      and(
        eq(pagePublications.publishedAt, cursor.at),
        lt(pagePublications.id, cursor.id)
      )
    )!;
    conditions.push(
      cursor.featured
        ? or(
            and(eq(contentEntries.featured, true), datePosition),
            eq(contentEntries.featured, false)
          )!
        : and(eq(contentEntries.featured, false), datePosition)!
    );
  }
  const rows = await db
    .select({ publication: pagePublications, entry: contentEntries })
    .from(pagePublications)
    .innerJoin(
      contentEntries,
      eq(contentEntries.pageGroupId, pagePublications.pageGroupId)
    )
    .where(and(...conditions))
    .orderBy(
      desc(contentEntries.featured),
      desc(pagePublications.publishedAt),
      desc(pagePublications.id)
    )
    .limit(limit + 1);
  const visible = rows.slice(0, limit);
  const parsedPages = visible.map(({ publication }) =>
    fromJsonColumn<CorePageContent<string>>(publication.snapshot)
  );
  const authors = await resolveNewsAuthorAttributions(
    visible.map(({ entry }, index) => ({
      source: entry,
      locale: parsedPages[index].locale
    })),
    options.personProvider
  );
  const items: ArticleSummary[] = visible.map(
    ({ publication, entry }, index) => {
      const page = parsedPages[index];
      const author = authors[index];
      return {
        id: page.id,
        pageGroupId: page.pageGroupId,
        locale: page.locale,
        slug: page.slug,
        title: page.h1,
        introduction: page.introduction,
        hero: page.hero,
        heroAlt: page.heroAlt,
        attributionMode: normalizeAttributionMode(
          entry.attributionMode,
          entry.authorName ? 'byline' : 'none'
        ),
        authorName: author?.displayName,
        author,
        firstPublishedAt: (
          entry.firstPublishedAt ?? publication.publishedAt
        ).toISOString(),
        publishedAt: publication.publishedAt.toISOString(),
        featured: entry.featured
      };
    }
  );
  return {
    items: await Promise.all(items.map(withArticleHeroMedia)),
    nextCursor:
      rows.length > limit && visible.length
        ? encodeFeaturedDateIdCursor({
            featured: visible.at(-1)!.entry.featured,
            at: visible.at(-1)!.publication.publishedAt,
            id: visible.at(-1)!.publication.id
          })
        : undefined
  };
}

export async function getPublishedArticlePages(
  locale?: LocaleCode,
  personProvider?: NewsPersonProvider
) {
  if (!db) return [] as ArticlePage[];
  const rows = await db
    .select({
      snapshot: pagePublications.snapshot,
      publishedAt: pagePublications.publishedAt,
      entry: contentEntries
    })
    .from(pagePublications)
    .innerJoin(
      contentEntries,
      eq(contentEntries.pageGroupId, pagePublications.pageGroupId)
    )
    .where(
      and(
        eq(pagePublications.kind, 'article'),
        eq(contentEntries.contentType, 'article'),
        isNull(contentEntries.archivedAt),
        ...(locale ? [eq(pagePublications.locale, locale)] : [])
      )
    );
  const parsedPages = rows.map(({ snapshot }) =>
    fromJsonColumn<CorePageContent<string>>(snapshot)
  );
  const authors = await resolveNewsAuthorAttributions(
    rows.map(({ entry }, index) => ({
      source: entry,
      locale: parsedPages[index].locale
    })),
    personProvider
  );
  return rows.map(({ publishedAt, entry }, index) => {
    const page = parsedPages[index];
    const author = authors[index];
    return {
      ...page,
      kind: 'article',
      contentType: 'article',
      attributionMode: normalizeAttributionMode(
        entry.attributionMode,
        entry.authorName ? 'byline' : 'none'
      ),
      authorName: author?.displayName,
      author,
      firstPublishedAt: (entry.firstPublishedAt ?? publishedAt).toISOString(),
      publishedAt: publishedAt.toISOString(),
      featured: entry.featured
    };
  });
}
