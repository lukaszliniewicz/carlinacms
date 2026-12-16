import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  mediaUsages,
  pageGroups,
  pagePublications,
  pages,
  revisions
} from '@carlinacms/sveltekit/server/db/schema/core';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { ContentTypeLifecycle } from './content-type-lifecycle';
import {
  draftPageMediaReferences,
  replacePageMediaUsages
} from './page-media-usages';
import { isCreatablePageKind } from './page-kinds';
import { cancelPendingPageSchedule } from './page-schedules';

type LifecycleActor = {
  userId: string;
  isAdmin: boolean;
  /** Publish capability; omitted legacy actors mean "same as isAdmin". */
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
  /** Set when an agent attested that its operator confirmed the command. */
  operatorAttested?: true;
};
type LifecycleResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      /** The stable `page.…` code for display translation. */
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

export async function unpublishPage(
  pageId: string,
  lockVersion: number,
  actor: LifecycleActor,
  contentTypeLifecycle?: ContentTypeLifecycle
): Promise<LifecycleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  if (!(actor.canPublish ?? actor.isAdmin))
    return {
      ok: false,
      status: 403,
      code: 'page.unpublish_not_allowed',
      message: 'Publisher access is required to unpublish pages.',
      details: { code: 'page.unpublish_not_allowed' }
    };
  return db.transaction(
    async (tx): Promise<LifecycleResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          code: 'page.not_found',
          message: 'Page not found.',
          details: { code: 'page.not_found' }
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          code: 'page.changed_elsewhere',
          message:
            'This page changed elsewhere. Read it again before unpublishing.',
          details: {
            currentLockVersion: current.lockVersion,
            code: 'page.changed_elsewhere'
          }
        };
      const nextVersion = current.lockVersion + 1;
      await tx
        .delete(pagePublications)
        .where(eq(pagePublications.pageId, current.id));
      const saved = await tx
        .update(pages)
        .set({
          status: 'draft',
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(pages.id, current.id),
            eq(pages.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          code: 'page.changed_elsewhere',
          message:
            'This page changed elsewhere. Read it again before unpublishing.',
          details: { code: 'page.changed_elsewhere' }
        };
      // A page taken off the site does not come back on its own: a pending
      // scheduled publication is cancelled with it.
      const cancelledSchedules = await cancelPendingPageSchedule(
        tx,
        current.id,
        new Date()
      );
      // Media that only the removed publication showed is no longer protected.
      await replacePageMediaUsages(tx, current.id, [
        draftPageMediaReferences(
          current,
          getConfiguredCmsRegistry().getEditableSurfacesFor(
            'page',
            current.kind
          ),
          getConfiguredCmsRegistry().blocks
        )
      ]);
      await contentTypeLifecycle?.unpublished({
        transaction: tx,
        page: current,
        occurredAt: new Date()
      });
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'page.unpublish',
        entityType: 'page',
        entityId: current.id,
        payload: {
          locale: current.locale,
          scheduleCancelled: cancelledSchedules.length > 0,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageId: current.id,
          status: 'draft',
          lockVersion: nextVersion,
          scheduleCancelled: cancelledSchedules.length > 0
        }
      };
    }
  );
}

export async function deletePageDraft(
  pageId: string,
  lockVersion: number,
  actor: LifecycleActor
): Promise<LifecycleResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'page.delete_not_allowed',
      message: 'Administrator access is required to delete page drafts.',
      details: { code: 'page.delete_not_allowed' }
    };
  return db.transaction(
    async (tx): Promise<LifecycleResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          code: 'page.not_found',
          message: 'Page not found.',
          details: { code: 'page.not_found' }
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          code: 'page.changed_elsewhere',
          message:
            'This page changed elsewhere. Read it again before deleting.',
          details: {
            currentLockVersion: current.lockVersion,
            code: 'page.changed_elsewhere'
          }
        };
      if (
        current.seedOwned ||
        !isCreatablePageKind(getConfiguredCmsRegistry(), current.kind)
      )
        return {
          ok: false,
          status: 400,
          code: 'page.delete_restricted',
          message:
            'Only custom pages of a kind editors can create may be permanently deleted. Use archive or unpublish for managed page types.',
          details: { code: 'page.delete_restricted' }
        };
      const [publication] = await tx
        .select({ id: pagePublications.id })
        .from(pagePublications)
        .where(eq(pagePublications.pageId, current.id))
        .limit(1);
      if (publication)
        return {
          ok: false,
          status: 409,
          code: 'page.delete_requires_unpublish',
          message: 'Unpublish this page before deleting its draft.',
          details: { code: 'page.delete_requires_unpublish' }
        };
      const [translation] = await tx
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.sourcePageId, current.id))
        .limit(1);
      if (translation)
        return {
          ok: false,
          status: 409,
          code: 'page.delete_requires_no_translations',
          message:
            'Remove this page’s translations before deleting the source page.',
          details: { code: 'page.delete_requires_no_translations' }
        };
      const removed = await tx
        .delete(pages)
        .where(
          and(
            eq(pages.id, current.id),
            eq(pages.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(removed) !== 1)
        return {
          ok: false,
          status: 409,
          code: 'page.changed_elsewhere',
          message:
            'This page changed elsewhere. Read it again before deleting.',
          details: { code: 'page.changed_elsewhere' }
        };
      await tx
        .delete(mediaUsages)
        .where(
          and(
            eq(mediaUsages.ownerType, 'page'),
            eq(mediaUsages.ownerId, current.id)
          )
        );
      await tx
        .delete(revisions)
        .where(
          and(
            eq(revisions.entityType, 'page'),
            eq(revisions.entityId, current.id)
          )
        );
      const [remaining] = await tx
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.pageGroupId, current.pageGroupId))
        .limit(1);
      if (!remaining) {
        await tx
          .delete(pageGroups)
          .where(eq(pageGroups.id, current.pageGroupId));
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'page.delete',
        entityType: 'page',
        entityId: current.id,
        payload: {
          locale: current.locale,
          slug: current.slug,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId,
          ...(actor.operatorAttested ? { operatorAttested: true } : {})
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { pageId: current.id, deleted: true }
      };
    }
  );
}
