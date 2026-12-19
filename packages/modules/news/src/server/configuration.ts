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
import { newsConfiguration } from './db-schema';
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
      // The legacy columns are read in this release because the previous
      // release writes only them; copying them into the News row once, in the
      // migration, would leave a 0.10.0 write after the copy unread. This
      // also keeps reads working while news_configuration is absent (a
      // code-first deploy, or a migration rolled back before the code). One
      // statement, so the settings and the lock version a save sends back
      // always come from the same committed state. Every installation of this
      // release has the legacy columns: the engine's site_configuration schema
      // declares them until the contract train, which drops them only after
      // reads have switched to the News row. The migration's columns-absent
      // branches serve that later state.
      const [row] = await db
        .select({
          lockVersion: siteConfiguration.lockVersion,
          enabled: siteConfiguration.legacyModuleEnabled,
          slug: siteConfiguration.legacyModuleSlug
        })
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1);
      if (row) {
        return {
          ...readNewsConfiguration({
            newsEnabled: row.enabled,
            newsSlug: row.slug
          }),
          lockVersion: row.lockVersion
        };
      }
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
 * News keeps its enabled flag and address in its own `news_configuration`
 * row, and saves write it together with the core settings under the site
 * configuration's lock version.
 *
 * This release reads the legacy compatibility columns in `site_configuration`
 * because the previous release writes only them; the News row is kept in step
 * by every save so the next release can switch reads to it. The dual write
 * stays in one transaction under the row lock, which also keeps a code
 * rollback to the previous release correct.
 */
export async function updateNewsConfiguration(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<NewsConfigurationResult> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'database_not_configured'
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

      // The locked row's legacy columns are the source of truth in this
      // release: a value the previous release wrote after the migration's
      // copy must survive a save that changes another setting, so read it
      // here rather than from the News row this save is about to overwrite.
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
          // The legacy columns stay for one release and are what this release
          // reads; writing them with the News row in this transaction keeps a
          // code rollback to the previous release correct and the News row in
          // step for the next release's read switch.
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
      await tx
        .insert(newsConfiguration)
        .values({ id: current.id, enabled: newsEnabled, slug: newsSlug })
        .onDuplicateKeyUpdate({
          set: { enabled: newsEnabled, slug: newsSlug, updatedAt: new Date() }
        });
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
