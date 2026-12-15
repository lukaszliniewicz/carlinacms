import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { and, eq, inArray, ne } from 'drizzle-orm';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingCancellationRequests,
  bookingPaymentHolds,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import {
  BOOKING_CANCELLATION_HANDLER_KEY,
  createBookingCancellationHandlerRegistry
} from '@carlinacms/module-booking/server/cancellation-delivery';
import {
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  createBookingCancellationService
} from '@carlinacms/module-booking/server/cancellation-requests';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsCollectionAttempts,
  paymentsObligations,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import { createDurableWorkWorker } from '@carlinacms/sveltekit/server/durable-work';
import type {
  DurableOutboxJob,
  DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';
import type {
  PaymentAttemptResolutionContract,
  PaymentAttemptResolutionRequest,
  PaymentAttemptResolutionResult,
  PaymentCollectionStopContract,
  PaymentCollectionStopRequest
} from '@carlinacms/core/private-domain-capabilities';

const adminActor = Object.freeze({
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
});
const systemActor = Object.freeze({
  systemActorId: 'booking-cancellation-proof',
  surface: 'system' as const
});

type ReservationRow = {
  id: string;
  state: string;
  lockVersion: number;
  paymentHoldId: string | null;
  holdState: string;
  holdReleasedAt: Date | null;
  scheduleId: string;
  scheduleState: string;
};
type BoundItem = {
  kind: string;
  state: string;
  obligationId: string;
  amountMinor: number;
  currency: string;
  paymentState: string;
};
type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

/** Fail the final audit insert so the real DB must roll back request and outbox. */
function failCancellationAuditInsert(
  database: BookingDatabase
): BookingDatabase {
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
                          'simulated cancellation audit insert failure'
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

async function reservationEvidence(
  database: BookingDatabase,
  reservationId: string
): Promise<ReservationRow> {
  const [reservation] = await database
    .select()
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservationId))
    .limit(1);
  assert.ok(reservation?.paymentHoldId, 'payment-backed reservation');
  const [hold] = await database
    .select()
    .from(bookingPaymentHolds)
    .where(eq(bookingPaymentHolds.id, reservation.paymentHoldId))
    .limit(1);
  const schedules = await database
    .select()
    .from(bookingPaymentSchedules)
    .where(eq(bookingPaymentSchedules.paymentHoldId, reservation.paymentHoldId))
    .limit(2);
  assert.ok(hold, 'payment hold exists');
  assert.equal(schedules.length, 1, 'one payment schedule');
  return {
    id: reservation.id,
    state: reservation.state,
    lockVersion: reservation.lockVersion,
    paymentHoldId: reservation.paymentHoldId,
    holdState: hold.state,
    holdReleasedAt: hold.releasedAt,
    scheduleId: schedules[0]!.id,
    scheduleState: schedules[0]!.state
  };
}

/**
 * Disposable joined-runtime proof. The caller supplies a confirmed reservation
 * with settled deposit and bound open balance, then does not reuse that fixture.
 */
export async function verifyBookingCancellationRequests(options: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly reservationId: string;
  readonly expectedVersion: number;
  readonly correlationId: string;
}): Promise<void> {
  const {
    bookingDatabase,
    paymentsDatabase,
    reservationId,
    expectedVersion,
    correlationId
  } = options;
  const before = await reservationEvidence(bookingDatabase, reservationId);
  assert.equal(before.state, 'confirmed');
  assert.equal(before.lockVersion, expectedVersion);
  assert.equal(before.holdState, 'confirmed');
  assert.equal(before.holdReleasedAt, null);
  assert.equal(before.scheduleState, 'confirmed');
  const scheduleItems = await bookingDatabase
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, before.scheduleId));
  const items: BoundItem[] = [];
  for (const item of scheduleItems) {
    assert.ok(item.obligationId, 'all schedule items are bound');
    const [obligation] = await paymentsDatabase
      .select()
      .from(paymentsObligations)
      .where(eq(paymentsObligations.id, item.obligationId))
      .limit(1);
    assert.ok(obligation, 'bound obligation exists');
    items.push({
      kind: item.kind,
      state: item.state,
      obligationId: item.obligationId,
      amountMinor: item.amountMinor,
      currency: obligation.currency,
      paymentState: obligation.state
    });
  }
  assert.equal(items.length, 2, 'fixture has deposit and balance bindings');
  const deposit = items.find((item) => item.kind === 'deposit');
  const balance = items.find((item) => item.kind === 'balance');
  assert.ok(deposit && balance);
  assert.equal(deposit.state, 'settled');
  assert.equal(deposit.paymentState, 'settled');
  assert.equal(balance.state, 'bound');
  assert.equal(balance.paymentState, 'open');
  assert.equal(
    (
      await bookingDatabase
        .select({ id: bookingCancellationRequests.id })
        .from(bookingCancellationRequests)
        .where(eq(bookingCancellationRequests.reservationId, reservationId))
    ).length,
    0,
    'fresh cancellation fixture'
  );

  const repository = createPaymentsRepository({ database: paymentsDatabase });
  const payments = createPaymentsService({ repository });
  const providerKey = 'booking-cancellation-proof';
  const idempotencyKey = randomUUID();
  const collection = await payments.beginCollection(
    {
      obligationId: balance.obligationId,
      providerKey,
      idempotencyKey,
      amountMinor: balance.amountMinor,
      currency: balance.currency,
      requestId: randomUUID(),
      correlationId
    },
    systemActor
  );
  assert.equal(
    collection.ok,
    true,
    `pre-stop collection: ${JSON.stringify(collection)}`
  );
  if (!collection.ok) throw new Error('pre-stop collection failed');
  const attemptId = collection.data.attempt.id;
  const dispatch = {
    attemptId,
    obligationId: balance.obligationId,
    providerKey,
    idempotencyKey
  };
  assert.equal(
    await repository.authorizeCollectionDispatch(dispatch),
    true,
    'existing active attempt is dispatchable before stop'
  );

  const realStop = createPaymentsCollectionStopProvider({
    database: paymentsDatabase,
    systemActorId: systemActor.systemActorId
  });
  let loseAcknowledgement = true;
  const stopWithLostAcknowledgement: PaymentCollectionStopContract =
    Object.freeze({
      async stopCollection(request: PaymentCollectionStopRequest) {
        const result = await realStop.stopCollection(request);
        if (loseAcknowledgement && result.ok) {
          loseAcknowledgement = false;
          throw new Error('simulated lost collection-stop acknowledgement');
        }
        return result;
      }
    });
  const requestInput = {
    reservationId,
    expectedVersion,
    requestId: randomUUID(),
    correlationId
  };
  const initialCancellationJobs = await bookingDatabase
    .select({ id: durableOutboxJobs.id })
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.owner, BOOKING_CANCELLATION_OWNER),
        eq(durableOutboxJobs.topic, BOOKING_CANCELLATION_TOPIC)
      )
    );
  const initialCancellationAudits = await bookingDatabase
    .select({ id: auditEvents.id })
    .from(auditEvents)
    .where(eq(auditEvents.action, 'booking.reservation.cancellation.request'));
  const failingService = createBookingCancellationService({
    database: failCancellationAuditInsert(bookingDatabase),
    collectionStop: stopWithLostAcknowledgement
  });
  assert.deepEqual(
    await failingService.requestCancellation(requestInput, adminActor),
    { ok: false, code: 'unavailable' },
    'audit insert failure rolls back the command'
  );
  const [rolledBackRequests, rolledBackJobs, rolledBackAudits] =
    await Promise.all([
      bookingDatabase
        .select({ id: bookingCancellationRequests.id })
        .from(bookingCancellationRequests)
        .where(eq(bookingCancellationRequests.reservationId, reservationId)),
      bookingDatabase
        .select({ id: durableOutboxJobs.id })
        .from(durableOutboxJobs)
        .where(
          and(
            eq(durableOutboxJobs.owner, BOOKING_CANCELLATION_OWNER),
            eq(durableOutboxJobs.topic, BOOKING_CANCELLATION_TOPIC)
          )
        ),
      bookingDatabase
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          eq(auditEvents.action, 'booking.reservation.cancellation.request')
        )
    ]);
  assert.equal(rolledBackRequests.length, 0, 'request row rolled back');
  assert.equal(
    rolledBackJobs.length,
    initialCancellationJobs.length,
    'outbox job count unchanged after rollback'
  );
  assert.equal(
    rolledBackAudits.length,
    initialCancellationAudits.length,
    'audit count unchanged after rollback'
  );

  const service = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stopWithLostAcknowledgement
  });
  const [requested, concurrentReplay] = await Promise.all([
    service.requestCancellation(requestInput, adminActor),
    service.requestCancellation(requestInput, adminActor)
  ]);
  assert.equal(
    requested.ok,
    true,
    `cancellation request: ${JSON.stringify(requested)}`
  );
  if (!requested.ok) throw new Error('cancellation request failed');
  assert.deepEqual(
    concurrentReplay,
    requested,
    'concurrent identical commands return the same request id'
  );
  const cancellationId = requested.value.id;
  assert.equal(requested.value.state, 'requested');
  assert.equal(requested.value.cancellationComplete, false);

  const exactReplay = await service.requestCancellation(
    requestInput,
    adminActor
  );
  assert.deepEqual(exactReplay, requested, 'exact command replay keeps its id');
  assert.deepEqual(
    await service.requestCancellation(requestInput, {
      ...adminActor,
      userId: 'booking-other-admin'
    }),
    { ok: false, code: 'conflict' },
    'changed actor conflicts'
  );
  assert.deepEqual(
    await service.requestCancellation(
      { ...requestInput, requestId: randomUUID() },
      adminActor
    ),
    { ok: false, code: 'conflict' },
    'changed request conflicts'
  );

  const [initialRequestCount, initialJobCount, initialAuditCount] =
    await Promise.all([
      bookingDatabase
        .select({ id: bookingCancellationRequests.id })
        .from(bookingCancellationRequests)
        .where(eq(bookingCancellationRequests.reservationId, reservationId))
        .then((result) => result.length),
      bookingDatabase
        .select({ id: durableOutboxJobs.id })
        .from(durableOutboxJobs)
        .where(
          and(
            eq(durableOutboxJobs.owner, BOOKING_CANCELLATION_OWNER),
            eq(durableOutboxJobs.topic, BOOKING_CANCELLATION_TOPIC),
            eq(
              durableOutboxJobs.deduplicationKey,
              `booking:cancellation:${cancellationId}`
            )
          )
        )
        .then((result) => result.length),
      bookingDatabase
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityType, 'booking_cancellation_request'),
            eq(auditEvents.entityId, cancellationId),
            eq(auditEvents.action, 'booking.reservation.cancellation.request')
          )
        )
        .then((result) => result.length)
    ]);
  assert.equal(initialRequestCount, 1);
  assert.equal(initialJobCount, 1);
  assert.equal(initialAuditCount, 1);

  const interrupted = await service.advanceCancellation(cancellationId);
  assert.deepEqual(
    interrupted,
    { ok: false, code: 'unavailable' },
    'simulated lost acknowledgement leaves Booking unadvanced'
  );
  assert.equal(
    loseAcknowledgement,
    false,
    'real stop committed before the loss'
  );
  const [requestedRow] = await bookingDatabase
    .select({
      state: bookingCancellationRequests.state,
      lockVersion: bookingCancellationRequests.lockVersion
    })
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.id, cancellationId))
    .limit(1);
  assert.deepEqual(requestedRow, { state: 'requested', lockVersion: 1 });

  const stopReceipts = () =>
    paymentsDatabase
      .select()
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(paymentsTransitionAudits.entityType, 'payments_obligation'),
          eq(paymentsTransitionAudits.action, 'payments.collection.stop'),
          inArray(paymentsTransitionAudits.entityId, [
            deposit.obligationId,
            balance.obligationId
          ])
        )
      );
  const receipts = await stopReceipts();
  assert.equal(receipts.length, 2, 'one stop receipt per bound obligation');
  assert.deepEqual(
    receipts.map((row) => row.entityId).sort(),
    [deposit.obligationId, balance.obligationId].sort()
  );
  assert.ok(
    receipts.every(
      (row) =>
        row.requestId === `collection-stop:${cancellationId}:${row.entityId}` &&
        /^[0-9a-f]{64}$/u.test(row.requestHash) &&
        row.correlationId === correlationId &&
        row.actorKind === 'system' &&
        row.actorReference === systemActor.systemActorId
    )
  );
  assert.equal(receipts[0]!.requestHash, receipts[1]!.requestHash);
  assert.equal(
    receipts[0]!.occurredAt.getTime(),
    receipts[1]!.occurredAt.getTime(),
    'one coherent stop timestamp'
  );

  const advanced = await service.advanceCancellation(cancellationId);
  assert.equal(
    advanced.ok,
    true,
    `retry advancement: ${JSON.stringify(advanced)}`
  );
  if (!advanced.ok) throw new Error('retry advancement failed');
  assert.equal(advanced.value.state, 'collection-stopped');
  assert.equal(advanced.value.version, 2);
  assert.equal(advanced.value.cancellationComplete, false);
  assert.deepEqual(
    await service.advanceCancellation(cancellationId),
    advanced,
    'exact advance replay is stable'
  );
  assert.equal(
    (await stopReceipts()).length,
    2,
    'advancement replay adds no stop receipts'
  );

  const denied = await payments.beginCollection(
    {
      obligationId: balance.obligationId,
      providerKey,
      idempotencyKey: randomUUID(),
      amountMinor: balance.amountMinor,
      currency: balance.currency,
      requestId: randomUUID(),
      correlationId
    },
    systemActor
  );
  assert.equal(denied.ok, false, 'new collection is fenced');
  if (!denied.ok) assert.equal(denied.code, 'conflict');
  assert.equal(
    await repository.authorizeCollectionDispatch(dispatch),
    false,
    'pre-existing attempt loses dispatch authorization'
  );
  assert.equal(
    await repository.authorizeCollectionDispatch({
      ...dispatch,
      attemptId: randomUUID()
    }),
    false,
    'unknown new attempt cannot dispatch'
  );

  const providerAttemptReference = `booking-cancellation-${randomUUID()}`;
  const attached = await payments.attachProviderAttemptReference(
    {
      attemptId,
      providerKey,
      providerAttemptReference,
      requestId: randomUUID(),
      correlationId
    },
    systemActor
  );
  assert.equal(
    attached.ok,
    true,
    `in-flight attach after stop: ${JSON.stringify(attached)}`
  );
  const recorded = await payments.recordProviderEvent(
    {
      providerKey,
      providerAttemptReference,
      providerEventReference: `booking-cancellation-${randomUUID()}`,
      eventKind: 'payment-failed',
      payloadHash: 'a'.repeat(64),
      occurredAt: new Date(),
      outcome: 'failed',
      amountMinor: balance.amountMinor,
      currency: balance.currency,
      requestId: randomUUID(),
      correlationId
    },
    systemActor
  );
  assert.equal(
    recorded.ok,
    true,
    `in-flight event after stop: ${JSON.stringify(recorded)}`
  );
  if (!recorded.ok) throw new Error('provider event fixture failed');
  const reconciled = await payments.reconcileCollection(
    {
      attemptId,
      providerEventId: recorded.data.event.id,
      outcome: 'failed',
      amountMinor: balance.amountMinor,
      currency: balance.currency,
      requestId: randomUUID(),
      correlationId
    },
    systemActor
  );
  assert.equal(
    reconciled.ok,
    true,
    `in-flight failed reconciliation after stop: ${JSON.stringify(reconciled)}`
  );
  if (reconciled.ok) assert.equal(reconciled.data.attempt.state, 'failed');

  let providerUnavailable = true;
  let attemptResolutionCalls = 0;
  const attemptResolution: PaymentAttemptResolutionContract = Object.freeze({
    async resolveAttempt(
      request: PaymentAttemptResolutionRequest
    ): Promise<PaymentAttemptResolutionResult> {
      attemptResolutionCalls += 1;
      if (providerUnavailable) return { ok: false, code: 'unavailable' };
      const [attempt] = await paymentsDatabase
        .select()
        .from(paymentsCollectionAttempts)
        .where(eq(paymentsCollectionAttempts.id, request.attemptId))
        .limit(1);
      if (
        !attempt ||
        attempt.obligationId !== request.obligationId ||
        attempt.providerKey !== request.providerKey ||
        attempt.providerAttemptReference !== request.providerAttemptReference ||
        attempt.amountMinor !== request.amountMinor ||
        attempt.currency !== request.currency
      )
        return { ok: false, code: 'conflict' };
      if (attempt.state === 'failed' || attempt.state === 'cancelled') {
        return {
          ok: true,
          proof: {
            ...request,
            outcome: 'closed',
            providerSettlementReference: null
          }
        };
      }
      if (attempt.state !== 'settled') return { ok: false, code: 'conflict' };
      const settlements = await paymentsDatabase
        .select()
        .from(paymentsSettlements)
        .where(eq(paymentsSettlements.attemptId, attempt.id))
        .limit(2);
      const settlement = settlements[0];
      if (
        settlements.length !== 1 ||
        !settlement ||
        settlement.state !== 'settled' ||
        settlement.providerKey !== request.providerKey ||
        settlement.amountMinor !== request.amountMinor ||
        settlement.currency !== request.currency
      )
        return { ok: false, code: 'conflict' };
      return {
        ok: true,
        proof: {
          ...request,
          outcome: 'settled',
          providerSettlementReference: settlement.providerSettlementReference
        }
      };
    }
  });
  const collectionResolution = createPaymentsCollectionResolutionProvider({
    database: paymentsDatabase,
    systemActorId: systemActor.systemActorId,
    collectionStop: realStop,
    attemptResolution
  });
  const coordinatedService = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: realStop,
    collectionResolution
  });
  assert.deepEqual(
    await coordinatedService.advanceCancellation(cancellationId),
    { ok: false, code: 'unavailable' },
    'provider unavailability keeps the durable job retryable'
  );
  assert.ok(
    attemptResolutionCalls >= 1,
    'coordinated advance reaches attempt provider'
  );
  providerUnavailable = false;
  assert.deepEqual(
    await coordinatedService.advanceCancellation(cancellationId),
    advanced,
    'coordinated retry verifies terminal provider and ledger state'
  );
  const aggregateReceipts = await paymentsDatabase
    .select()
    .from(paymentsTransitionAudits)
    .where(
      and(
        eq(paymentsTransitionAudits.action, 'payments.collection.resolve'),
        inArray(paymentsTransitionAudits.entityId, [
          deposit.obligationId,
          balance.obligationId
        ])
      )
    );
  assert.equal(
    aggregateReceipts.length,
    2,
    'one aggregate resolution receipt per binding'
  );

  const [storedJob] = await bookingDatabase
    .select()
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.owner, BOOKING_CANCELLATION_OWNER),
        eq(
          durableOutboxJobs.deduplicationKey,
          `booking:cancellation:${cancellationId}`
        )
      )
    )
    .limit(1);
  assert.ok(storedJob, 'persisted cancellation outbox job');
  const leasedJob = {
    ...storedJob,
    status: 'processing' as const,
    leaseOwner: 'cancellation-proof-worker',
    leaseToken: randomUUID(),
    leaseExpiresAt: new Date(Date.now() + 60_000)
  } as DurableOutboxJob;
  let renewals = 0;
  const context: DurableWorkHandlerContext = {
    job: leasedJob,
    async renewLease() {
      renewals += 1;
    }
  };
  const handler =
    createBookingCancellationHandlerRegistry(coordinatedService)[
      BOOKING_CANCELLATION_HANDLER_KEY
    ];
  assert.ok(handler);
  await handler(context);
  assert.ok(renewals >= 1, 'handler exercised its lease heartbeat');
  // Other fixture scenarios are complete; isolate the real claim to this job.
  await bookingDatabase
    .update(durableOutboxJobs)
    .set({ availableAt: new Date(Date.now() + 86400000) })
    .where(
      and(
        eq(durableOutboxJobs.status, 'queued'),
        ne(durableOutboxJobs.id, storedJob.id)
      )
    );
  const durableWorker = createDurableWorkWorker({
    handlers: createBookingCancellationHandlerRegistry(coordinatedService),
    workerId: 'cancellation-runtime-worker',
    leaseMs: 60000,
    // MySQL can round DATETIME(0) availability into the next second. Exercise
    // delivery after the persisted due time, independent of fixture speed.
    now: () =>
      new Date(Math.max(Date.now(), storedJob.availableAt.getTime() + 1000))
  });
  assert.equal(
    await durableWorker.workOnce(),
    true,
    'real worker claims cancellation job'
  );
  const [completedJob] = await bookingDatabase
    .select()
    .from(durableOutboxJobs)
    .where(eq(durableOutboxJobs.id, storedJob.id))
    .limit(1);
  assert.equal(
    completedJob?.status,
    'completed',
    'real leased delivery completes persisted job'
  );
  assert.equal(completedJob?.attempts, 1);
  assert.deepEqual(
    await coordinatedService.advanceCancellation(cancellationId),
    advanced,
    'worker replay preserves the completed stop'
  );
  assert.equal(
    (
      await bookingDatabase
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityType, 'booking_cancellation_request'),
            eq(auditEvents.entityId, cancellationId),
            eq(
              auditEvents.action,
              'booking.reservation.cancellation.collection-stopped'
            )
          )
        )
    ).length,
    1,
    'one Booking advancement audit'
  );

  const after = await reservationEvidence(bookingDatabase, reservationId);
  assert.deepEqual(
    after,
    before,
    'collection stop leaves reservation, payment hold, and schedule confirmed'
  );
  console.log(
    'Passed joined Booking cancellation request proof: durable request, lost acknowledgement recovery, complete Payments stop, dispatch fence, in-flight reconciliation, worker replay, unchanged reservation.'
  );
}
