import { eq, sql } from 'drizzle-orm';
import { createContentTypeLifecycle } from '@carlinacms/sveltekit/server/content/content-type-lifecycle';
import { pagePublicationSchedules } from '@carlinacms/sveltekit/server/db/schema/core';
import { contentEntries } from './db-schema';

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
          updatedAt: occurredAt
        })
        .where(eq(pagePublicationSchedules.pageId, page.id));
    },
    async unpublished({ transaction: tx, page, occurredAt }) {
      await tx
        .update(pagePublicationSchedules)
        .set({
          cancelledAt: occurredAt,
          claimedAt: null,
          claimedBy: null,
          updatedAt: occurredAt
        })
        .where(eq(pagePublicationSchedules.pageId, page.id));
    }
  }
]);
