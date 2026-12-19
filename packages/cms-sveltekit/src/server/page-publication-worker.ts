import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql
} from 'drizzle-orm';
import type {
  CorePageContent,
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import { NamedLockTimeoutError } from '@carlinacms/sveltekit/server/db/named-lock';
import { inlineWorkersActive } from '@carlinacms/sveltekit/server/site-workers';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  pagePublicationSchedules,
  pagePublications,
  pages,
  revisions,
  siteConfiguration,
  workerHeartbeats
} from '@carlinacms/sveltekit/server/db/schema/core';
import { normalizeTranslationReviewPolicy } from '@carlinacms/sveltekit/server/locale';
import type { ContentTypeLifecycle } from './content/content-type-lifecycle';
import { moduleOwnedPageKinds } from './content/page-kinds';
import { redirectHidingPage } from './content/page-slug-service';
import { redirectGuardedTransaction } from './content/redirect-lock';
import {
  draftPageMediaReferences,
  publicationSnapshotMediaReferences,
  replacePageMediaUsages
} from './content/page-media-usages';
import {
  evaluateTranslationReview,
  markTranslationMetadataOutdated
} from './content/translation-metadata';

/** A claim older than this is taken over by another worker. */
const leaseMs = 15 * 60_000;

/**
 * Which schedules a worker publishes. The core worker takes every page kind
 * that no module content type owns; a module's worker names its own kinds.
 */
export interface PagePublicationScope {
  /** The page kinds to publish. Omitted: every kind not owned by a module. */
  readonly kinds?: readonly string[];
  /** The heartbeat queue name. Default `publication`. */
  readonly queue?: string;
  /** Audit naming for a published schedule. Default `page.scheduled-publish` on `page`. */
  readonly audit?: { readonly action: string; readonly entityType: string };
  /** Hooks a module content type runs when a page of its kind publishes. */
  readonly contentTypeLifecycle?: ContentTypeLifecycle;
}

export interface PagePublicationWorkerOptions extends PagePublicationScope {
  workerId?: string;
  once?: boolean;
  pollMs?: number;
  signal?: AbortSignal;
  /** Close the database pool when the worker stops. Defaults to true. */
  closePool?: boolean;
  /** Where the worker runs, as its heartbeat reports it. Default `process`. */
  runtime?: 'inline' | 'process';
}

/** How often a worker polls by default. */
export const defaultPublicationPollMs = 15_000;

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

function kindFilter(scope: PagePublicationScope) {
  if (scope.kinds) return inArray(pages.kind, [...scope.kinds]);
  const excluded = [...moduleOwnedPageKinds(getConfiguredCmsRegistry())];
  return excluded.length ? notInArray(pages.kind, excluded) : undefined;
}

/** Claims the next due schedule in the worker's scope. */
async function claimNext(workerId: string, scope: PagePublicationScope) {
  const database = requireDatabase();
  const now = new Date();
  const [candidate] = await database
    .select({ id: pagePublicationSchedules.id })
    .from(pagePublicationSchedules)
    .innerJoin(pages, eq(pages.id, pagePublicationSchedules.pageId))
    .where(and(due(now), kindFilter(scope)))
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

/**
 * Each read sees what committed before it, so the source a translation is
 * checked against and its latest revision are current once the lock is held.
 */
const readCommitted = { isolationLevel: 'read committed' } as const;

async function publishClaimed(
  scheduleId: string,
  workerId: string,
  scope: PagePublicationScope
) {
  // Publishing decides on redirects, so it takes the lock redirect writers do.
  await redirectGuardedTransaction(
    true,
    async (tx) => {
      const [discovered] = await tx
        .select({ pageId: pagePublicationSchedules.pageId })
        .from(pagePublicationSchedules)
        .where(eq(pagePublicationSchedules.id, scheduleId))
        .limit(1);
      if (!discovered) return;
      const [target] = await tx
        .select({ sourcePageId: pages.sourcePageId })
        .from(pages)
        .where(eq(pages.id, discovered.pageId))
        .limit(1);
      // Lock order matches every page writer: a translation's source, then the
      // page, then its schedule.
      const [source] = target?.sourcePageId
        ? await tx
            .select()
            .from(pages)
            .where(eq(pages.id, target.sourcePageId))
            .limit(1)
            .for('update')
        : [];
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
      if (scope.kinds && !scope.kinds.includes(page.kind))
        throw new ScheduledPublicationError(
          'The scheduled page changed kind and belongs to another worker.'
        );
      const registry = getConfiguredCmsRegistry();
      const surfaces = registry.getEditableSurfacesFor('page', page.kind);
      const rawSnapshot = fromJsonColumn<CorePageContent<string>>(
        owned.snapshot
      );

      // A translation is held to the review policy when it publishes, not only
      // when it was scheduled: its source may have changed in between.
      let latestSourceRevision: number | undefined;
      if (page.sourcePageId) {
        if (!source || source.id !== page.sourcePageId)
          throw new ScheduledPublicationError(
            'The source of this translation no longer exists.'
          );
        const [configuration] = await tx
          .select({
            translationReviewPolicy: siteConfiguration.translationReviewPolicy
          })
          .from(siteConfiguration)
          .where(eq(siteConfiguration.id, 'site'))
          .limit(1);
        // The scheduled units are compared with the source as it is now: a
        // unit reviewed when it was scheduled is outdated if its source changed.
        const current = markTranslationMetadataOutdated(
          source,
          rawSnapshot,
          fromJsonColumn<TranslationBlockState | null>(
            rawSnapshot.translationBlockState ?? null
          ),
          fromJsonColumn<TranslationFieldState | null>(
            rawSnapshot.translationFieldState ?? null
          ),
          surfaces
        );
        const review = evaluateTranslationReview(
          source,
          rawSnapshot,
          current.blocks,
          current.fields,
          normalizeTranslationReviewPolicy(
            configuration?.translationReviewPolicy
          ),
          owned.reviewAcknowledged,
          surfaces
        );
        if (!review.canPublish)
          throw new ScheduledPublicationError(
            `Translation review blocks this publication: ${review.guidance}`
          );
        const [sourceRevision] = await tx
          .select({ revisionNumber: revisions.revisionNumber })
          .from(revisions)
          .where(
            and(
              eq(revisions.entityType, 'page'),
              eq(revisions.entityId, source.id)
            )
          )
          .orderBy(desc(revisions.revisionNumber))
          .limit(1);
        latestSourceRevision = sourceRevision?.revisionNumber;
      }

      // A redirect added from the address since scheduling would hide the
      // page once live: the schedule waits, with the reason, until it goes.
      const hidden = await redirectHidingPage(tx, page);
      if (hidden)
        throw new ScheduledPublicationError(
          `An active redirect leaves from ${hidden.path}, so the page could not be reached there. Remove the redirect or change the page address.`
        );

      // Recorded once the guard is held and the page is known publishable, so
      // a wait for the guard does not age the publication time or the hook's
      // occurredAt. One timestamp runs through every row below.
      const now = new Date();

      // The address is the page's current one: a slug change after scheduling
      // must not publish the page at the address it left.
      const snapshot: CorePageContent<string> = {
        ...rawSnapshot,
        slug: page.slug,
        kind: page.kind,
        locale: page.locale,
        status: 'published',
        publishedAt: now.toISOString(),
        ...(latestSourceRevision !== undefined
          ? { sourceRevisionNumber: latestSourceRevision }
          : {})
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
            lockVersion: page.lockVersion + 1,
            // As a manual publish does, the translation now follows the
            // source revision it was published against.
            ...(latestSourceRevision !== undefined
              ? { sourceRevisionNumber: latestSourceRevision }
              : {})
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
          version: sql`${pagePublicationSchedules.version} + 1`,
          updatedAt: now
        })
        .where(eq(pagePublicationSchedules.id, owned.id));
      await replacePageMediaUsages(tx, page.id, [
        draftPageMediaReferences(page, surfaces, registry.blocks),
        publicationSnapshotMediaReferences(snapshot, surfaces, registry.blocks)
      ]);
      await scope.contentTypeLifecycle?.published({
        transaction: tx,
        page,
        occurredAt: now
      });
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: owned.scheduledBy,
        action: scope.audit?.action ?? 'page.scheduled-publish',
        entityType: scope.audit?.entityType ?? 'page',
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
    },
    readCommitted
  );
}

/** Publishes every due schedule in scope once and returns how many it published. */
export async function runPagePublicationCycle(
  workerId: string,
  options: PagePublicationScope & { readonly signal?: AbortSignal } = {}
) {
  const database = requireDatabase();
  let processed = 0;
  for (;;) {
    if (options.signal?.aborted) break;
    const scheduleId = await claimNext(workerId, options);
    if (!scheduleId) break;
    try {
      await publishClaimed(scheduleId, workerId, options);
      processed += 1;
    } catch (cause) {
      if (cause instanceof NamedLockTimeoutError) {
        // Another writer held the redirect guard for the whole timeout, so the
        // publication never began. Hand the claim back at once and let the
        // next poll retry it, instead of leaving it to the 15-minute lease.
        await database
          .update(pagePublicationSchedules)
          .set({ claimedAt: null, claimedBy: null, error: null })
          .where(
            and(
              eq(pagePublicationSchedules.id, scheduleId),
              eq(pagePublicationSchedules.claimedBy, workerId)
            )
          );
        console.error(
          `Scheduled publication ${scheduleId} found the redirect guard busy; retrying on the next poll.`
        );
        break;
      }
      const message =
        cause instanceof ScheduledPublicationError
          ? cause.message
          : 'The scheduled publication failed; the worker will retry it.';
      // Leave the claim time in place so the lease, not this loop, decides
      // when it is tried again.
      await database
        .update(pagePublicationSchedules)
        .set({ claimedBy: null, error: message.slice(0, 2_000) })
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

/** Records that a worker of `queue` polled just now. */
export async function recordWorkerHeartbeat(
  queue: string,
  workerId: string,
  runtime: 'inline' | 'process',
  at = new Date()
) {
  const database = requireDatabase();
  const id = workerId.slice(0, 80);
  await database
    .insert(workerHeartbeats)
    .values({ queue, workerId: id, runtime, seenAt: at })
    .onDuplicateKeyUpdate({ set: { workerId: id, runtime, seenAt: at } });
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

/** The poll interval in force: an option, `PUBLICATION_POLL_MS`, or 15 s. */
export function publicationPollMs(configured?: number) {
  const value =
    configured ??
    Number(process.env.PUBLICATION_POLL_MS ?? defaultPublicationPollMs);
  // Node fires a timer longer than its 32-bit limit after 1 ms, which would
  // turn an idle worker into a busy loop.
  return Number.isFinite(value) && value <= 2_147_483_647
    ? Math.max(value, 1_000)
    : defaultPublicationPollMs;
}

/** Polls for due schedules until stopped, or runs one cycle with `once`. */
export async function runPagePublicationWorker(
  options: PagePublicationWorkerOptions = {}
) {
  const workerId =
    options.workerId ??
    `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  const pollMs = publicationPollMs(options.pollMs);
  const once = options.once ?? process.env.WORKER_ONCE === 'true';
  const queue = options.queue ?? 'publication';
  try {
    while (!options.signal?.aborted) {
      await recordWorkerHeartbeat(
        queue,
        workerId,
        options.runtime ?? 'process'
      );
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
