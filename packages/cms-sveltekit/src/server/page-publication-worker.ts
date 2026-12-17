import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  lt,
  lte,
  notInArray,
  or
} from 'drizzle-orm';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import { inlineWorkersActive } from '@carlinacms/sveltekit/server/site-workers';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  pagePublicationSchedules,
  pagePublications,
  pages,
  revisions
} from '@carlinacms/sveltekit/server/db/schema/core';
import type { ContentTypeLifecycle } from './content/content-type-lifecycle';
import { moduleOwnedPageKinds } from './content/page-kinds';
import {
  draftPageMediaReferences,
  publicationSnapshotMediaReferences,
  replacePageMediaUsages
} from './content/page-media-usages';

/** A claim older than this is taken over by another worker. */
const leaseMs = 15 * 60_000;

export interface PagePublicationWorkerOptions {
  workerId?: string;
  once?: boolean;
  pollMs?: number;
  signal?: AbortSignal;
  /** Hooks a module content type runs when a page of its kind publishes. */
  contentTypeLifecycle?: ContentTypeLifecycle;
  /** Close the database pool when the worker stops. Defaults to true. */
  closePool?: boolean;
}

function requireDatabase() {
  if (!db)
    throw new Error(
      'DATABASE_URL is required for the page publication worker.'
    );
  return db;
}

const due = (now: Date) =>
  and(
    isNull(pagePublicationSchedules.completedAt),
    isNull(pagePublicationSchedules.cancelledAt),
    lte(pagePublicationSchedules.publishAt, now),
    or(
      isNull(pagePublicationSchedules.claimedAt),
      lt(pagePublicationSchedules.claimedAt, new Date(now.getTime() - leaseMs))
    )
  );

/**
 * Claims the next due schedule of a core page kind. Module content types
 * (a News article) are left to the module's own worker.
 */
async function claimNext(workerId: string) {
  const database = requireDatabase();
  const now = new Date();
  const excluded = [...moduleOwnedPageKinds(getConfiguredCmsRegistry())];
  const [candidate] = await database
    .select({ id: pagePublicationSchedules.id })
    .from(pagePublicationSchedules)
    .innerJoin(pages, eq(pages.id, pagePublicationSchedules.pageId))
    .where(
      and(
        due(now),
        excluded.length ? notInArray(pages.kind, excluded) : undefined
      )
    )
    .orderBy(
      asc(pagePublicationSchedules.publishAt),
      asc(pagePublicationSchedules.id)
    )
    .limit(1);
  if (!candidate) return undefined;
  const claimed = await database
    .update(pagePublicationSchedules)
    .set({ claimedAt: now, claimedBy: workerId, error: null })
    .where(and(eq(pagePublicationSchedules.id, candidate.id), due(now)));
  return affectedRowCount(claimed) === 1 ? candidate.id : undefined;
}

class ScheduledPublicationError extends Error {}

async function publishClaimed(
  scheduleId: string,
  workerId: string,
  contentTypeLifecycle?: ContentTypeLifecycle
) {
  const database = requireDatabase();
  const now = new Date();
  await database.transaction(async (tx) => {
    const [discovered] = await tx
      .select({ pageId: pagePublicationSchedules.pageId })
      .from(pagePublicationSchedules)
      .where(eq(pagePublicationSchedules.id, scheduleId))
      .limit(1);
    if (!discovered) return;
    // Lock the page before the schedule, as manual publish and unpublish do.
    const [page] = await tx
      .select()
      .from(pages)
      .where(eq(pages.id, discovered.pageId))
      .limit(1)
      .for('update');
    if (!page)
      throw new ScheduledPublicationError(
        'The scheduled page no longer exists.'
      );
    const [owned] = await tx
      .select()
      .from(pagePublicationSchedules)
      .where(
        and(
          eq(pagePublicationSchedules.id, scheduleId),
          eq(pagePublicationSchedules.claimedBy, workerId),
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt)
        )
      )
      .limit(1)
      .for('update');
    // Cancelled, replaced or taken over since the claim: nothing to do.
    if (!owned) return;
    const rawSnapshot = fromJsonColumn<CorePageContent<string>>(owned.snapshot);
    // The address is the page's current one: a slug change after scheduling
    // must not publish the page at the address it left.
    const snapshot: CorePageContent<string> = {
      ...rawSnapshot,
      slug: page.slug,
      kind: page.kind,
      locale: page.locale,
      status: 'published',
      publishedAt: now.toISOString()
    };
    const newerDraftPreserved = page.lockVersion !== rawSnapshot.lockVersion;
    const [latest] = await tx
      .select({ revisionNumber: revisions.revisionNumber })
      .from(revisions)
      .where(
        and(eq(revisions.entityType, 'page'), eq(revisions.entityId, page.id))
      )
      .orderBy(desc(revisions.revisionNumber))
      .limit(1);
    await tx.insert(revisions).values({
      id: randomUUID(),
      entityType: 'page',
      entityId: page.id,
      locale: page.locale,
      revisionNumber: (latest?.revisionNumber ?? 0) + 1,
      snapshot,
      createdBy: owned.scheduledBy
    });
    await tx
      .insert(pagePublications)
      .values({
        id: randomUUID(),
        pageId: page.id,
        pageGroupId: page.pageGroupId,
        locale: page.locale,
        slug: page.slug,
        kind: page.kind,
        snapshot,
        publishedAt: now,
        publishedBy: owned.scheduledBy
      })
      .onDuplicateKeyUpdate({
        set: {
          pageGroupId: page.pageGroupId,
          locale: page.locale,
          slug: page.slug,
          kind: page.kind,
          snapshot,
          publishedAt: now,
          publishedBy: owned.scheduledBy
        }
      });
    if (newerDraftPreserved) {
      // The newer draft stays an unpublished draft over the new
      // publication, which marks the page live; its version is kept so the
      // editor holding it can still save. The page records when it was last
      // published, as a manual publish does.
      await tx
        .update(pages)
        .set({ publishedAt: now, publishedBy: owned.scheduledBy })
        .where(eq(pages.id, page.id));
    } else {
      const promoted = await tx
        .update(pages)
        .set({
          status: 'published',
          publishedAt: now,
          publishedBy: owned.scheduledBy,
          updatedAt: now,
          lockVersion: page.lockVersion + 1
        })
        .where(
          and(eq(pages.id, page.id), eq(pages.lockVersion, page.lockVersion))
        );
      if (affectedRowCount(promoted) !== 1)
        throw new ScheduledPublicationError(
          'The scheduled page changed while it was being published.'
        );
    }
    await tx
      .update(pagePublicationSchedules)
      .set({
        completedAt: now,
        claimedAt: null,
        claimedBy: null,
        error: null,
        updatedAt: now
      })
      .where(eq(pagePublicationSchedules.id, owned.id));
    const registry = getConfiguredCmsRegistry();
    const surfaces = registry.getEditableSurfacesFor('page', page.kind);
    await replacePageMediaUsages(tx, page.id, [
      draftPageMediaReferences(page, surfaces, registry.blocks),
      publicationSnapshotMediaReferences(snapshot, surfaces, registry.blocks)
    ]);
    await contentTypeLifecycle?.published({
      transaction: tx,
      page,
      occurredAt: now
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: owned.scheduledBy,
      action: 'page.scheduled-publish',
      entityType: 'page',
      entityId: page.id,
      payload: {
        scheduleId: owned.id,
        locale: page.locale,
        publishAt: owned.publishAt.toISOString(),
        workerId,
        newerDraftPreserved
      },
      ipAddress: 'worker'
    });
  });
}

/** Publishes every due schedule once and returns how many it published. */
export async function runPagePublicationCycle(
  workerId: string,
  options: Pick<
    PagePublicationWorkerOptions,
    'signal' | 'contentTypeLifecycle'
  > = {}
) {
  const database = requireDatabase();
  let processed = 0;
  for (;;) {
    if (options.signal?.aborted) break;
    const scheduleId = await claimNext(workerId);
    if (!scheduleId) break;
    try {
      await publishClaimed(scheduleId, workerId, options.contentTypeLifecycle);
      processed += 1;
    } catch (cause) {
      const message =
        cause instanceof ScheduledPublicationError
          ? cause.message
          : 'The scheduled publication failed; the worker will retry it.';
      // Leave the claim time in place so the lease, not this loop, decides
      // when it is tried again.
      await database
        .update(pagePublicationSchedules)
        .set({ claimedBy: null, error: message })
        .where(
          and(
            eq(pagePublicationSchedules.id, scheduleId),
            eq(pagePublicationSchedules.claimedBy, workerId)
          )
        );
      console.error(`Scheduled publication ${scheduleId} failed: ${message}`);
    }
  }
  return processed;
}

function waitForPoll(pollMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, pollMs);
    signal?.addEventListener('abort', finish, { once: true });
    if (signal?.aborted) finish();
  });
}

/** Polls for due schedules until stopped, or runs one cycle with `once`. */
export async function runPagePublicationWorker(
  options: PagePublicationWorkerOptions = {}
) {
  const workerId =
    options.workerId ??
    `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  const configuredPollMs =
    options.pollMs ?? Number(process.env.PUBLICATION_POLL_MS ?? 15_000);
  // Node fires a timer longer than its 32-bit limit after 1 ms, which would
  // turn an idle worker into a busy loop.
  const pollMs =
    Number.isFinite(configuredPollMs) && configuredPollMs <= 2_147_483_647
      ? Math.max(configuredPollMs, 1_000)
      : 15_000;
  const once = options.once ?? process.env.WORKER_ONCE === 'true';
  try {
    while (!options.signal?.aborted) {
      const processed = await runPagePublicationCycle(workerId, options);
      if (processed) console.log(`Published ${processed} scheduled page(s).`);
      if (once || options.signal?.aborted) break;
      await waitForPoll(pollMs, options.signal);
    }
  } finally {
    // Inline workers share the web process's pool, which outlives them.
    if ((options.closePool ?? true) && !inlineWorkersActive())
      await pool?.end();
  }
}
