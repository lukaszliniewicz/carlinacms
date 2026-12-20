/**
 * Collection records on the localized record store.
 *
 * Every declared collection gets one store over the two shared engine tables,
 * scoped to its id. The store owns locks, publication, revisions, translation
 * state, media usages and audit; this file supplies what a collection adds:
 * the payload shape, validation through the collection's synthetic surface,
 * the fixed title, slug and tag columns, and the publication projection that
 * public queries read.
 */
import {
  COLLECTION_REORDER_MAX_ITEMS,
  COLLECTION_TITLE_MAX_LENGTH,
  collectionPayload,
  collectionReferenceValues,
  collectionSlug,
  collectionSurface,
  isCollectionSlug,
  normalizeCollectionTags,
  validateCollectionValues,
  type CollectionDefinition
} from '@carlinacms/core/collections';
import {
  COLLECTION_RECORD_ENTITY_TYPE,
  collectionAuditActions
} from '@carlinacms/core/collection-operations';
import type {
  BlockDefinition,
  CmsRegistry
} from '@carlinacms/core/cms-registry';
import type { TranslationReviewPolicy } from '@carlinacms/core/content-types';
import {
  referenceKey,
  type StructuredReferenceValueAtPath
} from '@carlinacms/core/editable-surfaces';
import { fromJsonColumn } from '../db/json';
import { collectionPublications, collectionRecords } from '../db/schema/core';
import {
  mediaKind,
  normalizeStructuredContent,
  richTextSurfaceIssues,
  structuredMediaReferences
} from '../content/structured-content';
import { createLocalizedRecordStore } from '../records/store';
import type {
  LocalizedRecordFailure,
  LocalizedRecordInputContext,
  LocalizedRecordPatchResult,
  LocalizedRecordStore
} from '../records/types';

type CollectionRow = typeof collectionRecords.$inferSelect;

/** One collection record as staff, REST and MCP see it. */
export interface CollectionRecord {
  id: string;
  collection: string;
  locale: string;
  translationGroupId: string;
  sourceId?: string;
  status: 'draft' | 'published';
  slug: string | null;
  title: string;
  sortKey: number;
  tags: string[];
  schemaVersion: number;
  values: Record<string, unknown>;
  needsReview: boolean;
  translationStatus: 'current' | 'needs_review' | 'outdated';
  sourceContentHash?: string;
  lockVersion: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt: string;
}

interface StoredPayload {
  schemaVersion: number;
  values: Record<string, unknown>;
}

const failure = (
  status: LocalizedRecordFailure['status'],
  message: string,
  details?: Record<string, unknown>
): LocalizedRecordFailure => ({ ok: false, status, message, details });

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function storedPayload(value: unknown): StoredPayload {
  const payload = objectValue(fromJsonColumn<unknown>(value));
  return {
    schemaVersion:
      typeof payload?.schemaVersion === 'number' ? payload.schemaVersion : 1,
    values: objectValue(payload?.values) ?? {}
  };
}

function storedTags(value: unknown): string[] {
  const tags = fromJsonColumn<unknown>(value);
  return Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
}

function isoDate(value: unknown): string | undefined {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : undefined;
}

/** The reference values a record carries, with their structured field paths. */
export function collectionRecordReferenceValues(
  collection: CollectionDefinition,
  record: Pick<CollectionRecord, 'values' | 'schemaVersion'>
): readonly StructuredReferenceValueAtPath[] {
  return collectionReferenceValues(
    collection,
    record.values,
    record.schemaVersion
  );
}

export function collectionRecordFromRow(row: CollectionRow): CollectionRecord {
  const payload = storedPayload(row.payload);
  return {
    id: row.id,
    collection: row.collectionId,
    locale: row.locale,
    translationGroupId: row.translationGroupId,
    ...(row.sourceId ? { sourceId: row.sourceId } : {}),
    status: row.status === 'published' ? 'published' : 'draft',
    slug: row.slug ?? null,
    title: row.title,
    sortKey: row.sortKey,
    tags: storedTags(row.tags),
    schemaVersion: payload.schemaVersion,
    values: payload.values,
    needsReview: Boolean(row.needsReview),
    translationStatus:
      row.translationStatus === 'needs_review' ||
      row.translationStatus === 'outdated'
        ? row.translationStatus
        : 'current',
    ...(row.sourceContentHash
      ? { sourceContentHash: row.sourceContentHash }
      : {}),
    lockVersion: row.lockVersion,
    ...(row.createdBy ? { createdBy: row.createdBy } : {}),
    ...(isoDate(row.createdAt) ? { createdAt: isoDate(row.createdAt) } : {}),
    updatedAt: isoDate(row.updatedAt) ?? new Date(0).toISOString()
  };
}

/** The translatable content of a record, hashed for translation state. */
function translationSnapshot(record: CollectionRecord) {
  return {
    title: record.title,
    tags: record.tags,
    values: record.values
  };
}

function reviewGuidance(
  policy: TranslationReviewPolicy,
  hasWarnings: boolean,
  acknowledged: boolean
): string {
  if (!hasWarnings) return 'This translation is current and reviewed.';
  if (policy === 'open')
    return 'Review is optional. This translation can be published now.';
  if (policy === 'advisory')
    return acknowledged
      ? 'Review suggestions were acknowledged for this publication.'
      : 'Review is recommended. Confirm “publish anyway” to continue.';
  return 'Review is required. Mark this translation reviewed before publishing.';
}

const validationFailure = (
  message: string,
  details: Record<string, unknown>
): LocalizedRecordPatchResult => failure(400, message, details);

/**
 * Validate a record write and turn it into a column patch.
 *
 * `values` replaces the given top-level fields and keeps the others; a
 * `null` value removes an optional field. The merged values must satisfy
 * the collection's schema; publishing a routed record also needs a slug.
 */
async function recordPatch(
  collection: CollectionDefinition,
  blocks: readonly BlockDefinition[],
  input: Record<string, unknown>,
  current: CollectionRecord | undefined,
  context: LocalizedRecordInputContext<CollectionRecord>
): Promise<LocalizedRecordPatchResult> {
  const surface = collectionSurface(collection);
  const given = input.values === undefined ? {} : objectValue(input.values);
  if (!given) {
    return validationFailure('Send values as an object keyed by field path.', {
      code: 'collection.values_invalid',
      field: 'values'
    });
  }
  const merged: Record<string, unknown> = { ...(current?.values ?? {}) };
  for (const [path, value] of Object.entries(given)) {
    if (value === null) delete merged[path];
    else merged[path] = value;
  }
  const normalized = normalizeStructuredContent(
    collectionPayload(collection, merged),
    [surface]
  );
  const values =
    (normalized?.surfaces[surface.id]?.values as
      Record<string, unknown> | undefined) ?? merged;
  const validation = validateCollectionValues(collection, values, {
    mode: context.intent === 'publish' ? 'publish' : 'draft',
    actorRole: context.actor.isAdmin ? 'admin' : 'editor',
    ...(current ? { current: current.values } : {}),
    ...(context.source ? { source: context.source.values } : {})
  });
  // Rich text keeps to the blocks its field allows, as on pages.
  const valuesPrefix = `structuredContent.surfaces.${surface.id}.values.`;
  const blockIssues = richTextSurfaceIssues(
    collectionPayload(collection, values),
    [surface],
    blocks
  ).map((issue) => ({
    ...issue,
    path: issue.path.startsWith(valuesPrefix)
      ? issue.path.slice(valuesPrefix.length)
      : issue.path
  }));
  if (!validation.valid || blockIssues.length) {
    return validationFailure(
      'This item does not match its collection’s fields.',
      {
        code: 'collection.values_invalid',
        issues: [
          ...validation.issues.filter((issue) => issue.severity === 'error'),
          ...blockIssues
        ]
      }
    );
  }

  const rawTitle = values[collection.title];
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (!title || title.length > COLLECTION_TITLE_MAX_LENGTH) {
    return validationFailure(
      `Give the item a title of at most ${COLLECTION_TITLE_MAX_LENGTH} characters.`,
      {
        code: 'collection.title_invalid',
        field: collection.title,
        params: { maximum: COLLECTION_TITLE_MAX_LENGTH }
      }
    );
  }

  const surfacePayload = collectionPayload(collection, values);
  for (const reference of structuredMediaReferences(surfacePayload, [
    surface
  ])) {
    const asset = await context.mediaAsset(reference.mediaId);
    if (
      !asset ||
      (reference.acceptedKinds?.length &&
        !reference.acceptedKinds.includes(mediaKind(asset.mimeType)))
    ) {
      return validationFailure(
        'A media field references a missing or unsupported media item.',
        {
          code: 'collection.media_invalid',
          field: reference.path.slice(surface.id.length + 1)
        }
      );
    }
  }
  // Only references this write adds are checked: a target removed since
  // the record last saved stays a reference that resolves to null.
  const stored = new Set(
    (current ? collectionReferenceValues(collection, current.values) : []).map(
      (reference) => referenceKey(reference.value)
    )
  );
  const references = collectionReferenceValues(collection, values).filter(
    (reference) => !stored.has(referenceKey(reference.value))
  );
  if (references.length) {
    const missing = await context.findMissingReferences(
      references.map((reference) => reference.value)
    );
    if (missing.length) {
      const missingKeys = new Set(missing.map(referenceKey));
      const missingReference = references.find((reference) =>
        missingKeys.has(referenceKey(reference.value))
      );
      const field = missingReference
        ? missingReference.path.slice(surface.id.length + 1)
        : references[0].path.slice(surface.id.length + 1);
      return validationFailure(
        `Reference field ${field} points to a missing page or record.`,
        { code: 'reference_not_found', field, path: field }
      );
    }
  }

  let slug: string | null = current?.slug ?? null;
  if (input.slug !== undefined) {
    if (!collection.route) {
      if (input.slug !== null && input.slug !== '')
        return validationFailure(
          'This collection has no detail route, so its items take no slug.',
          { code: 'collection.slug_unsupported', field: 'slug' }
        );
      slug = null;
    } else if (input.slug === null || input.slug === '') {
      slug = null;
    } else if (isCollectionSlug(input.slug)) {
      slug = input.slug;
    } else {
      return validationFailure(
        'Use lower-case letters, digits and single hyphens for the slug.',
        { code: 'collection.slug_invalid', field: 'slug' }
      );
    }
  } else if (!current && collection.route) {
    slug = collectionSlug(title) || null;
  }
  if (context.intent === 'publish' && collection.route && !slug) {
    return validationFailure('Give the item a slug before publishing it.', {
      code: 'collection.slug_required',
      field: 'slug'
    });
  }

  let tags = current?.tags ?? [];
  if (input.tags !== undefined) {
    const normalizedTags = normalizeCollectionTags(input.tags);
    if (!normalizedTags) {
      return validationFailure(
        'Send tags as a list of at most 20 short labels.',
        { code: 'collection.tags_invalid', field: 'tags' }
      );
    }
    if (!collection.tags && normalizedTags.length) {
      return validationFailure('This collection does not use tags.', {
        code: 'collection.tags_unsupported',
        field: 'tags'
      });
    }
    tags = [...normalizedTags];
  }

  return {
    ok: true,
    patch: {
      title,
      slug,
      tags,
      payload: { schemaVersion: collection.schemaVersion, values }
    }
  };
}

const mediaPhases = { draft: ['draft'], published: ['published'] } as const;

/** Build the store of one collection over the shared engine tables. */
export function createCollectionRecordStore(
  collection: CollectionDefinition,
  /** The site's blocks, to hold rich text to the blocks a field allows. */
  blocks: readonly BlockDefinition[]
): LocalizedRecordStore<CollectionRecord> {
  const surface = collectionSurface(collection);
  return createLocalizedRecordStore<
    CollectionRecord,
    typeof collectionRecords,
    typeof collectionPublications
  >({
    entityType: COLLECTION_RECORD_ENTITY_TYPE,
    tables: {
      records: collectionRecords,
      publications: collectionPublications
    },
    columns: {
      id: collectionRecords.id,
      locale: collectionRecords.locale,
      status: collectionRecords.status,
      lockVersion: collectionRecords.lockVersion,
      createdAt: collectionRecords.createdAt,
      updatedAt: collectionRecords.updatedAt,
      translationGroupId: collectionRecords.translationGroupId,
      sourceId: collectionRecords.sourceId,
      needsReview: collectionRecords.needsReview,
      translationStatus: collectionRecords.translationStatus,
      sourceContentHash: collectionRecords.sourceContentHash,
      sourceSnapshot: collectionRecords.sourceSnapshot,
      sortOrder: collectionRecords.sortKey,
      createdBy: collectionRecords.createdBy
    },
    publicationColumns: {
      id: collectionPublications.id,
      recordId: collectionPublications.recordId,
      locale: collectionPublications.locale,
      snapshot: collectionPublications.snapshot,
      publishedAt: collectionPublications.publishedAt,
      publishedBy: collectionPublications.publishedBy
    },
    scope: {
      column: collectionRecords.collectionId,
      publicationColumn: collectionPublications.collectionId,
      value: collection.id,
      auditKey: 'collection'
    },
    slug: {
      column: collectionRecords.slug,
      publicationColumn: collectionPublications.slug
    },
    publicationProjection: (record) => ({
      slug: record.slug,
      title: record.title,
      tags: record.tags
    }),
    audit: {
      create: collectionAuditActions.create,
      translate: collectionAuditActions.translate,
      update: collectionAuditActions.update,
      publish: collectionAuditActions.publish,
      reorder: collectionAuditActions.reorder,
      remove: collectionAuditActions.remove,
      unpublish: collectionAuditActions.unpublish
    },
    fromRow: collectionRecordFromRow,
    // Column-keyed so a publication overlays its draft row; the order stays
    // live, so a reorder needs no new publication.
    publicationSnapshot: (_record, row) => ({
      slug: row.slug,
      title: row.title,
      tags: row.tags,
      payload: row.payload
    }),
    label: (record) => record.title,
    input: {
      create: (input, context) =>
        recordPatch(collection, blocks, input, undefined, context),
      update: (input, current, _row, context) =>
        recordPatch(collection, blocks, input, current, context)
    },
    translation: {
      snapshot: translationSnapshot,
      fieldsChanged: (before, after) =>
        JSON.stringify(translationSnapshot(before)) !==
        JSON.stringify(translationSnapshot(after)),
      copyForTranslation: (_source, row) => ({
        slug: row.slug,
        title: row.title,
        tags: row.tags,
        payload: row.payload
      }),
      newGroupId: (record) => record.translationGroupId,
      guidance: reviewGuidance
    },
    media: {
      fields: mediaPhases,
      references: (record, phase) =>
        structuredMediaReferences(
          collectionPayload(collection, record.values, record.schemaVersion),
          [surface]
        ).map((reference) => ({ mediaId: reference.mediaId, field: phase }))
    },
    creation: {
      primaryLocaleOnly: true,
      identity: (id) => ({ translationGroupId: id }),
      // A reorder sends the whole list, so a manual list stays within what
      // one reorder may carry.
      ...(collection.ordering === 'manual'
        ? { maxPerLocale: COLLECTION_REORDER_MAX_ITEMS }
        : {})
    },
    // Public collection reads are not cached, so there is nothing to drop.
    invalidate: () => undefined
  });
}

/**
 * The stores of one registry's collections, built on first use. An unknown
 * collection has no store.
 */
export function createCollectionStores(
  registry: Pick<CmsRegistry, 'getCollection' | 'blocks'>
) {
  const stores = new Map<string, LocalizedRecordStore<CollectionRecord>>();
  return (
    collectionId: string
  ):
    | {
        collection: CollectionDefinition;
        store: LocalizedRecordStore<CollectionRecord>;
      }
    | undefined => {
    const collection = registry.getCollection(collectionId);
    if (!collection) return undefined;
    let store = stores.get(collection.id);
    if (!store) {
      store = createCollectionRecordStore(collection, registry.blocks);
      stores.set(collection.id, store);
    }
    return { collection, store };
  };
}
