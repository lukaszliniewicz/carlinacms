/**
 * Structured reference targets: existence checks for write paths and public
 * resolution of published pages and collection records.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { CollectionDefinition } from '@carlinacms/core/collections';
import {
  isStructuredReferenceValue,
  referenceKey,
  type ResolvedReference,
  type StructuredReferenceValue
} from '@carlinacms/core/editable-surfaces';
import { db } from './db';
import { fromJsonColumn } from './db/json';
import {
  collectionPublications,
  collectionRecords,
  pageGroups,
  pagePublications
} from './db/schema/core';
import { getSiteLocale } from './locale';
import { collectionRecordPath, storageLocale } from './collections/paths';

type Database = NonNullable<typeof db>;
type ReferenceTransaction = Parameters<Database['transaction']>[0] extends (
  transaction: infer T
) => unknown
  ? T
  : never;
type ReferenceRun = Database | ReferenceTransaction;

export interface LocatedReferenceValue {
  readonly path: string;
  readonly value: StructuredReferenceValue;
}

function uniqueReferences(
  values: readonly StructuredReferenceValue[]
): StructuredReferenceValue[] {
  const seen = new Set<string>();
  const unique: StructuredReferenceValue[] = [];
  for (const value of values) {
    if (!isStructuredReferenceValue(value)) continue;
    const key = referenceKey(value);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(
      value.type === 'page'
        ? { type: 'page', id: value.id }
        : { type: 'record', collection: value.collection, id: value.id }
    );
  }
  return unique;
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Whether pages of a kind can be referenced: those the engine routes at
 * `/<locale>/<slug>`, not a module's own content types with their own routes.
 */
export function pageReferenceable(
  registry: Partial<Pick<CmsRegistry, 'getContentType'>>,
  kind: string
): boolean {
  return !registry.getContentType?.(kind)?.routeContributionId;
}

function pageSnapshotTitle(snapshot: Record<string, unknown>): string {
  if (typeof snapshot.h1 === 'string' && snapshot.h1.trim()) {
    return snapshot.h1;
  }
  const seo = objectValue(snapshot.seo);
  if (typeof seo?.title === 'string' && seo.title.trim()) {
    return seo.title;
  }
  return typeof snapshot.title === 'string' ? snapshot.title : '';
}

/**
 * Reference values whose page group or collection record does not exist.
 * One query per value type, batched with `inArray`.
 */
export async function findMissingReferences(
  run: ReferenceRun,
  values: readonly StructuredReferenceValue[]
): Promise<StructuredReferenceValue[]> {
  const unique = uniqueReferences(values);
  if (!unique.length) return [];
  const missingKeys = new Set<string>();
  const pageValues = unique.filter(
    (value): value is Extract<StructuredReferenceValue, { type: 'page' }> =>
      value.type === 'page'
  );
  const recordValues = unique.filter(
    (value): value is Extract<StructuredReferenceValue, { type: 'record' }> =>
      value.type === 'record'
  );
  await Promise.all([
    (async () => {
      if (!pageValues.length) return;
      const rows = await run
        .select({ id: pageGroups.id })
        .from(pageGroups)
        .where(
          inArray(pageGroups.id, [
            ...new Set(pageValues.map((value) => value.id))
          ])
        );
      const found = new Set(rows.map((row) => row.id));
      for (const value of pageValues) {
        if (!found.has(value.id)) missingKeys.add(referenceKey(value));
      }
    })(),
    (async () => {
      if (!recordValues.length) return;
      const rows = await run
        .select({
          collectionId: collectionRecords.collectionId,
          translationGroupId: collectionRecords.translationGroupId
        })
        .from(collectionRecords)
        .where(
          and(
            inArray(collectionRecords.collectionId, [
              ...new Set(recordValues.map((value) => value.collection))
            ]),
            inArray(collectionRecords.translationGroupId, [
              ...new Set(recordValues.map((value) => value.id))
            ])
          )
        );
      const found = new Set(
        rows.map((row) => `${row.collectionId}\u0000${row.translationGroupId}`)
      );
      for (const value of recordValues) {
        if (!found.has(`${value.collection}\u0000${value.id}`)) {
          missingKeys.add(referenceKey(value));
        }
      }
    })()
  ]);
  return unique.filter((value) => missingKeys.has(referenceKey(value)));
}

/**
 * The first located reference value whose target is missing, if any. Values
 * in `kept`, which the stored content already holds, are not checked again:
 * a target removed since stays a dangling reference that resolves to null,
 * and never blocks a save that does not touch it.
 */
export async function findFirstMissingReference(
  run: ReferenceRun,
  entries: readonly LocatedReferenceValue[],
  kept: readonly StructuredReferenceValue[] = []
): Promise<LocatedReferenceValue | undefined> {
  const keptKeys = new Set(
    kept.filter(isStructuredReferenceValue).map(referenceKey)
  );
  const added = entries.filter(
    (entry) => !keptKeys.has(referenceKey(entry.value))
  );
  if (!added.length) return undefined;
  const missing = await findMissingReferences(
    run,
    added.map((entry) => entry.value)
  );
  if (!missing.length) return undefined;
  const keys = new Set(missing.map(referenceKey));
  return added.find((entry) => keys.has(referenceKey(entry.value)));
}

/**
 * Published targets for reference values in one reading locale, keyed by
 * `referenceKey`. Pages resolve in their reading locale; collection records
 * resolve in the collection's storage locale, with the path in the reading
 * locale. Unpublished, deleted or inactive-locale targets resolve to null.
 */
export async function resolveReferences(
  values: readonly StructuredReferenceValue[],
  locale: string,
  registry: Pick<CmsRegistry, 'getCollection'> &
    Partial<Pick<CmsRegistry, 'getContentType'>> = getConfiguredCmsRegistry()
): Promise<Record<string, ResolvedReference | null>> {
  const unique = uniqueReferences(values);
  const resolved: Record<string, ResolvedReference | null> = {};
  for (const value of unique) resolved[referenceKey(value)] = null;
  if (!unique.length) return resolved;
  const active = await getSiteLocale(locale);
  if (!active || !db) return resolved;
  const readingLocale = active.code;
  const database = db;
  const pageIds = [
    ...new Set(
      unique
        .filter(
          (value): value is { readonly type: 'page'; readonly id: string } =>
            value.type === 'page'
        )
        .map((value) => value.id)
    )
  ];
  const recordValues = unique.filter(
    (
      value
    ): value is {
      readonly type: 'record';
      readonly collection: string;
      readonly id: string;
    } => value.type === 'record'
  );
  const collections = new Map<string, CollectionDefinition>();
  const storageLocales = new Map<string, string>();
  await Promise.all(
    [...new Set(recordValues.map((value) => value.collection))].map(
      async (collectionId) => {
        const collection = registry.getCollection(collectionId);
        if (!collection) return;
        collections.set(collectionId, collection);
        storageLocales.set(
          collectionId,
          await storageLocale(collection, readingLocale)
        );
      }
    )
  );
  const validRecords = recordValues.filter((value) =>
    collections.has(value.collection)
  );
  const [pageRows, recordRows] = await Promise.all([
    pageIds.length
      ? database
          .select({
            pageGroupId: pagePublications.pageGroupId,
            locale: pagePublications.locale,
            slug: pagePublications.slug,
            snapshot: pagePublications.snapshot
          })
          .from(pagePublications)
          .where(
            and(
              inArray(pagePublications.pageGroupId, pageIds),
              eq(pagePublications.locale, readingLocale)
            )
          )
      : Promise.resolve([]),
    validRecords.length
      ? database
          .select({
            collectionId: collectionPublications.collectionId,
            translationGroupId: collectionRecords.translationGroupId,
            locale: collectionPublications.locale,
            slug: collectionPublications.slug,
            title: collectionPublications.title
          })
          .from(collectionPublications)
          .innerJoin(
            collectionRecords,
            eq(collectionRecords.id, collectionPublications.recordId)
          )
          .where(
            and(
              inArray(collectionPublications.collectionId, [
                ...new Set(validRecords.map((value) => value.collection))
              ]),
              inArray(collectionRecords.translationGroupId, [
                ...new Set(validRecords.map((value) => value.id))
              ]),
              inArray(collectionPublications.locale, [
                ...new Set(
                  validRecords.map((value) =>
                    storageLocales.get(value.collection)!
                  )
                )
              ])
            )
          )
      : Promise.resolve([])
  ]);
  for (const row of pageRows) {
    const snapshot = objectValue(fromJsonColumn<unknown>(row.snapshot)) ?? {};
    if (
      typeof snapshot.kind === 'string' &&
      !pageReferenceable(registry, snapshot.kind)
    )
      continue;
    const title = pageSnapshotTitle(snapshot);
    const href =
      typeof snapshot.href === 'string' && snapshot.href
        ? snapshot.href
        : `/${readingLocale}${row.slug ? `/${row.slug}` : ''}`;
    resolved[`page:${row.pageGroupId}`] = { type: 'page', title, href };
  }
  for (const row of recordRows) {
    const expectedLocale = storageLocales.get(row.collectionId);
    if (!expectedLocale || row.locale !== expectedLocale) continue;
    const collection = collections.get(row.collectionId);
    if (!collection) continue;
    const key = `record:${row.collectionId}:${row.translationGroupId}`;
    if (!(key in resolved)) continue;
    resolved[key] = {
      type: 'record',
      title: row.title,
      href: collectionRecordPath(collection, readingLocale, row.slug) ?? ''
    };
  }
  return resolved;
}
