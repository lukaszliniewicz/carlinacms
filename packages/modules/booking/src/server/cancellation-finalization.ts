import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  normalizePaymentCancellationCompletionProof,
  type PaymentCancellationCompletionRequest,
  type PaymentCollectionResolutionProof
} from '@carlinacms/domain-contracts';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { requeueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from './database';
import { bookingCancellationRequests, bookingReservations } from './db-schema';
import { assessBookingCancellationPolicy } from './cancellation-policy';
import { readBookingCancellationEvidenceInTransaction } from './repository-internals/cancellation-evidence';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { loadBookingCancellationCommunicationGuest } from './repository-internals/cancellation-communication';
import { retryBookingTransaction } from './repository';
import {
  bookingRefundReviewKey,
  enqueueBookingRefundReview
} from './cancellation-refund-review';
import {
  persistBookingCommunicationDispatches,
  planBookingCancellationCommunicationDispatches,
  type NormalizedBookingCommunicationDispatchConfiguration
} from './communication-dispatch';
import {
  BOOKING_CANCELLATION_OWNER,
  hash,
  normalizeBookingCancellationResolution,
  bookingCancellationResolutionPolicyHash,
  stopRequest,
  summary,
  failure,
  type RequestRow,
  type BookingCancellationRequestResult
} from './cancellation-request-model';

type Transaction = Parameters<Parameters<BookingDatabase['transaction']>[0]>[0];
type Evidence = NonNullable<
  Awaited<ReturnType<typeof readBookingCancellationEvidenceInTransaction>>
>;
const ACTION = 'booking.reservation.cancellation.complete';

function bookingRetainedByRate(
  paidMinor: number,
  refundBasisPoints: number
): number {
  return (
    paidMinor -
    Number((BigInt(paidMinor) * BigInt(refundBasisPoints) + 5_000n) / 10_000n)
  );
}

function financialRequest(
  row: RequestRow,
  evidence: Evidence
): PaymentCancellationCompletionRequest | null {
  const policy = assessBookingCancellationPolicy({
    quoteSnapshot: evidence.quote.snapshot,
    quoteSnapshotHash: evidence.quote.snapshotHash,
    evaluatedAt: row.requestedAt.toISOString(),
    amountPaidMinor: 0,
    currency: evidence.quote.resourceCurrency
  });
  if (!policy.ok) return null;
  const resolution =
    row.resolution == null
      ? null
      : normalizeBookingCancellationResolution(row.resolution);
  if (policy.value.refundBasisPoints === null && !resolution) return null;
  if (policy.value.refundBasisPoints !== null && row.resolution != null)
    return null;
  // A percentage applies to what the guest paid for the reservation as it was
  // finally priced. Payments counts every earlier refund towards the policy,
  // so money returned by a price adjustment turns the rate into the exact
  // amount to keep; otherwise the guest would pay for the adjustment.
  // A price refund that failed is returned by staff, so Payments keeps it.
  const { agreedMinor, failedMinor } = evidence.priceRefunds;
  const keptMinor =
    policy.value.refundBasisPoints !== null && agreedMinor > 0
      ? bookingRetainedByRate(
          evidence.recordedSettledMinor - agreedMinor,
          policy.value.refundBasisPoints
        ) + failedMinor
      : null;
  return {
    ...stopRequest(row),
    ...(keptMinor !== null
      ? {
          refundRule: {
            mode: 'retain-fixed-minor' as const,
            amountMinor: keptMinor
          }
        }
      : policy.value.refundBasisPoints === null
        ? {
            refundRule: {
              mode: 'retain-fixed-minor' as const,
              amountMinor:
                (resolution?.mode === 'return-all'
                  ? 0
                  : policy.value.refundRule!.amountMinor) + failedMinor
            }
          }
        : { refundBasisPoints: policy.value.refundBasisPoints }),
    policyHash: resolution
      ? bookingCancellationResolutionPolicyHash(
          policy.value.policyHash,
          resolution
        )
      : policy.value.policyHash,
    evaluatedAt: row.requestedAt.toISOString()
  };
}

async function locked(
  tx: Transaction,
  observed: RequestRow,
  allowCancelled: boolean
) {
  const evidence = await readBookingCancellationEvidenceInTransaction(
    tx,
    {
      reservationId: observed.reservationId,
      expectedVersion: observed.reservationVersion,
      correlationId: observed.correlationId
    },
    allowCancelled
  );
  if (!evidence) return null;
  const [row] = await tx
    .select()
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.id, observed.id))
    .limit(1)
    .for('update');
  if (!row) return null;
  stopRequest(row);
  if (
    row.requestHash !== observed.requestHash ||
    row.scheduleId !== evidence.scheduleId ||
    row.quoteSnapshotHash !== evidence.quote.snapshotHash ||
    row.scheduleSnapshotHash !== evidence.scheduleSnapshotHash ||
    row.bindingsHash !== hash(evidence.request.bindings)
  )
    return null;
  return { row, evidence };
}

function completionAudit(row: RequestRow) {
  return {
    reservationId: row.reservationId,
    requestHash: row.requestHash,
    financialProofHash: row.financialProofHash,
    bindingsHash: row.bindingsHash,
    surface: 'system',
    outcome: 'cancelled',
    reservationVersion: row.reservationVersion + 1,
    version: 3
  };
}

function auditPayloadMatches(
  value: unknown,
  expected: ReturnType<typeof completionAudit>
): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  return (
    Reflect.ownKeys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, entry]) =>
        descriptors[key]?.enumerable &&
        Object.hasOwn(descriptors[key], 'value') &&
        descriptors[key].value === entry
    )
  );
}

export async function verifyCompletedCancellationInTransaction(
  tx: Transaction,
  row: RequestRow,
  evidence: Evidence
): Promise<BookingCancellationRequestResult> {
  const request = financialRequest(row, evidence);
  const proof =
    request &&
    normalizePaymentCancellationCompletionProof(row.financialProof, request);
  if (
    row.state !== 'completed' ||
    !proof ||
    proof.settledMinor !== evidence.recordedSettledMinor ||
    hash(proof) !== row.financialProofHash ||
    evidence.reservation.state !== 'cancelled' ||
    evidence.reservation.cancelledAt?.getTime() !==
      row.completedAt?.getTime() ||
    evidence.reservation.lockVersion !== row.reservationVersion + 1 ||
    new Date(proof.completedAt) > row.completedAt! ||
    new Date(proof.collectionResolvedAt) < row.collectionStoppedAt!
  )
    return failure('conflict');
  const audits = await tx
    .select()
    .from(auditEvents)
    .where(
      and(eq(auditEvents.entityId, row.id), eq(auditEvents.action, ACTION))
    )
    .limit(2)
    .for('update');
  if (
    audits.length !== 1 ||
    audits[0]!.entityType !== 'booking_cancellation_request' ||
    audits[0]!.actorId !== 'booking-cancellation-worker' ||
    // Core audit timestamps have second precision; Booking retains milliseconds.
    audits[0]!.createdAt.getTime() !==
      Math.floor(row.completedAt!.getTime() / 1000) * 1000 ||
    !auditPayloadMatches(audits[0]!.payload, completionAudit(row))
  )
    return failure('conflict');
  return { ok: true, value: summary(row) };
}

export async function cancellationFinancialRequest(
  database: BookingDatabase,
  observed: RequestRow
) {
  return retryBookingTransaction(() =>
    database.transaction(async (tx) => {
      const current = await locked(tx, observed, false);
      return current && current.row.state === 'collection-stopped'
        ? financialRequest(current.row, current.evidence)
        : null;
    })
  );
}

export async function replayCompletedCancellation(
  database: BookingDatabase,
  observed: RequestRow
): Promise<BookingCancellationRequestResult> {
  return retryBookingTransaction(() =>
    database.transaction(async (tx) => {
      const current = await locked(tx, observed, true);
      return current
        ? verifyCompletedCancellationInTransaction(
            tx,
            current.row,
            current.evidence
          )
        : failure('conflict');
    })
  );
}

/** The resource lock serializes release with every overlapping inventory writer. */
export async function finalizeBookingCancellation(
  database: BookingDatabase,
  observed: RequestRow,
  request: PaymentCancellationCompletionRequest,
  rawProof: unknown,
  resolved: PaymentCollectionResolutionProof,
  followUp: {
    readonly communication?:
      NormalizedBookingCommunicationDispatchConfiguration | undefined;
    readonly refundReview: boolean;
  }
): Promise<BookingCancellationRequestResult> {
  const { communication, refundReview } = followUp;
  const proof = normalizePaymentCancellationCompletionProof(rawProof, request);
  if (!proof || proof.collectionResolvedAt !== resolved.resolvedAt)
    return failure('unavailable');
  return retryBookingTransaction(() =>
    database.transaction(async (tx) => {
      const current = await locked(tx, observed, true);
      if (!current) return failure('conflict');
      const { row, evidence } = current;
      const expected = financialRequest(row, evidence);
      if (!expected || hash(expected) !== hash(request))
        return failure('conflict');
      if (proof.settledMinor !== evidence.recordedSettledMinor)
        return failure('conflict');
      if (row.state === 'completed') {
        if (row.financialProofHash !== hash(proof)) return failure('conflict');
        return verifyCompletedCancellationInTransaction(tx, row, evidence);
      }
      if (
        row.state !== 'collection-stopped' ||
        evidence.reservation.state !== 'confirmed' ||
        row.collectionStoppedAt?.toISOString() !== resolved.stoppedAt
      )
        return failure('conflict');
      const now = await bookingDatabaseNow(tx);
      if (new Date(proof.completedAt) > now) return failure('unavailable');
      const financialProofHash = hash(proof);
      await tx
        .update(bookingReservations)
        .set({
          state: 'cancelled',
          cancelledAt: now,
          lockVersion: row.reservationVersion + 1,
          updatedAt: now
        })
        .where(
          and(
            eq(bookingReservations.id, row.reservationId),
            eq(bookingReservations.lockVersion, row.reservationVersion)
          )
        );
      await tx
        .update(bookingCancellationRequests)
        .set({
          state: 'completed',
          lockVersion: 3,
          completedAt: now,
          updatedAt: now,
          financialProof: proof,
          financialProofHash
        })
        .where(
          and(
            eq(bookingCancellationRequests.id, row.id),
            eq(bookingCancellationRequests.lockVersion, 2)
          )
        );
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: 'booking-cancellation-worker',
        action: ACTION,
        entityType: 'booking_cancellation_request',
        entityId: row.id,
        createdAt: new Date(Math.floor(now.getTime() / 1000) * 1000),
        payload: completionAudit({ ...row, financialProofHash })
      });
      const fresh = await locked(tx, observed, true);
      if (!fresh) throw new Error('Cancellation completion did not persist.');
      const result = await verifyCompletedCancellationInTransaction(
        tx,
        fresh.row,
        fresh.evidence
      );
      if (!result.ok)
        throw new Error('Cancellation completion evidence did not persist.');
      if (communication) {
        const guest = await loadBookingCancellationCommunicationGuest(
          tx,
          fresh.evidence.reservation
        );
        const plans = planBookingCancellationCommunicationDispatches({
          reservationId: fresh.evidence.reservation.id,
          partyId: guest.partyId,
          guest,
          arrival: fresh.evidence.reservation.arrival,
          departure: fresh.evidence.reservation.departure,
          resourceName: fresh.evidence.quote.snapshot.resource.label,
          guestCount: fresh.evidence.guestCount,
          now,
          dispatchIds: [randomUUID(), randomUUID()],
          configuration: communication
        });
        await persistBookingCommunicationDispatches(tx, plans, now);
      }
      // Staff hear at once about money that did not reach the guest. A refund
      // that they gave up may still turn up, so it is followed as well.
      const unpaidMinor =
        (proof.attestedAbsentMinor ?? 0) + (proof.failedRefundMinor ?? 0);
      if (refundReview && proof.refundedMinor + unpaidMinor > 0)
        await enqueueBookingRefundReview(tx, row, now);
      // A review that began before the completion may be waiting for a day.
      if (refundReview && unpaidMinor > 0)
        await requeueDurableWorkInTransaction(
          tx,
          {
            owner: BOOKING_CANCELLATION_OWNER,
            deduplicationKey: bookingRefundReviewKey(row.id)
          },
          { now: () => now }
        );
      return result;
    })
  );
}
