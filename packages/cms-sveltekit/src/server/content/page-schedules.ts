import { and, eq, isNull, sql } from 'drizzle-orm';
import type { db } from '@carlinacms/sveltekit/server/db';
import { pagePublicationSchedules } from '@carlinacms/sveltekit/server/db/schema/core';

type CoreTransaction = Parameters<
  NonNullable<typeof db>['transaction']
>[0] extends (transaction: infer T) => unknown
  ? T
  : never;

/** Rows of a page's schedule that have neither run nor been cancelled. */
export const pendingPageSchedule = (pageId: string) =>
  and(
    eq(pagePublicationSchedules.pageId, pageId),
    isNull(pagePublicationSchedules.completedAt),
    isNull(pagePublicationSchedules.cancelledAt)
  );

/**
 * Cancels the page's pending schedule, if it has one, and returns it. Callers
 * hold the page row lock, so the worker (which takes the page lock before the
 * schedule row) cannot publish the snapshot in between.
 */
export async function cancelPendingPageSchedule(
  tx: CoreTransaction,
  pageId: string,
  occurredAt: Date
) {
  const pending = await tx
    .select({
      id: pagePublicationSchedules.id,
      publishAt: pagePublicationSchedules.publishAt
    })
    .from(pagePublicationSchedules)
    .where(pendingPageSchedule(pageId))
    .for('update');
  if (!pending.length) return [];
  await tx
    .update(pagePublicationSchedules)
    .set({
      cancelledAt: occurredAt,
      claimedAt: null,
      claimedBy: null,
      version: sql`${pagePublicationSchedules.version} + 1`,
      updatedAt: occurredAt
    })
    .where(pendingPageSchedule(pageId));
  return pending;
}
