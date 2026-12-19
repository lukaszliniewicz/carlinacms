import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type {
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  pagePublicationSchedules,
  pages,
  siteConfiguration
} from '@carlinacms/sveltekit/server/db/schema/core';
import { normalizeTranslationReviewPolicy } from '@carlinacms/sveltekit/server/locale';
import { mapDbPage } from './repository';
import { moduleOwnedPageKinds } from './page-kinds';
import {
  draftPageMediaReferences,
  publishedPageMediaReferences,
  replacePageMediaUsages
} from './page-media-usages';
import { validatePageBlocks } from './page-blocks';
import { cancelPendingPageSchedule } from './page-schedules';
import {
  redirectHidesPageMessage,
  redirectHidingPage
} from './page-slug-service';
import { validatePageStructuredContent } from './structured-content';
import { evaluateTranslationReview } from './translation-metadata';
import { validateForPublish } from './validation';

export type PageScheduleActor = {
  userId: string;
  isAdmin: boolean;
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
};

export type PageScheduleResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      message: string;
      code: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

/** The earliest a schedule may run, so a publisher cannot race the worker. */
export const minimumScheduleLeadMs = 60_000;
/** The latest a schedule may run; a later date is almost always a typo. */
export const maximumScheduleLeadMs = 2 * 366 * 24 * 60 * 60_000;

const failure = (
  status: 400 | 403 | 404 | 409 | 422 | 503,
  code: string,
  message: string,
  details?: Record<string, unknown>
): PageScheduleResult<never> => ({
  ok: false,
  status,
  code,
  message,
  details: { code, ...(details ?? {}) }
});

/**
 * A full date and time with an explicit offset: a time without one would be
 * read in the server's time zone, not the publisher's.
 */
const offsetDateTimePattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/u;

export function parsePublishAt(
  value: unknown,
  now = Date.now()
): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = offsetDateTimePattern.exec(value.trim());
  if (!parts) return undefined;
  const [, year, month, day, hour, minute, second] = parts.map(Number);
  // Date normalises impossible dates such as 31 February into March.
  const calendar = new Date(Date.UTC(year!, month! - 1, day!));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month! - 1 ||
    calendar.getUTCDate() !== day ||
    hour! > 23 ||
    minute! > 59 ||
    (second !== undefined && !Number.isNaN(second) && second > 59)
  )
    return undefined;
  const publishAt = new Date(value.trim());
  const time = publishAt.getTime();
  if (Number.isNaN(time)) return undefined;
  if (time < now + minimumScheduleLeadMs) return undefined;
  if (time > now + maximumScheduleLeadMs) return undefined;
  return publishAt;
}

/**
 * Schedule an immutable snapshot of the page draft for publication. The
 * snapshot is validated now as a publish would be; later draft saves are not
 * part of it until the page is scheduled again.
 */
/**
 * Without gap locks, two publishers scheduling pages that have never been
 * scheduled do not deadlock on the gap their new rows share.
 */
const scheduleTransaction = { isolationLevel: 'read committed' } as const;

export async function schedulePage(
  pageId: string,
  input: {
    publishAt: unknown;
    lockVersion: number;
    /** The schedule version the publisher last read; 0 for a page never scheduled. */
    scheduleVersion: number;
    reviewDecision?: 'publish_anyway';
  },
  actor: PageScheduleActor
): Promise<PageScheduleResult<Record<string, unknown>>> {
  if (!db)
    return failure(
      503,
      'page.database_not_configured',
      'The database is not configured.'
    );
  if (!(actor.canPublish ?? actor.isAdmin))
    return failure(
      403,
      'page.schedule_not_allowed',
      'Publisher access is required to schedule publication.'
    );
  const publishAt = parsePublishAt(input.publishAt);
  if (!publishAt)
    return failure(
      400,
      'page.schedule_time_invalid',
      'Choose a publication time with an explicit time zone offset, at least one minute and at most two years ahead.'
    );
  const registry = getConfiguredCmsRegistry();
  return db.transaction(
    async (tx): Promise<PageScheduleResult<Record<string, unknown>>> => {
      const [discovered] = await tx
        .select({ sourcePageId: pages.sourcePageId })
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1);
      if (!discovered) return failure(404, 'page.not_found', 'Page not found.');
      // Lock order matches every page writer: source first, then target.
      const [source] = discovered.sourcePageId
        ? await tx
            .select()
            .from(pages)
            .where(eq(pages.id, discovered.sourcePageId))
            .limit(1)
            .for('update')
        : [];
      const [page] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1)
        .for('update');
      if (!page) return failure(404, 'page.not_found', 'Page not found.');
      if (page.lockVersion !== input.lockVersion)
        return failure(
          409,
          'page.changed_elsewhere',
          'This page changed elsewhere. Read it again before scheduling.',
          { currentLockVersion: page.lockVersion }
        );
      if (moduleOwnedPageKinds(registry).has(page.kind))
        return failure(
          409,
          'page.schedule_kind_unsupported',
          'This kind of content is scheduled from its own screen.'
        );
      const scheduleConflict = await staleScheduleVersion(
        tx,
        page.id,
        input.scheduleVersion
      );
      if (scheduleConflict) return scheduleChanged(scheduleConflict);
      if (page.sourcePageId && !source)
        return failure(
          409,
          'page.source_changed_elsewhere',
          'The source page changed or was removed. Reload before scheduling.'
        );
      const surfaces = registry.getEditableSurfacesFor('page', page.kind);
      let translationReview;
      if (source) {
        const [configuration] = await tx
          .select({
            translationReviewPolicy: siteConfiguration.translationReviewPolicy
          })
          .from(siteConfiguration)
          .where(eq(siteConfiguration.id, 'site'))
          .limit(1);
        translationReview = evaluateTranslationReview(
          source,
          page,
          fromJsonColumn<TranslationBlockState | null>(
            page.translationBlockState
          ),
          fromJsonColumn<TranslationFieldState | null>(
            page.translationFieldState
          ),
          normalizeTranslationReviewPolicy(
            configuration?.translationReviewPolicy
          ),
          input.reviewDecision === 'publish_anyway',
          surfaces
        );
        if (!translationReview.canPublish)
          return failure(
            422,
            translationReview.guidanceCode,
            translationReview.guidance,
            { translationReview }
          );
      }
      const structuredContent = fromJsonColumn(page.structuredContent);
      const structured = validatePageStructuredContent({
        raw: structuredContent,
        current: structuredContent,
        source: source ? fromJsonColumn(source.structuredContent) : undefined,
        registry,
        pageKind: page.kind,
        mode: 'publish',
        actorRole: actor.isAdmin ? 'admin' : 'editor'
      });
      if (!structured.valid)
        return failure(
          422,
          'page.structured_content_invalid',
          'Structured page content does not match its registered editable surfaces.',
          { structuredContentIssues: structured.issues }
        );
      const blocks = validatePageBlocks({
        bodyHtml: page.bodyHtml,
        registry,
        pageKind: page.kind,
        mode: 'publish',
        actorRole: actor.isAdmin ? 'admin' : 'editor',
        current: page.bodyHtml,
        ...(source ? { source: source.bodyHtml } : {}),
        translationBlockState:
          fromJsonColumn<TranslationBlockState | null>(
            page.translationBlockState
          ) ?? {}
      });
      if (!blocks.valid)
        return failure(
          422,
          'page.blocks_invalid',
          'Page blocks do not match this page kind or their registered data block schemas.',
          { blockIssues: blocks.issues }
        );
      const validation = await validateForPublish({
        h1: page.h1,
        eyebrow: page.eyebrow ?? undefined,
        introduction: page.introduction,
        bodyHtml: page.bodyHtml,
        structuredContent: structured.payload,
        heroVariant: page.heroVariant === 'overlay' ? 'overlay' : 'split',
        heroAlt: page.heroAlt ?? '',
        heroDecorative: page.heroDecorative,
        heroFocalX: page.heroFocalX,
        heroFocalY: page.heroFocalY,
        seoTitle: page.seoTitle,
        metaDescription: page.metaDescription,
        socialTitle: page.socialTitle ?? '',
        socialDescription: page.socialDescription ?? '',
        socialMediaId: page.socialMediaId,
        socialImageAlt: page.socialImageAlt,
        excludeFromSearch: page.excludeFromSearch,
        lockVersion: page.lockVersion,
        hero: page.heroMediaId ? `/media/${page.heroMediaId}` : undefined,
        socialImage: page.socialMediaId
          ? `/media/${page.socialMediaId}/social.jpg`
          : undefined
      });
      // A redirect from the page's address would hide it once published.
      const hidden = await redirectHidingPage(tx, page);
      if (hidden) {
        validation.errors.push(redirectHidesPageMessage);
        validation.codedErrors.push({
          code: 'page.slug_redirected',
          message: redirectHidesPageMessage,
          params: { path: hidden.path }
        });
      }
      if (validation.errors.length)
        return failure(
          422,
          'page.publish_blocked',
          'Publishing is blocked until the listed issues are resolved.',
          { validation }
        );
      const snapshot = mapDbPage(page);
      const now = new Date();
      const reviewAcknowledged = input.reviewDecision === 'publish_anyway';
      await tx
        .insert(pagePublicationSchedules)
        .values({
          id: randomUUID(),
          pageId: page.id,
          pageGroupId: page.pageGroupId,
          snapshot,
          publishAt,
          scheduledBy: actor.userId,
          version: 1,
          reviewAcknowledged
        })
        .onDuplicateKeyUpdate({
          set: {
            snapshot,
            publishAt,
            scheduledBy: actor.userId,
            claimedAt: null,
            claimedBy: null,
            completedAt: null,
            cancelledAt: null,
            error: null,
            version: sql`${pagePublicationSchedules.version} + 1`,
            reviewAcknowledged,
            updatedAt: now
          }
        });
      // The snapshot's media stays protected until it is published or
      // cancelled: the usage rows include the pending schedule.
      await replacePageMediaUsages(tx, page.id, [
        draftPageMediaReferences(page, surfaces, registry.blocks),
        await publishedPageMediaReferences(
          tx,
          page.id,
          surfaces,
          registry.blocks
        )
      ]);
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'page.schedule',
        entityType: 'page',
        entityId: page.id,
        payload: {
          locale: page.locale,
          publishAt: publishAt.toISOString(),
          snapshotLockVersion: page.lockVersion,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageId: page.id,
          publishAt: publishAt.toISOString(),
          snapshotLockVersion: page.lockVersion,
          scheduleVersion: input.scheduleVersion + 1,
          ...(translationReview ? { translationReview } : {})
        }
      };
    },
    scheduleTransaction
  );
}

export async function cancelPageSchedule(
  pageId: string,
  input: { lockVersion: number; scheduleVersion: number },
  actor: PageScheduleActor
): Promise<PageScheduleResult<Record<string, unknown>>> {
  if (!db)
    return failure(
      503,
      'page.database_not_configured',
      'The database is not configured.'
    );
  if (!(actor.canPublish ?? actor.isAdmin))
    return failure(
      403,
      'page.schedule_not_allowed',
      'Publisher access is required to cancel scheduled publication.'
    );
  const registry = getConfiguredCmsRegistry();
  return db.transaction(
    async (tx): Promise<PageScheduleResult<Record<string, unknown>>> => {
      const [page] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1)
        .for('update');
      if (!page) return failure(404, 'page.not_found', 'Page not found.');
      if (page.lockVersion !== input.lockVersion)
        return failure(
          409,
          'page.changed_elsewhere',
          'This page changed elsewhere. Read it again before cancelling.',
          { currentLockVersion: page.lockVersion }
        );
      if (moduleOwnedPageKinds(registry).has(page.kind))
        return failure(
          409,
          'page.schedule_kind_unsupported',
          'This kind of content is scheduled from its own screen.'
        );
      const scheduleConflict = await staleScheduleVersion(
        tx,
        page.id,
        input.scheduleVersion
      );
      if (scheduleConflict) return scheduleChanged(scheduleConflict);
      const now = new Date();
      const [cancelled] = await cancelPendingPageSchedule(tx, page.id, now);
      if (!cancelled)
        return failure(
          409,
          'page.not_scheduled',
          'This page has no scheduled publication.'
        );
      const surfaces = registry.getEditableSurfacesFor('page', page.kind);
      await replacePageMediaUsages(tx, page.id, [
        draftPageMediaReferences(page, surfaces, registry.blocks),
        await publishedPageMediaReferences(
          tx,
          page.id,
          surfaces,
          registry.blocks
        )
      ]);
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'page.schedule-cancel',
        entityType: 'page',
        entityId: page.id,
        payload: {
          locale: page.locale,
          publishAt: cancelled.publishAt.toISOString(),
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageId: page.id,
          cancelledAt: now.toISOString(),
          scheduleVersion: input.scheduleVersion + 1
        }
      };
    },
    scheduleTransaction
  );
}

type ScheduleTransaction = Parameters<
  Parameters<NonNullable<typeof db>['transaction']>[0]
>[0];

/**
 * Whether a schedule or cancellation was made from a stale read: every
 * scheduling, cancellation and publication raises the version, so a
 * publisher holding an older one would undo someone else's decision. Returns
 * the version now stored when it is not the expected one, `undefined` when
 * the caller may go on. Pages and every module that schedules its own
 * content use this one check, so they agree on what stale means. Callers
 * hold the page lock; the schedule row is locked here.
 */
export async function staleScheduleVersion(
  tx: ScheduleTransaction,
  pageId: string,
  expected: number
): Promise<{ readonly currentScheduleVersion: number } | undefined> {
  const [row] = await tx
    .select({ version: pagePublicationSchedules.version })
    .from(pagePublicationSchedules)
    .where(eq(pagePublicationSchedules.pageId, pageId))
    .limit(1)
    .for('update');
  const current = row?.version ?? 0;
  return current === expected ? undefined : { currentScheduleVersion: current };
}

const scheduleChanged = (
  stale: NonNullable<Awaited<ReturnType<typeof staleScheduleVersion>>>
): PageScheduleResult<never> =>
  failure(
    409,
    'page.schedule_changed_elsewhere',
    'The scheduled publication changed elsewhere. Read the page again before scheduling or cancelling.',
    { currentScheduleVersion: stale.currentScheduleVersion }
  );

/** The version a schedule or cancellation must name: 0 if never scheduled. */
/**
 * The page's schedule as one read: its pending publication, or null, and the
 * version a schedule or cancellation must name. Reading both from one row
 * keeps them consistent when another publisher reschedules in between.
 */
export async function readPageSchedule(pageId: string) {
  if (!db) return { pending: null, scheduleVersion: 0 };
  const [schedule] = await db
    .select({
      publishAt: pagePublicationSchedules.publishAt,
      scheduledBy: pagePublicationSchedules.scheduledBy,
      snapshot: pagePublicationSchedules.snapshot,
      error: pagePublicationSchedules.error,
      version: pagePublicationSchedules.version,
      completedAt: pagePublicationSchedules.completedAt,
      cancelledAt: pagePublicationSchedules.cancelledAt
    })
    .from(pagePublicationSchedules)
    .where(eq(pagePublicationSchedules.pageId, pageId))
    .limit(1);
  if (!schedule) return { pending: null, scheduleVersion: 0 };
  if (schedule.completedAt || schedule.cancelledAt)
    return { pending: null, scheduleVersion: schedule.version };
  const snapshot = fromJsonColumn<{ lockVersion?: unknown } | null>(
    schedule.snapshot
  );
  return {
    pending: {
      publishAt: schedule.publishAt.toISOString(),
      scheduledBy: schedule.scheduledBy,
      snapshotLockVersion:
        typeof snapshot?.lockVersion === 'number' ? snapshot.lockVersion : null,
      scheduleVersion: schedule.version,
      error: schedule.error
    },
    scheduleVersion: schedule.version
  };
}

/** The version a schedule or cancellation of the page must name. */
export async function readPageScheduleVersion(pageId: string) {
  return (await readPageSchedule(pageId)).scheduleVersion;
}

/** The page's pending scheduled publication, or null. */
export async function readPendingPageSchedule(pageId: string) {
  return (await readPageSchedule(pageId)).pending;
}
