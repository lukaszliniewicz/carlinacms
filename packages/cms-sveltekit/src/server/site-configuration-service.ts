import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import { siteNavigationAreas } from '@carlinacms/core/site-definition';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  siteConfiguration,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getSiteConfiguration,
  getSiteLocales,
  normalizeTranslationReviewPolicy
} from '@carlinacms/sveltekit/server/locale';
import { invalidateServerCache } from '@carlinacms/sveltekit/server/server-cache';
import { creatablePageKinds } from '@carlinacms/sveltekit/server/content/page-kinds';

type SiteConfigurationResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      details?: Record<string, unknown>;
    };

export async function getCoreSiteOverview(): Promise<
  SiteConfigurationResult<Record<string, unknown>>
> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  const [configuration, locales, records] = await Promise.all([
    getSiteConfiguration(),
    getSiteLocales({ includeDrafts: true }),
    db.select().from(siteSettings).orderBy(asc(siteSettings.locale))
  ]);
  return {
    ok: true,
    status: 200,
    data: {
      configuration,
      locales,
      navigationAreas: siteNavigationAreas(getConfiguredSiteDefinition()),
      // The kinds page.create accepts; the standard page has no label here.
      creatablePageKinds: creatablePageKinds(getConfiguredCmsRegistry()),
      settings: records.map((record) => ({
        locale: record.locale,
        lockVersion: record.lockVersion,
        updatedAt: record.updatedAt
      }))
    }
  };
}

export async function updateCoreSiteConfiguration(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<SiteConfigurationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      details: { code: 'database_not_configured' }
    };
  }
  if (!actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      message:
        'Administrator access is required to change global configuration.'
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
    async (tx): Promise<SiteConfigurationResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1)
        .for('update');
      if (!current) {
        return {
          ok: false,
          status: 404,
          message: 'Site configuration was not found.'
        };
      }
      if (current.lockVersion !== lockVersion) {
        return {
          ok: false,
          status: 409,
          message:
            'Site configuration changed elsewhere. Read it again before saving.',
          details: {
            code: 'site.configuration_changed_elsewhere',
            currentLockVersion: current.lockVersion
          }
        };
      }
      const translationReviewPolicy =
        input.translationReviewPolicy === undefined
          ? normalizeTranslationReviewPolicy(current.translationReviewPolicy)
          : normalizeTranslationReviewPolicy(input.translationReviewPolicy);
      const nextVersion = current.lockVersion + 1;
      const update = await tx
        .update(siteConfiguration)
        .set({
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
          message:
            'Site configuration changed elsewhere. Read it again before saving.',
          details: { code: 'site.configuration_changed_elsewhere' }
        };
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'site.modules.update',
        entityType: 'site_configuration',
        entityId: current.id,
        payload: {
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
          translationReviewPolicy,
          lockVersion: nextVersion
        }
      };
    }
  );
  if (outcome.ok) invalidateServerCache('site-configuration');
  return outcome;
}
