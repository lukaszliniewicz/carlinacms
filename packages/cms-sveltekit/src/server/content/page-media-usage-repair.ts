import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  auditEvents,
  mediaUsages,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  draftPageMediaReferences,
  pendingScheduleMediaReferences,
  publishedPageMediaReferences,
  resolvePageMediaUsages,
  writePageMediaUsages
} from './page-media-usages';

export interface PageMediaUsageRepairReport {
  readonly dryRun: boolean;
  readonly pagesScanned: number;
  readonly pagesChanged: number;
  readonly usagesAdded: number;
  readonly usagesRemoved: number;
  /** Media a draft or live publication names but the library no longer has. */
  readonly missingMedia: readonly { pageId: string; mediaId: string }[];
  readonly missingMediaTotal: number;
}

export type PageMediaUsageRepairResult =
  | { ok: true; status: 200; data: PageMediaUsageRepairReport }
  | {
      ok: false;
      status: 403 | 503;
      message: string;
      details?: Record<string, unknown>;
    };

const pageBatchSize = 100;
const reportedMissingLimit = 100;

const usageKey = (usage: { mediaId: string; field: string }) =>
  `${usage.mediaId}\u0000${usage.field}`;

/**
 * Data repair for sites whose usage rows were written before publications
 * counted: recomputes every page's usages as its draft plus its live
 * publication. Each page is repaired in its own short transaction under the
 * same row lock the page writers take, so it can run on a live site.
 */
export async function repairPageMediaUsages(
  input: { dryRun?: boolean },
  actor: SiteActor
): Promise<PageMediaUsageRepairResult> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to repair media usage.'
    };
  const database = db;
  const registry = getConfiguredCmsRegistry();
  const dryRun = input.dryRun ?? false;
  let pagesScanned = 0;
  let pagesChanged = 0;
  let usagesAdded = 0;
  let usagesRemoved = 0;
  let missingMediaTotal = 0;
  const missingMedia: { pageId: string; mediaId: string }[] = [];

  let cursor: string | undefined;
  for (;;) {
    const batch = await database
      .select({ id: pages.id })
      .from(pages)
      .where(cursor ? gt(pages.id, cursor) : undefined)
      .orderBy(asc(pages.id))
      .limit(pageBatchSize);
    if (!batch.length) break;
    for (const { id } of batch) {
      await database.transaction(async (tx) => {
        const [page] = await tx
          .select()
          .from(pages)
          .where(eq(pages.id, id))
          .limit(1)
          .for('update');
        if (!page) return;
        pagesScanned += 1;
        const surfaces = registry.getEditableSurfacesFor('page', page.kind);
        const resolved = await resolvePageMediaUsages(tx, [
          draftPageMediaReferences(page, surfaces, registry.blocks),
          await publishedPageMediaReferences(
            tx,
            page.id,
            surfaces,
            registry.blocks
          ),
          await pendingScheduleMediaReferences(tx, page.id)
        ]);
        missingMediaTotal += resolved.missingMediaIds.length;
        for (const mediaId of resolved.missingMediaIds) {
          if (missingMedia.length < reportedMissingLimit)
            missingMedia.push({ pageId: page.id, mediaId });
        }
        const current = await tx
          .select({ mediaId: mediaUsages.mediaId, field: mediaUsages.field })
          .from(mediaUsages)
          .where(
            and(
              eq(mediaUsages.ownerType, 'page'),
              eq(mediaUsages.ownerId, page.id)
            )
          );
        const expectedKeys = new Set(resolved.entries.map(usageKey));
        const currentKeys = current.map(usageKey);
        const added = [...expectedKeys].filter(
          (key) => !currentKeys.includes(key)
        ).length;
        // Duplicate rows for one key are stale too, so count every surplus row.
        const kept = new Set<string>();
        const removed = currentKeys.filter((key) => {
          if (!expectedKeys.has(key) || kept.has(key)) return true;
          kept.add(key);
          return false;
        }).length;
        if (!added && !removed) return;
        pagesChanged += 1;
        usagesAdded += added;
        usagesRemoved += removed;
        if (!dryRun) await writePageMediaUsages(tx, page.id, resolved.entries);
      });
    }
    cursor = batch[batch.length - 1]?.id;
  }

  const report: PageMediaUsageRepairReport = {
    dryRun,
    pagesScanned,
    pagesChanged,
    usagesAdded,
    usagesRemoved,
    missingMedia,
    missingMediaTotal
  };
  if (!dryRun) {
    await database.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'maintenance.page-media-usages.repair',
      entityType: 'site',
      entityId: null,
      payload: {
        pagesScanned,
        pagesChanged,
        usagesAdded,
        usagesRemoved,
        missingMediaTotal,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId
      },
      ipAddress: actor.ipAddress
    });
  }
  return { ok: true, status: 200, data: report };
}
