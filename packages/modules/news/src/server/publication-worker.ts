import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { CorePageContent } from '@carlinacms/core/content-types';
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
import { contentEntries } from './db-schema';

const leaseMs = 15 * 60_000;

export interface NewsPublicationWorkerOptions {
  workerId?: string;
  once?: boolean;
  pollMs?: number;
  signal?: AbortSignal;
  /**
   * Close the database pool when the worker stops. Defaults to true; pass
   * false where the pool outlives the worker, as inline workers do.
   */
  closePool?: boolean;
}

function requireDatabase() {
  if (!db)
    throw new Error(
      'DATABASE_URL is required for the News publication worker.'
    );
  return db;
}

async function claimNext(workerId: string) {
  const database = requireDatabase();
  const now = new Date();
  const staleAt = new Date(now.getTime() - leaseMs);
  const [candidate] = await database
    .select()
    .from(pagePublicationSchedules)
    .where(
      and(
        isNull(pagePublicationSchedules.completedAt),
        isNull(pagePublicationSchedules.cancelledAt),
        lte(pagePublicationSchedules.publishAt, now),
        // Core pages share the schedule table and have their own worker.
        sql`exists (select 1 from ${pages} where ${pages.id} = ${pagePublicationSchedules.pageId} and ${pages.kind} = ${'article'})`,
        or(
          isNull(pagePublicationSchedules.claimedAt),
          lt(pagePublicationSchedules.claimedAt, staleAt)
        )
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
    .set({
      claimedAt: now,
      claimedBy: workerId,
      error: null
    })
    .where(
      and(
        eq(pagePublicationSchedules.id, candidate.id),
        isNull(pagePublicationSchedules.completedAt),
        isNull(pagePublicationSchedules.cancelledAt),
        or(
          isNull(pagePublicationSchedules.claimedAt),
          lt(pagePublicationSchedules.claimedAt, staleAt)
        )
      )
    );
  return affectedRowCount(claimed) === 1
    ? { ...candidate, claimedAt: now, claimedBy: workerId }
    : undefined;
}

async function publish(
  schedule: NonNullable<Awaited<ReturnType<typeof claimNext>>>,
  workerId: string
) {
  const database = requireDatabase();
  const now = new Date();
  await database.transaction(async (tx) => {
    // The page is locked before its schedule, in the order every page
    // writer uses, so a manual publish that cancels the schedule cannot
    // deadlock with this one.
    const [page] = await tx
      .select()
      .from(pages)
      .where(and(eq(pages.id, schedule.pageId), eq(pages.kind, 'article')))
      .limit(1)
      .for('update');
    const [owned] = await tx
      .select()
      .from(pagePublicationSchedules)
      .where(
        and(
          eq(pagePublicationSchedules.id, schedule.id),
          eq(pagePublicationSchedules.claimedBy, workerId),
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt)
        )
      )
      .limit(1)
      .for('update');
    if (!owned) return;
    if (!page) throw new Error('The scheduled article no longer exists.');
    const rawSnapshot = fromJsonColumn<CorePageContent<'article'>>(
      owned.snapshot
    );
    const snapshot: CorePageContent<'article'> = {
      ...rawSnapshot,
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
      locale: snapshot.locale,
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
        locale: snapshot.locale,
        slug: snapshot.slug,
        kind: snapshot.kind,
        snapshot,
        publishedAt: now,
        publishedBy: owned.scheduledBy
      })
      .onDuplicateKeyUpdate({
        set: {
          pageGroupId: page.pageGroupId,
          locale: snapshot.locale,
          slug: snapshot.slug,
          kind: snapshot.kind,
          snapshot,
          publishedAt: now,
          publishedBy: owned.scheduledBy
        }
      });
    if (!newerDraftPreserved) {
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
      if (affectedRowCount(promoted) !== 1) {
        throw new Error(
          'The scheduled article changed while it was being published.'
        );
      }
    }
    await tx
      .update(contentEntries)
      .set({
        firstPublishedAt: sql`coalesce(${contentEntries.firstPublishedAt}, ${now})`,
        updatedAt: now
      })
      .where(eq(contentEntries.pageGroupId, page.pageGroupId));
    await tx
      .update(pagePublicationSchedules)
      .set({
        completedAt: now,
        claimedAt: null,
        claimedBy: null,
        error: null
      })
      .where(eq(pagePublicationSchedules.id, owned.id));
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: owned.scheduledBy,
      action: 'article.scheduled-publish',
      entityType: 'article',
      entityId: page.id,
      payload: {
        scheduleId: owned.id,
        locale: snapshot.locale,
        publishAt: owned.publishAt.toISOString(),
        workerId,
        newerDraftPreserved
      },
      ipAddress: 'worker'
    });
  });
}

export async function runNewsPublicationCycle(
  workerId: string,
  signal?: AbortSignal
) {
  const database = requireDatabase();
  let processed = 0;
  for (;;) {
    if (signal?.aborted) break;
    const schedule = await claimNext(workerId);
    if (!schedule) break;
    try {
      await publish(schedule, workerId);
      processed += 1;
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message.slice(0, 2_000)
          : 'Unknown scheduled publication error';
      await database
        .update(pagePublicationSchedules)
        .set({
          claimedAt: new Date(),
          claimedBy: null,
          error: message
        })
        .where(
          and(
            eq(pagePublicationSchedules.id, schedule.id),
            eq(pagePublicationSchedules.claimedBy, workerId)
          )
        );
      console.error(`Scheduled publication ${schedule.id} failed: ${message}`);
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

export async function runNewsPublicationWorker(
  options: NewsPublicationWorkerOptions = {}
) {
  const workerId =
    options.workerId ??
    `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  const configuredPollMs =
    options.pollMs ?? Number(process.env.PUBLICATION_POLL_MS ?? 15_000);
  const pollMs = Number.isFinite(configuredPollMs)
    ? Math.max(configuredPollMs, 1_000)
    : 15_000;
  const once = options.once ?? process.env.WORKER_ONCE === 'true';
  try {
    while (!options.signal?.aborted) {
      const processed = await runNewsPublicationCycle(workerId, options.signal);
      if (processed)
        console.log(`Published ${processed} scheduled article(s).`);
      if (once || options.signal?.aborted) break;
      await waitForPoll(pollMs, options.signal);
    }
  } finally {
    // Inline workers share the web process's pool, which outlives them.
    if ((options.closePool ?? true) && !inlineWorkersActive())
      await pool?.end();
  }
}
