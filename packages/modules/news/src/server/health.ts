import { and, count, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import type { ModuleHealthContribution } from '@carlinacms/core/application-runtime';
import { db } from '@carlinacms/sveltekit/server/db';
import { pagePublicationSchedules } from '@carlinacms/sveltekit/server/db/schema/core';

export async function getNewsHealth(): Promise<ModuleHealthContribution[]> {
  if (!db) {
    return [
      {
        id: 'news.health.schedules',
        status: 'error',
        summary: 'The database is not configured.'
      }
    ];
  }
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 15 * 60_000);
  const [[pending], [failed], [overdue]] = await Promise.all([
    db
      .select({ total: count() })
      .from(pagePublicationSchedules)
      .where(
        and(
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt)
        )
      ),
    db
      .select({ total: count() })
      .from(pagePublicationSchedules)
      .where(
        and(
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt),
          isNotNull(pagePublicationSchedules.error)
        )
      ),
    db
      .select({ total: count() })
      .from(pagePublicationSchedules)
      .where(
        and(
          isNull(pagePublicationSchedules.completedAt),
          isNull(pagePublicationSchedules.cancelledAt),
          lte(pagePublicationSchedules.publishAt, now),
          or(
            isNull(pagePublicationSchedules.claimedAt),
            lt(pagePublicationSchedules.claimedAt, staleBefore)
          )
        )
      )
  ]);
  const failedCount = Number(failed?.total ?? 0);
  const overdueCount = Number(overdue?.total ?? 0);
  return [
    {
      id: 'news.health.schedules',
      status: failedCount ? 'error' : overdueCount ? 'warning' : 'ok',
      summary: failedCount
        ? `${failedCount} scheduled publication${failedCount === 1 ? '' : 's'} failed.`
        : overdueCount
          ? `${overdueCount} scheduled publication${overdueCount === 1 ? '' : 's'} overdue.`
          : 'News publication scheduling is healthy.',
      details: {
        pending: Number(pending?.total ?? 0),
        failed: failedCount,
        overdue: overdueCount
      }
    }
  ];
}
