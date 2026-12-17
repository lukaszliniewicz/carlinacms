/**
 * Public reads of collection records: list and detail loaders and the
 * sitemap runtime.
 *
 * Every read comes from the publication table, so drafts never reach a
 * visitor. Records are returned as an explicit public shape: the
 * public-readable values with media decorated for rendering, and no lock
 * versions, review state or source snapshots.
 */
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type {
  ApplicationModuleRuntime,
  SitemapEntry
} from '@carlinacms/core/application-runtime';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  COLLECTION_LIST_MAX_PAGE_SIZE,
  collectionReferenceValues,
  collectionSurface,
  type CollectionDefinition
} from '@carlinacms/core/collections';
import {
  isStructuredReferenceValue,
  normalizeReferenceValue,
  projectStructuredContent,
  referenceKey,
  type EditableFieldDefinition,
  type ResolvedReference
} from '@carlinacms/core/editable-surfaces';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';
import { db } from '../db';
import { fromJsonColumn } from '../db/json';
import { collectionPublications, collectionRecords } from '../db/schema/core';
import { getSiteLocale, getSiteLocales } from '../locale';
import { normalizeStructuredContent } from '../content/structured-content';
import { resolveResponsiveImageSource } from '../responsive-media';
import { resolveReferences } from '../references';
import { collectionRecordPath, storageLocale } from './paths';

export { collectionRecordPath, storageLocale } from './paths';

/** A published collection record as a public page renders it. */
export interface PublicCollectionRecord {
  id: string;
  collection: string;
  locale: string;
  slug: string | null;
  /** The detail route path, or null when the collection has no route. */
  href: string | null;
  title: string;
  tags: string[];
  /**
   * Public-readable field values keyed by path. A media value carries a
   * `source` with its responsive candidates.
   */
  values: Record<string, unknown>;
  /**
   * Published targets of the record's reference values in the reading
   * locale, keyed by `referenceKey`.
   */
  references: Readonly<Record<string, ResolvedReference | null>>;
  publishedAt: string;
  firstPublishedAt: string;
}

export interface PublicCollectionList {
  collection: string;
  locale: string;
  items: PublicCollectionRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PublicCollectionListOptions {
  /** Only records carrying this tag (compared in lower case). */
  tag?: string;
  /** 1-based page; defaults to 1. */
  page?: number;
  /** Defaults to 20, at most 100. */
  pageSize?: number;
}

export interface PublicCollectionDetail {
  record: PublicCollectionRecord;
  /** The same record in the other active languages, with their paths. */
  alternates: Array<{ locale: string; href: string }>;
  /** The canonical path: the primary locale's for a collection that is not localized. */
  canonical: string;
}

type PublicationRow = typeof collectionPublications.$inferSelect;

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : new Date(0).toISOString();
}

/** The keys a stored object value of each kind may carry. */
const objectKeys: Partial<
  Record<EditableFieldDefinition['kind'], readonly string[]>
> = {
  link: ['href', 'label'],
  media: ['mediaId', 'mediaKind', 'alt', 'decorative', 'focalX', 'focalY']
};

/**
 * A stored value in the shape its field's current kind takes, or undefined.
 * Objects keep only their kind's keys, so a value stored under an earlier
 * kind carries nothing the projection never saw.
 */
function fitting(field: EditableFieldDefinition, value: unknown): unknown {
  switch (field.kind) {
    case 'text':
    case 'rich-text':
    case 'enum':
      return typeof value === 'string' ? value : undefined;
    case 'number':
      return typeof value === 'number' ? value : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'collection':
      return Array.isArray(value) ? value : undefined;
    case 'link':
    case 'media': {
      const object = objectValue(value);
      const required = field.kind === 'link' ? 'href' : 'mediaId';
      if (typeof object?.[required] !== 'string') return undefined;
      return Object.fromEntries(
        Object.entries(object).filter(([key]) =>
          objectKeys[field.kind]!.includes(key)
        )
      );
    }
    case 'reference': {
      const reference = normalizeReferenceValue(value);
      return reference && isStructuredReferenceValue(reference)
        ? reference
        : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Only the values that match their field's current kind, item fields
 * included: a value stored under an earlier kind (an array where the field
 * is now text, say) could otherwise carry fields the projection never saw.
 */
function keepFitting(
  fields: readonly EditableFieldDefinition[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const field of fields) {
    const value = fitting(field, values[field.path]);
    if (value === undefined) continue;
    kept[field.path] =
      field.kind === 'collection' && Array.isArray(value)
        ? value.flatMap((entry) => {
            const item = objectValue(entry);
            return item && typeof item.id === 'string'
              ? [
                  {
                    id: item.id,
                    ...keepFitting(
                      field.fields as readonly EditableFieldDefinition[],
                      item
                    )
                  }
                ]
              : [];
          })
        : value;
  }
  return kept;
}

async function decorateMedia(
  collection: CollectionDefinition,
  values: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const decorated: Record<string, unknown> = { ...values };
  const decorate = async (value: unknown) => {
    const media = objectValue(value);
    if (typeof media?.mediaId !== 'string') return value;
    const source: ResponsiveImageSource | undefined =
      await resolveResponsiveImageSource(`/media/${media.mediaId}`);
    return source ? { ...media, source } : media;
  };
  for (const field of collection.fields) {
    const value = decorated[field.path];
    if (value === undefined) continue;
    if (field.kind === 'media') {
      decorated[field.path] = await decorate(value);
    } else if (field.kind === 'collection' && Array.isArray(value)) {
      const mediaPaths = field.fields
        .filter((item) => item.kind === 'media')
        .map((item) => item.path);
      if (!mediaPaths.length) continue;
      decorated[field.path] = await Promise.all(
        value.map(async (entry) => {
          const item = objectValue(entry);
          if (!item) return entry;
          const next = { ...item };
          for (const path of mediaPaths)
            next[path] = await decorate(item[path]);
          return next;
        })
      );
    }
  }
  return decorated;
}

async function publicRecord(
  collection: CollectionDefinition,
  readingLocale: string,
  row: PublicationRow
): Promise<Omit<PublicCollectionRecord, 'references'>> {
  const surface = collectionSurface(collection);
  const snapshot = objectValue(fromJsonColumn<unknown>(row.snapshot)) ?? {};
  const payload = objectValue(fromJsonColumn<unknown>(snapshot.payload)) ?? {};
  const values = objectValue(payload.values) ?? {};
  // Re-sanitise rich text and keep only fields a visitor may read, so a
  // field that changed kind or permission since publication cannot leak.
  const normalized = normalizeStructuredContent(
    {
      formatVersion: 1,
      surfaces: {
        [surface.id]: {
          schemaVersion: Number(payload.schemaVersion ?? 1),
          values
        }
      }
    },
    [surface]
  );
  const projected =
    projectStructuredContent(normalized, [surface], 'public')?.surfaces[
      surface.id
    ]?.values ?? {};
  const tags = fromJsonColumn<unknown>(row.tags);
  return {
    id: row.recordId,
    collection: collection.id,
    locale: readingLocale,
    slug: row.slug ?? null,
    href: collectionRecordPath(collection, readingLocale, row.slug),
    title: row.title,
    tags: Array.isArray(tags)
      ? tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
    values: await decorateMedia(
      collection,
      keepFitting(collection.fields, projected)
    ),
    publishedAt: isoDate(row.publishedAt),
    firstPublishedAt: isoDate(row.firstPublishedAt)
  };
}

async function attachReferences(
  collection: CollectionDefinition,
  locale: string,
  records: readonly Omit<PublicCollectionRecord, 'references'>[],
  registry: Pick<CmsRegistry, 'getCollection'>
): Promise<PublicCollectionRecord[]> {
  if (!records.length) return [];
  const located = records.map((record) =>
    collectionReferenceValues(collection, record.values)
  );
  const values = located.flatMap((entries) =>
    entries.map((entry) => entry.value)
  );
  const resolved = values.length
    ? await resolveReferences(values, locale, registry)
    : {};
  return records.map((record, index) => {
    const references: Record<string, ResolvedReference | null> = {};
    for (const entry of located[index]) {
      const key = referenceKey(entry.value);
      references[key] = resolved[key] ?? null;
    }
    return { ...record, references: Object.freeze(references) };
  });
}

function registryOf(registry?: Pick<CmsRegistry, 'getCollection'>) {
  return registry ?? getConfiguredCmsRegistry();
}

/**
 * One page of a collection's published records in a locale, in the
 * collection's order. Answers `undefined` for an unknown collection or a
 * locale that is not active.
 */
export async function loadCollectionList(
  collectionId: string,
  requestedLocale: string,
  options: PublicCollectionListOptions = {},
  registry?: Pick<CmsRegistry, 'getCollection'>
): Promise<PublicCollectionList | undefined> {
  const cmsRegistry = registryOf(registry);
  const collection = cmsRegistry.getCollection(collectionId);
  const site = collection && (await getSiteLocale(requestedLocale));
  if (!collection || !site) return undefined;
  const locale = site.code;
  const pageSize = Math.min(
    Math.max(Math.trunc(options.pageSize ?? 20), 1),
    COLLECTION_LIST_MAX_PAGE_SIZE
  );
  const page = Math.max(Math.trunc(options.page ?? 1), 1);
  // Past this the offset leaves the integers the database accepts.
  if (!Number.isSafeInteger(page * pageSize)) return undefined;
  if (!db)
    return {
      collection: collection.id,
      locale,
      items: [],
      total: 0,
      page,
      pageSize
    };
  const stored = await storageLocale(collection, locale);
  const tag = options.tag?.trim().toLowerCase();
  const where = and(
    eq(collectionPublications.collectionId, collection.id),
    eq(collectionPublications.locale, stored),
    tag
      ? sql`JSON_CONTAINS(${collectionPublications.tags}, JSON_QUOTE(${tag}))`
      : undefined
  );
  const order =
    collection.ordering === 'newest'
      ? [
          desc(collectionPublications.firstPublishedAt),
          asc(collectionPublications.id)
        ]
      : collection.ordering === 'title'
        ? [asc(collectionPublications.title), asc(collectionPublications.id)]
        : [asc(collectionRecords.sortKey), asc(collectionPublications.id)];
  const [rows, [totals]] = await Promise.all([
    db
      .select({ publication: collectionPublications })
      .from(collectionPublications)
      .innerJoin(
        collectionRecords,
        eq(collectionRecords.id, collectionPublications.recordId)
      )
      .where(where)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(collectionPublications).where(where)
  ]);
  const records = await Promise.all(
    rows.map((row) => publicRecord(collection, locale, row.publication))
  );
  return {
    collection: collection.id,
    locale,
    items: await attachReferences(collection, locale, records, cmsRegistry),
    total: Number(totals?.total ?? 0),
    page,
    pageSize
  };
}

/**
 * One published record by slug, with its alternates in the other active
 * languages. Answers `undefined` when nothing is published there.
 */
export async function loadCollectionRecord(
  collectionId: string,
  requestedLocale: string,
  slug: string,
  registry?: Pick<CmsRegistry, 'getCollection'>
): Promise<PublicCollectionDetail | undefined> {
  const cmsRegistry = registryOf(registry);
  const collection = cmsRegistry.getCollection(collectionId);
  const site = collection && db && (await getSiteLocale(requestedLocale));
  if (!collection || !db || !site) return undefined;
  const locale = site.code;
  const stored = await storageLocale(collection, locale);
  const [found] = await db
    .select({
      publication: collectionPublications,
      groupId: collectionRecords.translationGroupId
    })
    .from(collectionPublications)
    .innerJoin(
      collectionRecords,
      eq(collectionRecords.id, collectionPublications.recordId)
    )
    .where(
      and(
        eq(collectionPublications.collectionId, collection.id),
        eq(collectionPublications.locale, stored),
        eq(collectionPublications.slug, slug)
      )
    )
    .limit(1);
  if (!found) return undefined;
  const [record] = await attachReferences(
    collection,
    locale,
    [await publicRecord(collection, locale, found.publication)],
    cmsRegistry
  );
  if (!collection.localized) {
    return {
      record,
      alternates: [],
      canonical: collectionRecordPath(collection, stored, slug) ?? ''
    };
  }
  const activeLocales = (await getSiteLocales()).map((item) => item.code);
  const variants = await db
    .select({
      locale: collectionPublications.locale,
      slug: collectionPublications.slug
    })
    .from(collectionPublications)
    .innerJoin(
      collectionRecords,
      eq(collectionRecords.id, collectionPublications.recordId)
    )
    .where(
      and(
        eq(collectionPublications.collectionId, collection.id),
        eq(collectionRecords.translationGroupId, found.groupId),
        inArray(collectionPublications.locale, activeLocales)
      )
    );
  const alternates = variants.flatMap((variant) => {
    const href = collectionRecordPath(collection, variant.locale, variant.slug);
    return href ? [{ locale: variant.locale, href }] : [];
  });
  return {
    record,
    alternates,
    canonical: record.href ?? ''
  };
}

/** Sitemap entries for the published records of every routed collection. */
async function collectionSitemapEntries(
  registry: Pick<CmsRegistry, 'collections'>
): Promise<SitemapEntry[]> {
  const routed = registry.collections.filter((item) => item.route);
  if (!routed.length || !db) return [];
  const activeLocales = (await getSiteLocales()).map((item) => item.code);
  if (!activeLocales.length) return [];
  const rows = await db
    .select({
      collection: collectionPublications.collectionId,
      locale: collectionPublications.locale,
      slug: collectionPublications.slug,
      publishedAt: collectionPublications.publishedAt,
      groupId: collectionRecords.translationGroupId
    })
    .from(collectionPublications)
    .innerJoin(
      collectionRecords,
      eq(collectionRecords.id, collectionPublications.recordId)
    )
    .where(
      and(
        inArray(
          collectionPublications.collectionId,
          routed.map((item) => item.id)
        ),
        inArray(collectionPublications.locale, activeLocales)
      )
    );
  const byId = new Map(routed.map((item) => [item.id, item]));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.collection}\n${row.groupId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return rows.flatMap((row) => {
    const collection = byId.get(row.collection);
    const location =
      collection && collectionRecordPath(collection, row.locale, row.slug);
    if (!collection || !location) return [];
    const alternates = collection.localized
      ? (groups.get(`${row.collection}\n${row.groupId}`) ?? []).flatMap(
          (variant) => {
            const href = collectionRecordPath(
              collection,
              variant.locale,
              variant.slug
            );
            return href ? [{ locale: variant.locale, location: href }] : [];
          }
        )
      : undefined;
    return [
      {
        location,
        lastModified: isoDate(row.publishedAt).slice(0, 10),
        ...(alternates?.length ? { alternates } : {})
      }
    ];
  });
}

/**
 * The application runtime that contributes collection records to the
 * sitemap and the public path list. A site adds it to
 * `createApplicationRuntime`.
 */
export function createCollectionsRuntime(
  registry?: Pick<CmsRegistry, 'collections'>
): ApplicationModuleRuntime {
  const resolve = () => registry ?? getConfiguredCmsRegistry();
  return {
    moduleId: 'core.collections',
    sitemapEntries: () => collectionSitemapEntries(resolve()),
    publicPaths: async () =>
      (await collectionSitemapEntries(resolve())).map((entry) => entry.location)
  };
}
