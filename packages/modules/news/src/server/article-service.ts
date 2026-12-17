import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  pagePublicationSchedules,
  pagePublications,
  pages,
  siteConfiguration
} from '@carlinacms/sveltekit/server/db/schema/core';
import { contentEntries, newsAuthors } from './db-schema';
import { mapDbPage } from '@carlinacms/sveltekit/server/content/repository';
import { validateForPublish } from '@carlinacms/sveltekit/server/content/validation';
import { createArticleDraft } from './article-writer';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import type {
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { evaluateTranslationReview } from '@carlinacms/sveltekit/server/content/translation-metadata';
import { normalizeTranslationReviewPolicy } from '@carlinacms/sveltekit/server/locale';
import { normalizeAttributionMode } from './authors';

type ArticleResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      message: string;
      code?: string;
      details?: Record<string, unknown>;
    };

type ArticleTransaction = Parameters<
  Parameters<NonNullable<typeof db>['transaction']>[0]
>[0];

const conflictResult = (
  code: string,
  message: string,
  details: Record<string, unknown> = {}
): ArticleResult<never> => ({
  ok: false,
  status: 409,
  code,
  message,
  details: { code, ...details }
});

/**
 * Refuses a schedule or cancellation made from a stale read: every
 * scheduling, cancellation and publication raises the version, so a
 * publisher holding an older one would undo someone else's decision.
 * Callers hold the article page lock; the schedule row is locked here.
 */
async function staleScheduleVersion(
  tx: ArticleTransaction,
  pageId: string,
  expected: number
): Promise<ArticleResult<never> | undefined> {
  const [row] = await tx
    .select({ version: pagePublicationSchedules.version })
    .from(pagePublicationSchedules)
    .where(eq(pagePublicationSchedules.pageId, pageId))
    .limit(1)
    .for('update');
  const current = row?.version ?? 0;
  if (current === expected) return undefined;
  return conflictResult(
    'page.schedule_changed_elsewhere',
    'The scheduled publication changed elsewhere. Read the article again before scheduling or cancelling.',
    { currentScheduleVersion: current }
  );
}

export async function listArticles(): Promise<
  ArticleResult<Array<Record<string, unknown>>>
> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  const articlePages = await db
    .select()
    .from(pages)
    .where(eq(pages.kind, 'article'))
    .orderBy(desc(pages.updatedAt));
  const groupIds = [...new Set(articlePages.map((page) => page.pageGroupId))];
  const pageIds = articlePages.map((page) => page.id);
  const [entries, schedules, publications] = await Promise.all([
    groupIds.length
      ? db
          .select()
          .from(contentEntries)
          .where(inArray(contentEntries.pageGroupId, groupIds))
      : [],
    pageIds.length
      ? db
          .select()
          .from(pagePublicationSchedules)
          .where(inArray(pagePublicationSchedules.pageId, pageIds))
      : [],
    pageIds.length
      ? db
          .select({
            pageId: pagePublications.pageId,
            publishedAt: pagePublications.publishedAt
          })
          .from(pagePublications)
          .where(inArray(pagePublications.pageId, pageIds))
      : []
  ]);
  const entryByGroup = new Map(
    entries.map((entry) => [entry.pageGroupId, entry])
  );
  const publicationByPage = new Map(
    publications.map((publication) => [publication.pageId, publication])
  );
  const scheduleByPage = new Map(
    schedules.map((schedule) => [schedule.pageId, schedule])
  );
  return {
    ok: true,
    status: 200,
    data: articlePages.map((page) => {
      const mapped = mapDbPage(page);
      const publication = publicationByPage.get(page.id);
      const schedule = scheduleByPage.get(page.id);
      const scheduleVersion = schedule?.version ?? 0;
      return {
        page: {
          ...mapped,
          isLive: Boolean(publication),
          hasUnpublishedChanges: Boolean(
            publication && page.status === 'draft'
          ),
          publishedAt:
            publication?.publishedAt.toISOString() ?? mapped.publishedAt,
          scheduleVersion
        },
        metadata: entryByGroup.get(page.pageGroupId),
        schedule:
          schedule && !schedule.completedAt && !schedule.cancelledAt
            ? schedule
            : null,
        scheduleVersion
      };
    })
  };
}

export async function addArticle(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  const result = await createArticleDraft({
    input,
    access: { user: { id: actor.userId } },
    ipAddress: actor.ipAddress,
    surface: actor.surface
  });
  return result.ok
    ? { ok: true, status: 201, data: result.body }
    : {
        ok: false,
        status: result.status,
        ...(result.body.code ? { code: result.body.code } : {}),
        message: result.body.message,
        details: result.body
      };
}

export async function updateArticleMetadata(
  pageGroupId: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  const lockVersion = Number(input.lockVersion);
  return db.transaction(
    async (tx): Promise<ArticleResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.pageGroupId, pageGroupId))
        .limit(1)
        .for('update');
      if (!current || current.contentType !== 'article')
        return { ok: false, status: 404, message: 'Article not found.' };
      if (current.lockVersion !== lockVersion)
        return conflictResult(
          'news.article_changed_elsewhere',
          'Article metadata changed elsewhere. Read it again before saving.',
          { currentLockVersion: current.lockVersion }
        );
      const authorName =
        input.authorName === undefined
          ? current.authorName
          : String(input.authorName ?? '')
              .normalize('NFC')
              .trim()
              .slice(0, 180) || null;
      const authorProfileId =
        input.authorProfileId === undefined
          ? current.authorProfileId
          : String(input.authorProfileId ?? '')
              .trim()
              .slice(0, 36) || null;
      const attributionMode = normalizeAttributionMode(
        input.attributionMode,
        normalizeAttributionMode(
          current.attributionMode,
          current.authorName ? 'byline' : 'none'
        )
      );
      if (attributionMode === 'byline' && !authorName) {
        return {
          ok: false,
          status: 400,
          message: 'Enter an author byline or choose another attribution mode.'
        };
      }
      if (attributionMode === 'profile' && !authorProfileId) {
        return {
          ok: false,
          status: 400,
          message: 'Choose an author profile for profile attribution.'
        };
      }
      if (authorProfileId) {
        const [profile] = await tx
          .select({ id: newsAuthors.id })
          .from(newsAuthors)
          .where(eq(newsAuthors.id, authorProfileId))
          .limit(1);
        if (!profile) {
          return {
            ok: false,
            status: 400,
            message: 'Choose an existing author profile.'
          };
        }
      }
      const featured =
        input.featured === undefined
          ? current.featured
          : input.featured === true;
      const nextVersion = current.lockVersion + 1;
      const saved = await tx
        .update(contentEntries)
        .set({
          attributionMode,
          authorName,
          authorProfileId,
          featured,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(contentEntries.pageGroupId, pageGroupId),
            eq(contentEntries.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return conflictResult(
          'news.article_changed_elsewhere',
          'Article metadata changed elsewhere. Read it again before saving.'
        );
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'article.metadata-update',
        entityType: 'article',
        entityId: pageGroupId,
        payload: {
          attributionMode,
          featured,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          ...current,
          attributionMode,
          authorName,
          authorProfileId,
          featured,
          lockVersion: nextVersion
        }
      };
    }
  );
}

export async function archiveArticle(
  pageGroupId: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  if (!(actor.canPublish ?? actor.isAdmin))
    return {
      ok: false,
      status: 403,
      message: 'Publisher access is required to archive or restore articles.'
    };
  const lockVersion = Number(input.lockVersion);
  const archived = input.archived === true;
  return db.transaction(
    async (tx): Promise<ArticleResult<Record<string, unknown>>> => {
      // Pages before the entry and its schedules, and the source before its
      // translations, in the order the publication worker and every page
      // writer lock them. InnoDB locks rows in the order it scans them, and
      // a scan of the group would lock translations too, so the pages are
      // found first and then locked by primary key, sources first.
      const groupPages = await tx
        .select({ id: pages.id, sourcePageId: pages.sourcePageId })
        .from(pages)
        .where(eq(pages.pageGroupId, pageGroupId));
      for (const sources of [true, false]) {
        const ids = groupPages
          .filter((page) => (page.sourcePageId === null) === sources)
          .map((page) => page.id);
        if (ids.length)
          await tx
            .select({ id: pages.id })
            .from(pages)
            .where(inArray(pages.id, ids))
            .orderBy(asc(pages.id))
            .for('update');
      }
      const [current] = await tx
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.pageGroupId, pageGroupId))
        .limit(1)
        .for('update');
      if (!current || current.contentType !== 'article')
        return { ok: false, status: 404, message: 'Article not found.' };
      if (current.lockVersion !== lockVersion)
        return conflictResult(
          'news.article_changed_elsewhere',
          'Article metadata changed elsewhere. Read it again before continuing.',
          { currentLockVersion: current.lockVersion }
        );
      const now = new Date();
      const nextVersion = current.lockVersion + 1;
      const saved = await tx
        .update(contentEntries)
        .set({
          archivedAt: archived ? now : null,
          lockVersion: nextVersion,
          updatedAt: now
        })
        .where(
          and(
            eq(contentEntries.pageGroupId, pageGroupId),
            eq(contentEntries.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return conflictResult(
          'news.article_changed_elsewhere',
          'Article metadata changed elsewhere. Read it again before continuing.'
        );
      if (archived)
        await tx
          .update(pagePublicationSchedules)
          .set({
            cancelledAt: now,
            claimedAt: null,
            claimedBy: null,
            version: sql`${pagePublicationSchedules.version} + 1`,
            updatedAt: now
          })
          .where(
            and(
              eq(pagePublicationSchedules.pageGroupId, pageGroupId),
              isNull(pagePublicationSchedules.completedAt),
              isNull(pagePublicationSchedules.cancelledAt)
            )
          );
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: archived ? 'article.archive' : 'article.restore',
        entityType: 'article',
        entityId: pageGroupId,
        payload: { surface: actor.surface, apiKeyId: actor.apiKeyId },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageGroupId,
          archivedAt: archived ? now : null,
          lockVersion: nextVersion
        }
      };
    }
  );
}

export async function unpublishArticle(
  pageId: string,
  lockVersion: number,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  if (!(actor.canPublish ?? actor.isAdmin))
    return {
      ok: false,
      status: 403,
      message: 'Publisher access is required to unpublish articles.'
    };
  return db.transaction(
    async (tx): Promise<ArticleResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(pages)
        .where(and(eq(pages.id, pageId), eq(pages.kind, 'article')))
        .limit(1)
        .for('update');
      if (!current)
        return { ok: false, status: 404, message: 'Article not found.' };
      if (current.lockVersion !== lockVersion)
        return conflictResult(
          'news.article_changed_elsewhere',
          'This article changed elsewhere. Read it again before unpublishing.',
          { currentLockVersion: current.lockVersion }
        );
      await tx
        .delete(pagePublications)
        .where(eq(pagePublications.pageId, pageId));
      const nextVersion = current.lockVersion + 1;
      const saved = await tx
        .update(pages)
        .set({
          status: 'draft',
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(eq(pages.id, pageId), eq(pages.lockVersion, current.lockVersion))
        );
      if (affectedRowCount(saved) !== 1)
        return conflictResult(
          'news.article_changed_elsewhere',
          'This article changed elsewhere. Read it again before unpublishing.'
        );
      await tx
        .update(pagePublicationSchedules)
        .set({
          cancelledAt: new Date(),
          claimedAt: null,
          claimedBy: null,
          version: sql`${pagePublicationSchedules.version} + 1`,
          updatedAt: new Date()
        })
        .where(eq(pagePublicationSchedules.pageId, pageId));
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'article.unpublish',
        entityType: 'article',
        entityId: pageId,
        payload: {
          locale: current.locale,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { pageId, status: 'draft', lockVersion: nextVersion }
      };
    }
  );
}

export async function scheduleArticle(
  pageId: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  if (!(actor.canPublish ?? actor.isAdmin))
    return {
      ok: false,
      status: 403,
      message: 'Publisher access is required to schedule publication.'
    };
  const publishAt = new Date(String(input.publishAt ?? ''));
  if (
    Number.isNaN(publishAt.getTime()) ||
    publishAt.getTime() < Date.now() + 60_000
  )
    return {
      ok: false,
      status: 400,
      message:
        'Choose an RFC 3339 publication time at least one minute in the future.'
    };
  const lockVersion = Number(input.lockVersion);
  const scheduleVersion = Number(input.scheduleVersion);
  return db.transaction(
    async (tx): Promise<ArticleResult<Record<string, unknown>>> => {
      const [page] = await tx
        .select()
        .from(pages)
        .where(and(eq(pages.id, pageId), eq(pages.kind, 'article')))
        .limit(1)
        .for('update');
      if (!page)
        return { ok: false, status: 404, message: 'Article not found.' };
      if (page.lockVersion !== lockVersion)
        return conflictResult(
          'news.article_changed_elsewhere',
          'This article changed elsewhere. Read it again before scheduling.',
          { currentLockVersion: page.lockVersion }
        );
      const scheduleConflict = await staleScheduleVersion(
        tx,
        page.id,
        scheduleVersion
      );
      if (scheduleConflict) return scheduleConflict;
      const [entry] = await tx
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.pageGroupId, page.pageGroupId))
        .limit(1);
      if (!entry || entry.archivedAt)
        return conflictResult(
          'news.article_archived',
          'Restore this article before scheduling it.'
        );
      let translationReview;
      if (page.sourcePageId) {
        const [[source], [configuration]] = await Promise.all([
          tx
            .select()
            .from(pages)
            .where(eq(pages.id, page.sourcePageId))
            .limit(1),
          tx
            .select({
              translationReviewPolicy: siteConfiguration.translationReviewPolicy
            })
            .from(siteConfiguration)
            .where(eq(siteConfiguration.id, 'site'))
            .limit(1)
        ]);
        if (!source)
          return conflictResult(
            'news.source_missing',
            'The source article no longer exists.'
          );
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
          getConfiguredCmsRegistry().getEditableSurfacesFor('page', page.kind)
        );
        if (!translationReview.canPublish) {
          return {
            ok: false,
            status: 422,
            message: translationReview.guidance,
            details: { translationReview }
          };
        }
      }
      const validation = await validateForPublish({
        h1: page.h1,
        eyebrow: page.eyebrow ?? undefined,
        introduction: page.introduction,
        bodyHtml: page.bodyHtml,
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
      if (validation.errors.length)
        return {
          ok: false,
          status: 422,
          message: validation.errors.join(' '),
          details: validation
        };
      const snapshot = mapDbPage(page);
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
          reviewAcknowledged: input.reviewDecision === 'publish_anyway'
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
            reviewAcknowledged: input.reviewDecision === 'publish_anyway',
            updatedAt: new Date()
          }
        });
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'article.schedule',
        entityType: 'article',
        entityId: pageId,
        payload: {
          locale: page.locale,
          publishAt: publishAt.toISOString(),
          pageLockVersion: page.lockVersion,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageId,
          publishAt: publishAt.toISOString(),
          snapshotLockVersion: page.lockVersion,
          scheduleVersion: scheduleVersion + 1,
          translationReview
        }
      };
    },
    // No gap locks: articles scheduled at the same moment do not deadlock.
    { isolationLevel: 'read committed' }
  );
}

export async function cancelArticleSchedule(
  pageId: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<ArticleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  if (!(actor.canPublish ?? actor.isAdmin))
    return {
      ok: false,
      status: 403,
      message: 'Publisher access is required to cancel scheduled publication.'
    };
  const lockVersion = Number(input.lockVersion);
  const scheduleVersion = Number(input.scheduleVersion);
  return db.transaction(
    async (tx): Promise<ArticleResult<Record<string, unknown>>> => {
      const [page] = await tx
        .select()
        .from(pages)
        .where(and(eq(pages.id, pageId), eq(pages.kind, 'article')))
        .limit(1)
        .for('update');
      if (!page)
        return { ok: false, status: 404, message: 'Article not found.' };
      if (page.lockVersion !== lockVersion)
        return conflictResult(
          'news.article_changed_elsewhere',
          'This article changed elsewhere. Read it again before cancelling.',
          { currentLockVersion: page.lockVersion }
        );
      const scheduleConflict = await staleScheduleVersion(
        tx,
        page.id,
        scheduleVersion
      );
      if (scheduleConflict) return scheduleConflict;
      const now = new Date();
      const cancelled = await tx
        .update(pagePublicationSchedules)
        .set({
          cancelledAt: now,
          claimedAt: null,
          claimedBy: null,
          version: sql`${pagePublicationSchedules.version} + 1`,
          updatedAt: now
        })
        .where(
          and(
            eq(pagePublicationSchedules.pageId, pageId),
            isNull(pagePublicationSchedules.completedAt),
            isNull(pagePublicationSchedules.cancelledAt)
          )
        );
      // As for pages: nothing pending is a refusal, and the version the
      // caller holds stays current.
      if (affectedRowCount(cancelled) !== 1)
        return conflictResult(
          'page.not_scheduled',
          'This article has no pending scheduled publication.'
        );
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'article.schedule-cancel',
        entityType: 'article',
        entityId: pageId,
        payload: { surface: actor.surface, apiKeyId: actor.apiKeyId },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { pageId, cancelledAt: now, scheduleVersion: scheduleVersion + 1 }
      };
    }
  );
}
