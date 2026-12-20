import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import type { AdminNavigationItem } from '@carlinacms/sveltekit/admin/profile';
import {
  collectionSurface,
  collectionSurfaceId,
  type CollectionDefinition
} from '@carlinacms/core/collections';
import { collectionOperationIds as ops } from '@carlinacms/core/collection-operations';
import type { StructuredContentValidationIssue } from '@carlinacms/core/editable-surfaces';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  collectionPublications,
  collectionRecords
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  requireAdmin,
  requireEditor,
  requirePublisher
} from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import type { CollectionRecord } from '@carlinacms/sveltekit/server/collections';
import { collectionRecordPath } from '../collections/public';

interface AdminEvent {
  readonly locals: App.Locals;
  readonly url: URL;
  readonly params: Record<string, string>;
  getClientAddress(): string;
}

interface AdminActionEvent extends AdminEvent {
  readonly request: Request;
}

type Result<T> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      message: string;
      code?: string;
      details?: Record<string, unknown>;
    };

/** The collections the site declares, as sidebar entries. */
export function collectionAdminNavigation(): AdminNavigationItem[] {
  return getConfiguredCmsRegistry().collections.map((collection) => ({
    id: `collection.${collection.id}`,
    label: collection.label,
    ...(collection.labels
      ? {
          labels: Object.fromEntries(
            Object.entries(collection.labels).map(([language, labels]) => [
              language,
              labels.label
            ])
          )
        }
      : {}),
    href: `/admin/collections/${collection.id}`,
    icon: 'collection',
    role: 'editor' as const
  }));
}

const collectionFor = (id: string | undefined): CollectionDefinition => {
  const collection = id
    ? getConfiguredCmsRegistry().getCollection(id)
    : undefined;
  if (!collection) error(404, 'Unknown collection.');
  return collection;
};

/** What the screens need to know about the collection, without functions. */
const describe = (collection: CollectionDefinition) => ({
  id: collection.id,
  label: collection.label,
  itemLabel: collection.itemLabel,
  labels: collection.labels ?? {},
  description: collection.description ?? '',
  title: collection.title,
  localized: collection.localized,
  ordering: collection.ordering,
  tags: collection.tags,
  routed: Boolean(collection.route),
  surface: collectionSurface(collection)
});

const failure = (result: Extract<Result<unknown>, { ok: false }>) => {
  const details = result.details ?? {};
  const issues = Array.isArray(details.issues)
    ? (details.issues as StructuredContentValidationIssue[])
    : [];
  return fail(result.status, {
    success: false,
    message: result.message,
    // Validation puts its code in details; the record store's conflicts carry
    // theirs on the result itself.
    ...(typeof details.code === 'string'
      ? { code: details.code }
      : typeof result.code === 'string'
        ? { code: result.code }
        : {}),
    ...(details.params && typeof details.params === 'object'
      ? { params: details.params }
      : {}),
    ...(typeof details.field === 'string' ? { field: details.field } : {}),
    issues
  });
};

/** Re-anchor record value issues on the collection's surface for the editor. */
export function collectionEditorIssues(
  collectionId: string,
  issues: readonly StructuredContentValidationIssue[]
): StructuredContentValidationIssue[] {
  const prefix = `structuredContent.surfaces.${collectionSurfaceId(collectionId)}.values.`;
  return issues.map((issue) => ({ ...issue, path: `${prefix}${issue.path}` }));
}

/**
 * The language a screen or action works in: `requested`, else the URL's
 * `locale`, else the primary language. A form action posts it as a field,
 * since `?/action` replaces the page's query string.
 */
async function readingLocale(
  collection: CollectionDefinition,
  url: URL,
  requested = url.searchParams.get('locale')
) {
  const [configuration, locales] = await Promise.all([
    getSiteConfiguration(),
    getSiteLocales({ includeDrafts: true })
  ]);
  const locale =
    collection.localized &&
    requested &&
    locales.some((item) => item.code === requested)
      ? requested
      : configuration.primaryLocale;
  return {
    locale,
    primaryLocale: configuration.primaryLocale,
    locales: collection.localized
      ? locales
      : locales.filter((item) => item.code === configuration.primaryLocale)
  };
}

async function publicationsOf(recordIds: readonly string[]) {
  if (!db || !recordIds.length)
    return new Map<string, { slug: string | null; publishedAt: string }>();
  const rows = await db
    .select({
      recordId: collectionPublications.recordId,
      slug: collectionPublications.slug,
      publishedAt: collectionPublications.publishedAt
    })
    .from(collectionPublications)
    .where(inArray(collectionPublications.recordId, [...recordIds]));
  return new Map(
    rows.map((row) => [
      row.recordId,
      { slug: row.slug, publishedAt: row.publishedAt.toISOString() }
    ])
  );
}

async function languagesOf(collectionId: string, groupIds: readonly string[]) {
  const byGroup = new Map<string, Record<string, string>>();
  if (!db || !groupIds.length) return byGroup;
  const rows = await db
    .select({
      id: collectionRecords.id,
      locale: collectionRecords.locale,
      groupId: collectionRecords.translationGroupId
    })
    .from(collectionRecords)
    .where(
      and(
        eq(collectionRecords.collectionId, collectionId),
        inArray(collectionRecords.translationGroupId, [...groupIds])
      )
    );
  for (const row of rows) {
    byGroup.set(row.groupId, {
      ...byGroup.get(row.groupId),
      [row.locale]: row.id
    });
  }
  return byGroup;
}

export async function loadAdminCollection(
  event: AdminEvent,
  registry: ServerOperationRegistry
) {
  const access = requireEditor(event.locals);
  const collection = collectionFor(event.params.collection);
  const { locale, primaryLocale, locales } = await readingLocale(
    collection,
    event.url
  );
  const result = (await registry.invoke(
    ops.list,
    { collection: collection.id, locale },
    operationContextFromEditor(access, event.getClientAddress())
  )) as Result<CollectionRecord[]>;
  const records = result.ok ? result.data : [];
  const [published, languages] = await Promise.all([
    publicationsOf(records.map((record) => record.id)),
    collection.localized
      ? languagesOf(
          collection.id,
          records.map((record) => record.translationGroupId)
        )
      : Promise.resolve(new Map<string, Record<string, string>>())
  ]);
  return {
    siteName: getConfiguredSiteDefinition().name,
    collection: describe(collection),
    locale,
    primaryLocale,
    locales,
    canPublish: access.canPublish,
    isAdmin: access.isAdmin,
    records: records.map((record) => ({
      id: record.id,
      title: record.title,
      slug: record.slug,
      tags: record.tags,
      status: record.status,
      lockVersion: record.lockVersion,
      updatedAt: record.updatedAt,
      needsReview: record.needsReview,
      translationStatus: record.translationStatus,
      live: published.has(record.id),
      languages: Object.keys(languages.get(record.translationGroupId) ?? {})
    })),
    error: result.ok ? undefined : result.message
  };
}

const contextOf = (event: AdminEvent) =>
  operationContextFromEditor(
    requireEditor(event.locals),
    event.getClientAddress()
  );

type AdminAccess = ReturnType<typeof requireEditor>;

const contextWith = (event: AdminEvent, access: AdminAccess) =>
  operationContextFromEditor(access, event.getClientAddress());

export function createAdminCollectionActions(
  registry: ServerOperationRegistry
) {
  return {
    move: async (event: AdminActionEvent) => {
      const context = contextOf(event);
      const collection = collectionFor(event.params.collection);
      const data = await event.request.formData();
      const id = String(data.get('id') ?? '');
      const direction = data.get('direction') === 'up' ? -1 : 1;
      const { locale } = await readingLocale(
        collection,
        event.url,
        String(data.get('locale') ?? '')
      );
      const listed = (await registry.invoke(
        ops.list,
        { collection: collection.id, locale },
        context
      )) as Result<CollectionRecord[]>;
      if (!listed.ok) return failure(listed);
      const order = [...listed.data];
      const index = order.findIndex((record) => record.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= order.length)
        return { success: true };
      [order[index], order[target]] = [order[target], order[index]];
      const result = (await registry.invoke(
        ops.reorder,
        {
          collection: collection.id,
          locale,
          items: order.map((record) => ({
            id: record.id,
            lockVersion: record.lockVersion
          }))
        },
        context
      )) as Result<unknown>;
      if (!result.ok) return failure(result);
      return { success: true, code: 'collections.reordered' };
    }
  };
}

/** The record id of the editor that creates a record on its first save. */
export const NEW_COLLECTION_RECORD = 'new';

export async function loadAdminCollectionRecord(
  event: AdminEvent,
  registry: ServerOperationRegistry
) {
  const access = requireEditor(event.locals);
  const collection = collectionFor(event.params.collection);
  if (event.params.id === NEW_COLLECTION_RECORD) {
    const { locale, locales } = await readingLocale(collection, event.url);
    return {
      siteName: getConfiguredSiteDefinition().name,
      collection: describe(collection),
      isNew: true,
      record: {
        id: NEW_COLLECTION_RECORD,
        locale,
        title: '',
        values: {},
        slug: null,
        tags: [],
        status: 'draft',
        lockVersion: 0,
        schemaVersion: collection.schemaVersion,
        sourceId: null,
        needsReview: false,
        translationStatus: 'current'
      },
      locales,
      translations: {},
      publication: null,
      canPublish: access.canPublish,
      isAdmin: access.isAdmin
    };
  }
  const result = (await registry.invoke(
    ops.read,
    { collection: collection.id, id: event.params.id },
    operationContextFromEditor(access, event.getClientAddress())
  )) as Result<CollectionRecord>;
  if (!result.ok) error(result.status === 404 ? 404 : 500, result.message);
  const record = result.data;
  const [locales, configuration, published, languages] = await Promise.all([
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration(),
    publicationsOf([record.id]),
    languagesOf(collection.id, [record.translationGroupId])
  ]);
  const publication = published.get(record.id);
  const translations = languages.get(record.translationGroupId) ?? {};
  return {
    siteName: getConfiguredSiteDefinition().name,
    collection: describe(collection),
    record,
    locales: collection.localized
      ? locales
      : locales.filter((item) => item.code === configuration.primaryLocale),
    translations,
    publication: publication
      ? {
          publishedAt: publication.publishedAt,
          href:
            publication.slug === null
              ? null
              : collectionRecordPath(
                  collection,
                  collection.localized
                    ? record.locale
                    : configuration.primaryLocale,
                  publication.slug
                )
        }
      : null,
    canPublish: access.canPublish,
    isAdmin: access.isAdmin
  };
}

/** The editable parts of a record from the editor form. */
function recordInput(collection: CollectionDefinition, data: FormData) {
  let values: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(String(data.get('values') ?? '{}')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      values = parsed as Record<string, unknown>;
  } catch {
    values = {};
  }
  const slug = String(data.get('slug') ?? '').trim();
  const tags = String(data.get('tags') ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  return {
    lockVersion: Number(data.get('lockVersion')),
    values,
    ...(collection.route ? { slug: slug || null } : {}),
    ...(collection.tags ? { tags } : {}),
    ...(data.get('markTranslationReviewed') === 'true'
      ? { markTranslationReviewed: true }
      : {})
  };
}

export function createAdminCollectionRecordActions(
  registry: ServerOperationRegistry
) {
  const write =
    (
      operation: typeof ops.update | typeof ops.publish,
      guard: (locals: App.Locals) => AdminAccess
    ) =>
    async (event: AdminActionEvent) => {
      const context = contextWith(event, guard(event.locals));
      const collection = collectionFor(event.params.collection);
      const data = await event.request.formData();
      const input = recordInput(collection, data);
      const creating = event.params.id === NEW_COLLECTION_RECORD;
      if (creating && operation !== ops.update)
        error(404, 'Save the record before publishing it.');
      // A new record is created by its first save, with every field at once,
      // so a collection's required fields never block creating it.
      const result = (await (creating
        ? registry.invoke(
            ops.create,
            {
              collection: collection.id,
              input: {
                locale: (await readingLocale(collection, event.url)).locale,
                values: input.values,
                ...(input.slug ? { slug: input.slug } : {}),
                ...(input.tags ? { tags: input.tags } : {})
              }
            },
            context
          )
        : registry.invoke(
            operation,
            { collection: collection.id, id: event.params.id, input },
            context
          ))) as Result<CollectionRecord>;
      if (!result.ok) {
        const refused = failure(result);
        return fail(refused.status, {
          ...refused.data,
          issues: collectionEditorIssues(collection.id, refused.data.issues)
        });
      }
      if (creating)
        redirect(303, `/admin/collections/${collection.id}/${result.data.id}`);
      return {
        success: true,
        code:
          operation === ops.publish
            ? 'collections.published'
            : 'collections.saved',
        record: result.data
      };
    };
  const locked =
    (
      operation: typeof ops.unpublish | typeof ops.remove,
      guard: (locals: App.Locals) => AdminAccess
    ) =>
    async (event: AdminActionEvent) => {
      const context = contextWith(event, guard(event.locals));
      const collection = collectionFor(event.params.collection);
      const data = await event.request.formData();
      const result = (await registry.invoke(
        operation,
        {
          collection: collection.id,
          id: event.params.id,
          lockVersion: Number(data.get('lockVersion'))
        },
        context
      )) as Result<CollectionRecord>;
      if (!result.ok) return failure(result);
      if (operation === ops.remove)
        redirect(303, `/admin/collections/${collection.id}`);
      return {
        success: true,
        code: 'collections.unpublished',
        record: result.data
      };
    };
  return {
    save: write(ops.update, requireEditor),
    publish: write(ops.publish, requirePublisher),
    unpublish: locked(ops.unpublish, requirePublisher),
    remove: locked(ops.remove, requireAdmin),
    translate: async (event: AdminActionEvent) => {
      const context = contextOf(event);
      const collection = collectionFor(event.params.collection);
      const data = await event.request.formData();
      const result = (await registry.invoke(
        ops.translate,
        {
          collection: collection.id,
          id: event.params.id,
          input: {
            locale: String(data.get('locale') ?? ''),
            sourceLockVersion: Number(data.get('sourceLockVersion'))
          }
        },
        context
      )) as Result<{ record: CollectionRecord }>;
      if (!result.ok) return failure(result);
      redirect(
        303,
        `/admin/collections/${collection.id}/${result.data.record.id}`
      );
    }
  };
}
