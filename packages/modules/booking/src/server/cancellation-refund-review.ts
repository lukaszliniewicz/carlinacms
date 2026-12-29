import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { TransactionalMailDeliveryAdapter } from '@carlinacms/core/mail-delivery';
import type {
  PaymentCancellationAcceptedRefund,
  PaymentCancellationCompletionContract,
  PaymentCancellationRefund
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
import {
  BOOKING_REFUND_NOTICE_ATTEMPTS,
  BOOKING_REFUND_NOTICE_RETENTION_MS,
  sendBookingRefundFailureNotice
} from './refund-failure-notice';
import {
  isLatestBookingRefundReport,
  outstandingBookingRefundReports,
  type BookingRefundReport
} from './refund-reports';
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
/** One row for each of those that the provider turned out to have after all. */
export const BOOKING_REFUND_FOUND_ACTION =
  'booking.reservation.cancellation.refund-found';

export const BOOKING_CANCELLATION_ENTITY = 'booking_cancellation_request';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const BOOKING_REFUND_REVIEW_FIRST_DELAY_MS = 10 * MINUTE_MS;
/** Banks can return a refund for up to 30 days; the extra day covers the last check. */
export const BOOKING_REFUND_REVIEW_WINDOW_MS = 31 * DAY_MS;
/** The cancellation's own job can be retried for a year; its refunds follow. */
const REVIEW_RETENTION_MS = 365 * DAY_MS + 2 * BOOKING_REFUND_REVIEW_WINDOW_MS;

type Transaction = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];

export const bookingRefundReviewKey = (cancellationId: string) =>
  `booking:refund-review:${cancellationId}`;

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
      deduplicationKey: bookingRefundReviewKey(row.id),
      payload: { contractVersion: REVIEW_CONTRACT, cancellationId: row.id },
      payloadClassification: 'internal',
      correlationId: row.correlationId,
      availableAt: new Date(now.getTime() + delayMs),
      retentionExpiresAt: new Date(now.getTime() + REVIEW_RETENTION_MS)
    },
    { now: () => now }
  );
}

type RefundNotice = 'failure' | 'unconfirmed' | 'found';

/** Queue one staff email about a refund. Repeating the call adds nothing. */
export async function enqueueBookingRefundNotice(
  tx: Transaction,
  row: Pick<RequestRow, 'id' | 'correlationId'>,
  refund: PaymentCancellationRefund,
  now: Date,
  about: RefundNotice,
  occurrence = 1
): Promise<void> {
  const { amountMinor, currency, refundId } = refund;
  await enqueueDurableWorkInTransaction(
    tx,
    {
      owner: BOOKING_CANCELLATION_OWNER,
      topic: BOOKING_REFUND_NOTICE_TOPIC,
      deduplicationKey: `booking:refund-${about}:${refundId}${occurrence > 1 ? `:${occurrence}` : ''}`,
      payload: {
        contractVersion: NOTICE_CONTRACT,
        cancellationId: row.id,
        refundId,
        amountMinor,
        currency,
        ...(about === 'failure' ? {} : { about }),
        ...(occurrence > 1 ? { occurrence } : {})
      },
      payloadClassification: 'internal',
      correlationId: row.correlationId,
      maxAttempts: BOOKING_REFUND_NOTICE_ATTEMPTS,
      availableAt: now,
      retentionExpiresAt: new Date(
        now.getTime() + BOOKING_REFUND_NOTICE_RETENTION_MS
      )
    },
    { now: () => now }
  );
}

/** What was recorded about a cancellation's refunds, by refund. */
export async function readBookingRefundEvents(
  database: Pick<BookingDatabase, 'select'>,
  cancellationId: string
) {
  const rows = await database
    .select({ action: auditEvents.action, payload: auditEvents.payload })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.entityType, BOOKING_CANCELLATION_ENTITY),
        eq(auditEvents.entityId, cancellationId),
        inArray(auditEvents.action, [
          BOOKING_REFUND_FAILED_ACTION,
          BOOKING_REFUND_FOUND_ACTION
        ])
      )
    );
  const events = new Map<
    string,
    {
      readonly refund: PaymentCancellationRefund;
      failed: number;
      found: number;
    }
  >();
  for (const { action, payload } of rows) {
    const refund = payload as PaymentCancellationRefund;
    const event = events.get(refund.refundId) ?? {
      refund,
      failed: 0,
      found: 0
    };
    if (action === BOOKING_REFUND_FAILED_ACTION) event.failed += 1;
    else event.found += 1;
    events.set(refund.refundId, event);
  }
  return events;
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
 * provider again, soon at first and daily later, until a returned refund, or
 * one that staff gave up, can no longer be expected. The notice tells staff
 * about one that came back, is missing or was found.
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

  /** Record what became of each refund once, with the email it causes. */
  async function recordOutcomes(
    row: RequestRow,
    failed: readonly PaymentCancellationRefund[],
    accepted: readonly PaymentCancellationAcceptedRefund[]
  ): Promise<void> {
    await retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        await tx
          .select({ id: bookingCancellationRequests.id })
          .from(bookingCancellationRequests)
          .where(eq(bookingCancellationRequests.id, row.id))
          .limit(1)
          .for('update');
        const events = await readBookingRefundEvents(tx, row.id);
        const now = await bookingDatabaseNow(tx);
        const record = async (
          refund: PaymentCancellationRefund,
          { occurrence, outcome, superseded }: BookingRefundReport
        ) => {
          const failure = outcome === 'refund-failed';
          await tx.insert(auditEvents).values({
            id: randomUUID(),
            actorId: 'booking-cancellation-worker',
            action: failure
              ? BOOKING_REFUND_FAILED_ACTION
              : BOOKING_REFUND_FOUND_ACTION,
            entityType: BOOKING_CANCELLATION_ENTITY,
            entityId: row.id,
            createdAt: now,
            payload: {
              reservationId: row.reservationId,
              refundId: refund.refundId,
              amountMinor: refund.amountMinor,
              currency: refund.currency,
              surface: 'system',
              outcome
            }
          });
          if (communication && !superseded)
            await enqueueBookingRefundNotice(
              tx,
              row,
              refund,
              now,
              failure ? 'failure' : 'found',
              occurrence
            );
        };
        const refunds = [
          ...failed.map((refund) => ({
            ...refund,
            failed: true,
            attestedAbsentBefore: false
          })),
          ...accepted.map((refund) => ({ ...refund, failed: false }))
        ];
        for (const refund of refunds)
          for (const report of outstandingBookingRefundReports(
            events.get(refund.refundId),
            refund
          ))
            await record(refund, report);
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
        stopRequest(row),
        { leaveEnded: row.state !== 'completed' }
      );
      if (!result?.ok) throw new DurableWorkHandlerError('handler_failed');
      const accepted = result.acceptedRefunds ?? [];
      if (result.failedRefunds.length > 0 || accepted.length > 0)
        await recordOutcomes(row, result.failedRefunds, accepted);
      // The completion cannot wake a review that is running, and this one left
      // the ended refunds alone. Look again at once.
      if (
        row.state !== 'completed' &&
        (await readRequest(row.id)).state === 'completed'
      )
        return new DurableWorkDeferral(1);
      // A bank can still return a paid refund, and the provider can still turn
      // out to have one that a person attested absent.
      const since = Math.max(
        ...[result.paidAt, result.attestedAbsentAt].map((at) =>
          at ? Date.parse(at) : 0
        )
      );
      const age = Date.now() - (since || +row.updatedAt);
      const watching =
        // Nobody asks about the ended ones yet: the cancellation comes first.
        row.state !== 'completed' ||
        (since > 0 && age < BOOKING_REFUND_REVIEW_WINDOW_MS);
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
    const {
      refundId,
      amountMinor,
      currency,
      about = 'failure',
      occurrence = 1
    } = payload;
    if (
      !communication ||
      (about !== 'failure' && about !== 'unconfirmed' && about !== 'found') ||
      typeof occurrence !== 'number' ||
      typeof refundId !== 'string' ||
      !uuid.test(refundId) ||
      typeof amountMinor !== 'number' ||
      typeof currency !== 'string'
    )
      throw new DurableWorkHandlerError('handler_failed', { retryable: false });
    await withLeaseHeartbeat(context, async () => {
      const row = await readRequest(payload.cancellationId);
      const reports = (await readBookingRefundEvents(database, row.id)).get(
        refundId
      );
      // It can wait for hours while the mail server is down. Staff act on what
      // it says, so one that is no longer true stays unsent.
      if (
        about === 'unconfirmed'
          ? // The cancellation only completes once the refund has an outcome.
            row.state === 'completed' || reports
          : reports && !isLatestBookingRefundReport(reports, about, occurrence)
      )
        return;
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
      await sendBookingRefundFailureNotice(
        { communication, mailDelivery, signal: context.signal },
        `${refundId}${about === 'failure' ? '' : `.${about}`}${occurrence > 1 ? `.${occurrence}` : ''}`,
        {
          reservationReference: reservation.id,
          arrival: reservation.arrival,
          departure: reservation.departure,
          amountMinor,
          currency,
          outcome: about === 'failure' ? 'failed' : about,
          cause: {
            kind: 'cancellation',
            datesReleased: row.state === 'completed'
          }
        }
      );
    });
  };

  return Object.freeze({
    [BOOKING_REFUND_REVIEW_HANDLER_KEY]: review,
    [BOOKING_REFUND_NOTICE_HANDLER_KEY]: notice
  });
}
