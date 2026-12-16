import { and, asc, eq } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  collectionIdPattern,
  type CollectionDefinition
} from '@carlinacms/core/collections';
import type { StructuredReferenceValue } from '@carlinacms/core/editable-surfaces';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  collectionRecords,
  pagePublications,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';
import { storageLocale } from '@carlinacms/sveltekit/server/collections/paths';
import { pageReferenceable } from '@carlinacms/sveltekit/server/references';

/** A page or record a reference field can point to. */
export interface ReferenceTargetOption {
  readonly value: StructuredReferenceValue;
  readonly title: string;
  /** What the option is: `page`, or the collection's item label. */
  readonly group: string;
  /** Whether the target is live; an unpublished one renders nothing yet. */
  readonly published: boolean;
}

/** The most records offered per collection. */
const RECORD_OPTION_LIMIT = 500;

function requestedTargets(
  raw: string,
  registry: Pick<CmsRegistry, 'getCollection'>
) {
  let pages = false;
  const collections: CollectionDefinition[] = [];
  for (const part of raw.split(',')) {
    if (part === 'page') pages = true;
    else if (part.startsWith('record:')) {
      const id = part.slice('record:'.length);
      const collection = collectionIdPattern.test(id)
        ? registry.getCollection(id)
        : undefined;
      if (!collection) return undefined;
      if (!collections.includes(collection)) collections.push(collection);
    } else return undefined;
  }
  return pages || collections.length ? { pages, collections } : undefined;
}

/**
 * The pages and collection records of one language that a reference field
 * may name, for the editor's reference picker. Drafts are offered too: a
 * reference to one renders once it is published.
 */
export async function listReferenceTargets(
  event: { locals: App.Locals; url: URL },
  registry: Pick<
    CmsRegistry,
    'getCollection' | 'getContentType'
  > = getConfiguredCmsRegistry()
) {
  requireEditor(event.locals);
  const locale = event.url.searchParams.get('locale') ?? '';
  const targets = requestedTargets(
    event.url.searchParams.get('targets') ?? '',
    registry
  );
  if (!locale || !(await getSiteLocale(locale, { includeDrafts: true })))
    return Response.json(
      { message: 'Unknown configured locale.' },
      { status: 400 }
    );
  if (!targets)
    return Response.json(
      { message: 'Name the reference targets as page or record:<collection>.' },
      { status: 400 }
    );
  const options: ReferenceTargetOption[] = [];
  if (db) {
    const database = db;
    if (targets.pages) {
      // Pages a module routes itself (its articles, say) have paths only
      // that module knows, so they are not offered.
      const [rows, published] = await Promise.all([
        database
          .select({
            groupId: pages.pageGroupId,
            kind: pages.kind,
            h1: pages.h1,
            slug: pages.slug
          })
          .from(pages)
          .where(eq(pages.locale, locale)),
        database
          .select({ groupId: pagePublications.pageGroupId })
          .from(pagePublications)
          .where(eq(pagePublications.locale, locale))
      ]);
      const live = new Set(published.map((row) => row.groupId));
      for (const row of rows) {
        if (!row.groupId || !pageReferenceable(registry, row.kind)) continue;
        options.push({
          value: { type: 'page', id: row.groupId },
          title: row.h1 || row.slug || row.groupId,
          group: 'page',
          published: live.has(row.groupId)
        });
      }
    }
    const groups = await Promise.all(
      targets.collections.map(async (collection) => {
        const rows = await database
          .select({
            id: collectionRecords.translationGroupId,
            title: collectionRecords.title,
            status: collectionRecords.status
          })
          .from(collectionRecords)
          .where(
            and(
              eq(collectionRecords.collectionId, collection.id),
              eq(
                collectionRecords.locale,
                await storageLocale(collection, locale)
              )
            )
          )
          .orderBy(asc(collectionRecords.title))
          .limit(RECORD_OPTION_LIMIT);
        return rows.map((row): ReferenceTargetOption => ({
          value: { type: 'record', collection: collection.id, id: row.id },
          title: row.title,
          group: collection.itemLabel,
          published: row.status === 'published'
        }));
      })
    );
    options.push(...groups.flat());
  }
  options.sort(
    (left, right) =>
      left.group.localeCompare(right.group, locale) ||
      left.title.localeCompare(right.title, locale)
  );
  return Response.json({ options });
}
