import { eq } from 'drizzle-orm';
import { redirect } from '@sveltejs/kit';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution,
  ModuleLocaleReadinessContribution
} from '@carlinacms/core/application-runtime';
import { db } from '@carlinacms/sveltekit/server/db';
import { pages } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getLocaleMessages,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  buildDocumentationNavigation,
  documentationBreadcrumbs
} from '../navigation';
import { withDocumentationLocaleMessages } from '../messages';
import { DEFAULT_DOCUMENTATION_SLUG, documentationIndexPath } from '../paths';
import { decorateDocumentationHeadings } from '../outline';
import { decorateDocumentationPage } from '../seo';
import type { DocumentationRecord } from '../types';
import { getDocumentationConfiguration } from './configuration';
import { documentationEntries } from './db-schema';
import {
  buildDocumentationIndexData,
  decorateDocumentationPublicLayout
} from './public';
import { getDocumentationRecords } from './repository';
import { buildDocumentationPageData } from './service';

async function adminNavigation() {
  const configuration = await getDocumentationConfiguration();
  return configuration.enabled
    ? [
        {
          id: 'documentation.admin.navigation',
          moduleId: 'documentation',
          label: 'Documentation',
          labels: { pl: 'Dokumentacja', de: 'Dokumentation' },
          href: '/admin/documentation',
          icon: 'book-open',
          role: 'editor' as const
        }
      ]
    : [];
}

async function sitemapEntries() {
  const [configuration, locales, records] = await Promise.all([
    getDocumentationConfiguration(),
    getSiteLocales(),
    getDocumentationRecords({ includeDrafts: false })
  ]);
  if (!configuration.enabled) return [];
  const navigationByLocale = new Map(
    locales.map((locale) => [
      locale.code,
      buildDocumentationNavigation(
        records.filter((record) => record.page.locale === locale.code),
        configuration.slug
      )
    ])
  );
  const indexAlternates = locales.map((locale) => ({
    locale: locale.code,
    location: documentationIndexPath(locale.code, configuration.slug)
  }));
  const groups = new Map<string, typeof records>();
  for (const record of records) {
    const variants = groups.get(record.page.pageGroupId) ?? [];
    variants.push(record);
    groups.set(record.page.pageGroupId, variants);
  }
  const pages = records.flatMap((record) => {
    if (record.page.seo.excludeFromSearch) return [];
    const navigation = navigationByLocale.get(record.page.locale);
    const node = navigation?.byPageGroupId.get(record.page.pageGroupId);
    if (!node || !navigation?.routablePageGroupIds.includes(node.pageGroupId)) {
      return [];
    }
    const alternates = (groups.get(record.page.pageGroupId) ?? []).flatMap(
      (variant) => {
        const localized = navigationByLocale
          .get(variant.page.locale)
          ?.byPageGroupId.get(variant.page.pageGroupId);
        const localizedNavigation = navigationByLocale.get(variant.page.locale);
        return localized &&
          localizedNavigation?.routablePageGroupIds.includes(
            localized.pageGroupId
          )
          ? [{ locale: variant.page.locale, location: localized.href }]
          : [];
      }
    );
    return [
      {
        location: node.href,
        lastModified: record.page.updatedAt.slice(0, 10),
        alternates
      }
    ];
  });
  return [
    ...indexAlternates.map((alternate) => ({
      location: alternate.location,
      alternates: indexAlternates
    })),
    ...pages
  ];
}

async function publicPaths() {
  const [configuration, locales] = await Promise.all([
    getDocumentationConfiguration(),
    getSiteLocales()
  ]);
  if (!configuration.enabled) return [];
  return locales.map((locale) =>
    documentationIndexPath(locale.code, configuration.slug)
  );
}

async function hierarchyHealth(): Promise<ModuleHealthContribution[]> {
  if (!db) {
    return [
      {
        id: 'documentation.health.hierarchy',
        status: 'warning',
        summary:
          'Documentation hierarchy could not be checked without a database.'
      }
    ];
  }
  const [configuration, records, entries] = await Promise.all([
    getDocumentationConfiguration(),
    getDocumentationRecords({ includeDrafts: true }),
    db.select().from(documentationEntries)
  ]);
  const primaryByGroup = new Map<string, (typeof records)[number]>();
  for (const record of records) {
    if (!primaryByGroup.has(record.page.pageGroupId)) {
      primaryByGroup.set(record.page.pageGroupId, record);
    }
  }
  const structuralRecords = entries.flatMap((entry) => {
    const record = primaryByGroup.get(entry.pageGroupId);
    return record ? [record] : [];
  });
  const navigation = buildDocumentationNavigation(
    structuralRecords,
    configuration.slug
  );
  const missingPageGroupIds = entries
    .filter((entry) => !primaryByGroup.has(entry.pageGroupId))
    .map((entry) => entry.pageGroupId);
  const problems = [
    ...navigation.orphanPageGroupIds,
    ...navigation.cyclePageGroupIds,
    ...missingPageGroupIds
  ];
  return [
    {
      id: 'documentation.health.hierarchy',
      status: problems.length ? 'error' : 'ok',
      summary: problems.length
        ? `${problems.length} documentation hierarchy problem${problems.length === 1 ? '' : 's'} require attention.`
        : 'Documentation hierarchy and route ancestry are valid.',
      details: problems.length
        ? {
            orphanPageGroupIds: navigation.orphanPageGroupIds,
            cyclePageGroupIds: navigation.cyclePageGroupIds,
            missingPageGroupIds
          }
        : undefined
    }
  ];
}

export function documentationLocaleReadinessFromRecords(
  records: readonly DocumentationRecord[],
  locale: string,
  primaryLocale: string
): ModuleLocaleReadinessContribution {
  const sourceGroups = [
    ...new Set(
      records
        .filter((record) => record.page.locale === primaryLocale)
        .map((record) => record.page.pageGroupId)
    )
  ];
  const targets = new Map(
    records
      .filter((record) => record.page.locale === locale)
      .map((record) => [record.page.pageGroupId, record])
  );
  const missing = sourceGroups.filter((id) => !targets.has(id));
  const stale = sourceGroups.filter(
    (id) => targets.get(id)?.page.translationStatus === 'outdated'
  );
  const staleSet = new Set(stale);
  const unreviewed = sourceGroups.filter((id) => {
    if (staleSet.has(id)) return false;
    const target = targets.get(id);
    return (
      Boolean(target) &&
      (target!.page.needsReview === true ||
        target!.page.translationStatus !== 'current')
    );
  });
  const attention = [...new Set([...missing, ...stale, ...unreviewed])];
  const warnings = [
    ...(missing.length
      ? [
          `${missing.length} documentation translation${missing.length === 1 ? ' is' : 's are'} not published yet.`
        ]
      : []),
    ...(stale.length
      ? [
          `${stale.length} documentation translation${stale.length === 1 ? ' is' : 's are'} out of date.`
        ]
      : []),
    ...(unreviewed.length
      ? [
          `${unreviewed.length} documentation translation${unreviewed.length === 1 ? ' needs' : 's need'} review.`
        ]
      : [])
  ];
  return {
    moduleId: 'documentation',
    coverageKey: 'documentationPages',
    coverage: {
      available: sourceGroups.length - attention.length,
      published: sourceGroups.length - missing.length,
      expected: sourceGroups.length,
      missingPageGroupIds: missing,
      stalePageGroupIds: stale,
      unreviewedPageGroupIds: unreviewed
    },
    blocking: attention.length > 0,
    missing: attention.length ? ['documentationPages'] : [],
    warnings
  };
}

async function localeReadiness(
  locale: string,
  primaryLocale: string
): Promise<ModuleLocaleReadinessContribution> {
  return documentationLocaleReadinessFromRecords(
    await getDocumentationRecords({ includeDrafts: false }),
    locale,
    primaryLocale
  );
}

export const documentationApplicationRuntime: ApplicationModuleRuntime = {
  moduleId: 'documentation',
  decoratePublicLayout: decorateDocumentationPublicLayout,
  async resolvePublicIndex(context) {
    const configuration = await getDocumentationConfiguration();
    if (!configuration.enabled) return undefined;
    if (
      context.slug === DEFAULT_DOCUMENTATION_SLUG &&
      configuration.slug !== DEFAULT_DOCUMENTATION_SLUG
    ) {
      redirect(
        308,
        `${documentationIndexPath(
          context.locale,
          configuration.slug
        )}${context.url.search}`
      );
    }
    if (context.slug !== configuration.slug) return undefined;
    return buildDocumentationIndexData({
      locale: context.locale,
      layout: context.layout as any,
      query: context.url.searchParams.get('q') ?? '',
      includeDrafts: context.editMode,
      // Editor-only: anonymous loads carry no interface language.
      ...(context.user && context.interfaceLanguage
        ? { interfaceLanguage: context.interfaceLanguage }
        : {})
    });
  },
  async decoratePage(page) {
    if (page.kind !== 'documentation') return page;
    const [configuration, records, rawMessages] = await Promise.all([
      getDocumentationConfiguration(),
      getDocumentationRecords({ includeDrafts: true }),
      getLocaleMessages(page.locale)
    ]);
    const target = records.find(
      (record) =>
        record.page.pageGroupId === page.pageGroupId &&
        record.page.locale === page.locale
    );
    if (!target) return page;
    const navigation = buildDocumentationNavigation(
      records.filter((record) => record.page.locale === page.locale),
      configuration.slug
    );
    const messages = withDocumentationLocaleMessages(rawMessages, page.locale);
    const breadcrumbs = documentationBreadcrumbs(
      navigation,
      page.pageGroupId,
      messages.documentation,
      configuration.slug
    );
    const outlined = decorateDocumentationHeadings(page.bodyHtml);
    return decorateDocumentationPage(
      { ...page, kind: 'documentation', bodyHtml: outlined.bodyHtml },
      target.metadata,
      configuration,
      breadcrumbs,
      messages
    );
  },
  async resolvePageData({ page, editMode }) {
    if (page.kind !== 'documentation') return undefined;
    const [configuration, records] = await Promise.all([
      getDocumentationConfiguration(),
      getDocumentationRecords({ includeDrafts: editMode })
    ]);
    const target = records.find(
      (record) =>
        record.page.pageGroupId === page.pageGroupId &&
        record.page.locale === page.locale
    );
    return target
      ? buildDocumentationPageData(target, records, configuration)
      : undefined;
  },
  adminNavigation,
  sitemapEntries,
  publicPaths,
  health: hierarchyHealth,
  localeReadiness,
  async localeHasContent(locale) {
    if (!db) return false;
    const [record] = await db
      .select({ pageGroupId: documentationEntries.pageGroupId })
      .from(documentationEntries)
      .innerJoin(pages, eq(documentationEntries.pageGroupId, pages.pageGroupId))
      .where(eq(pages.locale, locale))
      .limit(1);
    return Boolean(record);
  },
  async listPublicRecords(locale, options) {
    return getDocumentationRecords({
      locale,
      includeDrafts: options.includeDrafts
    });
  }
};
