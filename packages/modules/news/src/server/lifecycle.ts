import { and, eq, isNull, sql } from 'drizzle-orm';
import { createContentTypeLifecycle } from '@carlinacms/sveltekit/server/content/content-type-lifecycle';
import { pagePublicationSchedules } from '@carlinacms/sveltekit/server/db/schema/core';
import { contentEntries } from './db-schema';

/** Completed and cancelled schedules keep their history. */
const pendingSchedule = (pageId: string) =>
  and(
    eq(pagePublicationSchedules.pageId, pageId),
    isNull(pagePublicationSchedules.completedAt),
    isNull(pagePublicationSchedules.cancelledAt)
  );

export const newsContentTypeLifecycle = createContentTypeLifecycle([
  {
    contentType: 'article',
    async published({ transaction: tx, page, occurredAt }) {
      await tx
        .update(contentEntries)
        .set({
          firstPublishedAt: sql`coalesce(${contentEntries.firstPublishedAt}, ${occurredAt})`,
          updatedAt: occurredAt
        })
        .where(eq(contentEntries.pageGroupId, page.pageGroupId));
      await tx
        .update(pagePublicationSchedules)
        .set({
          cancelledAt: occurredAt,
          claimedAt: null,
          claimedBy: null,
          version: sql`${pagePublicationSchedules.version} + 1`,
          updatedAt: occurredAt
        })
        .where(pendingSchedule(page.id));
    },
    async unpublished({ transaction: tx, page, occurredAt }) {
      await tx
        .update(pagePublicationSchedules)
        .set({
          cancelledAt: occurredAt,
          claimedAt: null,
          claimedBy: null,
          version: sql`${pagePublicationSchedules.version} + 1`,
          updatedAt: occurredAt
        })
        .where(pendingSchedule(page.id));
    }
  }
]);
