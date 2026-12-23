import { createBookingCancellationStatusReader } from '@carlinacms/module-booking/server/cancellation-status';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import type {
  PaymentAttemptResolutionContract,
  PaymentAttemptResolutionRequest,
  PaymentAttemptResolutionResult,
  PaymentCancellationCompletionContract,
  PaymentCancellationCompletionRequest,
  PaymentCancellationCompletionResult,
  PaymentRefundExecutionContract,
  PaymentRefundExecutionRequest,
  PaymentRefundExecutionResult,
  PaymentSettlementEvidence
} from '@carlinacms/domain-contracts';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingCommunicationDispatches,
  bookingCancellationRequests,
  bookingPaymentHolds,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingReservationGuestSnapshots,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingAvailabilityPublicationProvider } from '@carlinacms/module-booking/server/calendar-availability';
import {
  createBookingCancellationHandlerRegistry,
  BOOKING_CANCELLATION_HANDLER_KEY
} from '@carlinacms/module-booking/server/cancellation-delivery';
import { createBookingCancellationService } from '@carlinacms/module-booking/server/cancellation-requests';
import {
  BOOKING_REFUND_FAILED_ACTION,
  BOOKING_REFUND_NOTICE_HANDLER_KEY,
  BOOKING_REFUND_REVIEW_HANDLER_KEY,
  createBookingRefundReviewHandlerRegistry
} from '@carlinacms/module-booking/server/cancellation-refund-review';
import { createBookingPaymentSettlementConsumer } from '@carlinacms/module-booking/server/payment-domain';
import type { createBookingPaymentRepository } from '@carlinacms/module-booking/server/payment-repository';
import type { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCancellationCompletionProvider } from '@carlinacms/module-payments/server/cancellation-completion';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import { createPaymentsRefundFailureService } from '@carlinacms/module-payments/server/refund-failure';
import { createPaymentsRefundDispatchService } from '@carlinacms/module-payments/server/refund-dispatch';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  DurableWorkDeferral,
  type DurableOutboxJob,
  type DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';

type Fixture = {
  readonly scheduleId: string;
  readonly holdId: string;
  readonly itemIds: readonly string[];
};
type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
const actor = Object.freeze({
  surface: 'system' as const,
  systemActorId: 'cancellation-completion-proof'
});
const adminActor = Object.freeze({
  surface: 'admin' as const,
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1'
});
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

function accepted<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): Extract<T, { readonly ok: true }> {
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(value)}`);
  if (!value.ok) throw new Error(`${label} failed`);
  return value as Extract<T, { readonly ok: true }>;
}

/** Final Booking audit failure must roll back reservation, request and inventory. */
function failFinalAudit(database: BookingDatabase): BookingDatabase {
  const transaction = database.transaction.bind(database);
  return new Proxy(database, {
    get(target, property) {
      if (property === 'transaction') {
        return (work: (tx: BookingTransaction) => Promise<unknown>) =>
          transaction(async (tx) =>
            work(
              new Proxy(tx, {
                get(transactionTarget, transactionProperty) {
                  if (transactionProperty === 'insert') {
                    return (table: unknown) => {
                      if (table === auditEvents)
                        throw new Error(
                          'simulated final Booking audit failure'
                        );
                      return Reflect.apply(
                        transactionTarget.insert,
                        transactionTarget,
                        [table]
                      );
                    };
                  }
                  const value = Reflect.get(
                    transactionTarget,
                    transactionProperty,
                    transactionTarget
                  ) as unknown;
                  return typeof value === 'function'
                    ? value.bind(transactionTarget)
                    : value;
                }
              })
            )
          );
      }
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    }
  }) as BookingDatabase;
}

/** Runs only inside the joined verifier's disposable database and cleanup. */
export async function verifyBookingCancellationCompletion(options: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly admin: ReturnType<typeof createBookingAdminService>;
  readonly bookingPayments: ReturnType<typeof createBookingPaymentRepository>;
  readonly createFixture: (
    prefix: string,
    resourceId: string
  ) => Promise<Fixture>;
}): Promise<void> {
  const {
    bookingDatabase,
    paymentsDatabase,
    admin,
    bookingPayments,
    createFixture
  } = options;
  const resource = accepted(
    await admin.createResource(
      {
        code: `cancellation-${randomUUID().slice(0, 8)}`,
        label: 'Cancellation proof villa',
        timezone: 'Europe/Warsaw',
        currency: 'PLN'
      },
      randomUUID(),
      adminActor
    ),
    'refundable resource'
  );
  const resourceId = resource.data.id;
  const pricing = accepted(
    await admin.createPricingPlanDraft(
      {
        resourceId,
        label: 'Cancellation proof pricing',
        currency: 'PLN'
      },
      randomUUID(),
      adminActor
    ),
    'refundable pricing'
  );
  const rules = accepted(
    await admin.replacePricingPlanRules(
      {
        planId: pricing.data.id,
        lockVersion: pricing.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 10_000 }]
      },
      randomUUID(),
      adminActor
    ),
    'refundable pricing rules'
  );
  accepted(
    await admin.publishPricingPlan(
      {
        planId: pricing.data.id,
        lockVersion: rules.data.version
      },
      randomUUID(),
      adminActor
    ),
    'refundable pricing publish'
  );
  const policy = accepted(
    await admin.createReservationPolicyDraft(
      {
        resourceId,
        label: 'Cancellation proof full refund',
        deposit: {
          mode: 'fixed-minor',
          amountMinor: 2_000,
          dueWithinHours: 24
        },
        balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 14 },
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 10_000 }]
        }
      },
      randomUUID(),
      adminActor
    ),
    'refundable policy'
  );
  accepted(
    await admin.publishReservationPolicy(
      {
        policyId: policy.data.id,
        lockVersion: policy.data.lockVersion
      },
      randomUUID(),
      adminActor
    ),
    'refundable policy publish'
  );

  const fixture = await createFixture(
    `completion-${randomUUID().slice(0, 8)}`,
    resourceId
  );
  for (const itemId of fixture.itemIds) {
    assert.equal(
      (await bookingPayments.provisionAndBindObligation(itemId)).kind,
      'bound'
    );
  }
  const items = await bookingDatabase
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, fixture.scheduleId));
  const deposit = items.find((item) => item.kind === 'deposit');
  const balance = items.find((item) => item.kind === 'balance');
  assert.ok(
    deposit?.obligationId && balance?.obligationId,
    'two bound obligations'
  );
  const repository = createPaymentsRepository({ database: paymentsDatabase });
  const payments = createPaymentsService({ repository });
  const correlationId = `cancellation-completion:${randomUUID()}`;
  const providerKey = 'cancellation-completion-provider';
  const depositAttemptReference = `completion-deposit:${randomUUID()}`;
  const depositAttempt = accepted(
    await payments.beginCollection(
      {
        obligationId: deposit.obligationId,
        providerKey,
        idempotencyKey: randomUUID(),
        amountMinor: deposit.amountMinor,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'deposit collection'
  ).data.attempt;
  accepted(
    await payments.attachProviderAttemptReference(
      {
        attemptId: depositAttempt.id,
        providerKey,
        providerAttemptReference: depositAttemptReference,
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'deposit provider reference'
  );
  const event = accepted(
    await payments.recordProviderEvent(
      {
        providerKey,
        providerAttemptReference: depositAttemptReference,
        providerEventReference: `completion-deposit-event:${randomUUID()}`,
        eventKind: 'payment-settled',
        payloadHash: digest(`deposit:${depositAttempt.id}`),
        occurredAt: new Date(),
        outcome: 'settled',
        amountMinor: deposit.amountMinor,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'deposit provider event'
  ).data.event;
  accepted(
    await payments.reconcileCollection(
      {
        attemptId: depositAttempt.id,
        providerEventId: event.id,
        outcome: 'settled',
        providerSettlementReference: `deposit-settlement:${randomUUID()}`,
        amountMinor: deposit.amountMinor,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'deposit reconciliation'
  );
  const [settlement] = await paymentsDatabase
    .select()
    .from(paymentsSettlements)
    .where(eq(paymentsSettlements.attemptId, depositAttempt.id))
    .limit(1);
  assert.ok(settlement, 'real deposit settlement');
  const settlementEvidence: PaymentSettlementEvidence = {
    settlementId: settlement.id,
    obligationId: settlement.obligationId,
    amountMinor: settlement.amountMinor,
    currency: settlement.currency,
    settledAt: settlement.settledAt.toISOString(),
    idempotencyKey: `payments-settlement:${settlement.id}`,
    correlationId
  };
  const consumer = createBookingPaymentSettlementConsumer(bookingPayments);
  assert.equal(
    (await consumer.consumeSettlement(settlementEvidence)).ok,
    true,
    'real settlement confirms Booking reservation'
  );
  const [reservation] = await bookingDatabase
    .select()
    .from(bookingReservations)
    .where(eq(bookingReservations.paymentHoldId, fixture.holdId))
    .limit(1);
  assert.ok(reservation, 'payment-confirmed reservation');
  assert.equal(reservation.state, 'confirmed');
  assert.equal(reservation.lockVersion, 1);

  const balanceAttemptReference = `completion-balance:${randomUUID()}`;
  const balanceAttempt = accepted(
    await payments.beginCollection(
      {
        obligationId: balance.obligationId,
        providerKey,
        idempotencyKey: randomUUID(),
        amountMinor: balance.amountMinor,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'outstanding balance collection'
  ).data.attempt;
  const requestInput = {
    reservationId: reservation.id,
    expectedVersion: 1,
    requestId: randomUUID(),
    correlationId
  };
  const stop = createPaymentsCollectionStopProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId
  });
  const attemptResolution: PaymentAttemptResolutionContract = Object.freeze({
    async resolveAttempt(
      request: PaymentAttemptResolutionRequest
    ): Promise<PaymentAttemptResolutionResult> {
      if (request.attemptId === depositAttempt.id)
        return {
          ok: true,
          proof: {
            ...request,
            outcome: 'settled',
            providerSettlementReference: settlement.providerSettlementReference
          }
        };
      if (request.attemptId === balanceAttempt.id)
        return {
          ok: true,
          proof: {
            ...request,
            outcome: 'closed',
            providerSettlementReference: null
          }
        };
      return { ok: false, code: 'conflict' };
    }
  });
  const resolution = createPaymentsCollectionResolutionProvider({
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
  const refundFailure = createPaymentsRefundFailureService({
    repository,
    systemActorId: actor.systemActorId
  });
  let bankAnswer: 'paid' | 'pending' | 'returned' = 'paid';
  let executionAvailable = false;
  let executionCalls = 0;
  const refundExecution: PaymentRefundExecutionContract = Object.freeze({
    async executeRefund(
      input: PaymentRefundExecutionRequest
    ): Promise<PaymentRefundExecutionResult> {
      executionCalls += 1;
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
        executionScope: 'cancellation-proof-v1',
        requestId: `cancellation-dispatch:${refund.id}`,
        correlationId: input.correlationId
      });
      if (!claim.ok)
        return {
          ok: false,
          code: claim.code === 'unavailable' ? 'unavailable' : 'conflict'
        };
      if (bankAnswer === 'pending') return { ok: false, code: 'pending' };
      const evidence = {
        refundId: refund.id,
        settlementId: refund.settlementId,
        providerKey: refund.providerKey,
        providerRefundReference: `cancellation-refund:${refund.id}`,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
        correlationId: input.correlationId
      };
      const completionRequestId = `cancellation-refund-complete:${refund.id}`;
      const completionEvidenceHash = digest(
        `cancellation-refund:${refund.id}:${refund.settlementId}`
      );
      if (bankAnswer === 'returned') {
        accepted(
          await refundFailure.failRefund({
            ...evidence,
            outcome: 'failed',
            evidenceHash: digest(`cancellation-refund-returned:${refund.id}`),
            completionRequestId,
            completionEvidenceHash,
            requestId: `cancellation-refund-returned:${refund.id}`
          }),
          'ledger takes the returned refund back'
        );
        return { ok: false, code: 'failed' };
      }
      const completed = await completion.completeRefund({
        ...evidence,
        evidenceHash: completionEvidenceHash,
        requestId: completionRequestId
      });
      return completed.ok
        ? { ok: true }
        : {
            ok: false,
            code: completed.code === 'unavailable' ? 'unavailable' : 'conflict'
          };
    }
  });
  const financial = createPaymentsCancellationCompletionProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId,
    collectionResolution: resolution,
    refundExecution
  });
  const service = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stop,
    collectionResolution: resolution,
    cancellationCompletion: financial
  });

  const publication = createBookingAvailabilityPublicationProvider({
    database: bookingDatabase
  }).value;
  const publicationRequest = {
    resourceReference: resourceId,
    rangeStartDate: reservation.arrival,
    rangeEndDate: reservation.departure,
    correlationId
  };
  const block = accepted(
    await admin.createBlock(
      {
        resourceId,
        origin: 'manual',
        sourceCode: 'cancellation-proof',
        sourceKey: randomUUID(),
        startDate: reservation.arrival,
        endDate: reservation.departure
      },
      randomUUID(),
      adminActor
    ),
    'overlapping independent block'
  ).data;
  const beforePublication =
    await publication.readAvailability(publicationRequest);
  assert.equal(
    beforePublication.ok,
    true,
    'confirmed inventory publishes availability'
  );
  if (!beforePublication.ok) throw new Error('availability fixture failed');
  assert.equal(
    beforePublication.value.entries.length,
    2,
    'calendar publication includes reservation and independent block'
  );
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
  assert.ok(holdBefore && scheduleBefore);
  assert.equal(holdBefore.state, 'confirmed');
  assert.equal(scheduleBefore.state, 'confirmed');

  const readCancellationStatus = createBookingCancellationStatusReader({
    database: bookingDatabase
  });
  assert.deepEqual(await readCancellationStatus(reservation.id), {
    ok: true,
    value: null
  });
  assert.deepEqual(
    await service.requestCancellation(
      { ...requestInput, reviewedRefundBasisPoints: 5000 },
      adminActor
    ),
    { ok: false, code: 'conflict' },
    'policy review drift refuses cancellation'
  );
  assert.deepEqual(
    await readCancellationStatus(reservation.id),
    { ok: true, value: null },
    'review mismatch writes nothing'
  );
  const requested = accepted(
    await service.requestCancellation(
      { ...requestInput, reviewedRefundBasisPoints: 10000 },
      adminActor
    ),
    'durable cancellation request'
  ).value;
  assert.equal(requested.state, 'requested');
  const requestedStatus = await readCancellationStatus(reservation.id);
  assert.ok(requestedStatus.ok && requestedStatus.value?.delivery === 'queued');
  assert.equal(
    (
      await admin.checkInReservation(
        {
          reservationId: reservation.id,
          expectedVersion: reservation.lockVersion
        },
        randomUUID(),
        adminActor
      )
    ).ok,
    false,
    'check-in cannot overtake a pending cancellation'
  );
  assert.deepEqual(
    await service.advanceCancellation(requested.id),
    { ok: false, code: 'unavailable' },
    'missing balance provider reference keeps cancellation pending'
  );
  assert.equal(
    executionCalls,
    0,
    'no refund execution before collection resolves'
  );
  accepted(
    await payments.attachProviderAttemptReference(
      {
        attemptId: balanceAttempt.id,
        providerKey,
        providerAttemptReference: balanceAttemptReference,
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'balance provider reference after stop'
  );
  assert.deepEqual(
    await service.advanceCancellation(requested.id),
    { ok: false, code: 'unavailable' },
    'unavailable refund execution keeps Booking confirmed'
  );
  assert.equal(executionCalls, 1);
  const refundRows = () =>
    paymentsDatabase
      .select()
      .from(paymentsRefunds)
      .where(eq(paymentsRefunds.settlementId, settlement.id));
  assert.equal(
    (await refundRows()).length,
    1,
    'one durable policy refund request'
  );
  assert.equal((await refundRows())[0]?.state, 'requested');
  const assertBookingStillConfirmed = async (label: string) => {
    const [currentReservation] = await bookingDatabase
      .select()
      .from(bookingReservations)
      .where(eq(bookingReservations.id, reservation.id))
      .limit(1);
    const [currentRequest] = await bookingDatabase
      .select()
      .from(bookingCancellationRequests)
      .where(eq(bookingCancellationRequests.id, requested.id))
      .limit(1);
    assert.equal(
      currentReservation?.state,
      'confirmed',
      `${label}: reservation`
    );
    assert.equal(
      currentReservation?.lockVersion,
      1,
      `${label}: reservation version`
    );
    assert.equal(
      currentReservation?.cancelledAt,
      null,
      `${label}: no cancellation instant`
    );
    assert.equal(
      currentRequest?.state,
      'collection-stopped',
      `${label}: request`
    );
    assert.equal(currentRequest?.lockVersion, 2, `${label}: request version`);
    assert.equal(
      currentRequest?.completedAt,
      null,
      `${label}: no completion instant`
    );
    const snapshot = await publication.readAvailability(publicationRequest);
    assert.equal(snapshot.ok, true, `${label}: publication`);
    if (snapshot.ok)
      assert.deepEqual(
        snapshot.value.entries.map((entry) => entry.publicationKey),
        beforePublication.value.entries.map((entry) => entry.publicationKey),
        `${label}: reservation still blocks public calendar`
      );
  };
  await assertBookingStillConfirmed('refund unavailable');

  executionAvailable = true;
  bankAnswer = 'pending';
  assert.deepEqual(
    await service.advanceCancellation(requested.id),
    {
      ok: false,
      code: 'refund-pending',
      requestedAt: requested.requestedAt
    },
    'a refund the bank has not finished is no outage'
  );
  await assertBookingStillConfirmed('refund pending');
  const oneRefusedService = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stop,
    collectionResolution: resolution,
    cancellationCompletion: {
      ...financial,
      completeCancellation: async () => ({
        ok: false,
        code: 'refund-pending',
        refundFailed: true
      })
    },
    refundReview: true
  });
  for (let round = 0; round < 2; round += 1)
    assert.equal(
      (await oneRefusedService.advanceCancellation(requested.id)).ok,
      false
    );
  const earlyReview = eq(
    durableOutboxJobs.deduplicationKey,
    `booking:refund-review:${requested.id}`
  );
  assert.equal(
    (await bookingDatabase.select().from(durableOutboxJobs).where(earlyReview))
      .length,
    1,
    'a refused refund is reviewed while another is still under way'
  );
  await bookingDatabase.delete(durableOutboxJobs).where(earlyReview);
  bankAnswer = 'paid';
  let lostAcknowledgement = false;
  const financialLostAck: PaymentCancellationCompletionContract = Object.freeze(
    {
      async completeCancellation(
        request: PaymentCancellationCompletionRequest
      ): Promise<PaymentCancellationCompletionResult> {
        const result = await financial.completeCancellation(request);
        if (result.ok && !lostAcknowledgement) {
          lostAcknowledgement = true;
          throw new Error('simulated lost financial acknowledgement');
        }
        return result;
      }
    }
  );
  const lostAckService = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stop,
    collectionResolution: resolution,
    cancellationCompletion: financialLostAck
  });
  assert.deepEqual(
    await lostAckService.advanceCancellation(requested.id),
    { ok: false, code: 'unavailable' },
    'lost financial acknowledgement leaves Booking retryable'
  );
  assert.equal(
    lostAcknowledgement,
    true,
    'Payments committed before acknowledgement loss'
  );
  assert.equal((await refundRows())[0]?.state, 'succeeded');
  const [depositObligation] = await paymentsDatabase
    .select()
    .from(paymentsObligations)
    .where(eq(paymentsObligations.id, deposit.obligationId))
    .limit(1);
  assert.equal(
    depositObligation?.refundedMinor,
    deposit.amountMinor,
    'real Payments refund completion credits the deposit'
  );
  await assertBookingStillConfirmed('lost financial acknowledgement');

  const failingBooking = createBookingCancellationService({
    database: failFinalAudit(bookingDatabase),
    collectionStop: stop,
    collectionResolution: resolution,
    cancellationCompletion: financial
  });
  assert.deepEqual(
    await failingBooking.advanceCancellation(requested.id),
    { ok: false, code: 'unavailable' },
    'final audit failure rolls back Booking completion'
  );
  await assertBookingStillConfirmed('final audit rollback');
  assert.equal(
    (await refundRows()).length,
    1,
    'Booking rollback never repeats refund'
  );
  assert.equal(
    (
      await bookingDatabase
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, requested.id),
            eq(auditEvents.action, 'booking.reservation.cancellation.complete')
          )
        )
    ).length,
    0,
    'failed final transaction leaves no completion audit'
  );

  const [guestEvidence] = await bookingDatabase
    .select()
    .from(bookingReservationGuestSnapshots)
    .where(eq(bookingReservationGuestSnapshots.intakeId, reservation.intakeId!))
    .limit(1);
  assert.ok(guestEvidence, 'confirmed reservation retains guest evidence');
  const cancellationCommunications = async () =>
    (
      await bookingDatabase
        .select()
        .from(bookingCommunicationDispatches)
        .where(eq(bookingCommunicationDispatches.reservationId, reservation.id))
    ).filter((dispatch) =>
      dispatch.topic.startsWith('reservation-cancellation')
    );
  const communicationService = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stop,
    collectionResolution: resolution,
    cancellationCompletion: financial,
    communication: {
      internalRecipient: 'reception@example.test',
      internalLocale: 'en',
      messageIdDomain: 'example.test',
      retentionDays: 30
    },
    refundReview: true
  });
  const corruptHash =
    guestEvidence.snapshotHash === 'f'.repeat(64)
      ? 'e'.repeat(64)
      : 'f'.repeat(64);
  await bookingDatabase
    .update(bookingReservationGuestSnapshots)
    .set({ snapshotHash: corruptHash })
    .where(
      eq(bookingReservationGuestSnapshots.intakeId, guestEvidence.intakeId)
    );
  assert.deepEqual(
    await communicationService.advanceCancellation(requested.id),
    { ok: false, code: 'unavailable' },
    'corrupt private guest evidence refuses configured cancellation completion'
  );
  await assertBookingStillConfirmed('corrupt guest evidence rollback');
  assert.equal(
    (await cancellationCommunications()).length,
    0,
    'corrupt guest evidence queues no cancellation notices'
  );
  await bookingDatabase
    .update(bookingReservationGuestSnapshots)
    .set({ snapshotHash: guestEvidence.snapshotHash })
    .where(
      eq(bookingReservationGuestSnapshots.intakeId, guestEvidence.intakeId)
    );

  const completed = accepted(
    await communicationService.advanceCancellation(requested.id),
    'Booking cancellation completion'
  ).value;
  assert.equal(completed.state, 'completed');
  assert.equal(completed.version, 3);
  assert.equal(completed.cancellationComplete, true);
  const createdCommunications = await cancellationCommunications();
  assert.equal(
    createdCommunications.length,
    2,
    'one guest and one internal cancellation notice'
  );
  assert.deepEqual(
    createdCommunications.map((dispatch) => dispatch.topic).sort(),
    [
      'reservation-cancellation',
      'reservation-cancellation-internal-notification'
    ].sort(),
    'cancellation dispatches use the exact guest and internal topics'
  );
  assert.equal(
    new Set(createdCommunications.map((dispatch) => dispatch.id)).size,
    2,
    'cancellation dispatch identities are unique'
  );
  const completedStatus = await readCancellationStatus(reservation.id);
  assert.ok(
    completedStatus.ok && completedStatus.value?.delivery === 'completed'
  );
  assert.deepEqual(
    await service.requestCancellation(
      { ...requestInput, reviewedRefundBasisPoints: 10000 },
      adminActor
    ),
    { ok: true, value: completed },
    'guarded completed replay'
  );
  const [cancelled] = await bookingDatabase
    .select()
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservation.id))
    .limit(1);
  assert.equal(cancelled?.state, 'cancelled');
  assert.equal(cancelled?.lockVersion, 2);
  assert.ok(cancelled.cancelledAt, 'reservation has a cancellation instant');
  const [completedRequest] = await bookingDatabase
    .select()
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.id, requested.id))
    .limit(1);
  assert.equal(completedRequest?.state, 'completed');
  assert.ok(
    completedRequest.financialProofHash,
    'durable full financial proof'
  );
  assert.ok(
    completedRequest.completedAt,
    'completed cancellation persists its completion instant'
  );
  assert.equal((await refundRows()).length, 1);
  assert.equal((await refundRows())[0]?.state, 'succeeded');
  assert.equal(
    (
      await paymentsDatabase
        .select()
        .from(paymentsTransitionAudits)
        .where(
          and(
            eq(paymentsTransitionAudits.entityId, (await refundRows())[0]!.id),
            eq(paymentsTransitionAudits.action, 'payments.refund.complete')
          )
        )
    ).length,
    1,
    'one real refund completion audit'
  );
  const completionAudits = await bookingDatabase
    .select()
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.entityId, requested.id),
        eq(auditEvents.action, 'booking.reservation.cancellation.complete')
      )
    );
  assert.equal(completionAudits.length, 1, 'one Booking completion audit');
  assert.equal(
    completionAudits[0]?.createdAt.getTime(),
    Math.floor(completedRequest.completedAt.getTime() / 1000) * 1000,
    'Booking completion audit uses second-precision completion time'
  );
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
    holdAfter,
    holdBefore,
    'confirmed payment hold evidence remains immutable'
  );
  assert.deepEqual(
    scheduleAfter,
    scheduleBefore,
    'confirmed schedule evidence remains immutable'
  );
  const afterPublication =
    await publication.readAvailability(publicationRequest);
  assert.equal(afterPublication.ok, true);
  if (!afterPublication.ok)
    throw new Error('post-cancellation publication failed');
  assert.equal(
    afterPublication.value.entries.length,
    1,
    'calendar publication excludes cancelled reservation but retains independent block'
  );
  assert.ok(
    beforePublication.value.entries.some(
      (entry) =>
        entry.publicationKey ===
        afterPublication.value.entries[0]!.publicationKey
    ),
    'independent overlap block survives cancellation'
  );

  const callsAfterCompletion = executionCalls;
  assert.deepEqual(
    await communicationService.advanceCancellation(requested.id),
    { ok: true, value: completed },
    'exact completed request replay'
  );
  assert.equal(
    (await cancellationCommunications()).length,
    2,
    'completed cancellation replay does not duplicate communication dispatches'
  );
  assert.equal(
    executionCalls,
    callsAfterCompletion,
    'completed replay skips refund executor'
  );
  assert.deepEqual(
    await service.requestCancellation(requestInput, adminActor),
    { ok: true, value: completed },
    'exact admin command replay'
  );
  const changed = await service.requestCancellation(
    {
      ...requestInput,
      requestId: randomUUID()
    },
    adminActor
  );
  assert.equal(changed.ok, false, 'changed command refuses completed replay');
  if (!changed.ok) assert.equal(changed.code, 'conflict');
  const [storedJob] = await bookingDatabase
    .select()
    .from(durableOutboxJobs)
    .where(
      eq(
        durableOutboxJobs.deduplicationKey,
        `booking:cancellation:${requested.id}`
      )
    )
    .limit(1);
  assert.ok(storedJob, 'cancellation retains its durable outbox job');
  const handler =
    createBookingCancellationHandlerRegistry(service)[
      BOOKING_CANCELLATION_HANDLER_KEY
    ];
  assert.ok(handler);
  let renewals = 0;
  const context: DurableWorkHandlerContext = {
    job: {
      ...storedJob,
      status: 'processing',
      leaseOwner: 'completion-proof',
      leaseToken: randomUUID(),
      leaseExpiresAt: new Date(Date.now() + 60_000)
    } as DurableOutboxJob,
    async renewLease() {
      renewals += 1;
    }
  };
  await handler(context);
  assert.ok(renewals >= 1, 'durable worker handler replays completed request');
  assert.equal(
    executionCalls,
    callsAfterCompletion,
    'worker replay skips refund executor'
  );

  const blockedQuote = await admin.issueQuote(
    {
      resourceId,
      request: {
        arrival: reservation.arrival,
        departure: reservation.departure,
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      },
      offerExpiresAt: new Date(Date.now() + 3_600_000).toISOString()
    },
    randomUUID(),
    adminActor
  );
  assert.equal(
    blockedQuote.ok,
    false,
    'independent overlapping block still prevents a new quote'
  );
  accepted(
    await admin.releaseBlock(
      resourceId,
      block.id,
      block.version,
      randomUUID(),
      adminActor
    ),
    'independent block release'
  );
  const clearedPublication =
    await publication.readAvailability(publicationRequest);
  assert.equal(clearedPublication.ok, true);
  if (clearedPublication.ok)
    assert.equal(
      clearedPublication.value.entries.length,
      0,
      'public calendar becomes available after independent block release'
    );
  const newQuote = accepted(
    await admin.issueQuote(
      {
        resourceId,
        request: {
          arrival: reservation.arrival,
          departure: reservation.departure,
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        },
        offerExpiresAt: new Date(Date.now() + 3_600_000).toISOString()
      },
      randomUUID(),
      adminActor
    ),
    'same-date replacement quote'
  );
  assert.ok('id' in newQuote.data);
  if (!('id' in newQuote.data)) throw new Error('replacement quote missing id');
  accepted(
    await admin.createHold(
      {
        quoteId: newQuote.data.id,
        expiresAt: new Date(Date.now() + 1_800_000).toISOString()
      },
      randomUUID(),
      adminActor
    ),
    'same dates can hold after cancellation'
  );
  assert.equal(
    (
      await bookingDatabase
        .select()
        .from(bookingCancellationRequests)
        .where(eq(bookingCancellationRequests.id, requested.id))
    ).length,
    1
  );

  // The bank returns the refund after the cancellation was completed.
  const sent: { readonly subject: string; readonly text: string }[] = [];
  const refundReview = createBookingRefundReviewHandlerRegistry({
    database: bookingDatabase,
    cancellationCompletion: financial,
    communication: {
      internalRecipient: 'reception@example.test',
      internalLocale: 'en',
      messageIdDomain: 'example.test',
      retentionDays: 30
    },
    mailDelivery: {
      async sendTransactional(request) {
        sent.push(request);
        return { acceptedAt: new Date() };
      }
    }
  });
  const queuedJobs = async (key: string) =>
    bookingDatabase
      .select()
      .from(durableOutboxJobs)
      .where(eq(durableOutboxJobs.deduplicationKey, key));
  const runQueued = async (key: string, handlerKey: string) => {
    const jobs = await queuedJobs(key);
    assert.equal(jobs.length, 1, `${key}: one queued job`);
    return refundReview[handlerKey]!({
      job: {
        ...jobs[0]!,
        status: 'processing',
        leaseOwner: 'completion-proof',
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000)
      } as DurableOutboxJob,
      renewLease: async () => undefined
    });
  };
  const reviewKey = `booking:refund-review:${requested.id}`;
  assert.ok(
    (await runQueued(reviewKey, BOOKING_REFUND_REVIEW_HANDLER_KEY)) instanceof
      DurableWorkDeferral,
    'a paid refund stays watched'
  );
  const [paidRefund] = await refundRows();
  assert.equal(paidRefund?.state, 'succeeded');
  bankAnswer = 'returned';
  for (let round = 0; round < 2; round += 1)
    assert.equal(
      await runQueued(reviewKey, BOOKING_REFUND_REVIEW_HANDLER_KEY),
      undefined,
      'the watch ends with the only refund returned'
    );
  assert.equal((await refundRows())[0]?.state, 'failed');
  const [reversedObligation] = await paymentsDatabase
    .select()
    .from(paymentsObligations)
    .where(eq(paymentsObligations.id, deposit.obligationId))
    .limit(1);
  assert.equal(
    reversedObligation?.refundedMinor,
    0,
    'the ledger no longer counts the returned refund'
  );
  assert.equal(
    (
      await bookingDatabase
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, requested.id),
            eq(auditEvents.action, BOOKING_REFUND_FAILED_ACTION)
          )
        )
    ).length,
    1,
    'a returned refund is recorded once'
  );
  const returnedStatus = await readCancellationStatus(reservation.id);
  assert.ok(
    returnedStatus.ok &&
      returnedStatus.value?.delivery === 'refund-failed' &&
      returnedStatus.value.failedRefund?.amountMinor === deposit.amountMinor &&
      returnedStatus.value.request.state === 'completed'
  );
  await runQueued(
    `booking:refund-failure:${paidRefund.id}`,
    BOOKING_REFUND_NOTICE_HANDLER_KEY
  );
  assert.equal(sent.length, 1, 'staff get one email');
  assert.match(sent[0]!.subject, new RegExp(reservation.id, 'u'));
  assert.match(sent[0]!.text, /the dates are released/u);
  bankAnswer = 'paid';

  // A half-refund plan reserves only half the settled capacity. An unrelated
  // positive refund would otherwise fit, so this exercises the plan fence.
  const partialOwner = `cancellation-partial:${randomUUID()}`;
  const partialObligation = accepted(
    await payments.createObligation(
      {
        ownerReference: partialOwner,
        kind: 'custom',
        amountMinor: 1_000,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'partial-plan obligation'
  ).data.obligation;
  const partialAttempt = accepted(
    await payments.beginCollection(
      {
        obligationId: partialObligation.id,
        providerKey,
        idempotencyKey: randomUUID(),
        amountMinor: 1_000,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'partial-plan collection'
  ).data.attempt;
  const partialAttemptReference = `partial-attempt:${randomUUID()}`;
  accepted(
    await payments.attachProviderAttemptReference(
      {
        attemptId: partialAttempt.id,
        providerKey,
        providerAttemptReference: partialAttemptReference,
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'partial-plan provider reference'
  );
  const partialEvent = accepted(
    await payments.recordProviderEvent(
      {
        providerKey,
        providerAttemptReference: partialAttemptReference,
        providerEventReference: `partial-event:${randomUUID()}`,
        eventKind: 'payment-settled',
        payloadHash: digest(`partial:${partialAttempt.id}`),
        occurredAt: new Date(),
        outcome: 'settled',
        amountMinor: 1_000,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'partial-plan provider event'
  ).data.event;
  accepted(
    await payments.reconcileCollection(
      {
        attemptId: partialAttempt.id,
        providerEventId: partialEvent.id,
        outcome: 'settled',
        providerSettlementReference: `partial-settlement:${randomUUID()}`,
        amountMinor: 1_000,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'partial-plan reconciliation'
  );
  const [partialSettlement] = await paymentsDatabase
    .select()
    .from(paymentsSettlements)
    .where(eq(paymentsSettlements.attemptId, partialAttempt.id))
    .limit(1);
  assert.ok(partialSettlement);
  const priorRefund = accepted(
    await payments.requestRefund(
      {
        settlementId: partialSettlement.id,
        amountMinor: 100,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    ),
    'ordinary refund before cancellation plan'
  ).data.refund;
  executionAvailable = true;
  assert.deepEqual(
    await refundExecution.executeRefund({
      refundId: priorRefund.id,
      settlementId: partialSettlement.id,
      correlationId
    }),
    { ok: true },
    'ordinary prior refund completes through real Payments dispatch and ledger'
  );
  const [priorSettledRefund] = await paymentsDatabase
    .select()
    .from(paymentsRefunds)
    .where(eq(paymentsRefunds.id, priorRefund.id))
    .limit(1);
  assert.ok(priorSettledRefund, 'ordinary prior refund remains durable');
  assert.equal(priorSettledRefund.state, 'succeeded');
  assert.equal(priorSettledRefund.amountMinor, 100);
  const partialResolution = createPaymentsCollectionResolutionProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId,
    collectionStop: stop,
    attemptResolution: Object.freeze({
      async resolveAttempt(
        request: PaymentAttemptResolutionRequest
      ): Promise<PaymentAttemptResolutionResult> {
        return request.attemptId === partialAttempt.id
          ? {
              ok: true,
              proof: {
                ...request,
                outcome: 'settled',
                providerSettlementReference:
                  partialSettlement.providerSettlementReference
              }
            }
          : { ok: false, code: 'conflict' };
      }
    })
  });
  const partialFinancial = createPaymentsCancellationCompletionProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId,
    collectionResolution: partialResolution,
    refundExecution
  });
  const partialRequest = {
    cancellationId: randomUUID(),
    bindings: [
      {
        obligationId: partialObligation.id,
        ownerReference: partialOwner,
        amountMinor: 1_000,
        currency: 'PLN'
      }
    ],
    correlationId,
    refundBasisPoints: 5_000,
    policyHash: digest(`partial-policy:${partialObligation.id}`),
    evaluatedAt: new Date().toISOString()
  };
  executionAvailable = false;
  assert.deepEqual(
    await partialFinancial.completeCancellation(partialRequest),
    { ok: false, code: 'unavailable' },
    'half-refund plan waits for real execution'
  );
  const partialRefunds = () =>
    paymentsDatabase
      .select()
      .from(paymentsRefunds)
      .where(eq(paymentsRefunds.settlementId, partialSettlement.id));
  const plannedRefunds = await partialRefunds();
  assert.equal(
    plannedRefunds.length,
    2,
    'prior and planned refunds remain distinct'
  );
  assert.equal(
    plannedRefunds.find((row) => row.id === priorRefund.id)?.amountMinor,
    100
  );
  assert.equal(
    plannedRefunds.find((row) => row.id === priorRefund.id)?.state,
    'succeeded'
  );
  const ownRefund = plannedRefunds.find((row) => row.id !== priorRefund.id);
  assert.ok(ownRefund, 'one cancellation-owned refund');
  assert.equal(
    ownRefund.amountMinor,
    400,
    'prior success subtracts from policy target'
  );
  assert.equal(ownRefund.state, 'requested');
  const unrelatedRefund = await payments.requestRefund(
    {
      settlementId: partialSettlement.id,
      amountMinor: 100,
      currency: 'PLN',
      requestId: randomUUID(),
      correlationId
    },
    actor
  );
  assert.equal(
    unrelatedRefund.ok,
    false,
    'frozen cancellation plan refuses a new refund despite unused capacity'
  );
  if (!unrelatedRefund.ok) assert.equal(unrelatedRefund.code, 'conflict');
  assert.equal(
    (await partialRefunds()).length,
    2,
    'unrelated refund refusal leaves the planned refund alone'
  );
  executionAvailable = true;
  const partialCompleted = accepted(
    await partialFinancial.completeCancellation(partialRequest),
    'partial cancellation financial completion'
  );
  assert.equal(partialCompleted.proof.settledMinor, 1_000);
  assert.equal(partialCompleted.proof.policyRefundMinor, 500);
  assert.equal(partialCompleted.proof.refundedMinor, 500);
  const completedRefunds = await partialRefunds();
  assert.equal(completedRefunds.length, 2);
  assert.equal(
    completedRefunds.find((row) => row.id === priorRefund.id)?.state,
    'succeeded'
  );
  assert.equal(
    completedRefunds.find((row) => row.id === ownRefund.id)?.state,
    'succeeded'
  );
  assert.equal(
    completedRefunds.reduce((sum, row) => sum + row.amountMinor, 0),
    500
  );
  console.log(
    'Passed Booking cancellation completion proof: full policy refund, durable retries, final rollback, exact replay, and inventory release.'
  );
}
