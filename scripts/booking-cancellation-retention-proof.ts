import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  normalizePaymentCancellationCompletionProof,
  normalizePaymentCancellationCompletionRequest,
  type PaymentAttemptResolutionContract,
  type PaymentAttemptResolutionRequest,
  type PaymentAttemptResolutionResult,
  type PaymentRefundExecutionContract,
  type PaymentRefundExecutionRequest,
  type PaymentRefundExecutionResult,
  type PaymentSettlementEvidence
} from '@carlinacms/core/private-domain-capabilities';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingCancellationRequests,
  bookingPaymentHolds,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingQuotes,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingAvailabilityPublicationProvider } from '@carlinacms/module-booking/server/calendar-availability';
import {
  BOOKING_CANCELLATION_HANDLER_KEY,
  createBookingCancellationHandlerRegistry
} from '@carlinacms/module-booking/server/cancellation-delivery';
import { createBookingCancellationService } from '@carlinacms/module-booking/server/cancellation-requests';
import { createBookingPaymentSettlementConsumer } from '@carlinacms/module-booking/server/payment-domain';
import type { createBookingPaymentRepository } from '@carlinacms/module-booking/server/payment-repository';
import type { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import { bookingReservationPolicySnapshotHash } from '@carlinacms/module-booking/server/reservation-policy';
import { rehydrateBookingQuoteSnapshotV2 } from '@carlinacms/module-booking/server/quote-snapshot';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCancellationCompletionProvider } from '@carlinacms/module-payments/server/cancellation-completion';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import { createPaymentsRefundDispatchService } from '@carlinacms/module-payments/server/refund-dispatch';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import type {
  DurableOutboxJob,
  DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';

type Fixture = {
  readonly scheduleId: string;
  readonly holdId: string;
  readonly itemIds: readonly string[];
};
type Resolution =
  | { readonly mode: 'policy' }
  | {
      readonly mode: 'return-all';
      readonly reason: 'mutual-agreement' | 'operator-non-performance';
      readonly evidenceReference: string;
    };
type ProtocolCase = {
  readonly label: string;
  readonly fullPayment: boolean;
  readonly resolution: Resolution;
  readonly retentionMinor: number;
  readonly refundMinor: number;
};
const actor = Object.freeze({
  surface: 'system' as const,
  systemActorId: 'retained-cancellation-proof'
});
const adminActor = Object.freeze({
  surface: 'admin' as const,
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1'
});
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
function accepted<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): Extract<T, { readonly ok: true }> {
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(value)}`);
  if (!value.ok) throw new Error(`${label} failed`);
  return value as Extract<T, { readonly ok: true }>;
}

/**
 * Real ledger/durable cancellation proof inside the joined verifier's owned DB.
 * The existing PRIVATE fixture has a 48-hour hold and schedule v1. This does not
 * prove bank-transfer collection evidence, a public route, or a live provider.
 */
export async function verifyBookingCancellationRetention(options: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly admin: ReturnType<typeof createBookingAdminService>;
  readonly bookingPayments: ReturnType<typeof createBookingPaymentRepository>;
  readonly createFixture: (
    prefix: string,
    resourceId: string
  ) => Promise<Fixture>;
}): Promise<void> {
  const { bookingDatabase, paymentsDatabase, admin, bookingPayments } = options;
  const historicalQuotes = await bookingDatabase
    .select()
    .from(bookingQuotes)
    .orderBy(bookingQuotes.id)
    .limit(257);
  assert.ok(
    historicalQuotes.length > 0 && historicalQuotes.length <= 256,
    'bounded existing historical quote witnesses'
  );
  const cases: readonly ProtocolCase[] = [
    {
      label: 'ordinary-deposit',
      fullPayment: false,
      resolution: { mode: 'policy' },
      retentionMinor: 20_000,
      refundMinor: 0
    },
    {
      label: 'ordinary-early-full',
      fullPayment: true,
      resolution: { mode: 'policy' },
      retentionMinor: 20_000,
      refundMinor: 30_000
    },
    {
      label: 'mutual-return-all',
      fullPayment: false,
      resolution: {
        mode: 'return-all',
        reason: 'mutual-agreement',
        evidenceReference: `case:${randomUUID()}`
      },
      retentionMinor: 0,
      refundMinor: 20_000
    },
    {
      label: 'operator-return-all',
      fullPayment: true,
      resolution: {
        mode: 'return-all',
        reason: 'operator-non-performance',
        evidenceReference: `case:${randomUUID()}`
      },
      retentionMinor: 0,
      refundMinor: 50_000
    }
  ];
  for (const protocol of cases) {
    const prefix = `retained-${randomUUID().slice(0, 8)}`;
    const resource = accepted(
      await admin.createResource(
        {
          code: prefix,
          label: 'Retained cancellation proof',
          timezone: 'Europe/Warsaw',
          currency: 'PLN'
        },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: resource`
    ).data;
    const pricing = accepted(
      await admin.createPricingPlanDraft(
        {
          resourceId: resource.id,
          label: 'Retained cancellation pricing',
          currency: 'PLN'
        },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: pricing`
    ).data;
    const rules = accepted(
      await admin.replacePricingPlanRules(
        {
          planId: pricing.id,
          lockVersion: pricing.version,
          rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 25_000 }]
        },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: rules`
    ).data;
    accepted(
      await admin.publishPricingPlan(
        { planId: pricing.id, lockVersion: rules.version },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: pricing publish`
    );
    const policy = accepted(
      await admin.createReservationPolicyDraft(
        {
          resourceId: resource.id,
          label: 'Retained confirmation deposit',
          deposit: {
            mode: 'fixed-minor',
            amountMinor: 20_000,
            dueWithinHours: 48
          },
          securityDeposit: { mode: 'none' },
          balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 14 },
          cancellation: { mode: 'retain-confirmation-deposit' }
        },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: policy`
    ).data;
    accepted(
      await admin.publishReservationPolicy(
        { policyId: policy.id, lockVersion: policy.lockVersion },
        randomUUID(),
        adminActor
      ),
      `${protocol.label}: policy publish`
    );
    const fixture = await options.createFixture(prefix, resource.id);
    for (const itemId of fixture.itemIds)
      assert.equal(
        (await bookingPayments.provisionAndBindObligation(itemId)).kind,
        'bound'
      );
    const items = await bookingDatabase
      .select()
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.scheduleId, fixture.scheduleId));
    const deposit = items.find((item) => item.kind === 'deposit');
    const balance = items.find((item) => item.kind === 'balance');
    assert.ok(
      deposit?.obligationId && balance?.obligationId,
      'deposit and optional balance are bound'
    );
    assert.equal(deposit.amountMinor, 20_000);
    assert.equal(balance.amountMinor, 30_000);
    const repository = createPaymentsRepository({ database: paymentsDatabase });
    const payments = createPaymentsService({ repository });
    const consumer = createBookingPaymentSettlementConsumer(bookingPayments);
    const correlationId = `retained-cancellation:${randomUUID()}`;
    const providerKey = 'retained-cancellation-provider';
    const settlements = new Map<
      string,
      typeof paymentsSettlements.$inferSelect
    >();
    for (const item of protocol.fullPayment ? [deposit, balance] : [deposit]) {
      assert.ok(item.obligationId);
      const attemptReference = `retained-attempt:${randomUUID()}`;
      const attempt = accepted(
        await payments.beginCollection(
          {
            obligationId: item.obligationId,
            providerKey,
            idempotencyKey: randomUUID(),
            amountMinor: item.amountMinor,
            currency: 'PLN',
            requestId: randomUUID(),
            correlationId
          },
          actor
        ),
        `${protocol.label}: collection`
      ).data.attempt;
      accepted(
        await payments.attachProviderAttemptReference(
          {
            attemptId: attempt.id,
            providerKey,
            providerAttemptReference: attemptReference,
            requestId: randomUUID(),
            correlationId
          },
          actor
        ),
        `${protocol.label}: attempt reference`
      );
      const event = accepted(
        await payments.recordProviderEvent(
          {
            providerKey,
            providerAttemptReference: attemptReference,
            providerEventReference: `retained-event:${randomUUID()}`,
            eventKind: 'payment-settled',
            payloadHash: digest({ attemptId: attempt.id }),
            occurredAt: new Date(),
            outcome: 'settled',
            amountMinor: item.amountMinor,
            currency: 'PLN',
            requestId: randomUUID(),
            correlationId
          },
          actor
        ),
        `${protocol.label}: provider event`
      ).data.event;
      accepted(
        await payments.reconcileCollection(
          {
            attemptId: attempt.id,
            providerEventId: event.id,
            outcome: 'settled',
            providerSettlementReference: `retained-settlement:${randomUUID()}`,
            amountMinor: item.amountMinor,
            currency: 'PLN',
            requestId: randomUUID(),
            correlationId
          },
          actor
        ),
        `${protocol.label}: reconciliation`
      );
      const [settlement] = await paymentsDatabase
        .select()
        .from(paymentsSettlements)
        .where(eq(paymentsSettlements.attemptId, attempt.id))
        .limit(1);
      assert.ok(settlement);
      settlements.set(attempt.id, settlement);
      const receipt: PaymentSettlementEvidence = {
        settlementId: settlement.id,
        obligationId: settlement.obligationId,
        amountMinor: settlement.amountMinor,
        currency: settlement.currency,
        settledAt: settlement.settledAt.toISOString(),
        idempotencyKey: `payments-settlement:${settlement.id}`,
        correlationId
      };
      assert.equal(
        (await consumer.consumeSettlement(receipt)).ok,
        true,
        'settlement reaches Booking through exact receipt'
      );
      if (item.kind === 'deposit') {
        const [confirmedByDeposit] = await bookingDatabase
          .select()
          .from(bookingReservations)
          .where(eq(bookingReservations.paymentHoldId, fixture.holdId))
          .limit(1);
        assert.equal(
          confirmedByDeposit?.state,
          'confirmed',
          'exact 20000 deposit confirms before any balance receipt'
        );
        assert.equal(confirmedByDeposit?.lockVersion, 1);
      }
    }
    const [reservation] = await bookingDatabase
      .select()
      .from(bookingReservations)
      .where(eq(bookingReservations.paymentHoldId, fixture.holdId))
      .limit(1);
    assert.ok(reservation);
    assert.equal(reservation.state, 'confirmed');
    const receipts = await bookingDatabase
      .select()
      .from(bookingPaymentSettlementReceipts)
      .where(
        inArray(
          bookingPaymentSettlementReceipts.settlementId,
          [...settlements.values()].map((row) => row.id)
        )
      );
    assert.equal(receipts.length, settlements.size);
    assert.ok(
      receipts.some((row) => row.amountMinor === 20_000),
      'exact deposit receipt confirms the reservation'
    );
    const [quoteBefore] = await bookingDatabase
      .select()
      .from(bookingQuotes)
      .where(eq(bookingQuotes.id, reservation.quoteId))
      .limit(1);
    const [holdBefore] = await bookingDatabase
      .select()
      .from(bookingPaymentHolds)
      .where(eq(bookingPaymentHolds.id, fixture.holdId))
      .limit(1);
    const [scheduleBefore] = await bookingDatabase
      .select()
      .from(bookingPaymentSchedules)
      .where(eq(bookingPaymentSchedules.id, fixture.scheduleId))
      .limit(1);
    assert.ok(quoteBefore && holdBefore && scheduleBefore);
    assert.ok(
      quoteBefore.reservationPolicyId &&
        quoteBefore.reservationPolicyVersion &&
        quoteBefore.reservationPolicyHash
    );
    const payment = quoteBefore.payment;
    assert.ok(payment === 'deposit' || payment === 'full');
    const quote = rehydrateBookingQuoteSnapshotV2(quoteBefore.snapshot, {
      ...quoteBefore,
      payment,
      reservationPolicyId: quoteBefore.reservationPolicyId,
      reservationPolicyVersion: quoteBefore.reservationPolicyVersion,
      reservationPolicyHash: quoteBefore.reservationPolicyHash
    });
    assert.equal(
      quote.reservationPolicy.snapshotVersion,
      'booking-reservation-policy-v3'
    );
    assert.deepEqual(quote.reservationPolicy.cancellation, {
      mode: 'retain-confirmation-deposit'
    });
    assert.deepEqual(
      'securityDeposit' in quote.reservationPolicy
        ? quote.reservationPolicy.securityDeposit
        : undefined,
      { mode: 'none' }
    );
    assert.equal(quote.evaluation.grandTotalMinor, 50_000);
    assert.equal(
      scheduleBefore.snapshotVersion,
      'booking-payment-schedule-v1',
      'private fixture does not assert bank collection evidence'
    );
    assert.equal(
      holdBefore.expiresAt.getTime() - holdBefore.createdAt.getTime(),
      48 * 3_600_000,
      'private payment hold lasts 48 hours'
    );
    const stop = createPaymentsCollectionStopProvider({
      database: paymentsDatabase,
      systemActorId: actor.systemActorId
    });
    const attemptResolution: PaymentAttemptResolutionContract = Object.freeze({
      async resolveAttempt(
        request: PaymentAttemptResolutionRequest
      ): Promise<PaymentAttemptResolutionResult> {
        const settlement = settlements.get(request.attemptId);
        return settlement
          ? {
              ok: true,
              proof: {
                ...request,
                outcome: 'settled',
                providerSettlementReference:
                  settlement.providerSettlementReference
              }
            }
          : { ok: false, code: 'conflict' };
      }
    });
    const collectionResolution = createPaymentsCollectionResolutionProvider({
      database: paymentsDatabase,
      systemActorId: actor.systemActorId,
      collectionStop: stop,
      attemptResolution
    });
    const dispatch = createPaymentsRefundDispatchService({
      repository,
      systemActorId: actor.systemActorId
    });
    const completion = createPaymentsRefundCompletionService({
      repository,
      systemActorId: actor.systemActorId
    });
    let executionAvailable = false;
    const executedAmounts: number[] = [];
    const refundExecution: PaymentRefundExecutionContract = Object.freeze({
      async executeRefund(
        input: PaymentRefundExecutionRequest
      ): Promise<PaymentRefundExecutionResult> {
        if (!executionAvailable) return { ok: false, code: 'unavailable' };
        const [refund] = await paymentsDatabase
          .select()
          .from(paymentsRefunds)
          .where(eq(paymentsRefunds.id, input.refundId))
          .limit(1);
        if (!refund || refund.settlementId !== input.settlementId)
          return { ok: false, code: 'conflict' };
        const claim = await dispatch.claimRefundDispatch({
          refundId: refund.id,
          settlementId: refund.settlementId,
          providerKey: refund.providerKey,
          executionScope: 'retained-cancellation-v2',
          requestId: `retained-dispatch:${refund.id}`,
          correlationId: input.correlationId
        });
        if (!claim.ok)
          return {
            ok: false,
            code: claim.code === 'unavailable' ? 'unavailable' : 'conflict'
          };
        const completed = await completion.completeRefund({
          refundId: refund.id,
          settlementId: refund.settlementId,
          providerKey: refund.providerKey,
          providerRefundReference: `retained-refund:${refund.id}`,
          amountMinor: refund.amountMinor,
          currency: refund.currency,
          evidenceHash: digest({
            refundId: refund.id,
            settlementId: refund.settlementId
          }),
          requestId: `retained-complete:${refund.id}`,
          correlationId: input.correlationId
        });
        if (completed.ok) executedAmounts.push(refund.amountMinor);
        return completed.ok
          ? { ok: true }
          : {
              ok: false,
              code:
                completed.code === 'unavailable' ? 'unavailable' : 'conflict'
            };
      }
    });
    const financial = createPaymentsCancellationCompletionProvider({
      database: paymentsDatabase,
      systemActorId: actor.systemActorId,
      collectionResolution,
      refundExecution
    });
    const service = createBookingCancellationService({
      database: bookingDatabase,
      collectionStop: stop,
      collectionResolution,
      cancellationCompletion: financial
    });
    const publication = createBookingAvailabilityPublicationProvider({
      database: bookingDatabase
    }).value;
    const publicationRequest = {
      resourceReference: resource.id,
      rangeStartDate: reservation.arrival,
      rangeEndDate: reservation.departure,
      correlationId
    };
    const occupied = accepted(
      await publication.readAvailability(publicationRequest),
      'confirmed reservation blocks inventory'
    ).value;
    assert.equal(occupied.entries.length, 1);
    const input = {
      reservationId: reservation.id,
      expectedVersion: reservation.lockVersion,
      requestId: randomUUID(),
      correlationId,
      resolution: protocol.resolution,
      reviewedRetentionMinor: protocol.retentionMinor
    };
    const requested = accepted(
      await service.requestCancellation(input, adminActor),
      'retained cancellation request'
    ).value;
    const [job] = await bookingDatabase
      .select()
      .from(durableOutboxJobs)
      .where(
        eq(
          durableOutboxJobs.deduplicationKey,
          `booking:cancellation:${requested.id}`
        )
      )
      .limit(1);
    assert.ok(job);
    const handler =
      createBookingCancellationHandlerRegistry(service)[
        BOOKING_CANCELLATION_HANDLER_KEY
      ];
    assert.ok(handler);
    let renewals = 0;
    const context: DurableWorkHandlerContext = {
      job: {
        ...job,
        status: 'processing',
        leaseOwner: prefix,
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000)
      } as DurableOutboxJob,
      async renewLease() {
        renewals += 1;
      }
    };
    if (protocol.refundMinor > 0) {
      await assert.rejects(
        handler(context),
        'refund execution uncertainty keeps cancellation pending'
      );
      const [pending] = await bookingDatabase
        .select()
        .from(bookingReservations)
        .where(eq(bookingReservations.id, reservation.id))
        .limit(1);
      assert.equal(pending?.state, 'confirmed');
      assert.equal(pending?.lockVersion, reservation.lockVersion);
      assert.deepEqual(
        accepted(
          await publication.readAvailability(publicationRequest),
          'pending refund inventory'
        ).value.entries.map((entry) => entry.publicationKey),
        occupied.entries.map((entry) => entry.publicationKey),
        'inventory remains occupied before refund proof'
      );
      assert.equal(executedAmounts.length, 0);
    }
    executionAvailable = true;
    const freshContext = () => ({
      ...context,
      job: { ...context.job, leaseExpiresAt: new Date(Date.now() + 60_000) }
    });
    await handler(freshContext());
    assert.ok(renewals >= 1, 'durable cancellation handler renews its lease');
    const [completedRequest] = await bookingDatabase
      .select()
      .from(bookingCancellationRequests)
      .where(eq(bookingCancellationRequests.id, requested.id))
      .limit(1);
    const [cancelled] = await bookingDatabase
      .select()
      .from(bookingReservations)
      .where(eq(bookingReservations.id, reservation.id))
      .limit(1);
    assert.ok(completedRequest && cancelled);
    assert.equal(completedRequest.state, 'completed');
    assert.deepEqual(completedRequest.resolution, protocol.resolution);
    assert.equal(cancelled.state, 'cancelled');
    assert.equal(
      cancelled.lockVersion,
      reservation.lockVersion + 1,
      'reservation cancellation increments exactly once'
    );
    const policyHash = createHash('sha256')
      .update('carlinacms.booking.cancellation.resolution.v1\u0000')
      .update(
        JSON.stringify({
          policyHash: bookingReservationPolicySnapshotHash(
            quote.reservationPolicy
          ),
          resolution: protocol.resolution
        })
      )
      .digest('hex');
    const financialRequest = normalizePaymentCancellationCompletionRequest({
      cancellationId: requested.id,
      bindings: items.map((item) => ({
        obligationId: item.obligationId,
        ownerReference: item.ownerReference,
        amountMinor: item.amountMinor,
        currency: 'PLN'
      })),
      correlationId,
      refundRule: {
        mode: 'retain-fixed-minor',
        amountMinor: protocol.retentionMinor
      },
      policyHash,
      evaluatedAt: completedRequest.requestedAt.toISOString()
    });
    assert.ok(financialRequest);
    const proof = normalizePaymentCancellationCompletionProof(
      completedRequest.financialProof,
      financialRequest
    );
    assert.ok(
      proof,
      'persisted proof echoes the exact quote-derived rule and resolution hash'
    );
    assert.equal(proof.proofVersion, 'payment-cancellation-completion-v2');
    assert.equal(proof.settledMinor, protocol.fullPayment ? 50_000 : 20_000);
    assert.equal(proof.policyRefundMinor, protocol.refundMinor);
    assert.equal(proof.refundedMinor, protocol.refundMinor);
    assert.equal(completedRequest.financialProofHash, digest(proof));
    const refunds = await paymentsDatabase
      .select()
      .from(paymentsRefunds)
      .where(
        inArray(
          paymentsRefunds.settlementId,
          [...settlements.values()].map((row) => row.id)
        )
      );
    assert.equal(
      refunds.reduce((sum, row) => sum + row.amountMinor, 0),
      protocol.refundMinor,
      'refund total includes no automated extra deposit compensation'
    );
    assert.ok(refunds.every((row) => row.state === 'succeeded'));
    assert.equal(
      executedAmounts.reduce((sum, value) => sum + value, 0),
      protocol.refundMinor
    );
    const refundAudits = refunds.length
      ? await paymentsDatabase
          .select()
          .from(paymentsTransitionAudits)
          .where(
            and(
              inArray(
                paymentsTransitionAudits.entityId,
                refunds.map((row) => row.id)
              ),
              eq(paymentsTransitionAudits.action, 'payments.refund.complete')
            )
          )
      : [];
    assert.equal(
      refundAudits.length,
      refunds.length,
      'each provider refund has exactly one real completion audit'
    );
    assert.equal(
      accepted(
        await publication.readAvailability(publicationRequest),
        'completed cancellation inventory'
      ).value.entries.length,
      0
    );
    const audits = () =>
      bookingDatabase
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityId, requested.id))
        .orderBy(auditEvents.id);
    const beforeReplayAudits = await audits();
    assert.equal(
      beforeReplayAudits.filter(
        (row) => row.action === 'booking.reservation.cancellation.complete'
      ).length,
      1
    );
    assert.deepEqual(
      accepted(
        await service.requestCancellation(input, adminActor),
        'exact request replay'
      ).value,
      accepted(
        await service.advanceCancellation(requested.id),
        'exact worker replay'
      ).value
    );
    await handler(freshContext());
    assert.deepEqual(
      await audits(),
      beforeReplayAudits,
      'exact replay adds no audit'
    );
    assert.equal(
      executedAmounts.reduce((sum, value) => sum + value, 0),
      protocol.refundMinor,
      'exact replay executes no refund twice'
    );
    const changedResolution: Resolution =
      protocol.resolution.mode === 'return-all'
        ? { ...protocol.resolution, evidenceReference: `case:${randomUUID()}` }
        : {
            mode: 'return-all',
            reason: 'mutual-agreement',
            evidenceReference: `case:${randomUUID()}`
          };
    assert.deepEqual(
      await service.requestCancellation(
        { ...input, resolution: changedResolution, reviewedRetentionMinor: 0 },
        adminActor
      ),
      { ok: false, code: 'conflict' },
      'same request key cannot change cause or evidence reference'
    );
    if (protocol.resolution.mode === 'return-all')
      assert.deepEqual(
        await service.requestCancellation(
          {
            ...input,
            resolution: {
              ...protocol.resolution,
              reason:
                protocol.resolution.reason === 'mutual-agreement'
                  ? 'operator-non-performance'
                  : 'mutual-agreement'
            }
          },
          adminActor
        ),
        { ok: false, code: 'conflict' },
        'same request key cannot change exception cause'
      );
    assert.deepEqual(
      await audits(),
      beforeReplayAudits,
      'conflicting replay adds no audit'
    );
    const [quoteAfter] = await bookingDatabase
      .select()
      .from(bookingQuotes)
      .where(eq(bookingQuotes.id, reservation.quoteId))
      .limit(1);
    const [holdAfter] = await bookingDatabase
      .select()
      .from(bookingPaymentHolds)
      .where(eq(bookingPaymentHolds.id, fixture.holdId))
      .limit(1);
    const [scheduleAfter] = await bookingDatabase
      .select()
      .from(bookingPaymentSchedules)
      .where(eq(bookingPaymentSchedules.id, fixture.scheduleId))
      .limit(1);
    assert.deepEqual(
      quoteAfter,
      quoteBefore,
      'accepted quote remains immutable'
    );
    assert.deepEqual(
      holdAfter,
      holdBefore,
      'confirmed hold evidence remains immutable'
    );
    assert.deepEqual(
      scheduleAfter,
      scheduleBefore,
      'confirmed schedule evidence remains immutable'
    );
    console.log(
      `Passed retained cancellation financial case: ${protocol.label}; settled=${proof.settledMinor}; refunded=${proof.refundedMinor}; private schedule v1, no bank-route claim.`
    );
  }
  const historicalQuotesAfter = await bookingDatabase
    .select()
    .from(bookingQuotes)
    .where(
      inArray(
        bookingQuotes.id,
        historicalQuotes.map((row) => row.id)
      )
    )
    .orderBy(bookingQuotes.id);
  assert.deepEqual(
    historicalQuotesAfter,
    historicalQuotes,
    'all pre-existing quote rows and accepted snapshot bytes remain unchanged'
  );
}
