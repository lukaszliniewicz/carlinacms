import { and, eq, sql } from 'drizzle-orm';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import type { PaymentCancellationFailedRefund } from '@carlinacms/domain-contracts';
import type { BookingDatabase } from './database';
import { bookingCancellationRequests } from './db-schema';
import {
  BOOKING_CANCELLATION_ENTITY,
  BOOKING_REFUND_FAILED_ACTION
} from './cancellation-refund-review';
import {
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  stopRequest,
  summary,
  uuid,
  type BookingCancellationRequestSummary
} from './cancellation-request-model';

export type BookingCancellationDelivery =
  | 'queued'
  | 'processing'
  | 'retrying'
  /** The bank has not finished the refund. */
  | 'refund-pending'
  /** The refund did not reach the guest, before or after completion. */
  | 'refund-failed'
  | 'attention'
  | 'completed';

export type BookingCancellationStatusResult =
  | {
      readonly ok: true;
      readonly value: {
        readonly request: BookingCancellationRequestSummary;
        readonly delivery: BookingCancellationDelivery;
        /** The money that did not reach the guest, with `refund-failed`. */
        readonly failedRefund?: {
          readonly amountMinor: number;
          readonly currency: string;
        };
      } | null;
    }
  | { readonly ok: false; readonly code: 'invalid-input' | 'unavailable' };

/** Read-only staff projection; authorization belongs to the installation. */
export function createBookingCancellationStatusReader(options: {
  readonly database: BookingDatabase;
}): (reservationId: string) => Promise<BookingCancellationStatusResult> {
  if (!options?.database)
    throw new TypeError('Booking cancellation status requires a database.');
  const { database } = options;
  return async (
    reservationId: string
  ): Promise<BookingCancellationStatusResult> => {
    if (typeof reservationId !== 'string' || !uuid.test(reservationId))
      return { ok: false, code: 'invalid-input' };
    try {
      const rows = await database
        .select({
          request: bookingCancellationRequests,
          job: durableOutboxJobs
        })
        .from(bookingCancellationRequests)
        .leftJoin(
          durableOutboxJobs,
          and(
            eq(durableOutboxJobs.owner, BOOKING_CANCELLATION_OWNER),
            eq(durableOutboxJobs.topic, BOOKING_CANCELLATION_TOPIC),
            eq(
              durableOutboxJobs.deduplicationKey,
              sql<string>`CONCAT('booking:cancellation:', ${bookingCancellationRequests.id})`
            )
          )
        )
        .where(eq(bookingCancellationRequests.reservationId, reservationId))
        .limit(2);
      const first = rows[0];
      if (!first) return { ok: true, value: null };
      if (rows.length > 1 && rows[1]!.request.id !== first.request.id)
        return { ok: false, code: 'unavailable' };
      const row = first.request;
      stopRequest(row);
      const request = summary(row);
      const failures = await database
        .select({ payload: auditEvents.payload })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityType, BOOKING_CANCELLATION_ENTITY),
            eq(auditEvents.entityId, row.id),
            eq(auditEvents.action, BOOKING_REFUND_FAILED_ACTION)
          )
        );
      if (failures.length > 0) {
        const refunds = failures.map(
          ({ payload }) => payload as PaymentCancellationFailedRefund
        );
        return {
          ok: true,
          value: {
            request,
            delivery: 'refund-failed',
            failedRefund: {
              amountMinor: refunds.reduce(
                (total, refund) => total + refund.amountMinor,
                0
              ),
              currency: refunds[0]!.currency
            }
          }
        };
      }
      if (request.cancellationComplete)
        return { ok: true, value: { request, delivery: 'completed' } };

      const job = rows.length === 1 ? first.job : null;
      let delivery: BookingCancellationDelivery = 'attention';
      if (
        job &&
        job.payload !== null &&
        job.payloadRedactedAt === null &&
        job.retentionExpiresAt instanceof Date &&
        Number.isFinite(job.retentionExpiresAt.getTime()) &&
        job.retentionExpiresAt.getTime() > Date.now() &&
        job.deadLetteredAt === null &&
        job.completedAt === null
      ) {
        // Only a wait for the refund puts a started job back without attempts
        // and with a later time.
        if (job.status === 'queued' && job.attempts === 0)
          delivery =
            row.state === 'collection-stopped' &&
            job.availableAt > job.updatedAt
              ? 'refund-pending'
              : 'queued';
        else if (job.status === 'queued' && job.attempts > 0)
          delivery = 'retrying';
        else if (job.status === 'processing') delivery = 'processing';
      }
      return { ok: true, value: { request, delivery } };
    } catch {
      return { ok: false, code: 'unavailable' };
    }
  };
}
