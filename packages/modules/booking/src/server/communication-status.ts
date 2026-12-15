import { desc, eq, sql } from 'drizzle-orm';
import { DurableWorkHandlerError } from '@carlinacms/sveltekit/server/durable-work';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import type { BookingDatabase } from './database';
import {
  bookingCommunicationDispatches,
  bookingReservations
} from './db-schema';

/** Bounded, metadata-only status for privileged operations. */
export async function listBookingCommunicationDeliveryStatus(
  database: BookingDatabase,
  options: { readonly limit?: number } = {}
): Promise<
  readonly {
    readonly dispatchId: string;
    readonly reservationId: string;
    readonly topic: string;
    readonly state: string;
    readonly acceptedAt: string | null;
    readonly sendStartedAt: string | null;
    readonly failureCode: string | null;
    readonly attempts: number;
    readonly jobStatus: string;
    readonly lastErrorCode: string | null;
    readonly needsReview: boolean;
  }[]
> {
  const limit = options.limit ?? 100;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new TypeError('limit must be 1..100');
  try {
    const rows = await database
      .select({
        dispatchId: bookingCommunicationDispatches.id,
        reservationId: bookingReservations.id,
        topic: bookingCommunicationDispatches.topic,
        state: bookingCommunicationDispatches.dispatchState,
        acceptedAt: bookingCommunicationDispatches.acceptedAt,
        sendStartedAt: bookingCommunicationDispatches.sendStartedAt,
        failureCode: bookingCommunicationDispatches.failureCode,
        attempts: durableOutboxJobs.attempts,
        jobStatus: durableOutboxJobs.status,
        lastErrorCode: durableOutboxJobs.lastErrorCode,
        needsReview: sql<boolean>`CASE WHEN ${bookingCommunicationDispatches.dispatchState} IN ('failed', 'uncertain') OR (${durableOutboxJobs.status} = 'dead' AND ${bookingCommunicationDispatches.dispatchState} <> 'suppressed') THEN 1 ELSE 0 END`
      })
      .from(bookingCommunicationDispatches)
      .innerJoin(
        bookingReservations,
        eq(bookingReservations.id, bookingCommunicationDispatches.reservationId)
      )
      .innerJoin(
        durableOutboxJobs,
        eq(durableOutboxJobs.id, bookingCommunicationDispatches.outboxJobId)
      )
      .orderBy(
        desc(
          sql`CASE WHEN ${bookingCommunicationDispatches.dispatchState} IN ('failed', 'uncertain') OR (${durableOutboxJobs.status} = 'dead' AND ${bookingCommunicationDispatches.dispatchState} <> 'suppressed') THEN 1 ELSE 0 END`
        ),
        desc(bookingCommunicationDispatches.createdAt),
        desc(bookingCommunicationDispatches.id)
      )
      .limit(limit);
    return rows.map((row) =>
      Object.freeze({
        ...row,
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        sendStartedAt: row.sendStartedAt?.toISOString() ?? null,
        needsReview: Boolean(row.needsReview)
      })
    );
  } catch {
    throw new DurableWorkHandlerError('handler_failed');
  }
}
