import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  pageGroups,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getSettings } from '@carlinacms/sveltekit/server/content/repository';
import { getSiteConfiguration } from '@carlinacms/sveltekit/server/locale';
import { invalidateServerCache } from '@carlinacms/sveltekit/server/server-cache';
import {
  buildDocumentationNavigation,
  documentationBreadcrumbs,
  documentationReadingOrder,
  searchDocumentationRecords
} from '../navigation';
import { decorateDocumentationHeadings } from '../outline';
import { documentationPagePath } from '../paths';
import { decorateDocumentationPage } from '../seo';
import {
  documentationAudienceValues,
  type DocumentationAudience,
  type DocumentationEntryMetadata,
  type DocumentationPageData,
  type DocumentationRecord
} from '../types';
import { withDocumentationLocaleMessages } from '../messages';
import { getDocumentationConfiguration } from './configuration';
import { documentationEntries } from './db-schema';
import { getDocumentationRecords, mapDocumentationEntry } from './repository';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const toolPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/;
const audienceSet = new Set<string>(documentationAudienceValues);

type DocumentationResult<T, TCreated extends boolean = false> =
  | {
      ok: true;
      status: TCreated extends true ? 201 : 200;
      data: T;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      message: string;
      details?: Record<string, unknown>;
    };

const normalizedStringArray = (
  value: unknown,
  maximum: number,
  predicate: (value: string) => boolean
) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const normalized = [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.normalize('NFC').trim())
        .filter(Boolean)
    )
  ];
  if (
    normalized.length > maximum ||
    normalized.some((item) => !predicate(item))
  ) {
    return null;
  }
  return normalized;
};

const normalizedAudiences = (
  value: unknown
): DocumentationAudience[] | null | undefined =>
  normalizedStringArray(value, 4, (item) => audienceSet.has(item)) as
    DocumentationAudience[] | null | undefined;

const normalizedTools = (value: unknown) =>
  normalizedStringArray(value, 30, (item) => toolPattern.test(item));

function recordsForLocale(
  records: readonly DocumentationRecord[],
  locale: string
) {
  return records.filter((record) => record.page.locale === locale);
}

export async function listDocumentation(
  input: {
    locale?: string;
    includeDrafts?: boolean;
  } = {}
): Promise<DocumentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const [configuration, records] = await Promise.all([
    getDocumentationConfiguration(),
    getDocumentationRecords({
      locale: input.locale,
      includeDrafts: input.includeDrafts !== false
    })
  ]);
  const locales = [...new Set(records.map((record) => record.page.locale))];
  return {
    ok: true,
    status: 200,
    data: {
      configuration,
      locales: locales.map((locale) => ({
        locale,
        tree: buildDocumentationNavigation(
          recordsForLocale(records, locale),
          configuration.slug
        ).tree
      })),
      records
    }
  };
}

async function buildDocumentationPageData(
  target: DocumentationRecord,
  records: readonly DocumentationRecord[],
  configuration: Awaited<ReturnType<typeof getDocumentationConfiguration>>
): Promise<DocumentationPageData | undefined> {
  const localeRecords = recordsForLocale(records, target.page.locale);
  const navigation = buildDocumentationNavigation(
    localeRecords,
    configuration.slug
  );
  if (!navigation.routablePageGroupIds.includes(target.page.pageGroupId)) {
    return undefined;
  }
  const messages = withDocumentationLocaleMessages({}, target.page.locale);
  const breadcrumbs = documentationBreadcrumbs(
    navigation,
    target.page.pageGroupId,
    messages.documentation,
    configuration.slug
  );
  const outlined = decorateDocumentationHeadings(target.page.bodyHtml);
  const page = decorateDocumentationPage(
    { ...target.page, bodyHtml: outlined.bodyHtml },
    target.metadata,
    configuration,
    breadcrumbs,
    messages
  );
  const order = documentationReadingOrder(navigation.tree);
  const position = order.findIndex(
    (node) => node.pageGroupId === target.page.pageGroupId
  );
  const variantRecords = records.filter(
    (record) => record.page.pageGroupId === target.page.pageGroupId
  );
  const variants = variantRecords.flatMap((record) => {
    const localizedNavigation = buildDocumentationNavigation(
      recordsForLocale(records, record.page.locale),
      configuration.slug
    );
    if (
      !localizedNavigation.routablePageGroupIds.includes(
        record.page.pageGroupId
      )
    )
      return [];
    const localizedMessages = withDocumentationLocaleMessages(
      {},
      record.page.locale
    );
    const localizedBreadcrumbs = documentationBreadcrumbs(
      localizedNavigation,
      record.page.pageGroupId,
      localizedMessages.documentation,
      configuration.slug
    );
    const localizedOutline = decorateDocumentationHeadings(
      record.page.bodyHtml
    );
    return [
      decorateDocumentationPage(
        { ...record.page, bodyHtml: localizedOutline.bodyHtml },
        record.metadata,
        configuration,
        localizedBreadcrumbs,
        localizedMessages
      )
    ];
  });
  return {
    page,
    tree: navigation.tree,
    breadcrumbs,
    tableOfContents: outlined.headings,
    previous: position > 0 ? order[position - 1] : undefined,
    next:
      position >= 0 && position < order.length - 1
        ? order[position + 1]
        : undefined,
    variants
  };
}

export async function readDocumentationPage(input: {
  pageGroupId: string;
  locale?: string;
  includeDrafts?: boolean;
}): Promise<DocumentationResult<DocumentationPageData>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const [site, configuration, records] = await Promise.all([
    getSiteConfiguration(),
    getDocumentationConfiguration(),
    getDocumentationRecords({ includeDrafts: input.includeDrafts !== false })
  ]);
  const locale = input.locale || site.primaryLocale;
  const target = records.find(
    (record) =>
      record.page.pageGroupId === input.pageGroupId &&
      record.page.locale === locale
  );
  if (!target) {
    return {
      ok: false,
      status: 404,
      message: 'That documentation translation was not found.'
    };
  }
  const data = await buildDocumentationPageData(target, records, configuration);
  if (!data) {
    return {
      ok: false,
      status: 409,
      message:
        'The documentation hierarchy is invalid. Resolve its missing ancestor or cycle before reading this page.'
    };
  }
  return { ok: true, status: 200, data };
}

export async function searchDocumentation(input: {
  locale: string;
  query: string;
  limit?: number;
}): Promise<DocumentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const query = String(input.query ?? '')
    .normalize('NFC')
    .trim();
  if (query.length < 2 || query.length > 200) {
    return {
      ok: false,
      status: 400,
      message: 'Use a documentation search query from 2 to 200 characters.'
    };
  }
  const [configuration, records] = await Promise.all([
    getDocumentationConfiguration(),
    getDocumentationRecords({ locale: input.locale, includeDrafts: false })
  ]);
  if (!configuration.enabled) {
    return {
      ok: false,
      status: 404,
      message: 'Documentation is not available.'
    };
  }
  return {
    ok: true,
    status: 200,
    data: {
      locale: input.locale,
      query,
      results: searchDocumentationRecords(
        records,
        query,
        configuration.slug,
        input.limit
      )
    }
  };
}

export async function createDocumentationPage(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<DocumentationResult<Record<string, unknown>, true>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const h1 = String(input.h1 ?? '')
    .normalize('NFC')
    .trim();
  const slug = String(input.slug ?? '')
    .trim()
    .toLowerCase();
  const introduction = String(input.introduction ?? '')
    .normalize('NFC')
    .trim();
  const parentPageGroupId =
    String(input.parentPageGroupId ?? '').trim() || undefined;
  const audiences = normalizedAudiences(input.audiences) ?? [];
  const relatedTools = normalizedTools(input.relatedTools) ?? [];
  const minimumVersion =
    String(input.minimumVersion ?? '')
      .normalize('NFC')
      .trim() || undefined;
  if (!h1 || !introduction) {
    return {
      ok: false,
      status: 400,
      message: 'The documentation heading and introduction are required.'
    };
  }
  if (
    h1.length > 255 ||
    introduction.length > 1000 ||
    (minimumVersion?.length ?? 0) > 64
  ) {
    return {
      ok: false,
      status: 400,
      message: 'One or more documentation fields are too long.'
    };
  }
  if (!slugPattern.test(slug) || slug.length > 180) {
    return {
      ok: false,
      status: 400,
      message:
        'Use lowercase letters, numbers, and single hyphens for the address.'
    };
  }
  if (normalizedAudiences(input.audiences) === null) {
    return {
      ok: false,
      status: 400,
      message: 'Choose only registered documentation audiences.'
    };
  }
  if (normalizedTools(input.relatedTools) === null) {
    return {
      ok: false,
      status: 400,
      message: 'Related tool names contain unsupported characters.'
    };
  }

  const [site, configuration, existingRecords] = await Promise.all([
    getSiteConfiguration(),
    getDocumentationConfiguration(),
    getDocumentationRecords({ includeDrafts: true })
  ]);
  if (!configuration.enabled) {
    return {
      ok: false,
      status: 409,
      message:
        'Enable the Documentation module before creating a documentation page.'
    };
  }
  const primaryRecords = recordsForLocale(existingRecords, site.primaryLocale);
  const navigation = buildDocumentationNavigation(
    primaryRecords,
    configuration.slug
  );
  if (
    parentPageGroupId &&
    !navigation.routablePageGroupIds.includes(parentPageGroupId)
  ) {
    return {
      ok: false,
      status: 400,
      message: 'Choose an existing primary-language documentation parent.'
    };
  }
  if (parentPageGroupId) {
    let depth = 2;
    let parent = navigation.byPageGroupId.get(parentPageGroupId);
    const seen = new Set<string>();
    while (parent?.parentPageGroupId) {
      if (seen.has(parent.pageGroupId)) break;
      seen.add(parent.pageGroupId);
      depth += 1;
      parent = navigation.byPageGroupId.get(parent.parentPageGroupId);
    }
    if (depth > 8) {
      return {
        ok: false,
        status: 400,
        message: 'Documentation supports at most eight navigation levels.'
      };
    }
  }
  const [collision] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.locale, site.primaryLocale), eq(pages.slug, slug)))
    .limit(1);
  if (collision) {
    return {
      ok: false,
      status: 409,
      message: 'That localized address is already in use.'
    };
  }
  const siblings = existingRecords.filter(
    (record) => record.metadata.parentPageGroupId === parentPageGroupId
  );
  const requestedSortOrder = Number(input.sortOrder);
  const sortOrder = Number.isInteger(requestedSortOrder)
    ? Math.min(Math.max(requestedSortOrder, 0), 1_000_000)
    : Math.max(-10, ...siblings.map((record) => record.metadata.sortOrder)) +
      10;
  const settings = await getSettings(site.primaryLocale);
  const siteName =
    typeof settings.siteName === 'string' && settings.siteName
      ? settings.siteName
      : 'Site';
  const pageGroupId = randomUUID();
  const pageId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(pageGroups).values({
      id: pageGroupId,
      defaultLocale: site.primaryLocale,
      sourcePageId: pageId,
      createdBy: actor.userId
    });
    await tx.insert(documentationEntries).values({
      pageGroupId,
      parentPageGroupId,
      sortOrder,
      navigationHidden: input.navigationHidden === true,
      audiences,
      minimumVersion,
      relatedTools,
      lockVersion: 1
    });
    await tx.insert(pages).values({
      id: pageId,
      seedKey: `documentation:${pageGroupId}`,
      pageGroupId,
      locale: site.primaryLocale,
      slug,
      kind: 'documentation',
      status: 'draft',
      translationStatus: 'current',
      h1,
      introduction,
      bodyHtml: '',
      heroVariant: 'split',
      seoTitle: `${h1} | ${siteName}`,
      metaDescription: introduction,
      socialImageAlt: `${h1} - ${siteName}`,
      excludeFromSearch: false,
      lockVersion: 1,
      needsReview: false,
      seedOwned: false,
      editedSinceSeed: true
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'documentation.create',
      entityType: 'documentation_entry',
      entityId: pageGroupId,
      payload: {
        pageId,
        locale: site.primaryLocale,
        parentPageGroupId,
        sortOrder,
        audiences,
        minimumVersion,
        relatedTools,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId
      },
      ipAddress: actor.ipAddress
    });
  });
  const parent = parentPageGroupId
    ? navigation.byPageGroupId.get(parentPageGroupId)
    : undefined;
  const href = parent
    ? `${parent.href}/${slug}`
    : documentationPagePath(site.primaryLocale, slug, configuration.slug);
  return {
    ok: true,
    status: 201,
    data: {
      id: pageId,
      pageGroupId,
      locale: site.primaryLocale,
      slug,
      href,
      editUrl: `${href}?edit=1`,
      fullEditorUrl: `/admin/edit/${site.primaryLocale}/${slug}`,
      message: 'Documentation draft created.'
    }
  };
}

export async function updateDocumentationMetadata(
  pageGroupId: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<DocumentationResult<DocumentationEntryMetadata>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const lockVersion = Number(input.lockVersion);
  if (!Number.isInteger(lockVersion) || lockVersion < 1) {
    return {
      ok: false,
      status: 400,
      message: 'Read the documentation entry first and send its lockVersion.'
    };
  }
  const audiences = normalizedAudiences(input.audiences);
  const relatedTools = normalizedTools(input.relatedTools);
  if (audiences === null) {
    return {
      ok: false,
      status: 400,
      message: 'Choose only registered documentation audiences.'
    };
  }
  if (relatedTools === null) {
    return {
      ok: false,
      status: 400,
      message: 'Related tool names contain unsupported characters.'
    };
  }
  const result = await db.transaction(
    async (tx): Promise<DocumentationResult<DocumentationEntryMetadata>> => {
      const rows = await tx.select().from(documentationEntries).for('update');
      const current = rows.find((row) => row.pageGroupId === pageGroupId);
      if (!current) {
        return {
          ok: false,
          status: 404,
          message: 'Documentation entry was not found.'
        };
      }
      if (current.lockVersion !== lockVersion) {
        return {
          ok: false,
          status: 409,
          message:
            'Documentation hierarchy changed elsewhere. Read it again before saving.',
          details: {
            code: 'documentation.changed_elsewhere',
            currentLockVersion: current.lockVersion
          }
        };
      }
      const parentPageGroupId =
        input.parentPageGroupId === undefined
          ? current.parentPageGroupId
          : String(input.parentPageGroupId ?? '').trim() || null;
      if (parentPageGroupId === pageGroupId) {
        return {
          ok: false,
          status: 400,
          message: 'A documentation page cannot be its own parent.'
        };
      }
      const byId = new Map(rows.map((row) => [row.pageGroupId, row]));
      if (parentPageGroupId && !byId.has(parentPageGroupId)) {
        return {
          ok: false,
          status: 400,
          message: 'Choose an existing documentation parent.'
        };
      }
      const ancestry = new Set([pageGroupId]);
      let cursor = parentPageGroupId ? byId.get(parentPageGroupId) : undefined;
      let depth = 1;
      while (cursor) {
        if (ancestry.has(cursor.pageGroupId)) {
          return {
            ok: false,
            status: 409,
            message: 'That move would create a documentation hierarchy cycle.'
          };
        }
        ancestry.add(cursor.pageGroupId);
        depth += 1;
        if (depth > 8) {
          return {
            ok: false,
            status: 400,
            message: 'Documentation supports at most eight navigation levels.'
          };
        }
        cursor = cursor.parentPageGroupId
          ? byId.get(cursor.parentPageGroupId)
          : undefined;
      }
      const requestedSortOrder =
        input.sortOrder === undefined
          ? current.sortOrder
          : Number(input.sortOrder);
      if (
        !Number.isInteger(requestedSortOrder) ||
        requestedSortOrder < 0 ||
        requestedSortOrder > 1_000_000
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Use a sort order from 0 to 1,000,000.'
        };
      }
      const minimumVersion =
        input.minimumVersion === undefined
          ? current.minimumVersion
          : String(input.minimumVersion ?? '')
              .normalize('NFC')
              .trim() || null;
      if ((minimumVersion?.length ?? 0) > 64) {
        return {
          ok: false,
          status: 400,
          message: 'Minimum version must be at most 64 characters.'
        };
      }
      const nextVersion = current.lockVersion + 1;
      const update = await tx
        .update(documentationEntries)
        .set({
          parentPageGroupId,
          sortOrder: requestedSortOrder,
          navigationHidden:
            input.navigationHidden === undefined
              ? current.navigationHidden
              : input.navigationHidden === true,
          audiences: audiences ?? current.audiences,
          minimumVersion,
          relatedTools: relatedTools ?? current.relatedTools,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(documentationEntries.pageGroupId, pageGroupId),
            eq(documentationEntries.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(update) !== 1) {
        return {
          ok: false,
          status: 409,
          message:
            'Documentation hierarchy changed elsewhere. Read it again before saving.',
          details: { code: 'documentation.changed_elsewhere' }
        };
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'documentation.metadata.update',
        entityType: 'documentation_entry',
        entityId: pageGroupId,
        payload: {
          parentPageGroupId,
          sortOrder: requestedSortOrder,
          navigationHidden:
            input.navigationHidden === undefined
              ? current.navigationHidden
              : input.navigationHidden === true,
          audiences: audiences ?? current.audiences,
          minimumVersion,
          relatedTools: relatedTools ?? current.relatedTools,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: mapDocumentationEntry({
          ...current,
          parentPageGroupId,
          sortOrder: requestedSortOrder,
          navigationHidden:
            input.navigationHidden === undefined
              ? current.navigationHidden
              : input.navigationHidden === true,
          audiences: audiences ?? current.audiences,
          minimumVersion,
          relatedTools: relatedTools ?? current.relatedTools,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
      };
    }
  );
  if (result.ok) {
    invalidateServerCache('documentation:entries');
  }
  return result;
}

export { buildDocumentationPageData };
