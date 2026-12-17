import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';
import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
import type { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  mediaAssets,
  mediaUsages,
  pagePublicationSchedules,
  pagePublications
} from '@carlinacms/sveltekit/server/db/schema/core';
import { richTextMediaIds, richTextMediaReferences } from './media-references';
import {
  normalizeStructuredContent,
  structuredMediaReferences
} from './structured-content';
import { dataBlockMediaReferences } from './page-blocks';

type CoreTransaction = Parameters<
  NonNullable<typeof db>['transaction']
>[0] extends (transaction: infer T) => unknown
  ? T
  : never;

export type PageMediaUsageField = 'hero' | 'social' | 'structured' | 'body';

/** Media referenced by one version of a page: its draft or its publication. */
export interface PageMediaReferences {
  readonly hero: string | null;
  readonly social: string | null;
  readonly structured: readonly string[];
  readonly body: readonly string[];
}

export interface PageMediaUsageEntry {
  readonly mediaId: string;
  readonly field: PageMediaUsageField;
}

const mediaIdFromPath = (value: unknown, pattern: RegExp): string | null => {
  if (typeof value !== 'string') return null;
  return pattern.exec(value)?.[1] ?? null;
};

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** Media in stored structured content, or none when its shape is unknown. */
const structuredMediaIds = (
  value: unknown,
  surfaces: readonly EditableSurfaceDefinition[]
): string[] => {
  const payload = normalizeStructuredContent(value, surfaces);
  if (!record(payload?.surfaces)) return [];
  return structuredMediaReferences(payload, surfaces).map(
    (reference) => reference.mediaId
  );
};

const blockMediaIds = (
  bodyHtml: string,
  blocks: readonly BlockDefinition[]
): string[] =>
  blocks.length
    ? dataBlockMediaReferences(bodyHtml, {
        getBlockByKind: (kind) => blocks.find((block) => block.kind === kind)
      }).map((reference) => reference.mediaId)
    : [];

export function pageMediaReferences(input: {
  heroMediaId?: string | null;
  socialMediaId?: string | null;
  bodyHtml: string;
  structuredMediaIds?: readonly string[];
}): PageMediaReferences {
  return {
    hero: input.heroMediaId || null,
    social: input.socialMediaId || null,
    structured: [...new Set(input.structuredMediaIds ?? [])],
    body: richTextMediaIds(richTextMediaReferences(input.bodyHtml))
  };
}

/**
 * Reads the media a stored publication snapshot still serves. Snapshots are
 * the mapped page content, so hero and social images appear as delivery
 * paths rather than columns. Unknown or legacy shapes contribute nothing
 * instead of failing the write that protects the draft.
 */
export function publicationSnapshotMediaReferences(
  snapshot: unknown,
  surfaces: readonly EditableSurfaceDefinition[],
  blocks: readonly BlockDefinition[] = []
): PageMediaReferences {
  const page = record(snapshot);
  const seo = record(page?.seo);
  const bodyHtml = typeof page?.bodyHtml === 'string' ? page.bodyHtml : '';
  return pageMediaReferences({
    heroMediaId: mediaIdFromPath(page?.hero, /^\/media\/([^/?#]+)$/),
    socialMediaId: mediaIdFromPath(
      seo?.socialImage,
      /^\/media\/([^/?#]+)\/social\.jpg$/
    ),
    bodyHtml,
    structuredMediaIds: [
      ...structuredMediaIds(page?.structuredContent, surfaces),
      ...blockMediaIds(bodyHtml, blocks)
    ]
  });
}

/** Media referenced by a stored page draft row. */
export function draftPageMediaReferences(
  page: {
    heroMediaId: string | null;
    socialMediaId: string | null;
    bodyHtml: string;
    structuredContent: unknown;
  },
  surfaces: readonly EditableSurfaceDefinition[],
  blocks: readonly BlockDefinition[] = []
): PageMediaReferences {
  return pageMediaReferences({
    heroMediaId: page.heroMediaId,
    socialMediaId: page.socialMediaId,
    bodyHtml: page.bodyHtml,
    structuredMediaIds: [
      ...structuredMediaIds(fromJsonColumn(page.structuredContent), surfaces),
      ...blockMediaIds(page.bodyHtml, blocks)
    ]
  });
}

/**
 * One usage row per media item, across every supplied version. When the same
 * item fills several roles, the most specific role is recorded, in the order
 * hero, social, structured, body.
 */
export function pageMediaUsageEntries(
  versions: readonly (PageMediaReferences | null | undefined)[]
): PageMediaUsageEntry[] {
  const fields = new Map<string, PageMediaUsageField>();
  const rank: Record<PageMediaUsageField, number> = {
    hero: 0,
    social: 1,
    structured: 2,
    body: 3
  };
  const add = (mediaId: string | null, field: PageMediaUsageField) => {
    if (!mediaId) return;
    const current = fields.get(mediaId);
    if (!current || rank[field] < rank[current]) fields.set(mediaId, field);
  };
  for (const version of versions) {
    if (!version) continue;
    add(version.hero, 'hero');
    add(version.social, 'social');
    for (const mediaId of version.structured) add(mediaId, 'structured');
    for (const mediaId of version.body) add(mediaId, 'body');
  }
  return [...fields].map(([mediaId, field]) => ({ mediaId, field }));
}

/** Media served by the page's current publication, or null when it is not live. */
export async function publishedPageMediaReferences(
  tx: CoreTransaction,
  pageId: string,
  surfaces: readonly EditableSurfaceDefinition[],
  blocks: readonly BlockDefinition[] = []
): Promise<PageMediaReferences | null> {
  const [publication] = await tx
    .select({ snapshot: pagePublications.snapshot })
    .from(pagePublications)
    .where(eq(pagePublications.pageId, pageId))
    .limit(1);
  return publication
    ? publicationSnapshotMediaReferences(
        fromJsonColumn(publication.snapshot),
        surfaces,
        blocks
      )
    : null;
}

export interface PageMediaUsageReplacement {
  readonly entries: readonly PageMediaUsageEntry[];
  /** Referenced media that no longer exists, so it cannot be protected. */
  readonly missingMediaIds: readonly string[];
}

/**
 * Resolves the usage rows a page should have for the versions given, without
 * writing. Drafts are validated against the library before they are saved,
 * but a publication can still name media that was deleted before this
 * protection existed. Those references are reported rather than returned as
 * entries, because a usage row must point at an existing asset.
 */
export async function resolvePageMediaUsages(
  tx: CoreTransaction,
  versions: readonly (PageMediaReferences | null | undefined)[]
): Promise<PageMediaUsageReplacement> {
  const candidates = pageMediaUsageEntries(versions);
  const existing = candidates.length
    ? new Set(
        (
          await tx
            .select({ id: mediaAssets.id })
            .from(mediaAssets)
            .where(
              inArray(
                mediaAssets.id,
                candidates.map((entry) => entry.mediaId)
              )
            )
        ).map((asset) => asset.id)
      )
    : new Set<string>();
  return {
    entries: candidates.filter((entry) => existing.has(entry.mediaId)),
    missingMediaIds: candidates
      .filter((entry) => !existing.has(entry.mediaId))
      .map((entry) => entry.mediaId)
  };
}

/** Writes exactly these usage rows for a page, replacing its previous rows. */
export async function writePageMediaUsages(
  tx: CoreTransaction,
  pageId: string,
  entries: readonly PageMediaUsageEntry[]
): Promise<void> {
  await tx
    .delete(mediaUsages)
    .where(
      and(eq(mediaUsages.ownerType, 'page'), eq(mediaUsages.ownerId, pageId))
    );
  if (entries.length) {
    await tx.insert(mediaUsages).values(
      entries.map((entry) => ({
        id: randomUUID(),
        mediaId: entry.mediaId,
        ownerType: 'page',
        ownerId: pageId,
        field: entry.field
      }))
    );
  }
}

/**
 * The media a page's pending scheduled publication will show, or null when
 * nothing is scheduled. The snapshot is read with the surfaces and blocks of
 * the kind it records, as the scheduled version may predate later edits.
 */
export async function pendingScheduleMediaReferences(
  tx: CoreTransaction,
  pageId: string
): Promise<PageMediaReferences | null> {
  const [schedule] = await tx
    .select({ snapshot: pagePublicationSchedules.snapshot })
    .from(pagePublicationSchedules)
    .where(
      and(
        eq(pagePublicationSchedules.pageId, pageId),
        isNull(pagePublicationSchedules.completedAt),
        isNull(pagePublicationSchedules.cancelledAt)
      )
    )
    .limit(1)
    // A locking read sees the latest committed schedule, not the snapshot a
    // repeatable-read transaction began with. MariaDB has no FOR SHARE, and
    // callers hold the page lock, so the lock order stays page, then
    // schedule, as every schedule writer takes it.
    .for('update');
  if (!schedule) return null;
  const snapshot = fromJsonColumn(schedule.snapshot);
  const kind = record(snapshot)?.kind;
  const registry = getConfiguredCmsRegistry();
  return publicationSnapshotMediaReferences(
    snapshot,
    typeof kind === 'string'
      ? registry.getEditableSurfacesFor('page', kind)
      : [],
    registry.blocks
  );
}

/**
 * Replaces a page's usage rows with the union of the versions given. Writers
 * pass the draft and the live publication, so media that only the public page
 * still shows keeps its delete protection until that publication changes. A
 * pending scheduled publication is always included, so media it will show
 * cannot be deleted before it goes live.
 */
export async function replacePageMediaUsages(
  tx: CoreTransaction,
  pageId: string,
  versions: readonly (PageMediaReferences | null | undefined)[]
): Promise<PageMediaUsageReplacement> {
  const resolved = await resolvePageMediaUsages(tx, [
    ...versions,
    await pendingScheduleMediaReferences(tx, pageId)
  ]);
  await writePageMediaUsages(tx, pageId, resolved.entries);
  return resolved;
}
