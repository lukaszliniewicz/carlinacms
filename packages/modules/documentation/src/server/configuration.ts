import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { contentFallbackAllowed } from '@carlinacms/sveltekit/server/runtime-config';
import {
  invalidateServerCache,
  memoizeServer
} from '@carlinacms/sveltekit/server/server-cache';
import {
  defaultDocumentationConfiguration,
  readDocumentationConfiguration
} from '../configuration';
import {
  DOCUMENTATION_SLUG_PATTERN,
  normalizeDocumentationSlug
} from '../paths';
import type { StoredDocumentationConfiguration } from '../types';
import { documentationConfiguration } from './db-schema';

type DocumentationConfigurationResult =
  | {
      ok: true;
      status: 200;
      data: StoredDocumentationConfiguration;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      details?: Record<string, unknown>;
    };

async function loadDocumentationConfiguration(): Promise<StoredDocumentationConfiguration> {
  if (db) {
    try {
      const [row] = await db
        .select()
        .from(documentationConfiguration)
        .where(eq(documentationConfiguration.id, 'documentation'))
        .limit(1);
      if (row) return readDocumentationConfiguration(row);
      if (!contentFallbackAllowed) {
        throw new Error('The Documentation configuration record is missing.');
      }
    } catch (cause) {
      if (!contentFallbackAllowed) throw cause;
    }
  }
  return {
    ...defaultDocumentationConfiguration,
    lockVersion: 1
  };
}

export function getDocumentationConfiguration(): Promise<StoredDocumentationConfiguration> {
  return memoizeRequest('documentation:configuration', () =>
    memoizeServer(
      'documentation:configuration',
      15_000,
      loadDocumentationConfiguration
    )
  );
}

export async function updateDocumentationConfiguration(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<DocumentationConfigurationResult> {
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
      message: 'Administrator access is required to configure documentation.'
    };
  }
  const lockVersion = Number(input.lockVersion);
  if (!Number.isInteger(lockVersion) || lockVersion < 1) {
    return {
      ok: false,
      status: 400,
      message:
        'Read the Documentation configuration first and send its lockVersion.'
    };
  }

  const result = await db.transaction(
    async (tx): Promise<DocumentationConfigurationResult> => {
      const [current] = await tx
        .select()
        .from(documentationConfiguration)
        .where(eq(documentationConfiguration.id, 'documentation'))
        .limit(1)
        .for('update');
      if (!current) {
        return {
          ok: false,
          status: 404,
          message:
            'Documentation configuration was not found. Apply the package migration first.'
        };
      }
      if (current.lockVersion !== lockVersion) {
        return {
          ok: false,
          status: 409,
          message:
            'Documentation configuration changed elsewhere. Read it again before saving.',
          details: {
            code: 'documentation.configuration_changed_elsewhere',
            currentLockVersion: current.lockVersion
          }
        };
      }
      const requestedSlug =
        input.documentationSlug === undefined
          ? current.slug
          : String(input.documentationSlug).trim().toLowerCase();
      if (
        !DOCUMENTATION_SLUG_PATTERN.test(requestedSlug) ||
        requestedSlug.length > 180
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Use a lowercase, hyphenated documentation address.'
        };
      }
      const slug = normalizeDocumentationSlug(requestedSlug);
      const [collision] = await tx
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.slug, slug), ne(pages.kind, 'documentation')))
        .limit(1);
      if (collision) {
        return {
          ok: false,
          status: 409,
          message: `/${slug} is already used by another page.`
        };
      }
      const enabled =
        input.documentationEnabled === undefined
          ? current.enabled
          : input.documentationEnabled === true;
      const nextVersion = current.lockVersion + 1;
      const update = await tx
        .update(documentationConfiguration)
        .set({
          enabled,
          slug,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(documentationConfiguration.id, current.id),
            eq(documentationConfiguration.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(update) !== 1) {
        return {
          ok: false,
          status: 409,
          message:
            'Documentation configuration changed elsewhere. Read it again before saving.',
          details: { code: 'documentation.configuration_changed_elsewhere' }
        };
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'site.modules.update',
        entityType: 'documentation_configuration',
        entityId: current.id,
        payload: {
          documentationEnabled: enabled,
          documentationSlug: slug,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { enabled, slug, lockVersion: nextVersion }
      };
    }
  );
  if (result.ok) {
    invalidateServerCache('documentation:configuration');
  }
  return result;
}
