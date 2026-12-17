import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { CoreSiteConfiguration } from '@carlinacms/core/content-types';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { siteConfiguration } from '@carlinacms/sveltekit/server/db/schema/configuration';
import { normalizeTranslationReviewPolicy } from '@carlinacms/sveltekit/server/locale';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { contentFallbackAllowed } from '@carlinacms/sveltekit/server/runtime-config';
import {
  invalidateServerCache,
  memoizeServer
} from '@carlinacms/sveltekit/server/server-cache';
import {
  defaultNewsConfiguration,
  readNewsConfiguration
} from '../configuration';
import { NEWS_SLUG_PATTERN, normalizeNewsSlug } from '../paths';
import type { NewsConfiguration } from '../types';

export interface StoredNewsConfiguration extends NewsConfiguration {
  lockVersion: number;
}

type NewsConfigurationResult =
  | {
      ok: true;
      status: 200;
      data: CoreSiteConfiguration & { newsEnabled: boolean; newsSlug: string };
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      details?: Record<string, unknown>;
    };

async function loadNewsConfiguration(): Promise<StoredNewsConfiguration> {
  if (db) {
    try {
      const [row] = await db
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1);
      if (row)
        return {
          ...readNewsConfiguration({
            newsEnabled: row.legacyModuleEnabled,
            newsSlug: row.legacyModuleSlug
          }),
          lockVersion: row.lockVersion
        };
      if (!contentFallbackAllowed)
        throw new Error('The site configuration record is missing.');
    } catch (cause) {
      if (!contentFallbackAllowed) throw cause;
    }
  }
  return { ...defaultNewsConfiguration, lockVersion: 1 };
}

export function getNewsConfiguration(): Promise<StoredNewsConfiguration> {
  return memoizeRequest('news:configuration', () =>
    memoizeServer('news:configuration', 15_000, loadNewsConfiguration)
  );
}

/**
 * The current deployment stores core and News settings in one legacy row.
 * This module-owned adapter is the only place that understands the News
 * columns; a future storage migration can replace it without changing callers.
 */
export async function updateNewsConfiguration(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<NewsConfigurationResult> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.'
    };
  if (!actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to change global modules.'
    };
  }
  const lockVersion = Number(input.lockVersion);
  if (!Number.isInteger(lockVersion) || lockVersion < 1) {
    return {
      ok: false,
      status: 400,
      message: 'Read the site configuration first and send its lockVersion.'
    };
  }

  const outcome = await db.transaction(
    async (tx): Promise<NewsConfigurationResult> => {
      const [current] = await tx
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'Site configuration was not found.'
        };
      if (current.lockVersion !== lockVersion) {
        return {
          ok: false,
          status: 409,
          code: 'news.configuration_changed_elsewhere',
          message:
            'Site configuration changed elsewhere. Read it again before saving.',
          details: {
            code: 'news.configuration_changed_elsewhere',
            currentLockVersion: current.lockVersion
          }
        };
      }

      const currentNews = readNewsConfiguration({
        newsEnabled: current.legacyModuleEnabled,
        newsSlug: current.legacyModuleSlug
      });
      const requestedSlug =
        input.newsSlug === undefined
          ? currentNews.slug
          : String(input.newsSlug).trim().toLowerCase();
      if (
        !NEWS_SLUG_PATTERN.test(requestedSlug) ||
        requestedSlug.length > 180
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Use a lowercase hyphenated news address.'
        };
      }
      const newsSlug = normalizeNewsSlug(requestedSlug);
      if (newsSlug !== currentNews.slug) {
        const [collision] = await tx
          .select({ id: pages.id })
          .from(pages)
          .where(and(eq(pages.slug, newsSlug), ne(pages.kind, 'article')))
          .limit(1);
        if (collision) {
          return {
            ok: false,
            status: 409,
            code: 'news.slug_taken',
            message: `/${newsSlug} is already used by another page.`,
            details: { code: 'news.slug_taken' }
          };
        }
      }

      const newsEnabled =
        input.newsEnabled === undefined
          ? currentNews.enabled
          : input.newsEnabled === true;
      const translationReviewPolicy =
        input.translationReviewPolicy === undefined
          ? normalizeTranslationReviewPolicy(current.translationReviewPolicy)
          : normalizeTranslationReviewPolicy(input.translationReviewPolicy);
      const nextVersion = current.lockVersion + 1;
      const update = await tx
        .update(siteConfiguration)
        .set({
          legacyModuleEnabled: newsEnabled,
          legacyModuleSlug: newsSlug,
          translationReviewPolicy,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(siteConfiguration.id, current.id),
            eq(siteConfiguration.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(update) !== 1) {
        return {
          ok: false,
          status: 409,
          code: 'news.configuration_changed_elsewhere',
          message:
            'Site configuration changed elsewhere. Read it again before saving.',
          details: { code: 'news.configuration_changed_elsewhere' }
        };
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'site.modules.update',
        entityType: 'site_configuration',
        entityId: current.id,
        payload: {
          newsEnabled,
          newsSlug,
          translationReviewPolicy,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          primaryLocale: current.primaryLocale,
          newsEnabled,
          newsSlug,
          translationReviewPolicy,
          lockVersion: nextVersion
        }
      };
    }
  );
  if (outcome.ok) {
    invalidateServerCache('site-configuration');
    invalidateServerCache('news:configuration');
  }
  return outcome;
}
