import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql
} from 'drizzle-orm';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  mediaAssets,
  mediaJobs,
  navigationItems,
  pagePublicationSchedules,
  pagePublications,
  pages,
  redirects,
  siteSettings,
  workerHeartbeats
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getLocaleActivationReadiness,
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { serverCacheSize } from '@carlinacms/sveltekit/server/server-cache';
import {
  describeSiteBaselineGaps,
  getSiteBaselineStatus
} from '@carlinacms/sveltekit/server/site-baseline';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { structuredLinks } from '@carlinacms/sveltekit/server/content/structured-content';
import { moduleOwnedPageKinds } from '@carlinacms/sveltekit/server/content/page-kinds';
import type { StructuredContentPayload } from '@carlinacms/core/editable-surfaces';

type MaintenanceResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      details?: Record<string, unknown>;
    };

type LinkReference = {
  href: string;
  sourceType: 'page' | 'navigation' | 'redirect' | 'site_settings';
  sourceId: string;
  locale?: string;
  field: string;
};

type AuditCursor = { createdAt: string; id: string };

const encodeCursor = (cursor: AuditCursor) =>
  Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');

const decodeCursor = (value?: string): AuditCursor | null => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    ) as Partial<AuditCursor>;
    const createdAt = new Date(String(parsed.createdAt ?? ''));
    return parsed.id && Number.isFinite(createdAt.getTime())
      ? { createdAt: createdAt.toISOString(), id: String(parsed.id) }
      : null;
  } catch {
    return null;
  }
};

const numberValue = (value: unknown) => Number(value ?? 0);

/**
 * A publication worker polls every 15 seconds by default and records a
 * heartbeat each time; one silent for longer than this is taken as stopped.
 */
export const workerHeartbeatStaleMs = 2 * 60_000;

export async function getMaintenanceStatus(
  options: { includeReadiness?: boolean } = {}
): Promise<MaintenanceResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 15 * 60_000);
  const startedAt = performance.now();
  const baseline = await getSiteBaselineStatus();
  const baselineGaps = baseline ? describeSiteBaselineGaps(baseline) : [];
  if (baseline && !baseline.ready) {
    // The remaining checks read the configuration and languages this site
    // does not have yet; report the one thing to fix instead.
    return {
      ok: true,
      status: 200,
      data: {
        checkedAt: now.toISOString(),
        status: 'unavailable',
        issues: [
          `The site is not set up: it is missing ${baselineGaps.join(', ')}. Run ${baseline.command} after applying migrations.`
        ],
        baseline,
        database: {
          configured: true,
          reachable: true,
          queryLatencyMs: Math.round((performance.now() - startedAt) * 10) / 10
        }
      }
    };
  }

  const [
    mediaStates,
    staleMediaJobs,
    publicationStates,
    overduePublications,
    translationStates,
    pageStates,
    pendingCredit,
    recentAudits,
    locales,
    configuration,
    heartbeats
  ] = await Promise.all([
    db
      .select({ status: mediaJobs.status, total: count() })
      .from(mediaJobs)
      .groupBy(mediaJobs.status),
    db
      .select({ total: count() })
      .from(mediaJobs)
      .where(
        and(
          eq(mediaJobs.status, 'processing'),
          or(isNull(mediaJobs.lockedAt), lt(mediaJobs.lockedAt, staleBefore))
        )
      ),
    db
      .select({
        pending: sql<number>`sum(case when ${pagePublicationSchedules.completedAt} is null and ${pagePublicationSchedules.cancelledAt} is null then 1 else 0 end)`,
        failed: sql<number>`sum(case when ${pagePublicationSchedules.completedAt} is null and ${pagePublicationSchedules.cancelledAt} is null and ${pagePublicationSchedules.error} is not null then 1 else 0 end)`,
        completed: sql<number>`sum(case when ${pagePublicationSchedules.completedAt} is not null then 1 else 0 end)`,
        cancelled: sql<number>`sum(case when ${pagePublicationSchedules.cancelledAt} is not null then 1 else 0 end)`
      })
      .from(pagePublicationSchedules),
    db
      .select({ total: count() })
      .from(pagePublicationSchedules)
      .where(
        and(
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt),
          lte(pagePublicationSchedules.publishAt, now),
          or(
            isNull(pagePublicationSchedules.claimedAt),
            lt(pagePublicationSchedules.claimedAt, staleBefore)
          )
        )
      ),
    db
      .select({ status: pages.translationStatus, total: count() })
      .from(pages)
      .groupBy(pages.translationStatus),
    db
      .select({ status: pages.status, total: count() })
      .from(pages)
      .groupBy(pages.status),
    db
      .select({ total: count() })
      .from(mediaAssets)
      .where(eq(mediaAssets.creditPending, true)),
    db
      .select({ total: count() })
      .from(auditEvents)
      .where(
        gte(auditEvents.createdAt, new Date(now.getTime() - 24 * 60 * 60_000))
      ),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration(),
    db.select().from(workerHeartbeats).orderBy(asc(workerHeartbeats.queue))
  ]);

  const readiness =
    options.includeReadiness === false
      ? undefined
      : await Promise.all(
          locales.map(async (locale) => ({
            locale: locale.code,
            status: locale.status,
            ...(await getLocaleActivationReadiness(locale.code))
          }))
        );
  const media = Object.fromEntries(
    mediaStates.map((item) => [item.status, numberValue(item.total)])
  );
  const translations = Object.fromEntries(
    translationStates.map((item) => [item.status, numberValue(item.total)])
  );
  const pageStatus = Object.fromEntries(
    pageStates.map((item) => [item.status, numberValue(item.total)])
  );
  const schedules = publicationStates[0] ?? {
    pending: 0,
    failed: 0,
    completed: 0,
    cancelled: 0
  };
  const failedMedia = numberValue(media.failed);
  const staleMedia = numberValue(staleMediaJobs[0]?.total);
  const overdueSchedules = numberValue(overduePublications[0]?.total);
  const failedSchedules = numberValue(schedules.failed);
  const pendingSchedules = numberValue(schedules.pending);
  // The core worker publishes the kinds no module owns; a module's worker
  // (News) reports under its own queue.
  const moduleKinds = [...moduleOwnedPageKinds(getConfiguredCmsRegistry())];
  const [corePending] = pendingSchedules
    ? await db
        .select({ total: count() })
        .from(pagePublicationSchedules)
        .innerJoin(pages, eq(pages.id, pagePublicationSchedules.pageId))
        .where(
          and(
            isNull(pagePublicationSchedules.completedAt),
            isNull(pagePublicationSchedules.cancelledAt),
            ...(moduleKinds.length ? [notInArray(pages.kind, moduleKinds)] : [])
          )
        )
    : [];
  const pendingCoreSchedules = numberValue(corePending?.total);
  const workerReports = heartbeats.map((heartbeat) => ({
    queue: heartbeat.queue,
    runtime: heartbeat.runtime,
    workerId: heartbeat.workerId,
    lastSeenAt: heartbeat.seenAt.toISOString(),
    running:
      now.getTime() - heartbeat.seenAt.getTime() <= workerHeartbeatStaleMs
  }));
  const publicationWorkerRunning = workerReports.some(
    (report) => report.queue === 'publication' && report.running
  );
  const issues = [
    ...(baseline && baselineGaps.length
      ? [
          `Part of the site setup is missing: ${baselineGaps.join(', ')}. Run ${baseline.command}.`
        ]
      : []),
    ...(failedMedia
      ? [
          `${failedMedia} media processing job${failedMedia === 1 ? '' : 's'} failed.`
        ]
      : []),
    ...(staleMedia
      ? [
          `${staleMedia} media processing lease${staleMedia === 1 ? '' : 's'} appears stale.`
        ]
      : []),
    ...(failedSchedules
      ? [
          `${failedSchedules} scheduled publication${failedSchedules === 1 ? '' : 's'} reported an error.`
        ]
      : []),
    ...(overdueSchedules
      ? [
          `${overdueSchedules} scheduled publication${overdueSchedules === 1 ? '' : 's'} is overdue and available to a worker.`
        ]
      : []),
    // Only a site that schedules pages needs the worker to run.
    ...(pendingCoreSchedules && !publicationWorkerRunning
      ? [
          `No page publication worker has reported in the last ${workerHeartbeatStaleMs / 60_000} minutes, and ${pendingCoreSchedules} scheduled publication${pendingCoreSchedules === 1 ? ' is' : 's are'} waiting. Run pnpm publication:worker, or inline workers in the web process.`
        ]
      : [])
  ];

  return {
    ok: true,
    status: 200,
    data: {
      checkedAt: now.toISOString(),
      status: issues.length ? 'degraded' : 'healthy',
      issues,
      ...(baseline ? { baseline } : {}),
      database: {
        configured: true,
        reachable: true,
        queryLatencyMs: Math.round((performance.now() - startedAt) * 10) / 10
      },
      cache: { entries: serverCacheSize(), processLocal: true },
      workflow: {
        primaryLocale: configuration.primaryLocale,
        translationReviewPolicy: configuration.translationReviewPolicy
      },
      content: {
        pages: pageStatus,
        translations,
        creditPendingMedia: numberValue(pendingCredit[0]?.total)
      },
      workers: {
        media: { ...media, staleProcessing: staleMedia },
        publication: {
          pending: pendingSchedules,
          failed: failedSchedules,
          completed: numberValue(schedules.completed),
          cancelled: numberValue(schedules.cancelled),
          overdue: overdueSchedules,
          running: publicationWorkerRunning
        },
        heartbeats: workerReports,
        note: 'Publication workers record a heartbeat on every poll; one silent for two minutes is reported as not running. Media and durable work health is inferred from queue state.'
      },
      audit: { eventsLast24Hours: numberValue(recentAudits[0]?.total) },
      ...(readiness ? { locales: readiness } : {})
    }
  };
}

export async function listAuditEvents(input: {
  limit?: number;
  cursor?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
}): Promise<
  MaintenanceResult<{
    events: Array<Record<string, unknown>>;
    nextCursor: string | null;
  }>
> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  const limit = Math.min(100, Math.max(1, Number(input.limit ?? 25)));
  const cursor = decodeCursor(input.cursor);
  if (input.cursor && !cursor)
    return { ok: false, status: 400, message: 'The audit cursor is invalid.' };
  const conditions = [
    ...(input.action ? [eq(auditEvents.action, input.action)] : []),
    ...(input.entityType ? [eq(auditEvents.entityType, input.entityType)] : []),
    ...(input.entityId ? [eq(auditEvents.entityId, input.entityId)] : []),
    ...(cursor
      ? [
          or(
            lt(auditEvents.createdAt, new Date(cursor.createdAt)),
            and(
              eq(auditEvents.createdAt, new Date(cursor.createdAt)),
              lt(auditEvents.id, cursor.id)
            )
          )!
        ]
      : [])
  ];
  const rows = await db
    .select()
    .from(auditEvents)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    ok: true,
    status: 200,
    data: {
      events: page.map((event) => ({
        ...event,
        createdAt: event.createdAt.toISOString(),
        payload: fromJsonColumn(event.payload)
      })),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({
              createdAt: last.createdAt.toISOString(),
              id: last.id
            })
          : null
    }
  };
}

export async function listFailedJobs(
  input: {
    kind?: 'media' | 'publication';
    limit?: number;
  } = {}
): Promise<MaintenanceResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  const limit = Math.min(100, Math.max(1, Number(input.limit ?? 25)));
  const staleBefore = new Date(Date.now() - 15 * 60_000);
  const [media, publication] = await Promise.all([
    input.kind === 'publication'
      ? Promise.resolve([])
      : db
          .select()
          .from(mediaJobs)
          .where(
            or(
              eq(mediaJobs.status, 'failed'),
              and(
                eq(mediaJobs.status, 'processing'),
                or(
                  isNull(mediaJobs.lockedAt),
                  lt(mediaJobs.lockedAt, staleBefore)
                )
              )
            )
          )
          .orderBy(desc(mediaJobs.updatedAt))
          .limit(limit),
    input.kind === 'media'
      ? Promise.resolve([])
      : db
          .select()
          .from(pagePublicationSchedules)
          .where(
            and(
              isNull(pagePublicationSchedules.completedAt),
              isNull(pagePublicationSchedules.cancelledAt),
              or(
                isNotNull(pagePublicationSchedules.error),
                and(
                  lte(pagePublicationSchedules.publishAt, new Date()),
                  or(
                    isNull(pagePublicationSchedules.claimedAt),
                    lt(pagePublicationSchedules.claimedAt, staleBefore)
                  )
                )
              )
            )
          )
          .orderBy(asc(pagePublicationSchedules.publishAt))
          .limit(limit)
  ]);
  return {
    ok: true,
    status: 200,
    data: {
      media: media.map((job) => ({
        ...job,
        kind: 'media',
        createdAt: job.createdAt.toISOString(),
        updatedAt: job.updatedAt.toISOString(),
        lockedAt: job.lockedAt?.toISOString() ?? null,
        completedAt: job.completedAt?.toISOString() ?? null
      })),
      publication: publication.map((job) => ({
        ...job,
        kind: 'publication',
        snapshot: undefined,
        publishAt: job.publishAt.toISOString(),
        createdAt: job.createdAt.toISOString(),
        updatedAt: job.updatedAt.toISOString(),
        claimedAt: job.claimedAt?.toISOString() ?? null
      }))
    }
  };
}

export async function retryFailedJob(
  input: { kind: 'media' | 'publication'; id: string; updatedAt: string },
  actor: SiteActor
): Promise<MaintenanceResult<Record<string, unknown>>> {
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
      message: 'Administrator access is required to retry background work.'
    };
  const expectedUpdatedAt = new Date(input.updatedAt);
  if (!Number.isFinite(expectedUpdatedAt.getTime()))
    return {
      ok: false,
      status: 400,
      message:
        'Send the current updatedAt timestamp returned by the failed-jobs listing.'
    };

  if (input.kind === 'media') {
    const [job] = await db
      .select()
      .from(mediaJobs)
      .where(eq(mediaJobs.id, input.id))
      .limit(1);
    if (!job)
      return { ok: false, status: 404, message: 'Media job not found.' };
    if (job.status !== 'failed')
      return {
        ok: false,
        status: 409,
        message: 'Only a failed media job can be retried.',
        details: { code: 'maintenance.media_job_not_failed' }
      };
    const now = new Date();
    const outcome = await db.transaction(async (tx) => {
      const update = await tx
        .update(mediaJobs)
        .set({
          status: 'queued',
          attempts: 0,
          error: null,
          lockedAt: null,
          lockedBy: null,
          completedAt: null,
          updatedAt: now
        })
        .where(
          and(
            eq(mediaJobs.id, input.id),
            eq(mediaJobs.updatedAt, expectedUpdatedAt),
            eq(mediaJobs.status, 'failed')
          )
        );
      if (affectedRowCount(update) !== 1) return false;
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'maintenance.media-job.retry',
        entityType: 'media_job',
        entityId: input.id,
        payload: {
          mediaId: job.mediaId,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return true;
    });
    return outcome
      ? {
          ok: true,
          status: 200,
          data: {
            kind: input.kind,
            id: input.id,
            status: 'queued',
            updatedAt: now.toISOString()
          }
        }
      : {
          ok: false,
          status: 409,
          message:
            'The media job changed. Read the failed-job list again before retrying.',
          details: { code: 'maintenance.media_job_changed' }
        };
  }

  const [schedule] = await db
    .select()
    .from(pagePublicationSchedules)
    .where(eq(pagePublicationSchedules.id, input.id))
    .limit(1);
  if (!schedule)
    return {
      ok: false,
      status: 404,
      message: 'Publication schedule not found.'
    };
  if (schedule.completedAt || schedule.cancelledAt)
    return {
      ok: false,
      status: 409,
      message: 'That publication schedule is already complete or cancelled.',
      details: { code: 'maintenance.schedule_finished' }
    };
  const now = new Date();
  const outcome = await db.transaction(async (tx) => {
    const update = await tx
      .update(pagePublicationSchedules)
      .set({
        claimedAt: null,
        claimedBy: null,
        error: null,
        updatedAt: now
      })
      .where(
        and(
          eq(pagePublicationSchedules.id, input.id),
          eq(pagePublicationSchedules.updatedAt, expectedUpdatedAt),
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt)
        )
      );
    if (affectedRowCount(update) !== 1) return false;
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'maintenance.publication-job.retry',
      entityType: 'publication_schedule',
      entityId: input.id,
      payload: {
        pageId: schedule.pageId,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId
      },
      ipAddress: actor.ipAddress
    });
    return true;
  });
  return outcome
    ? {
        ok: true,
        status: 200,
        data: {
          kind: input.kind,
          id: input.id,
          status: schedule.publishAt <= now ? 'ready_for_worker' : 'scheduled',
          publishAt: schedule.publishAt.toISOString(),
          updatedAt: now.toISOString()
        }
      }
    : {
        ok: false,
        status: 409,
        message:
          'The publication schedule changed. Read the failed-job list again before retrying.',
        details: { code: 'maintenance.schedule_changed' }
      };
}

const htmlLinks = (html: string) =>
  [...html.matchAll(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)]
    .map((match) => match[1] ?? match[2])
    .filter((href): href is string => Boolean(href));

const addReference = (
  output: LinkReference[],
  href: unknown,
  source: Omit<LinkReference, 'href'>
) => {
  const normalized = String(href ?? '').trim();
  if (normalized) output.push({ href: normalized, ...source });
};

export async function auditContentLinks(
  input: {
    locale?: string;
    includeDrafts?: boolean;
    limit?: number;
  } = {},
  runtime: {
    additionalPublicPaths?: readonly string[];
    resolvePagePath?: (page: Record<string, unknown>) => Promise<string>;
  } = {}
): Promise<MaintenanceResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  const limit = Math.min(2_000, Math.max(1, Number(input.limit ?? 500)));
  const [published, draftPages, navigation, redirectRows, settingRows] =
    await Promise.all([
      db
        .select()
        .from(pagePublications)
        .where(
          input.locale ? eq(pagePublications.locale, input.locale) : undefined
        ),
      input.includeDrafts
        ? db
            .select()
            .from(pages)
            .where(input.locale ? eq(pages.locale, input.locale) : undefined)
        : Promise.resolve([]),
      db
        .select()
        .from(navigationItems)
        .where(
          input.locale ? eq(navigationItems.locale, input.locale) : undefined
        ),
      db.select().from(redirects).where(eq(redirects.active, true)),
      db
        .select()
        .from(siteSettings)
        .where(input.locale ? eq(siteSettings.locale, input.locale) : undefined)
    ]);
  const references: LinkReference[] = [];
  const cmsRegistry = getConfiguredCmsRegistry();
  const publicPaths = new Set<string>([
    '/',
    ...(runtime.additionalPublicPaths ?? [])
  ]);
  publicPaths.add('/sitemap.xml');
  publicPaths.add('/robots.txt');

  for (const publication of published) {
    const snapshot = fromJsonColumn<Record<string, unknown>>(
      publication.snapshot
    );
    const path = runtime.resolvePagePath
      ? await runtime.resolvePagePath(snapshot)
      : publication.slug
        ? `/${publication.locale}/${publication.slug}`
        : `/${publication.locale}`;
    publicPaths.add(path);
    for (const href of htmlLinks(String(snapshot.bodyHtml ?? ''))) {
      addReference(references, href, {
        sourceType: 'page',
        sourceId: publication.pageId,
        locale: publication.locale,
        field: 'published.bodyHtml'
      });
    }
    const publicationSurfaces = cmsRegistry.getEditableSurfacesFor(
      'page',
      String(snapshot.kind ?? publication.kind)
    );
    for (const link of structuredLinks(
      snapshot.structuredContent as StructuredContentPayload | undefined,
      publicationSurfaces
    )) {
      addReference(references, link.href, {
        sourceType: 'page',
        sourceId: publication.pageId,
        locale: publication.locale,
        field: `published.${link.path}`
      });
    }
  }
  for (const page of draftPages) {
    for (const href of htmlLinks(page.bodyHtml)) {
      addReference(references, href, {
        sourceType: 'page',
        sourceId: page.id,
        locale: page.locale,
        field: 'draft.bodyHtml'
      });
    }
    const draftSurfaces = cmsRegistry.getEditableSurfacesFor('page', page.kind);
    for (const link of structuredLinks(
      fromJsonColumn<StructuredContentPayload | undefined>(
        page.structuredContent
      ),
      draftSurfaces
    )) {
      addReference(references, link.href, {
        sourceType: 'page',
        sourceId: page.id,
        locale: page.locale,
        field: `draft.${link.path}`
      });
    }
  }
  for (const item of navigation) {
    addReference(references, item.href, {
      sourceType: 'navigation',
      sourceId: item.id,
      locale: item.locale,
      field: `${item.area}.href`
    });
  }
  for (const redirect of redirectRows) {
    publicPaths.add(redirect.fromPath);
    addReference(references, redirect.toPath, {
      sourceType: 'redirect',
      sourceId: redirect.id,
      field: 'toPath'
    });
  }
  for (const setting of settingRows) {
    const payload = fromJsonColumn<Record<string, unknown>>(setting.payload);
    for (const [field, value] of Object.entries(payload)) {
      if (!/(?:url|uri|href|link)$/i.test(field)) continue;
      addReference(references, value, {
        sourceType: 'site_settings',
        sourceId: setting.id,
        locale: setting.locale,
        field
      });
    }
  }

  const issues: Array<LinkReference & { problem: string }> = [];
  const external = new Set<string>();
  const internal = new Set<string>();
  for (const reference of references.slice(0, limit)) {
    if (
      /^(?:mailto:|tel:|sms:)/i.test(reference.href) ||
      reference.href.startsWith('#')
    )
      continue;
    let parsed: URL;
    try {
      parsed = new URL(reference.href, 'https://internal.invalid');
    } catch {
      issues.push({ ...reference, problem: 'The URL is malformed.' });
      continue;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      issues.push({
        ...reference,
        problem: `The ${parsed.protocol} URL scheme is not supported on public pages.`
      });
      continue;
    }
    if (parsed.origin !== 'https://internal.invalid') {
      external.add(parsed.href);
      continue;
    }
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    internal.add(path);
    if (
      !publicPaths.has(path) &&
      !path.startsWith('/media/') &&
      !path.startsWith('/api/') &&
      !path.startsWith('/admin')
    ) {
      issues.push({
        ...reference,
        problem: `No published page or active redirect resolves ${path}.`
      });
    }
  }
  return {
    ok: true,
    status: 200,
    data: {
      checkedAt: new Date().toISOString(),
      scope: {
        locale: input.locale ?? 'all',
        includeDrafts: Boolean(input.includeDrafts),
        limit
      },
      counts: {
        references: Math.min(references.length, limit),
        internal: internal.size,
        external: external.size,
        issues: issues.length,
        truncated: references.length > limit
      },
      issues,
      externalUrls: [...external].sort(),
      note: 'External URLs are inventoried but are not fetched server-side, avoiding SSRF and unintended requests. An agent can verify selected public URLs separately.'
    }
  };
}
