import { randomUUID } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import {
  normalizePaymentCollectionStopProof,
  normalizePaymentCollectionResolutionProof,
  type PaymentCollectionStopContract,
  type PaymentCancellationCompletionContract,
  type PaymentCollectionResolutionContract
} from '@carlinacms/domain-contracts';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { enqueueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from './database';
import type { BookingAdminActor } from './contracts';
import { bookingCancellationRequests } from './db-schema';
import {
  assessBookingCancellationPolicy,
  type BookingCancellationPolicyAssessment
} from './cancellation-policy';
import { readBookingCancellationEvidenceInTransaction } from './repository-internals/cancellation-evidence';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { retryBookingTransaction } from './repository';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  type BookingCommunicationDispatchConfiguration
} from './communication-dispatch';

export type {
  BookingCancellationAdvanceResult,
  BookingCancellationRequestInput,
  BookingCancellationRequestSummary,
  BookingCancellationRequestResult
} from './cancellation-request-model';
export {
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  BOOKING_CANCELLATION_CONTRACT
} from './cancellation-request-model';
import {
  normalize,
  token,
  stopRequest,
  summary,
  failure,
  hash,
  uuid,
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  BOOKING_CANCELLATION_CONTRACT,
  type BookingCancellationAdvanceResult,
  type BookingCancellationRequestInput,
  type BookingCancellationRequestResult
} from './cancellation-request-model';
import {
  enqueueBookingRefundNotice,
  enqueueBookingRefundReview
} from './cancellation-refund-review';
import { BOOKING_REFUND_UNCONFIRMED_MS } from './refund-failure-notice';
import type { BookingPriceAdjustmentService } from './price-adjustments';
import {
  cancellationFinancialRequest,
  finalizeBookingCancellation,
  replayCompletedCancellation,
  verifyCompletedCancellationInTransaction
} from './cancellation-finalization';

function reviewMatches(
  input: BookingCancellationRequestInput,
  policy: BookingCancellationPolicyAssessment
): boolean {
  if (policy.refundBasisPoints === null) {
    return (
      input.resolution !== undefined &&
      input.reviewedRefundBasisPoints === undefined &&
      input.reviewedRetentionMinor !== undefined &&
      input.reviewedRetentionMinor ===
        (input.resolution.mode === 'return-all'
          ? 0
          : policy.refundRule?.amountMinor)
    );
  }
  return (
    input.resolution === undefined &&
    input.reviewedRetentionMinor === undefined &&
    (input.reviewedRefundBasisPoints === undefined ||
      input.reviewedRefundBasisPoints === policy.refundBasisPoints)
  );
}

/** Trusted server commands. Installation staff authorization precedes requestCancellation. */
export function createBookingCancellationService(options: {
  readonly database: BookingDatabase;
  readonly collectionStop: PaymentCollectionStopContract;
  /** Optional next stage. Configured workers finish only after terminal provider/ledger proof. */
  readonly collectionResolution?: PaymentCollectionResolutionContract;
  readonly cancellationCompletion?: PaymentCancellationCompletionContract;
  /**
   * Follow refunds after they were made, when the completion provider can
   * review them. The worker needs the handlers of
   * `createBookingRefundReviewHandlerRegistry` for the jobs this queues.
   */
  readonly refundReview?: boolean;
  /**
   * Ends what price adjustments still have open before the cancellation counts
   * on their refunds: one that staff had given up may just have been found.
   */
  readonly priceAdjustments?: Pick<
    BookingPriceAdjustmentService,
    'concludeRefunds'
  >;
  /** Optional installation-owned notices created with completed cancellation. */
  readonly communication?: BookingCommunicationDispatchConfiguration;
}) {
  if (
    !options?.database ||
    typeof options.collectionStop?.stopCollection !== 'function' ||
    (options.collectionResolution !== undefined &&
      typeof options.collectionResolution.resolveCollection !== 'function') ||
    (options.cancellationCompletion !== undefined &&
      (!options.collectionResolution ||
        typeof options.cancellationCompletion.completeCancellation !==
          'function'))
  )
    throw new TypeError(
      'Booking cancellation requires a database and collection-stop provider.'
    );
  const { database, collectionStop } = options;
  const refundReview =
    options.refundReview === true &&
    typeof options.cancellationCompletion?.reviewRefunds === 'function';
  const communication = normalizeBookingCommunicationDispatchConfiguration(
    options.communication
  );
  return Object.freeze({
    async requestCancellation(
      raw: BookingCancellationRequestInput,
      actor: BookingAdminActor
    ): Promise<BookingCancellationRequestResult> {
      const input = normalize(raw);
      if (
        !input ||
        (actor?.surface !== 'admin' && actor?.surface !== 'mcp') ||
        !token(actor.userId, 36)
      )
        return failure('invalid-input');
      const actorReference = actor.userId;
      try {
        return await retryBookingTransaction(() =>
          database.transaction(async (tx) => {
            const evidence = await readBookingCancellationEvidenceInTransaction(
              tx,
              input,
              true
            );
            if (!evidence) return failure('conflict');
            const bindingsHash = hash(evidence.request.bindings);
            const requestHash = hash({
              reservationId: input.reservationId,
              expectedVersion: input.expectedVersion,
              requestId: input.requestId,
              correlationId: input.correlationId,
              actorReference,
              bindingsHash,
              quoteSnapshotHash: evidence.quote.snapshotHash,
              scheduleSnapshotHash: evidence.scheduleSnapshotHash,
              ...(input.resolution ? { resolution: input.resolution } : {})
            });
            const existing = await tx
              .select()
              .from(bookingCancellationRequests)
              .where(
                or(
                  eq(
                    bookingCancellationRequests.reservationId,
                    input.reservationId
                  ),
                  eq(bookingCancellationRequests.requestId, input.requestId)
                )
              )
              .limit(2)
              .for('update');
            if (existing.length) {
              const row = existing[0]!;
              stopRequest(row);
              if (
                input.reviewedRefundBasisPoints !== undefined ||
                input.reviewedRetentionMinor !== undefined ||
                input.resolution !== undefined ||
                row.resolution != null
              ) {
                const reviewedPolicy = assessBookingCancellationPolicy({
                  quoteSnapshot: evidence.quote.snapshot,
                  quoteSnapshotHash: evidence.quote.snapshotHash,
                  evaluatedAt: row.requestedAt.toISOString(),
                  amountPaidMinor: 0,
                  currency: evidence.quote.resourceCurrency
                });
                if (
                  !reviewedPolicy.ok ||
                  !reviewMatches(input, reviewedPolicy.value)
                )
                  return failure('conflict');
              }
              return existing.length === 1 &&
                row.requestHash === requestHash &&
                row.requestId === input.requestId &&
                row.reservationId === input.reservationId
                ? row.state === 'completed'
                  ? verifyCompletedCancellationInTransaction(tx, row, evidence)
                  : { ok: true as const, value: summary(row) }
                : failure('conflict');
            }
            if (evidence.reservation.state !== 'confirmed')
              return failure('conflict');
            const now = new Date(evidence.readAt);
            const policy = assessBookingCancellationPolicy({
              quoteSnapshot: evidence.quote.snapshot,
              quoteSnapshotHash: evidence.quote.snapshotHash,
              evaluatedAt: now.toISOString(),
              amountPaidMinor: 0,
              currency: evidence.quote.resourceCurrency
            });
            if (!policy.ok) return failure('conflict');
            if (!reviewMatches(input, policy.value)) return failure('conflict');
            const id = randomUUID();
            await tx.insert(bookingCancellationRequests).values({
              id,
              reservationId: input.reservationId,
              scheduleId: evidence.scheduleId,
              reservationVersion: input.expectedVersion,
              quoteSnapshotHash: evidence.quote.snapshotHash,
              scheduleSnapshotHash: evidence.scheduleSnapshotHash,
              bindings: evidence.request.bindings,
              bindingsHash,
              requestId: input.requestId,
              requestHash,
              resolution: input.resolution ?? null,
              actorReference,
              correlationId: input.correlationId,
              state: 'requested',
              lockVersion: 1,
              requestedAt: now,
              updatedAt: now,
              collectionStoppedAt: null,
              completedAt: null,
              financialProof: null,
              financialProofHash: null
            });
            await enqueueDurableWorkInTransaction(
              tx,
              {
                owner: BOOKING_CANCELLATION_OWNER,
                topic: BOOKING_CANCELLATION_TOPIC,
                deduplicationKey: `booking:cancellation:${id}`,
                payload: {
                  contractVersion: BOOKING_CANCELLATION_CONTRACT,
                  cancellationId: id
                },
                payloadClassification: 'internal',
                correlationId: input.correlationId,
                availableAt: now,
                retentionExpiresAt: new Date(now.getTime() + 365 * 86400000)
              },
              { now: () => now }
            );
            await tx.insert(auditEvents).values({
              id: randomUUID(),
              actorId: actorReference,
              action: 'booking.reservation.cancellation.request',
              entityType: 'booking_cancellation_request',
              entityId: id,
              createdAt: now,
              payload: {
                reservationId: input.reservationId,
                requestHash,
                bindingsHash,
                surface: actor.surface,
                outcome: 'requested',
                ...(input.resolution ? { resolution: input.resolution } : {}),
                version: 1
              }
            });
            const [row] = await tx
              .select()
              .from(bookingCancellationRequests)
              .where(eq(bookingCancellationRequests.id, id))
              .limit(1);
            if (!row) throw new Error('Cancellation request not persisted.');
            stopRequest(row);
            return { ok: true, value: summary(row) } as const;
          })
        );
      } catch {
        return failure('unavailable');
      }
    },
    async advanceCancellation(
      id: string
    ): Promise<BookingCancellationAdvanceResult> {
      if (!uuid.test(id)) return failure('invalid-input');
      try {
        const [observed] = await database
          .select()
          .from(bookingCancellationRequests)
          .where(eq(bookingCancellationRequests.id, id))
          .limit(1);
        if (!observed) return failure('not-found');
        if (observed.state === 'completed')
          return await replayCompletedCancellation(database, observed);
        const request = stopRequest(observed);
        // Even replay re-verifies the provider receipt; a Booking row alone cannot attest a financial fence.
        const response = await collectionStop.stopCollection(request);
        if (!response.ok)
          return failure(
            response.code === 'unavailable' ? 'unavailable' : 'conflict'
          );
        const proof = normalizePaymentCollectionStopProof(
          response.proof,
          request
        );
        if (!proof) return failure('unavailable');
        if (observed.state === 'requested') {
          const refunds =
            (await options.priceAdjustments?.concludeRefunds(
              observed.reservationId
            )) ?? 'ended';
          if (refunds === 'unavailable') return failure('unavailable');
          if (refunds === 'pending')
            return {
              ok: false,
              code: 'refund-pending',
              requestedAt: observed.requestedAt.toISOString()
            };
        }
        const stopped = await retryBookingTransaction(() =>
          database.transaction(async (tx) => {
            const evidence = await readBookingCancellationEvidenceInTransaction(
              tx,
              {
                reservationId: observed.reservationId,
                expectedVersion: observed.reservationVersion,
                correlationId: observed.correlationId
              }
            );
            if (!evidence) return failure('conflict');
            const [row] = await tx
              .select()
              .from(bookingCancellationRequests)
              .where(eq(bookingCancellationRequests.id, id))
              .limit(1)
              .for('update');
            if (!row) return failure('not-found');
            const currentRequest = stopRequest(row);
            if (
              JSON.stringify(currentRequest) !== JSON.stringify(request) ||
              row.requestHash !== observed.requestHash ||
              row.scheduleId !== evidence.scheduleId ||
              row.quoteSnapshotHash !== evidence.quote.snapshotHash ||
              row.scheduleSnapshotHash !== evidence.scheduleSnapshotHash ||
              row.bindingsHash !== hash(evidence.request.bindings)
            )
              return failure('conflict');
            const stoppedAt = new Date(proof.stoppedAt);
            if (row.state === 'collection-stopped')
              return row.collectionStoppedAt?.getTime() === stoppedAt.getTime()
                ? { ok: true as const, value: summary(row) }
                : failure('conflict');
            const now = await bookingDatabaseNow(tx);
            if (stoppedAt < row.requestedAt || stoppedAt > now)
              return failure('unavailable');
            await tx
              .update(bookingCancellationRequests)
              .set({
                state: 'collection-stopped',
                lockVersion: 2,
                collectionStoppedAt: stoppedAt,
                updatedAt: now
              })
              .where(
                and(
                  eq(bookingCancellationRequests.id, id),
                  eq(bookingCancellationRequests.lockVersion, 1)
                )
              );
            await tx.insert(auditEvents).values({
              id: randomUUID(),
              actorId: 'booking-cancellation-worker',
              action: 'booking.reservation.cancellation.collection-stopped',
              entityType: 'booking_cancellation_request',
              entityId: id,
              createdAt: now,
              payload: {
                reservationId: row.reservationId,
                bindingsHash: row.bindingsHash,
                surface: 'system',
                outcome: 'collection-stopped',
                version: 2
              }
            });
            const [fresh] = await tx
              .select()
              .from(bookingCancellationRequests)
              .where(eq(bookingCancellationRequests.id, id))
              .limit(1);
            if (!fresh) throw new Error('Cancellation stop not persisted.');
            return { ok: true, value: summary(fresh) } as const;
          })
        );
        if (!stopped.ok || !options.collectionResolution) return stopped;
        // Provider work remains outside Booking locks. The original durable job
        // retries a committed stop until every provider and ledger result agrees.
        const resolution =
          await options.collectionResolution.resolveCollection(request);
        if (!resolution.ok)
          return failure(
            resolution.code === 'unavailable' ? 'unavailable' : 'conflict'
          );
        const resolved = normalizePaymentCollectionResolutionProof(
          resolution.proof,
          request
        );
        if (!resolved || resolved.stoppedAt !== proof.stoppedAt)
          return failure('unavailable');
        if (!options.cancellationCompletion) return stopped;
        const financialRequest = await cancellationFinancialRequest(
          database,
          observed
        );
        if (!financialRequest) return failure('conflict');
        const completion =
          await options.cancellationCompletion.completeCancellation(
            financialRequest
          );
        if (!completion.ok) {
          // The review records a failed refund and tells staff about it, also
          // while another refund of the cancellation is still under way.
          if (
            refundReview &&
            (completion.refundFailed || completion.code === 'refund-failed')
          )
            await database.transaction(async (tx) =>
              enqueueBookingRefundReview(
                tx,
                observed,
                await bookingDatabaseNow(tx),
                0
              )
            );
          // The site never sends a refund twice, so one that the provider does
          // not have holds the dates until staff look into it.
          const lost = (completion.absentRefunds ?? []).filter(
            ({ sentAt }) =>
              Date.now() - Date.parse(sentAt) >= BOOKING_REFUND_UNCONFIRMED_MS
          );
          if (refundReview && communication && lost.length > 0)
            await database.transaction(async (tx) => {
              const now = await bookingDatabaseNow(tx);
              for (const { refundId, amountMinor, currency } of lost)
                await enqueueBookingRefundNotice(
                  tx,
                  observed,
                  { refundId, amountMinor, currency },
                  now,
                  'unconfirmed'
                );
            });
          if (completion.code === 'refund-pending')
            return {
              ok: false,
              code: 'refund-pending',
              requestedAt: observed.requestedAt.toISOString()
            };
          if (completion.code === 'refund-failed')
            return { ok: false, code: 'refund-failed' };
          return failure(
            completion.code === 'unavailable' ? 'unavailable' : 'conflict'
          );
        }
        return await finalizeBookingCancellation(
          database,
          observed,
          financialRequest,
          completion.proof,
          resolved,
          { communication, refundReview }
        );
      } catch {
        return failure('unavailable');
      }
    }
  });
}
