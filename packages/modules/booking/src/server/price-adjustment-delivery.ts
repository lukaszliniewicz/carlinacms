import { eq } from 'drizzle-orm';
import type { TransactionalMailDeliveryAdapter } from '@carlinacms/core/mail-delivery';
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
import {
  bookingReservationAdjustments,
  bookingReservations
} from './db-schema';
import { bookingPriceId as uuid } from './price-adjustment-model';
import {
  BOOKING_PRICE_ADJUSTMENT_CONTRACT,
  BOOKING_PRICE_ADJUSTMENT_OWNER,
  BOOKING_PRICE_ADJUSTMENT_TOPIC,
  type BookingPriceAdjustmentService
} from './price-adjustments';
import {
  BOOKING_REFUND_NOTICE_ATTEMPTS,
  BOOKING_REFUND_NOTICE_RETENTION_MS,
  sendBookingRefundFailureNotice
} from './refund-failure-notice';
import type {
  BookingPriceAdjustmentRow,
  BookingPriceTransaction
} from './repository-internals/price-adjustment-evidence';

const NOTICE_TOPIC = 'reservation-price-refund-failure-notice';
export const BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY = `${BOOKING_PRICE_ADJUSTMENT_OWNER}:${BOOKING_PRICE_ADJUSTMENT_TOPIC}`;
export const BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY = `${BOOKING_PRICE_ADJUSTMENT_OWNER}:${NOTICE_TOPIC}`;
const FIRST_REFUND_WAIT_MS = 30_000;
const LONGEST_REFUND_WAIT_MS = 60 * 60_000;
const UNANSWERED_REFUND_NOTICE_MS = 24 * 60 * 60_000;

/**
 * Queue the staff email about a price refund that failed, or that nobody can
 * account for yet. The text follows what is true when it is sent.
 */
export async function enqueueBookingPriceRefundNotice(
  tx: BookingPriceTransaction,
  row: Pick<BookingPriceAdjustmentRow, 'id' | 'correlationId'>,
  now: Date,
  about: 'failure' | 'unconfirmed' = 'failure'
): Promise<void> {
  await enqueueDurableWorkInTransaction(
    tx,
    {
      owner: BOOKING_PRICE_ADJUSTMENT_OWNER,
      topic: NOTICE_TOPIC,
      deduplicationKey: `booking:price-refund-${about}:${row.id}`,
      payload: {
        contractVersion: BOOKING_PRICE_ADJUSTMENT_CONTRACT,
        adjustmentId: row.id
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

function adjustmentId(job: DurableOutboxJob, topic: string): string {
  const payload = job.payload as Record<string, unknown> | null;
  if (
    job.owner !== BOOKING_PRICE_ADJUSTMENT_OWNER ||
    job.topic !== topic ||
    job.status !== 'processing' ||
    !payload ||
    typeof payload !== 'object' ||
    payload.contractVersion !== BOOKING_PRICE_ADJUSTMENT_CONTRACT ||
    !uuid(payload.adjustmentId)
  )
    throw new DurableWorkHandlerError('handler_failed', { retryable: false });
  return payload.adjustmentId;
}

/**
 * Finishes price adjustments that the request itself could not, follows their
 * refunds until each is paid or failed, and tells staff about a failed one.
 */
export function createBookingPriceAdjustmentHandlerRegistry(options: {
  readonly database: BookingDatabase;
  readonly service: Pick<BookingPriceAdjustmentService, 'advance'>;
  readonly communication: NormalizedBookingCommunicationDispatchConfiguration;
  readonly mailDelivery: Pick<
    TransactionalMailDeliveryAdapter,
    'sendTransactional'
  >;
}): DurableWorkHandlerRegistry {
  const { communication, database, mailDelivery, service } = options;

  const advance: DurableWorkHandler = async (context) => {
    const id = adjustmentId(context.job, BOOKING_PRICE_ADJUSTMENT_TOPIC);
    const result = await withLeaseHeartbeat(context, () => service.advance(id));
    if (!result.ok)
      throw new DurableWorkHandlerError('handler_failed', {
        retryable: result.code === 'unavailable'
      });
    if (result.value.refundState !== 'pending') return undefined;
    const age = Date.now() - Date.parse(result.value.createdAt);
    // The site never sends a refund twice, so one whose answer was lost can
    // stay open for good, and with it the reservation. Staff have to know.
    if (result.value.refundUnanswered && age >= UNANSWERED_REFUND_NOTICE_MS)
      await database.transaction((tx) =>
        enqueueBookingPriceRefundNotice(
          tx,
          { id, correlationId: context.job.correlationId ?? id },
          new Date(),
          'unconfirmed'
        )
      );
    // Wait half as long again as the refund has taken so far, at most an hour.
    return new DurableWorkDeferral(
      Math.min(
        Math.max(Math.round(age / 2), FIRST_REFUND_WAIT_MS),
        LONGEST_REFUND_WAIT_MS
      )
    );
  };

  const notice: DurableWorkHandler = async (context) => {
    const id = adjustmentId(context.job, NOTICE_TOPIC);
    await withLeaseHeartbeat(context, async () => {
      const [found] = await database
        .select({
          adjustment: bookingReservationAdjustments,
          reservationReference: bookingReservations.id,
          arrival: bookingReservations.arrival,
          departure: bookingReservations.departure
        })
        .from(bookingReservationAdjustments)
        .innerJoin(
          bookingReservations,
          eq(
            bookingReservations.id,
            bookingReservationAdjustments.reservationId
          )
        )
        .where(eq(bookingReservationAdjustments.id, id))
        .limit(1);
      if (!found) throw new DurableWorkHandlerError('handler_failed');
      const { adjustment, arrival, departure, reservationReference } = found;
      const { refundState } = adjustment;
      if (refundState !== 'failed' && refundState !== 'pending') return;
      const confirmed = refundState === 'failed';
      await sendBookingRefundFailureNotice(
        { communication, mailDelivery, signal: context.signal },
        confirmed ? id : `${id}.unconfirmed`,
        {
          reservationReference,
          arrival,
          departure,
          amountMinor: adjustment.refundMinor - adjustment.refundedMinor,
          currency: adjustment.currency,
          cause: { kind: 'price-adjustment', confirmed }
        }
      );
    });
  };

  return Object.freeze({
    [BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY]: advance,
    [BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY]: notice
  });
}
