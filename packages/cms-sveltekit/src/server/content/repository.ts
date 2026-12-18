import { and, eq, inArray } from 'drizzle-orm';
import type {
  CorePageContent,
  LocaleCode
} from '@carlinacms/core/content-types';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  navigationItems,
  pagePublications,
  pages,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { getSiteLocales } from '@carlinacms/sveltekit/server/locale';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { contentFallbackAllowed } from '@carlinacms/sveltekit/server/runtime-config';
import { memoizeServer } from '@carlinacms/sveltekit/server/server-cache';
import { getContentFallbackProvider } from './fallback';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import {
  projectStructuredContent,
  structuredReferenceValues
} from '@carlinacms/core/editable-surfaces';
import { resolveResponsiveImageSource } from '@carlinacms/sveltekit/server/responsive-media';
import { resolveReferences } from '@carlinacms/sveltekit/server/references';
import { sanitizeTranslationBlockState } from './sanitize';
import {
  dataBlockMediaReferences,
  dataBlockReferenceValues
} from './page-blocks';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';

type PageContent = CorePageContent<string>;

export interface LocalizedSettingsRecord {
  [key: string]: any;
  locale: LocaleCode;
  id?: string;
  lockVersion?: number;
  defaultHeroVariant?: 'split' | 'overlay';
  defaultSocialImage?: string;
}

export function mapDbPage(row: typeof pages.$inferSelect): PageContent {
  const hero = row.heroMediaId ? `/media/${row.heroMediaId}` : undefined;
  const socialImage = row.socialMediaId
    ? `/media/${row.socialMediaId}/social.jpg`
    : undefined;
  const decodedTranslationBlockState = fromJsonColumn<
    PageContent['translationBlockState'] | null
  >(row.translationBlockState);
  const translationBlockState =
    decodedTranslationBlockState == null
      ? undefined
      : sanitizeTranslationBlockState(decodedTranslationBlockState);
  return {
    id: row.id,
    seedKey: row.seedKey ?? `page:${row.kind}`,
    pageGroupId: row.pageGroupId,
    locale: row.locale as LocaleCode,
    slug: row.slug,
    kind: row.kind,
    status: row.status as 'draft' | 'published',
    needsReview: row.needsReview,
    translationStatus:
      row.translationStatus as PageContent['translationStatus'],
    sourcePageId: row.sourcePageId ?? undefined,
    sourceRevisionNumber: row.sourceRevisionNumber ?? undefined,
    translationBlockState,
    translationFieldState:
      fromJsonColumn<PageContent['translationFieldState']>(
        row.translationFieldState
      ) ?? undefined,
    h1: row.h1,
    eyebrow: row.eyebrow ?? undefined,
    introduction: row.introduction,
    bodyHtml: row.bodyHtml,
    structuredContent:
      fromJsonColumn<PageContent['structuredContent']>(row.structuredContent) ??
      undefined,
    hero,
    heroVariant: row.heroVariant === 'overlay' ? 'overlay' : 'split',
    heroAlt: row.heroAlt ?? undefined,
    heroDecorative: row.heroDecorative,
    heroFocalX: row.heroFocalX,
    heroFocalY: row.heroFocalY,
    seo: {
      title: row.seoTitle,
      description: row.metaDescription,
      socialTitle: row.socialTitle ?? undefined,
      socialDescription: row.socialDescription ?? undefined,
      socialImage,
      socialMediaId: row.socialMediaId ?? undefined,
      socialImageAlt: row.socialImageAlt,
      excludeFromSearch: row.excludeFromSearch
    },
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString(),
    lockVersion: row.lockVersion
  };
}

const withPublicationState = (
  page: PageContent,
  publication?: { publishedAt: Date } | null
): PageContent => ({
  ...page,
  isLive: Boolean(publication),
  hasUnpublishedChanges: Boolean(publication && page.status === 'draft'),
  publishedAt: publication?.publishedAt.toISOString() ?? page.publishedAt
});

const publicPage = (page: PageContent): PageContent => ({
  ...page,
  translationBlockState:
    page.translationBlockState == null
      ? undefined
      : sanitizeTranslationBlockState(page.translationBlockState),
  structuredContent: projectStructuredContent(
    page.structuredContent,
    getConfiguredCmsRegistry().getEditableSurfacesFor('page', page.kind),
    'public'
  )
});

const withResponsiveMedia = async (page: PageContent): Promise<PageContent> => {
  const registry = getConfiguredCmsRegistry();
  const references = dataBlockMediaReferences(page.bodyHtml, registry);
  const mediaIds = [
    ...new Set(references.map((reference) => reference.mediaId))
  ];
  const referenceValues = [
    ...structuredReferenceValues(
      page.structuredContent,
      registry.getEditableSurfacesFor('page', page.kind)
    ),
    ...dataBlockReferenceValues(page.bodyHtml, registry)
  ];
  const [heroMedia, blockMediaEntries, resolvedReferences] = await Promise.all([
    resolveResponsiveImageSource(page.hero),
    Promise.all(
      mediaIds.map(
        async (mediaId) =>
          [
            mediaId,
            await resolveResponsiveImageSource(`/media/${mediaId}`)
          ] as const
      )
    ),
    referenceValues.length
      ? resolveReferences(
          referenceValues.map((entry) => entry.value),
          page.locale
        )
      : Promise.resolve(undefined)
  ]);
  const blockMedia: Record<string, ResponsiveImageSource> = {};
  for (const [mediaId, source] of blockMediaEntries) {
    if (source) blockMedia[mediaId] = source;
  }
  return {
    ...page,
    ...(heroMedia ? { heroMedia } : {}),
    ...(Object.keys(blockMedia).length
      ? { blockMedia: Object.freeze(blockMedia) }
      : {}),
    ...(resolvedReferences
      ? { references: Object.freeze(resolvedReferences) }
      : {})
  };
};

const resolvedPublicPage = (page: PageContent) =>
  withResponsiveMedia(publicPage(page));

async function getPublicationState(pageId: string) {
  if (!db) return undefined;
  const database = db;
  return memoizeRequest(`publication-state:${pageId}`, async () => {
    const [publication] = await database
      .select({ publishedAt: pagePublications.publishedAt })
      .from(pagePublications)
      .where(eq(pagePublications.pageId, pageId))
      .limit(1);
    return publication;
  });
}

async function getPublicationStates(pageIds: readonly string[]) {
  if (!db || !pageIds.length) {
    return new Map<string, { pageId: string; publishedAt: Date }>();
  }
  const uniquePageIds = [...new Set(pageIds)];
  const publications = await db
    .select({
      pageId: pagePublications.pageId,
      publishedAt: pagePublications.publishedAt
    })
    .from(pagePublications)
    .where(inArray(pagePublications.pageId, uniquePageIds));
  return new Map(
    publications.map((publication) => [publication.pageId, publication])
  );
}

export async function getPage(
  locale: LocaleCode,
  selector: {
    kind?: string;
    slug?: string;
    seedKey?: string;
    pageGroupId?: string;
  },
  includeDrafts = false
) {
  if (db) {
    if (!includeDrafts) {
      const publicationConditions = [eq(pagePublications.locale, locale)];
      if (selector.kind)
        publicationConditions.push(eq(pagePublications.kind, selector.kind));
      if (selector.slug !== undefined)
        publicationConditions.push(eq(pagePublications.slug, selector.slug));
      if (selector.pageGroupId)
        publicationConditions.push(
          eq(pagePublications.pageGroupId, selector.pageGroupId)
        );
      const [publication] = await db
        .select()
        .from(pagePublications)
        .where(and(...publicationConditions))
        .limit(1);
      if (publication) {
        const snapshot = fromJsonColumn<PageContent>(publication.snapshot);
        if (
          (!selector.seedKey || snapshot.seedKey === selector.seedKey) &&
          (!selector.pageGroupId ||
            snapshot.pageGroupId === selector.pageGroupId)
        ) {
          return resolvedPublicPage(snapshot);
        }
      }
      return undefined;
    }
    const conditions = [eq(pages.locale, locale)];
    if (selector.kind) conditions.push(eq(pages.kind, selector.kind));
    if (selector.slug !== undefined)
      conditions.push(eq(pages.slug, selector.slug));
    if (selector.seedKey) conditions.push(eq(pages.seedKey, selector.seedKey));
    if (selector.pageGroupId)
      conditions.push(eq(pages.pageGroupId, selector.pageGroupId));
    if (!includeDrafts) conditions.push(eq(pages.status, 'published'));
    const [row] = await db
      .select()
      .from(pages)
      .where(and(...conditions))
      .limit(1);
    if (row) {
      const mapped = mapDbPage(row);
      const page = includeDrafts
        ? withPublicationState(mapped, await getPublicationState(row.id))
        : mapped;
      return withResponsiveMedia(page);
    }
    return undefined;
  }
  const fallback = getContentFallbackProvider();
  // As with stored pages, a public read never returns a draft.
  const visible = (page: PageContent | undefined) => {
    if (!page || includeDrafts) return page;
    return page.status === 'published' ? resolvedPublicPage(page) : undefined;
  };
  if (selector.seedKey) {
    return visible(
      fallback.pages.find(
        (item) => item.locale === locale && item.seedKey === selector.seedKey
      )
    );
  }
  if (selector.pageGroupId) {
    return visible(
      fallback.pages.find(
        (item) =>
          item.locale === locale && item.pageGroupId === selector.pageGroupId
      )
    );
  }
  return visible(
    selector.kind
      ? fallback.pageByKind(locale, selector.kind)
      : fallback.pageBySlug(locale, selector.slug ?? '')
  );
}

export async function getAllPages(locale?: LocaleCode, includeDrafts = false) {
  if (db) {
    if (!includeDrafts) {
      const conditions = [];
      if (locale) conditions.push(eq(pagePublications.locale, locale));
      const rows = await db
        .select()
        .from(pagePublications)
        .where(conditions.length ? and(...conditions) : undefined);
      return Promise.all(
        rows.map((publication) =>
          resolvedPublicPage(fromJsonColumn<PageContent>(publication.snapshot))
        )
      );
    }
    const conditions = [];
    if (locale) conditions.push(eq(pages.locale, locale));
    if (!includeDrafts) conditions.push(eq(pages.status, 'published'));
    const rows = await db
      .select()
      .from(pages)
      .where(conditions.length ? and(...conditions) : undefined);
    if (!includeDrafts) return rows.map(mapDbPage);
    const publicationByPage = await getPublicationStates(
      rows.map((row) => row.id)
    );
    return Promise.all(
      rows.map((row) =>
        withResponsiveMedia(
          withPublicationState(mapDbPage(row), publicationByPage.get(row.id))
        )
      )
    );
  }
  const pagesForLocale = getContentFallbackProvider().pages.filter(
    (item) =>
      (!locale || item.locale === locale) &&
      (includeDrafts || item.status === 'published')
  );
  return includeDrafts ? pagesForLocale : pagesForLocale.map(publicPage);
}

export async function getPageVariants(
  pageGroupId: string,
  includeDrafts = false
) {
  const [variants, localeRegistry] = await Promise.all([
    db
      ? includeDrafts
        ? db
            .select()
            .from(pages)
            .where(eq(pages.pageGroupId, pageGroupId))
            .then((rows) => rows.map(mapDbPage))
        : db
            .select({ snapshot: pagePublications.snapshot })
            .from(pagePublications)
            .where(eq(pagePublications.pageGroupId, pageGroupId))
            .then((rows) =>
              rows.map((row) => fromJsonColumn<PageContent>(row.snapshot))
            )
      : Promise.resolve(
          getContentFallbackProvider().pages.filter(
            (page) =>
              page.pageGroupId === pageGroupId &&
              (includeDrafts || page.status === 'published')
          )
        ),
    getSiteLocales({ includeDrafts })
  ]);
  const publicationAware =
    includeDrafts && db
      ? await getPublicationStates(variants.map((page) => page.id)).then(
          (publicationByPage) =>
            variants.map((page) =>
              withPublicationState(page, publicationByPage.get(page.id))
            )
        )
      : includeDrafts
        ? variants
        : variants.map(publicPage);
  const resolvedVariants = db
    ? await Promise.all(publicationAware.map(withResponsiveMedia))
    : publicationAware;
  const byLocale = new Map(resolvedVariants.map((page) => [page.locale, page]));
  return localeRegistry.flatMap((locale) => {
    const page = byLocale.get(locale.code);
    return page ? [page] : [];
  });
}

export async function getNavigation(locale: LocaleCode) {
  return memoizeRequest(`navigation:${locale}`, () =>
    memoizeServer(`navigation:${locale}`, 15_000, async () => {
      if (db) {
        const rows = await db
          .select()
          .from(navigationItems)
          .where(
            and(
              eq(navigationItems.locale, locale),
              eq(navigationItems.status, 'published')
            )
          )
          .orderBy(navigationItems.sortOrder);
        return rows.map((row) => ({
          id: row.id,
          translationGroupId: row.translationGroupId ?? undefined,
          locale,
          area: row.area,
          label: row.label,
          href: row.href,
          external: row.external,
          order: row.sortOrder
        }));
      }
      return getContentFallbackProvider().navigation.filter(
        (item) => item.locale === locale
      );
    })
  );
}

export async function getSettings(
  locale: LocaleCode
): Promise<LocalizedSettingsRecord> {
  return memoizeRequest(`settings:${locale}`, () =>
    memoizeServer(`settings:${locale}`, 15_000, async () => {
      const fallbackSettings = getContentFallbackProvider().settings;
      const fallbackLocale =
        getConfiguredSiteDefinition().localization.fallbackLocale;
      const seedSettings = (fallbackSettings[locale] ??
        fallbackSettings[fallbackLocale] ??
        {}) as Record<string, unknown>;
      if (db) {
        const [row] = await db
          .select()
          .from(siteSettings)
          .where(eq(siteSettings.locale, locale))
          .limit(1);
        if (row) {
          const payload = fromJsonColumn<Record<string, unknown>>(row.payload);
          const fallback = contentFallbackAllowed
            ? seedSettings
            : ({} as typeof seedSettings);
          return {
            ...fallback,
            ...payload,
            locale,
            defaultHeroVariant:
              payload.defaultHeroVariant === 'overlay' ? 'overlay' : 'split',
            id: row.id,
            lockVersion: row.lockVersion
          };
        }
        if (!contentFallbackAllowed)
          throw new Error(`Site settings are missing for ${locale}.`);
      }
      return {
        ...seedSettings,
        locale,
        defaultHeroVariant:
          seedSettings.defaultHeroVariant === 'overlay' ? 'overlay' : 'split'
      };
    })
  );
}
