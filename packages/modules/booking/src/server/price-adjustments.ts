import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  normalizePaymentPriceAdjustmentProof,
  type PaymentPriceAdjustmentContract,
  type PaymentPriceAdjustmentRefund,
  type PaymentPriceAdjustmentRefundResult,
  type PaymentPriceAdjustmentRequest
} from '@carlinacms/domain-contracts';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { enqueueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import type {
  BookingAwaitingPayment,
  BookingPriceAdjustment,
  BookingPriceAdjustmentPreview,
  BookingPriceBlock,
  BookingPriceRefusal,
  BookingReservationPrice
} from '../price-adjustment-types';
import type { BookingReservationState } from '../types';
import { listBookingsAwaitingPayment } from './awaiting-payment';
import type { BookingAdminActor, BookingResult } from './contracts';
import type { BookingDatabase } from './database';
import {
  bookingPaymentScheduleItems,
  bookingReservationAdjustments
} from './db-schema';
import {
  bookingPriceAdjustmentHash,
  bookingPriceItemOutstanding,
  bookingPricePlanTouchesFirstPayment,
  calculateBookingPriceChange,
  normalizeBookingPriceAdjustment,
  normalizeBookingPricePreview,
  normalizeBookingPriceTarget,
  planBookingPriceChange,
  type BookingPriceChange,
  type BookingPricePlan
} from './price-adjustment-model';
import { outstandingBookingRefundReports } from './refund-reports';
import {
  lockedBookingPriceEvidence,
  type BookingPriceAdjustmentRow,
  type BookingPriceEvidence,
  type BookingPriceTransaction
} from './repository-internals/price-adjustment-evidence';
import { retryBookingTransaction } from './repository-internals/transaction-retry';

export const BOOKING_PRICE_ADJUSTMENT_OWNER = 'carlinacms.booking';
export const BOOKING_PRICE_ADJUSTMENT_TOPIC = 'reservation-price-adjustment';
export const BOOKING_PRICE_ADJUSTMENT_CONTRACT = 'booking-price-adjustment-v1';
const ACTION = 'booking.reservation.price.adjust';
const ENTITY = 'booking_reservation_adjustment';
const WORKER = 'booking-price-adjustment-worker';
const RETENTION_MS = 365 * 24 * 60 * 60_000;
/** About 80 minutes, so that a short outage does not strand a change. */
const MAX_ATTEMPTS = 24;

type PriceFailure = Extract<BookingResult<never>, { readonly ok: false }> & {
  readonly reason?: BookingPriceRefusal;
};
export type BookingPriceResult<T> =
  Extract<BookingResult<T>, { readonly ok: true }> | PriceFailure;
export type BookingPriceAdvanceResult =
  | { readonly ok: false; readonly code: 'not-found' | 'unavailable' }
  | {
      readonly ok: true;
      readonly value: Pick<BookingPriceAdjustment, 'id' | 'state'> & {
        readonly refundState: BookingPriceAdjustment['refundState'];
        readonly createdAt: string;
        /** Payments could not say what became of the refund. */
        readonly refundUnanswered: boolean;
        /** Since when a refund has been sent that the provider does not have. */
        readonly refundAbsentSince?: string;
        /**
         * Since when a refund has been given up that may still turn up at the
         * provider. Whoever follows the adjustment asks again for a while.
         */
        readonly watchedSince?: string;
        /**
         * A refund was given up, and what became of it is not final yet,
         * however long that takes.
         */
        readonly askAgain: boolean;
      };
    };

const failure = (
  status: PriceFailure['status'],
  code: PriceFailure['code'],
  message: string
): PriceFailure => ({ ok: false, status, code, message });
const invalid = () =>
  failure(400, 'invalid-input', 'Booking input is invalid.');
const missing = () =>
  failure(404, 'not-found', 'Booking record was not found.');
const unavailable = () =>
  failure(503, 'unavailable', 'Booking is temporarily unavailable.');

const REFUSALS: Record<BookingPriceRefusal, string> = {
  'adjustment-pending':
    'An earlier price adjustment of this reservation is still being carried out.',
  cancelled: 'The reservation is cancelled or being cancelled.',
  expired: 'The booking was not paid in time.',
  privacy: "The guest's data is restricted or erased.",
  'below-zero': 'The reduction is larger than the price.',
  'first-payment':
    'The guest has already been asked for the first payment, so only what is due later can change. Change the price once that payment has arrived.',
  'party-not-priced':
    'The price rules of this booking do not cover that party. Give the price change yourself.',
  'no-change': 'This would change neither the price nor the party.',
  'payment-released':
    'The remaining payment of this booking was waived, so the site cannot collect more for it.',
  'preview-outdated':
    'The price or the payments changed since the preview. Preview the adjustment again.',
  'request-reused': 'This request ID was used for another adjustment.',
  'payment-in-progress':
    'The guest is paying right now. Try again when that payment has ended.',
  'payments-refused':
    'Payments refused this adjustment, and nothing was changed. Read the price and the payments again.'
};
const refused = (reason: BookingPriceRefusal): PriceFailure => ({
  ...failure(409, 'conflict', REFUSALS[reason]),
  reason
});

function adjustment(row: BookingPriceAdjustmentRow): BookingPriceAdjustment {
  return {
    id: row.id,
    sequence: row.sequence,
    kind: row.kind as BookingPriceAdjustment['kind'],
    ...(row.basisPoints === null ? {} : { basisPoints: row.basisPoints }),
    deltaMinor: row.deltaMinor,
    totalMinor: row.totalMinor,
    adults: row.adults,
    children: row.children,
    pets: row.pets,
    ...(row.reason === null ? {} : { reason: row.reason }),
    state: row.state as BookingPriceAdjustment['state'],
    ...(row.rejectionCode === null ? {} : { rejectionCode: row.rejectionCode }),
    balanceChangeMinor: row.itemDeltaMinor,
    refundMinor: row.refundMinor,
    refundState: row.refundState as BookingPriceAdjustment['refundState'],
    refundedMinor: row.refundedMinor,
    createdAt: row.createdAt.toISOString(),
    ...(row.appliedAt ? { appliedAt: row.appliedAt.toISOString() } : {})
  };
}

/** The price and party in force: the latest adjustment not refused, or the quote. */
function current(evidence: BookingPriceEvidence) {
  const last = evidence.adjustments
    .filter((row) => row.state !== 'rejected')
    .at(-1);
  return last
    ? {
        totalMinor: last.totalMinor,
        adults: last.adults,
        children: last.children,
        pets: last.pets
      }
    : {
        totalMinor: evidence.quote.grandTotalMinor,
        adults: evidence.quote.adults,
        children: evidence.quote.children,
        pets: evidence.quote.pets
      };
}

function blockedBy(
  evidence: BookingPriceEvidence
): BookingPriceBlock | undefined {
  if (evidence.ended) return evidence.ended;
  if (evidence.adjustments.some((row) => row.state === 'pending'))
    return 'adjustment-pending';
  return evidence.privacyActive ? undefined : 'privacy';
}

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

const subject = (evidence: BookingPriceEvidence) => ({
  reservationId: evidence.reservation?.id ?? null,
  intakeId: evidence.intakeId
});

function price(evidence: BookingPriceEvidence): BookingReservationPrice {
  const block = blockedBy(evidence);
  return {
    ...subject(evidence),
    reservationState: evidence.reservation
      ? (evidence.reservation.state as BookingReservationState)
      : 'awaiting-payment',
    currency: evidence.quote.resourceCurrency,
    quotedTotalMinor: evidence.quote.grandTotalMinor,
    ...current(evidence),
    payments: evidence.schedule
      ? {
          paidMinor: sum(evidence.items.map((item) => item.settledAmountMinor)),
          refundedMinor: sum(
            evidence.adjustments.map((row) => row.refundedMinor)
          ),
          // The end of a booking ends collection, whatever was still due.
          outstandingMinor: evidence.ended
            ? 0
            : sum(evidence.items.map(bookingPriceItemOutstanding))
        }
      : null,
    adjustments: evidence.adjustments.map(adjustment),
    ...(block ? { blockedBy: block } : {})
  };
}

type Planned =
  | { readonly result: PriceFailure }
  | {
      readonly result?: never;
      readonly change: Extract<BookingPriceChange, { ok: true }>;
      readonly plan: BookingPricePlan;
    };

function planned(
  evidence: BookingPriceEvidence,
  input: Parameters<typeof calculateBookingPriceChange>[0]
): Planned {
  const block = blockedBy(evidence);
  if (block) return { result: refused(block) };
  const change = calculateBookingPriceChange(
    input,
    current(evidence),
    evidence.quote.snapshot
  );
  if (!change.ok) return { result: refused(change.code) };
  const plan = planBookingPriceChange(change.deltaMinor, evidence.items);
  if (!plan) return { result: refused('payment-released') };
  return !evidence.reservation &&
    bookingPricePlanTouchesFirstPayment(plan, evidence.items)
    ? { result: refused('first-payment') }
    : { change, plan };
}

/** Payments' view of the row; the bindings carry the amounts asked for now. */
function ledgerRequest(
  row: BookingPriceAdjustmentRow,
  evidence: BookingPriceEvidence
): PaymentPriceAdjustmentRequest {
  const item = evidence.items.find(({ id }) => id === row.scheduleItemId);
  return {
    adjustmentId: row.id,
    bindings: evidence.items.map((candidate) => ({
      obligationId: candidate.obligationId!,
      ownerReference: candidate.ownerReference,
      amountMinor: candidate.amountMinor,
      currency: evidence.schedule!.currency
    })),
    // Once applied, only the refunds are left and the items have moved on.
    change:
      row.state === 'pending' && item
        ? {
            obligationId: item.obligationId!,
            nextAmountMinor: row.itemReleased
              ? null
              : item.amountMinor + row.itemDeltaMinor
          }
        : null,
    refundMinor: row.refundMinor,
    correlationId: row.correlationId
  };
}

/** One of an adjustment's refunds, and which report of its kind this is. */
export interface BookingPriceRefundReport {
  readonly refundId: string;
  readonly amountMinor: number;
  readonly occurrence: number;
}

type BookingPriceRefundListener = (
  tx: BookingPriceTransaction,
  row: BookingPriceAdjustmentRow,
  now: Date,
  report: BookingPriceRefundReport
) => Promise<void>;

/** What was recorded about an adjustment's refunds that failed or were found. */
export async function readBookingPriceRefundReports(
  database: Pick<BookingDatabase, 'select'>,
  adjustmentId: string
) {
  const rows = await database
    .select({ payload: auditEvents.payload })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.entityType, ENTITY),
        eq(auditEvents.entityId, adjustmentId),
        eq(auditEvents.action, ACTION)
      )
    );
  const refunds = new Map<
    string,
    { readonly amountMinor: number; failed: number; found: number }
  >();
  let count = 0;
  let failedTogether = false;
  for (const { payload } of rows) {
    const { amountMinor, outcome, refundId } = (payload ?? {}) as {
      readonly amountMinor?: number;
      readonly outcome?: unknown;
      readonly refundId?: string;
    };
    if (outcome !== 'refund-failed' && outcome !== 'refund-found') continue;
    count += 1;
    // Up to 0.17 one event stood for every refund that had failed.
    if (refundId === undefined) {
      failedTogether = true;
      continue;
    }
    const reports = refunds.get(refundId) ?? {
      amountMinor: amountMinor ?? 0,
      failed: 0,
      found: 0
    };
    if (outcome === 'refund-failed') reports.failed += 1;
    else reports.found += 1;
    refunds.set(refundId, reports);
  }
  return {
    count,
    failedTogether,
    refunds,
    /** What staff were told that the guest does not get through the provider. */
    missingMinor: [...refunds.values()].reduce(
      (total, { amountMinor, failed, found }) =>
        failed > found ? total + amountMinor : total,
      0
    )
  };
}

export interface BookingPriceAdjustmentServiceOptions {
  readonly database: BookingDatabase;
  /** Without it only reservations taken without site payments can change price. */
  readonly payments?: PaymentPriceAdjustmentContract;
  /** Called in the transaction that records that a refund failed. */
  readonly onRefundFailed?: BookingPriceRefundListener;
  /** Called in the transaction that records that a failed refund exists. */
  readonly onRefundFound?: BookingPriceRefundListener;
}

/**
 * Changes a booking's price after it was made or paid. Booking
 * records what was agreed and plans where it lands; Payments changes its ledger
 * and returns money; Booking then takes over the amounts. The worker finishes
 * whatever an interrupted request leaves behind.
 */
export function createBookingPriceAdjustmentService(
  options: BookingPriceAdjustmentServiceOptions
) {
  const { database, payments, onRefundFailed, onRefundFound } = options;

  /** An adjustment with its booking, which may have become a reservation. */
  async function locked(tx: BookingPriceTransaction, id: string) {
    const [named] = await tx
      .select({
        reservationId: bookingReservationAdjustments.reservationId,
        intakeId: bookingReservationAdjustments.intakeId
      })
      .from(bookingReservationAdjustments)
      .where(eq(bookingReservationAdjustments.id, id))
      .limit(1);
    if (!named) return null;
    const evidence = await lockedBookingPriceEvidence(
      tx,
      named.intakeId === null
        ? { reservationId: named.reservationId! }
        : { intakeId: named.intakeId }
    );
    const row = evidence?.adjustments.find((entry) => entry.id === id);
    return evidence && row
      ? {
          evidence,
          row,
          reports: await readBookingPriceRefundReports(tx, row.id)
        }
      : null;
  }

  async function finish(id: string, applied: boolean, rejection?: string) {
    await retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        const found = await locked(tx, id);
        if (!found) throw new Error('booking price adjustment is missing');
        const { evidence, row } = found;
        if (row.state !== 'pending') return;
        const { now } = evidence;
        if (applied && row.scheduleItemId) {
          const item = evidence.items.find(
            (entry) => entry.id === row.scheduleItemId
          );
          if (!item) throw new Error('booking price adjustment lost its item');
          const amountMinor = row.itemReleased
            ? item.amountMinor
            : item.amountMinor + row.itemDeltaMinor;
          const settled = item.settledAmountMinor;
          if (settled > amountMinor || (row.itemReleased && settled > 0))
            throw new Error('booking price adjustment is below what was paid');
          const updated = await tx
            .update(bookingPaymentScheduleItems)
            .set({
              amountMinor,
              adjustedMinor:
                item.adjustedMinor + (amountMinor - item.amountMinor),
              state: row.itemReleased
                ? 'bound-expired'
                : settled === amountMinor
                  ? 'settled'
                  : settled > 0
                    ? 'partial'
                    : 'bound',
              settledAt:
                !row.itemReleased && settled === amountMinor
                  ? (item.settledAt ?? now)
                  : null,
              lockVersion: item.lockVersion + 1
            })
            .where(
              and(
                eq(bookingPaymentScheduleItems.id, item.id),
                eq(bookingPaymentScheduleItems.lockVersion, item.lockVersion)
              )
            );
          if (affectedRowCount(updated) !== 1)
            throw new Error('booking price adjustment item changed');
        }
        await tx
          .update(bookingReservationAdjustments)
          .set(
            applied
              ? { state: 'applied', appliedAt: now, updatedAt: now }
              : {
                  state: 'rejected',
                  rejectionCode: rejection ?? 'conflict',
                  refundMinor: 0,
                  refundState: 'none',
                  updatedAt: now
                }
          )
          .where(eq(bookingReservationAdjustments.id, id));
        await audit(tx, row, now, applied ? 'applied' : 'rejected', WORKER);
      })
    );
  }

  /**
   * Take over what the ledger says about the refunds, and report each one that
   * failed or that was found after it had been given up. Returns false if
   * somebody else recorded something after `seen`, because the answer may then
   * be the older one.
   */
  async function recordRefunds(
    seen: NonNullable<Awaited<ReturnType<typeof observe>>>,
    refunds: Extract<PaymentPriceAdjustmentRefundResult, { ok: true }>
  ): Promise<boolean> {
    return retryBookingTransaction(() =>
      database.transaction(async (tx) => {
        const current = await locked(tx, seen.row.id);
        if (!current) return false;
        const { evidence, reports, row } = current;
        if (
          row.refundState !== seen.row.refundState ||
          row.refundedMinor !== seen.row.refundedMinor ||
          evidence.refundsFixed !== seen.evidence.refundsFixed ||
          reports.count !== seen.reports.count
        )
          return false;
        const { now } = evidence;
        // A cancellation has settled the booking with this refund as failed, so
        // the row keeps saying so. Staff still need to know if it is found.
        const fixed = evidence.refundsFixed && row.refundState === 'failed';
        if (
          !fixed &&
          (row.refundState !== refunds.state ||
            row.refundedMinor !== refunds.refundedMinor)
        )
          await tx
            .update(bookingReservationAdjustments)
            .set({
              refundState: refunds.state,
              refundedMinor: refunds.refundedMinor,
              updatedAt: now
            })
            .where(eq(bookingReservationAdjustments.id, row.id));
        for (const refund of refunds.refunds) {
          const { amountMinor, attestedAbsentBefore, refundId } = refund;
          const failed = refund.state === 'failed';
          if (failed && reports.failedTogether) continue;
          for (const report of outstandingBookingRefundReports(
            reports.refunds.get(refundId),
            { failed, attestedAbsentBefore }
          )) {
            const { occurrence, outcome, superseded } = report;
            await audit(tx, row, now, outcome, WORKER, 'system', {
              refundId,
              amountMinor
            });
            if (superseded) continue;
            await (
              outcome === 'refund-failed' ? onRefundFailed : onRefundFound
            )?.(tx, row, now, { refundId, amountMinor, occurrence });
          }
        }
        if (row.refundState === 'pending' && refunds.state === 'paid')
          await audit(tx, row, now, 'refund-paid', WORKER);
        return true;
      })
    );
  }

  async function observe(id: string) {
    return retryBookingTransaction(() =>
      database.transaction((tx) => locked(tx, id))
    );
  }

  /** Carry an adjustment as far as it goes now. Safe to repeat at any point. */
  async function advance(
    id: string,
    attempts = 3
  ): Promise<BookingPriceAdvanceResult> {
    const down = { ok: false, code: 'unavailable' } as const;
    try {
      let refundUnanswered = false;
      let refundAbsentSince: string | undefined;
      let watchedSince: string | undefined;
      let askAgain = false;
      let seen = await observe(id);
      if (!seen) return { ok: false, code: 'not-found' };
      if (seen.row.state === 'pending') {
        if (!payments) return down;
        const request = ledgerRequest(seen.row, seen.evidence);
        const result = await payments.applyPriceAdjustment(request);
        if (result.ok) {
          if (!normalizePaymentPriceAdjustmentProof(result.proof, request))
            return down;
          await finish(id, true);
        } else if (result.code === 'unavailable') return down;
        else await finish(id, false, result.code);
        seen = await observe(id);
        if (!seen) return down;
      }
      // Between the end of a cancellation in the ledger and its end here, the
      // ledger has to stay as the cancellation left it, or it could not repeat
      // its last step. A refund that was given up is asked about afterwards.
      const waiting =
        seen.row.refundState === 'failed' &&
        seen.evidence.ended === 'cancelled' &&
        seen.evidence.refundsFixed &&
        seen.evidence.reservation?.state !== 'cancelled';
      if (waiting) askAgain = true;
      else if (
        seen.row.state === 'applied' &&
        (seen.row.refundState === 'failed' ||
          seen.row.refundState === 'pending')
      ) {
        if (!payments) return down;
        const givenUp = seen.row.refundState === 'failed';
        const refunds = await payments.advanceRefunds(
          ledgerRequest(seen.row, seen.evidence)
        );
        if (refunds.ok) {
          if (!(await recordRefunds(seen, refunds)))
            return attempts > 1 ? await advance(id, attempts - 1) : down;
          seen = await observe(id);
          if (!seen) return down;
          refundAbsentSince = refunds.absentSince;
          watchedSince = refunds.attestedAbsentAt;
          askAgain = givenUp && refunds.state === 'pending';
        } else {
          refundUnanswered = true;
          askAgain = givenUp;
        }
      }
      return {
        ok: true,
        value: {
          id,
          state: seen.row.state as BookingPriceAdjustment['state'],
          refundState: seen.row
            .refundState as BookingPriceAdjustment['refundState'],
          createdAt: seen.row.createdAt.toISOString(),
          refundUnanswered,
          ...(refundAbsentSince === undefined ? {} : { refundAbsentSince }),
          ...(watchedSince === undefined ? {} : { watchedSince }),
          askAgain
        }
      };
    } catch {
      return down;
    }
  }

  /**
   * Bring a reservation's refunds in line with the ledger before a cancellation
   * counts on them. Call it once the ledger has stopped the collection: from
   * then on it reopens no refund that was given up.
   */
  async function concludeRefunds(
    reservationId: string
  ): Promise<'ended' | 'pending' | 'unavailable'> {
    const rows = await database
      .select({ id: bookingReservationAdjustments.id })
      .from(bookingReservationAdjustments)
      .where(
        and(
          eq(bookingReservationAdjustments.reservationId, reservationId),
          eq(bookingReservationAdjustments.state, 'applied'),
          inArray(bookingReservationAdjustments.refundState, [
            'pending',
            'failed'
          ])
        )
      )
      .orderBy(asc(bookingReservationAdjustments.sequence));
    let pending = false;
    for (const { id } of rows) {
      const result = await advance(id);
      if (!result.ok) return 'unavailable';
      // Without an answer some refund is still open in the ledger.
      if (
        result.value.refundUnanswered ||
        result.value.refundState === 'pending'
      )
        pending = true;
    }
    return pending ? 'pending' : 'ended';
  }

  async function read(
    raw: unknown
  ): Promise<BookingPriceResult<BookingReservationPrice>> {
    const target = normalizeBookingPriceTarget(raw);
    if (!target) return invalid();
    try {
      const evidence = await retryBookingTransaction(() =>
        database.transaction((tx) => lockedBookingPriceEvidence(tx, target))
      );
      return evidence
        ? { ok: true, status: 200, data: price(evidence), replayed: false }
        : missing();
    } catch {
      return unavailable();
    }
  }

  async function awaiting(input: {
    readonly limit?: number;
  }): Promise<BookingPriceResult<readonly BookingAwaitingPayment[]>> {
    const { limit = 50 } = input;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid();
    try {
      const data = await listBookingsAwaitingPayment(database, limit);
      return { ok: true, status: 200, data, replayed: false };
    } catch {
      return unavailable();
    }
  }

  return Object.freeze({
    awaiting,
    read,
    advance: (id: string) => advance(id),
    concludeRefunds,

    async preview(
      raw: unknown
    ): Promise<BookingPriceResult<BookingPriceAdjustmentPreview>> {
      const input = normalizeBookingPricePreview(raw);
      if (!input) return invalid();
      try {
        return await retryBookingTransaction(() =>
          database.transaction(async (tx) => {
            const evidence = await lockedBookingPriceEvidence(tx, input);
            if (!evidence) return missing();
            const outcome = planned(evidence, input.change);
            if (outcome.result) return outcome.result;
            const { change, plan } = outcome;
            const outstanding = sum(
              evidence.items.map(bookingPriceItemOutstanding)
            );
            return {
              ok: true as const,
              status: 200 as const,
              data: {
                ...subject(evidence),
                currency: evidence.quote.resourceCurrency,
                previousTotalMinor: current(evidence).totalMinor,
                deltaMinor: change.deltaMinor,
                totalMinor: change.totalMinor,
                ...change.party,
                payments: evidence.schedule
                  ? {
                      balanceChangeMinor: plan.itemDeltaMinor,
                      outstandingMinor: outstanding + plan.itemDeltaMinor,
                      refundMinor: plan.refundMinor
                    }
                  : null
              },
              replayed: false as const
            };
          })
        );
      } catch {
        return unavailable();
      }
    },

    async adjust(
      raw: unknown,
      actor: BookingAdminActor
    ): Promise<BookingPriceResult<BookingReservationPrice>> {
      const input = normalizeBookingPriceAdjustment(raw);
      if (!input) return invalid();
      const requestHash = bookingPriceAdjustmentHash(input, actor.userId);
      let recorded: BookingPriceResult<{
        readonly id: string;
        readonly state: string;
      }>;
      try {
        recorded = await retryBookingTransaction(() =>
          database.transaction(async (tx) => {
            const evidence = await lockedBookingPriceEvidence(tx, input);
            if (!evidence) return missing();
            const [prior] = await tx
              .select()
              .from(bookingReservationAdjustments)
              .where(
                eq(bookingReservationAdjustments.requestId, input.requestId)
              )
              .limit(1)
              .for('update');
            if (prior)
              return prior.requestHash === requestHash
                ? ({
                    ok: true,
                    status: 200,
                    data: { id: prior.id, state: prior.state },
                    replayed: true
                  } as const)
                : refused('request-reused');
            const outcome = planned(evidence, input.change);
            if (outcome.result) return outcome.result;
            const { change, plan } = outcome;
            const paid = evidence.schedule !== null;
            if (
              change.totalMinor !== input.reviewedTotalMinor ||
              (paid ? plan.refundMinor : 0) !== input.reviewedRefundMinor
            )
              return refused('preview-outdated');
            // Payments has nothing to do for a party change at the same price
            // or for a reservation it never collected for.
            const ledger = paid && change.deltaMinor !== 0;
            if (ledger && !payments) return unavailable();
            const { now } = evidence;
            const row: BookingPriceAdjustmentRow = {
              id: randomUUID(),
              ...subject(evidence),
              sequence: (evidence.adjustments.at(-1)?.sequence ?? 0) + 1,
              kind: input.change.kind,
              basisPoints:
                'basisPoints' in input.change ? input.change.basisPoints : null,
              deltaMinor: change.deltaMinor,
              totalMinor: change.totalMinor,
              currency: evidence.quote.resourceCurrency,
              ...change.party,
              reason: input.reason,
              state: ledger ? 'pending' : 'applied',
              rejectionCode: null,
              ...plan,
              refundState: plan.refundMinor > 0 ? 'pending' : 'none',
              refundedMinor: 0,
              requestId: input.requestId,
              requestHash,
              actorReference: actor.userId,
              correlationId: `price-adjustment:${randomUUID()}`,
              createdAt: now,
              appliedAt: ledger ? null : now,
              updatedAt: now
            };
            await tx.insert(bookingReservationAdjustments).values(row);
            await audit(
              tx,
              row,
              now,
              ledger ? 'requested' : 'applied',
              actor.userId,
              actor.surface
            );
            if (ledger)
              await enqueueDurableWorkInTransaction(
                tx,
                {
                  owner: BOOKING_PRICE_ADJUSTMENT_OWNER,
                  topic: BOOKING_PRICE_ADJUSTMENT_TOPIC,
                  deduplicationKey: `booking:price-adjustment:${row.id}`,
                  payload: {
                    contractVersion: BOOKING_PRICE_ADJUSTMENT_CONTRACT,
                    adjustmentId: row.id
                  },
                  payloadClassification: 'internal',
                  correlationId: row.correlationId,
                  maxAttempts: MAX_ATTEMPTS,
                  availableAt: now,
                  retentionExpiresAt: new Date(now.getTime() + RETENTION_MS)
                },
                { now: () => now }
              );
            return {
              ok: true,
              status: 200,
              data: { id: row.id, state: row.state },
              replayed: false
            } as const;
          })
        );
      } catch {
        return unavailable();
      }
      if (!recorded.ok) return recorded;
      const { id } = recorded.data;
      // The operator should see the outcome at once. If this is interrupted or
      // Payments is down, the queued job carries on and the row stays pending.
      if (recorded.data.state === 'pending') await advance(id);
      const result = await read(
        input.intakeId === undefined
          ? { reservationId: input.reservationId }
          : { intakeId: input.intakeId }
      );
      if (!result.ok) return result;
      const own = result.data.adjustments.find((entry) => entry.id === id);
      if (own?.state === 'rejected')
        return refused(
          own.rejectionCode === 'payment-in-progress'
            ? 'payment-in-progress'
            : 'payments-refused'
        );
      return { ...result, replayed: recorded.replayed };
    }
  });
}

export type BookingPriceAdjustmentService = ReturnType<
  typeof createBookingPriceAdjustmentService
>;

async function audit(
  tx: BookingPriceTransaction,
  row: BookingPriceAdjustmentRow,
  now: Date,
  outcome: string,
  actorId: string,
  surface = 'system',
  refund: Partial<
    Pick<PaymentPriceAdjustmentRefund, 'refundId' | 'amountMinor'>
  > = {}
) {
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    actorId,
    action: ACTION,
    entityType: ENTITY,
    entityId: row.id,
    createdAt: now,
    // The reason stays out: audit rows outlive the guest's data.
    payload: {
      reservationId: row.reservationId,
      intakeId: row.intakeId,
      sequence: row.sequence,
      kind: row.kind,
      deltaMinor: row.deltaMinor,
      totalMinor: row.totalMinor,
      refundMinor: row.refundMinor,
      currency: row.currency,
      requestHash: row.requestHash,
      surface,
      outcome,
      ...refund,
      version: 1
    }
  });
}
