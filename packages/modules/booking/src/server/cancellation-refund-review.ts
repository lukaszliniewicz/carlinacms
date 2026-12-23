import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  TransactionalMailDeliveryError,
  type TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';
import type {
  PaymentCancellationCompletionContract,
  PaymentCancellationFailedRefund
} from '@carlinacms/domain-contracts';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  DurableWorkDeferral,
  DurableWorkHandlerError,
  enqueueDurableWorkInTransaction,
  type DurableOutboxJob,
  type DurableWorkHandler,
  type DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';
import { withLeaseHeartbeat } from '@carlinacms/sveltekit/server/lease-heartbeat';
import type { NormalizedBookingCommunicationDispatchConfiguration } from './communication-dispatch';
import type { BookingDatabase } from './database';
import { bookingCancellationRequests, bookingReservations } from './db-schema';
import {
  BOOKING_CANCELLATION_OWNER,
  stopRequest,
  uuid,
  type RequestRow
} from './cancellation-request-model';
import { bookingRefundFailureNotice } from './cancellation-refund-notice.text';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { retryBookingTransaction } from './repository-internals/transaction-retry';

export const BOOKING_REFUND_REVIEW_TOPIC =
  'reservation-cancellation-refund-review';
export const BOOKING_REFUND_NOTICE_TOPIC =
  'reservation-cancellation-refund-failure-notice';
const REVIEW_CONTRACT = 'booking-cancellation-refund-review-v1';
const NOTICE_CONTRACT = 'booking-cancellation-refund-failure-notice-v1';
export const BOOKING_REFUND_REVIEW_HANDLER_KEY = `${BOOKING_CANCELLATION_OWNER}:${BOOKING_REFUND_REVIEW_TOPIC}`;
export const BOOKING_REFUND_NOTICE_HANDLER_KEY = `${BOOKING_CANCELLATION_OWNER}:${BOOKING_REFUND_NOTICE_TOPIC}`;
/** One row per refund that did not reach the guest, on the cancellation request. */
export const BOOKING_REFUND_FAILED_ACTION =
  'booking.reservation.cancellation.refund-failed';

export const BOOKING_CANCELLATION_ENTITY = 'booking_cancellation_request';

/** About 80 minutes, so that a mail outage does not lose the only email. */
const NOTICE_ATTEMPTS = 24;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const BOOKING_REFUND_REVIEW_FIRST_DELAY_MS = 10 * MINUTE_MS;
/** Banks can return a refund for up to 30 days; the extra day covers the last check. */
export const BOOKING_REFUND_REVIEW_WINDOW_MS = 31 * DAY_MS;
const REVIEW_RETENTION_MS = 120 * DAY_MS;
const NOTICE_RETENTION_MS = 30 * DAY_MS;

type Transaction = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];

/** Queue the check that keeps asking whether a cancellation's refunds arrived. */
export async function enqueueBookingRefundReview(
  tx: Transaction,
  row: Pick<RequestRow, 'id' | 'correlationId'>,
  now: Date,
  delayMs = BOOKING_REFUND_REVIEW_FIRST_DELAY_MS
): Promise<void> {
  await enqueueDurableWorkInTransaction(
    tx,
    {
      owner: BOOKING_CANCELLATION_OWNER,
      topic: BOOKING_REFUND_REVIEW_TOPIC,
      deduplicationKey: `booking:refund-review:${row.id}`,
      payload: { contractVersion: REVIEW_CONTRACT, cancellationId: row.id },
      payloadClassification: 'internal',
      correlationId: row.correlationId,
      availableAt: new Date(now.getTime() + delayMs),
      retentionExpiresAt: new Date(now.getTime() + REVIEW_RETENTION_MS)
    },
    { now: () => now }
  );
}

export interface BookingRefundReviewOptions {
  readonly database: BookingDatabase;
  readonly cancellationCompletion: Pick<
    PaymentCancellationCompletionContract,
    'reviewRefunds'
  >;
  readonly mailDelivery: Pick<
    TransactionalMailDeliveryAdapter,
    'sendTransactional'
  >;
  /** Without it a failed refund is recorded and shown, and nobody is emailed. */
  readonly communication?:
    NormalizedBookingCommunicationDispatchConfiguration | undefined;
}

function payloadOf(
  job: DurableOutboxJob,
  topic: string,
  contract: string
): Record<string, unknown> & { readonly cancellationId: string } {
  const payload = job.payload as Record<string, unknown> | null;
  if (
    job.owner !== BOOKING_CANCELLATION_OWNER ||
    job.topic !== topic ||
    job.status !== 'processing' ||
    !payload ||
    typeof payload !== 'object' ||
    payload.contractVersion !== contract ||
    typeof payload.cancellationId !== 'string' ||
    !uuid.test(payload.cancellationId)
  )
    throw new DurableWorkHandlerError('handler_failed', { retryable: false });
  return { ...payload, cancellationId: payload.cancellationId };
}

/**
 * Two jobs follow a cancellation's refunds. The review asks the payment
 * provider again, soon at first and daily later, until a returned refund can
 * no longer be expected. The notice tells staff about one that came back.
 */
export function createBookingRefundReviewHandlerRegistry(
  options: BookingRefundReviewOptions
): DurableWorkHandlerRegistry {
  const { database, cancellationCompletion, communication, mailDelivery } =
    options;

  async function readRequest(id: string): Promise<RequestRow> {
    const [row] = await database
      .select()
      .from(bookingCancellationRequests)
      .where(eq(bookingCancellationRequests.id, id))
      .limit(1);
    if (!row)
      throw new DurableWorkHandlerError('handler_failed', { retryable: false });
    return row;
  }

  /** Record each failed refund once, together with the email it causes. */
  async function recordFailures(
    row: RequestRow,
    refunds: readonly PaymentCancellationFailedRefund[]
  ): Promise<void> {
    await retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        await tx
          .select({ id: bookingCancellationRequests.id })
          .from(bookingCancellationRequests)
          .where(eq(bookingCancellationRequests.id, row.id))
          .limit(1)
          .for('update');
        const recorded = await tx
          .select({ payload: auditEvents.payload })
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.entityType, BOOKING_CANCELLATION_ENTITY),
              eq(auditEvents.entityId, row.id),
              eq(auditEvents.action, BOOKING_REFUND_FAILED_ACTION)
            )
          );
        const known = new Set(
          recorded.map(
            ({ payload }) =>
              (payload as { refundId?: unknown } | null)?.refundId
          )
        );
        const now = await bookingDatabaseNow(tx);
        for (const refund of refunds) {
          if (known.has(refund.refundId)) continue;
          await tx.insert(auditEvents).values({
            id: randomUUID(),
            actorId: 'booking-cancellation-worker',
            action: BOOKING_REFUND_FAILED_ACTION,
            entityType: BOOKING_CANCELLATION_ENTITY,
            entityId: row.id,
            createdAt: now,
            payload: {
              reservationId: row.reservationId,
              refundId: refund.refundId,
              amountMinor: refund.amountMinor,
              currency: refund.currency,
              surface: 'system',
              outcome: 'refund-failed'
            }
          });
          if (!communication) continue;
          await enqueueDurableWorkInTransaction(
            tx,
            {
              owner: BOOKING_CANCELLATION_OWNER,
              topic: BOOKING_REFUND_NOTICE_TOPIC,
              deduplicationKey: `booking:refund-failure:${refund.refundId}`,
              payload: {
                contractVersion: NOTICE_CONTRACT,
                cancellationId: row.id,
                refundId: refund.refundId,
                amountMinor: refund.amountMinor,
                currency: refund.currency
              },
              payloadClassification: 'internal',
              correlationId: row.correlationId,
              maxAttempts: NOTICE_ATTEMPTS,
              availableAt: now,
              retentionExpiresAt: new Date(now.getTime() + NOTICE_RETENTION_MS)
            },
            { now: () => now }
          );
        }
      })
    );
  }

  const review: DurableWorkHandler = async (context) => {
    const { cancellationId } = payloadOf(
      context.job,
      BOOKING_REFUND_REVIEW_TOPIC,
      REVIEW_CONTRACT
    );
    return withLeaseHeartbeat(context, async () => {
      const row = await readRequest(cancellationId);
      const result = await cancellationCompletion.reviewRefunds?.(
        stopRequest(row)
      );
      if (!result?.ok) throw new DurableWorkHandlerError('handler_failed');
      if (result.failedRefunds.length > 0)
        await recordFailures(row, result.failedRefunds);
      const age =
        Date.now() -
        (result.paidAt ? Date.parse(result.paidAt) : +row.updatedAt);
      const watching =
        result.paidAt !== null && age < BOOKING_REFUND_REVIEW_WINDOW_MS;
      if (result.pending || watching)
        return new DurableWorkDeferral(
          Math.min(Math.max(age, BOOKING_REFUND_REVIEW_FIRST_DELAY_MS), DAY_MS)
        );
      // Ending the watch without a last answer needs an operator's look.
      if (result.unanswered)
        throw new DurableWorkHandlerError('handler_failed');
      return undefined;
    });
  };

  const notice: DurableWorkHandler = async (context) => {
    const payload = payloadOf(
      context.job,
      BOOKING_REFUND_NOTICE_TOPIC,
      NOTICE_CONTRACT
    );
    const { refundId, amountMinor, currency } = payload;
    if (
      !communication ||
      typeof refundId !== 'string' ||
      !uuid.test(refundId) ||
      typeof amountMinor !== 'number' ||
      typeof currency !== 'string'
    )
      throw new DurableWorkHandlerError('handler_failed', { retryable: false });
    await withLeaseHeartbeat(context, async () => {
      const row = await readRequest(payload.cancellationId);
      const [reservation] = await database
        .select({
          id: bookingReservations.id,
          arrival: bookingReservations.arrival,
          departure: bookingReservations.departure
        })
        .from(bookingReservations)
        .where(eq(bookingReservations.id, row.reservationId))
        .limit(1);
      if (!reservation) throw new DurableWorkHandlerError('handler_failed');
      try {
        await mailDelivery.sendTransactional(
          {
            to: communication.internalRecipient,
            ...bookingRefundFailureNotice(communication.internalLocale, {
              reservationReference: reservation.id,
              arrival: reservation.arrival,
              departure: reservation.departure,
              amountMinor,
              currency,
              datesReleased: row.state === 'completed'
            }),
            idempotencyKey: `booking:refund-failure:${refundId}`,
            messageId: `<booking-refund-failure.${refundId}@${communication.messageIdDomain}>`
          },
          context.signal ? { signal: context.signal } : undefined
        );
      } catch (error) {
        // An unreachable mail server also counts as an uncertain send. Staff
        // reading this twice is better than nobody reading it.
        throw new DurableWorkHandlerError('handler_failed', {
          retryable: !(
            error instanceof TransactionalMailDeliveryError &&
            error.outcome === 'permanent'
          )
        });
      }
    });
  };

  return Object.freeze({
    [BOOKING_REFUND_REVIEW_HANDLER_KEY]: review,
    [BOOKING_REFUND_NOTICE_HANDLER_KEY]: notice
  });
}
