import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type {
  PaymentRefundSettlementContract,
  PaymentRefundSettlementResult,
  PaymentUnconfirmedRefund
} from '@carlinacms/domain-contracts';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { requeueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import type {
  BookingRefundSettlement,
  BookingRefundSettlementInput,
  BookingRefundSettlementRefusal,
  BookingUnconfirmedRefund
} from '../refund-settlement-types';
import { BOOKING_CANCELLATION_OWNER, uuid } from './cancellation-request-model';
import type { BookingAdminActor, BookingResult } from './contracts';
import type { BookingDatabase } from './database';
import {
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingReservations
} from './db-schema';
import { BOOKING_PRICE_ADJUSTMENT_OWNER } from './price-adjustments';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { retryBookingTransaction } from './repository-internals/transaction-retry';

type Transaction = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];
type Failure = Extract<BookingResult<never>, { readonly ok: false }> & {
  readonly reason?: BookingRefundSettlementRefusal;
};
export type BookingRefundSettlementResult<T> =
  Extract<BookingResult<T>, { readonly ok: true }> | Failure;

const failure = (
  status: Failure['status'],
  code: Failure['code'],
  message: string,
  reason?: BookingRefundSettlementRefusal
): Failure => ({
  ok: false,
  status,
  code,
  message,
  ...(reason ? { reason } : {})
});
const invalid = () =>
  failure(400, 'invalid-input', 'Booking input is invalid.');
const missing = () =>
  failure(404, 'not-found', 'Booking record was not found.');
const unavailable = () =>
  failure(
    503,
    'unavailable',
    'The payment provider could not be asked, so nothing was changed.'
  );

function refusal(
  code: Extract<PaymentRefundSettlementResult, { ok: false }>['code']
): Failure {
  switch (code) {
    case 'invalid-input':
      return invalid();
    case 'not-found':
      return missing();
    case 'too-early':
      return failure(
        409,
        'conflict',
        'This refund was sent less than a day ago. The payment provider may still be processing it.',
        'too-early'
      );
    case 'already-settled':
      return failure(
        409,
        'conflict',
        'This refund has already been settled.',
        'already-settled'
      );
    case 'conflict':
      return failure(
        409,
        'conflict',
        'The payment records do not allow this. Nothing was changed.',
        'refused'
      );
    case 'unavailable':
      return unavailable();
  }
}

/** Exactly these fields, all of them UUIDs. */
function normalize(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { reservationId, refundId, requestId, ...rest } = raw as Record<
    string,
    unknown
  >;
  const id = (value: unknown): value is string =>
    typeof value === 'string' && uuid.test(value);
  return id(reservationId) &&
    id(refundId) &&
    id(requestId) &&
    Object.keys(rest).length === 0
    ? { reservationId, refundId, requestId }
    : null;
}

export interface BookingRefundSettlementServiceOptions {
  readonly database: BookingDatabase;
  readonly payments: PaymentRefundSettlementContract;
}

/**
 * Staff's way out of a refund that was sent and that nobody can account for.
 * The site asks the payment provider again; if the provider does not have the
 * refund, a person who has checked that may end it as failed. No request here
 * sends money. Once the refund has an outcome, the job that waited for it runs
 * again, and a cancellation then sends whatever it has yet to send.
 */
export function createBookingRefundSettlementService(
  options: BookingRefundSettlementServiceOptions
) {
  const { database, payments } = options;

  /** Whose obligations these are, by obligation. */
  const reservations = () =>
    database
      .select({
        obligationId: bookingPaymentScheduleItems.obligationId,
        reservationId: bookingReservations.id,
        arrival: bookingReservations.arrival,
        departure: bookingReservations.departure
      })
      .from(bookingPaymentScheduleItems)
      .innerJoin(
        bookingPaymentSchedules,
        eq(bookingPaymentSchedules.id, bookingPaymentScheduleItems.scheduleId)
      )
      .innerJoin(
        bookingReservations,
        eq(
          bookingReservations.paymentHoldId,
          bookingPaymentSchedules.paymentHoldId
        )
      );

  /**
   * Let the job that waited for a refund run now, also if it had given up.
   * Returns false while it is running: it may have looked too early, and this
   * may be its last attempt.
   */
  async function restart(
    tx: Transaction,
    purpose: PaymentUnconfirmedRefund['purpose'],
    now: Date
  ): Promise<boolean> {
    if (purpose.kind === 'other') return true;
    const job = await requeueDurableWorkInTransaction(
      tx,
      purpose.kind === 'cancellation'
        ? {
            owner: BOOKING_CANCELLATION_OWNER,
            deduplicationKey: `booking:cancellation:${purpose.cancellationId}`
          }
        : {
            owner: BOOKING_PRICE_ADJUSTMENT_OWNER,
            deduplicationKey: `booking:price-adjustment:${purpose.adjustmentId}`
          },
      { now: () => now }
    );
    return job !== 'running';
  }

  /**
   * Record who did it and restart what waited for the outcome. A repeated
   * request makes up for one that stopped before this, or that returned false.
   */
  async function carryOn(
    { refundId, requestId, reservationId }: BookingRefundSettlementInput,
    actor: BookingAdminActor,
    action: 'check' | 'settle',
    result: Extract<PaymentRefundSettlementResult, { ok: true }>
  ): Promise<boolean> {
    const { amountMinor, currency, purpose } = result.refund;
    const event = {
      action: `booking.reservation.refund.${action}`,
      entityType: 'booking_reservation',
      entityId: reservationId
    };
    return retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        const now = await bookingDatabaseNow(tx);
        const events = await tx
          .select({ payload: auditEvents.payload })
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.action, event.action),
              eq(auditEvents.entityType, event.entityType),
              eq(auditEvents.entityId, event.entityId)
            )
          );
        const recorded = events.some(
          ({ payload }) =>
            (payload as { requestId?: unknown } | null)?.requestId === requestId
        );
        if (!recorded)
          await tx.insert(auditEvents).values({
            id: randomUUID(),
            actorId: actor.userId,
            ...event,
            createdAt: now,
            payload: {
              refundId,
              requestId,
              amountMinor,
              currency,
              surface: actor.surface,
              outcome: result.state,
              version: 1
            }
          });
        return result.state === 'absent' || (await restart(tx, purpose, now));
      })
    );
  }

  async function run(
    raw: unknown,
    actor: BookingAdminActor,
    action: 'check' | 'settle'
  ): Promise<BookingRefundSettlementResult<BookingRefundSettlement>> {
    const input = normalize(raw);
    if (!input) return invalid();
    const { refundId, requestId, reservationId } = input;
    try {
      const items = await reservations().where(
        eq(bookingReservations.id, reservationId)
      );
      const obligationIds = items.flatMap(({ obligationId }) =>
        obligationId === null ? [] : [obligationId]
      );
      if (obligationIds.length === 0) return missing();
      const target = { refundId, obligationIds };
      const result =
        action === 'check'
          ? await payments.checkRefund(target)
          : await payments.settleAbsentRefund({
              ...target,
              requestId,
              actorId: actor.userId
            });
      let carriesOn = true;
      try {
        if (result.ok) carriesOn = await carryOn(input, actor, action, result);
        else if (result.code === 'already-settled') {
          // Whoever settled it may have been interrupted before the restart.
          const settled = await payments.checkRefund(target);
          if (!settled.ok) carriesOn = settled.code !== 'unavailable';
          else if (settled.state !== 'absent')
            carriesOn = await retryBookingTransaction(() =>
              database.transaction(async (tx) =>
                restart(
                  tx,
                  settled.refund.purpose,
                  await bookingDatabaseNow(tx)
                )
              )
            );
        }
      } catch {
        carriesOn = false;
      }
      if (!carriesOn)
        // The refund may have ended by now, so this is not a plain failure.
        return failure(
          503,
          'unavailable',
          'The refund was looked up, but the booking could not carry on with the outcome. Send the same request again.',
          'interrupted'
        );
      if (!result.ok) return refusal(result.code);
      const { amountMinor, currency } = result.refund;
      return {
        ok: true,
        status: 200,
        data: {
          reservationId,
          refundId,
          state: result.state,
          amountMinor,
          currency,
          unsentMinor: result.unsentMinor
        },
        replayed: result.replayed
      };
    } catch {
      return unavailable();
    }
  }

  return Object.freeze({
    /** Refunds sent more than a day ago without an answer, oldest first. */
    async unconfirmed(input: {
      readonly limit?: number;
    }): Promise<
      BookingRefundSettlementResult<readonly BookingUnconfirmedRefund[]>
    > {
      const { limit = 50 } = input;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        return invalid();
      try {
        const result = await payments.listUnconfirmedRefunds({
          limit,
          ownerPrefix: 'booking:'
        });
        if (!result.ok) return unavailable();
        if (result.refunds.length === 0)
          return { ok: true, status: 200, data: [], replayed: false };
        const owners = new Map(
          (
            await reservations().where(
              inArray(
                bookingPaymentScheduleItems.obligationId,
                result.refunds.map(({ obligationId }) => obligationId)
              )
            )
          ).map((row) => [row.obligationId, row])
        );
        const data = result.refunds.flatMap((refund) => {
          const owner = owners.get(refund.obligationId);
          return owner
            ? [
                {
                  refundId: refund.refundId,
                  reservationId: owner.reservationId,
                  arrival: owner.arrival,
                  departure: owner.departure,
                  purpose: refund.purpose.kind,
                  amountMinor: refund.amountMinor,
                  currency: refund.currency,
                  sentAt: refund.sentAt,
                  providerKey: refund.providerKey,
                  paymentReference: refund.paymentReference
                }
              ]
            : [];
        });
        return { ok: true, status: 200, data, replayed: false };
      } catch {
        return unavailable();
      }
    },

    /** Ask the provider again and record what it says. */
    check: (input: unknown, actor: BookingAdminActor) =>
      run(input, actor, 'check'),

    /** Ask once more and, if the refund is still absent, end it as failed. */
    settle: (input: unknown, actor: BookingAdminActor) =>
      run(input, actor, 'settle')
  });
}

export type BookingRefundSettlementService = ReturnType<
  typeof createBookingRefundSettlementService
>;
