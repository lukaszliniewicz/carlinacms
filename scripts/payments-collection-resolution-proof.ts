import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';
import type {
  PaymentAttemptResolutionContract,
  PaymentAttemptResolutionRequest,
  PaymentCollectionStopRequest,
  PaymentSettlementConsumerContract,
  PaymentSettlementConsumerResult,
  PaymentSettlementEvidence
} from '@carlinacms/core/private-domain-capabilities';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import { bookingReservations } from '@carlinacms/module-booking/server/db-schema';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsCollectionAttempts,
  paymentsObligations,
  paymentsProviderEvents,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';

const actor = Object.freeze({
  surface: 'system' as const,
  systemActorId: 'payments-resolution-proof'
});
const providerKey = 'resolution-proof-provider';
type Mode = 'throw' | 'malformed' | 'valid';
type PaymentsTransaction = Parameters<
  Parameters<PaymentsDatabase['transaction']>[0]
>[0];

/** Disposable, provider-free runtime proof. The joined verifier owns cleanup. */
export async function verifyPaymentsCollectionResolution(options: {
  readonly paymentsDatabase: PaymentsDatabase;
  readonly bookingDatabase: BookingDatabase;
}): Promise<void> {
  const { paymentsDatabase, bookingDatabase } = options;
  const reservationsBefore = await bookingDatabase
    .select({
      id: bookingReservations.id,
      state: bookingReservations.state,
      lockVersion: bookingReservations.lockVersion
    })
    .from(bookingReservations);
  const repository = createPaymentsRepository({ database: paymentsDatabase });
  const payments = createPaymentsService({ repository });
  const correlationId = `resolution-proof:${randomUUID()}`;
  const ownerBase = `resolution:${randomUUID()}`;
  const obligations = [] as Array<{
    id: string;
    ownerReference: string;
    amountMinor: number;
    currency: string;
  }>;
  for (const [suffix, amountMinor] of [
    ['one', 1000],
    ['two', 1500]
  ] as const) {
    const ownerReference = `${ownerBase}:${suffix}`;
    const created = await payments.createObligation(
      {
        ownerReference,
        kind: 'custom',
        amountMinor,
        currency: 'PLN',
        requestId: randomUUID(),
        correlationId
      },
      actor
    );
    assert.equal(
      created.ok,
      true,
      `resolution obligation: ${JSON.stringify(created)}`
    );
    if (!created.ok) throw new Error('resolution obligation fixture failed');
    obligations.push({
      id: created.data.obligation.id,
      ownerReference,
      amountMinor,
      currency: 'PLN'
    });
  }
  // The resolver walks normalized binding order. Process the closed attempt
  // before the settled one so the consumer outage follows both observations.
  obligations.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const attempts = [] as Array<{
    id: string;
    obligationId: string;
    providerAttemptReference: string;
    idempotencyKey: string;
    amountMinor: number;
    currency: string;
  }>;
  for (const obligation of obligations) {
    const idempotencyKey = randomUUID();
    const begun = await payments.beginCollection(
      {
        obligationId: obligation.id,
        providerKey,
        idempotencyKey,
        amountMinor: obligation.amountMinor,
        currency: obligation.currency,
        requestId: randomUUID(),
        correlationId
      },
      actor
    );
    assert.equal(
      begun.ok,
      true,
      `resolution attempt: ${JSON.stringify(begun)}`
    );
    if (!begun.ok) throw new Error('resolution attempt fixture failed');
    attempts.push({
      id: begun.data.attempt.id,
      obligationId: obligation.id,
      providerAttemptReference: `resolution-attempt:${randomUUID()}`,
      idempotencyKey,
      amountMinor: obligation.amountMinor,
      currency: obligation.currency
    });
  }
  const attachedFirst = await payments.attachProviderAttemptReference(
    {
      attemptId: attempts[0]!.id,
      providerKey,
      providerAttemptReference: attempts[0]!.providerAttemptReference,
      requestId: randomUUID(),
      correlationId
    },
    actor
  );
  assert.equal(
    attachedFirst.ok,
    true,
    `first reference: ${JSON.stringify(attachedFirst)}`
  );

  const manifest: PaymentCollectionStopRequest = {
    cancellationId: randomUUID(),
    bindings: obligations.map((obligation) => ({
      obligationId: obligation.id,
      ownerReference: obligation.ownerReference,
      amountMinor: obligation.amountMinor,
      currency: obligation.currency
    })),
    correlationId
  };
  const stop = createPaymentsCollectionStopProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId
  });
  let mode: Mode = 'valid';
  let providerCalls = 0;
  const settlementReference = `resolution-settlement:${randomUUID()}`;
  const attemptResolution: PaymentAttemptResolutionContract = Object.freeze({
    async resolveAttempt(request: PaymentAttemptResolutionRequest) {
      providerCalls += 1;
      if (mode === 'throw') throw new Error('simulated provider failure');
      const target = attempts.find(
        (attempt) => attempt.id === request.attemptId
      );
      assert.ok(target, 'provider queried only known fixture attempts');
      const outcome =
        target.id === attempts[1]!.id
          ? ('settled' as const)
          : ('closed' as const);
      return {
        ok: true as const,
        proof: {
          ...request,
          ...(mode === 'malformed' ? { attemptId: randomUUID() } : {}),
          outcome,
          providerSettlementReference:
            outcome === 'settled' ? settlementReference : null
        }
      };
    }
  });
  let consumerUnavailable = true;
  const acceptedEvidence = new Map<string, PaymentSettlementEvidence>();
  const deliveryCalls: PaymentSettlementEvidence[] = [];
  const successfulDeliveryOutcomes: string[] = [];
  const settlementConsumer: PaymentSettlementConsumerContract = Object.freeze({
    async consumeSettlement(
      evidence: PaymentSettlementEvidence
    ): Promise<PaymentSettlementConsumerResult> {
      deliveryCalls.push(evidence);
      const prior = acceptedEvidence.get(evidence.idempotencyKey);
      if (prior && JSON.stringify(prior) !== JSON.stringify(evidence))
        return {
          ok: false,
          error: {
            code: 'conflict',
            retryable: false,
            correlationId: evidence.correlationId
          }
        };
      if (!prior) acceptedEvidence.set(evidence.idempotencyKey, evidence);
      if (consumerUnavailable)
        return {
          ok: false,
          error: {
            code: 'unavailable',
            retryable: true,
            correlationId: evidence.correlationId
          }
        };
      const outcome = prior ? ('replayed' as const) : ('recorded' as const);
      successfulDeliveryOutcomes.push(outcome);
      return { ok: true, outcome, value: evidence };
    }
  });
  let injectWebhookAtActive = false;
  let webhookEventId: string | null = null;
  const transaction = paymentsDatabase.transaction.bind(paymentsDatabase);
  // The active-state check has committed and released its locks when this
  // wrapper receives its result; a competing webhook can now win the race.
  const racedDatabase = new Proxy(paymentsDatabase, {
    get(target, property) {
      if (property === 'transaction') {
        return async (work: (tx: PaymentsTransaction) => Promise<unknown>) => {
          const result = await transaction(work);
          if (result === 'active' && injectWebhookAtActive) {
            injectWebhookAtActive = false;
            const recorded = await payments.recordProviderEvent(
              {
                providerKey,
                providerAttemptReference: attempts[0]!.providerAttemptReference,
                providerEventReference: `webhook-race:${randomUUID()}`,
                eventKind: 'payment-failed',
                payloadHash: 'b'.repeat(64),
                occurredAt: new Date(),
                outcome: 'failed',
                amountMinor: attempts[0]!.amountMinor,
                currency: attempts[0]!.currency,
                requestId: randomUUID(),
                correlationId
              },
              actor
            );
            assert.equal(
              recorded.ok,
              true,
              `competing webhook record: ${JSON.stringify(recorded)}`
            );
            if (!recorded.ok) throw new Error('webhook race record failed');
            webhookEventId = recorded.data.event.id;
            const reconciled = await payments.reconcileCollection(
              {
                attemptId: attempts[0]!.id,
                providerEventId: recorded.data.event.id,
                outcome: 'failed',
                amountMinor: attempts[0]!.amountMinor,
                currency: attempts[0]!.currency,
                requestId: randomUUID(),
                correlationId
              },
              actor
            );
            assert.equal(
              reconciled.ok,
              true,
              `competing webhook reconciliation: ${JSON.stringify(reconciled)}`
            );
          }
          return result;
        };
      }
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    }
  }) as PaymentsDatabase;
  const resolution = createPaymentsCollectionResolutionProvider({
    database: racedDatabase,
    systemActorId: actor.systemActorId,
    collectionStop: stop,
    attemptResolution,
    settlementConsumer
  });
  const observations = () =>
    paymentsDatabase
      .select()
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(
            paymentsTransitionAudits.action,
            'payments.collection.resolve.observed'
          ),
          inArray(
            paymentsTransitionAudits.entityId,
            attempts.map((a) => a.id)
          )
        )
      );
  const aggregates = () =>
    paymentsDatabase
      .select()
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(paymentsTransitionAudits.action, 'payments.collection.resolve'),
          inArray(
            paymentsTransitionAudits.entityId,
            obligations.map((o) => o.id)
          )
        )
      );
  const settlements = () =>
    paymentsDatabase
      .select()
      .from(paymentsSettlements)
      .where(
        inArray(
          paymentsSettlements.attemptId,
          attempts.map((a) => a.id)
        )
      );

  const missing = await resolution.resolveCollection(manifest);
  assert.deepEqual(
    missing,
    { ok: false, code: 'unavailable' },
    'missing provider reference refuses resolution'
  );
  assert.equal(providerCalls, 0, 'missing reference never calls provider');
  assert.equal((await observations()).length, 0);
  assert.equal((await aggregates()).length, 0);
  assert.equal((await settlements()).length, 0);
  assert.equal(
    await repository.authorizeCollectionDispatch({
      attemptId: attempts[1]!.id,
      obligationId: attempts[1]!.obligationId,
      providerKey,
      idempotencyKey: attempts[1]!.idempotencyKey
    }),
    false,
    'stop already fences new dispatch'
  );
  const attachedSecond = await payments.attachProviderAttemptReference(
    {
      attemptId: attempts[1]!.id,
      providerKey,
      providerAttemptReference: attempts[1]!.providerAttemptReference,
      requestId: randomUUID(),
      correlationId
    },
    actor
  );
  assert.equal(
    attachedSecond.ok,
    true,
    `post-stop reference: ${JSON.stringify(attachedSecond)}`
  );

  mode = 'throw';
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    { ok: false, code: 'unavailable' },
    'provider exception is bounded'
  );
  mode = 'malformed';
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    { ok: false, code: 'unavailable' },
    'malformed provider identity refused'
  );
  assert.equal(
    (await observations()).length,
    0,
    'invalid proofs create no observation'
  );
  assert.equal(
    (await aggregates()).length,
    0,
    'invalid proofs create no aggregate'
  );
  assert.equal(
    (await settlements()).length,
    0,
    'invalid proofs create no settlement'
  );
  const beforeTerminal = await paymentsDatabase
    .select({
      id: paymentsCollectionAttempts.id,
      state: paymentsCollectionAttempts.state
    })
    .from(paymentsCollectionAttempts)
    .where(
      inArray(
        paymentsCollectionAttempts.id,
        attempts.map((a) => a.id)
      )
    );
  assert.ok(
    beforeTerminal.every((row) => row.state === 'processing'),
    'invalid proofs do not mutate attempts'
  );

  mode = 'valid';
  injectWebhookAtActive = true;
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    { ok: false, code: 'unavailable' },
    'consumer acknowledgement loss keeps aggregate unresolved'
  );
  assert.equal((await observations()).length, 2);
  assert.equal(injectWebhookAtActive, false, 'webhook interleaving fired');
  assert.ok(webhookEventId, 'competing webhook created an event');
  const syntheticEvents = await paymentsDatabase
    .select()
    .from(paymentsProviderEvents)
    .where(
      and(
        eq(paymentsProviderEvents.providerKey, providerKey),
        eq(
          paymentsProviderEvents.providerEventReference,
          `collection-resolution:${manifest.cancellationId}:${attempts[0]!.id}`
        )
      )
    );
  assert.equal(syntheticEvents.length, 1);
  assert.equal(syntheticEvents[0]!.state, 'rejected');
  assert.equal(
    syntheticEvents[0]!.rejectionCode,
    'expired-domain-condition',
    'unused resolver event is durably rejected after webhook wins'
  );
  assert.notEqual(
    syntheticEvents[0]!.id,
    webhookEventId,
    'synthetic cleanup does not reject the real webhook event'
  );
  assert.equal(
    (
      await paymentsDatabase
        .select()
        .from(paymentsTransitionAudits)
        .where(
          and(
            eq(
              paymentsTransitionAudits.action,
              'payments.provider-event.reject'
            ),
            eq(paymentsTransitionAudits.entityId, syntheticEvents[0]!.id)
          )
        )
    ).length,
    1,
    'unused synthetic event has one rejection audit'
  );
  assert.equal(
    (await aggregates()).length,
    0,
    'no aggregate while settlement delivery is unacknowledged'
  );
  assert.equal(
    (await settlements()).length,
    1,
    'ledger settlement survives consumer unavailability'
  );
  assert.equal(deliveryCalls.length, 1);
  const settlementId = (await settlements())[0]!.id;
  assert.equal(
    deliveryCalls[0]!.idempotencyKey,
    `payments-settlement:${settlementId}`
  );
  assert.equal(
    acceptedEvidence.size,
    1,
    'consumer retained an idempotent delivery despite lost acknowledgement'
  );
  const observedClosed = (await observations()).find(
    (row) => row.entityId === attempts[0]!.id
  );
  assert.ok(observedClosed, 'closed attempt has a durable observation');
  await paymentsDatabase
    .update(paymentsTransitionAudits)
    .set({ requestHash: '0'.repeat(64) })
    .where(eq(paymentsTransitionAudits.id, observedClosed.id));
  try {
    mode = 'throw';
    const providerBeforeDrift = providerCalls;
    assert.deepEqual(
      await resolution.resolveCollection(manifest),
      { ok: false, code: 'conflict' },
      'corrupt terminal observation refuses incomplete resolution'
    );
    assert.equal(
      providerCalls,
      providerBeforeDrift,
      'terminal evidence is checked before another provider call'
    );
    assert.equal((await aggregates()).length, 0);
  } finally {
    await paymentsDatabase
      .update(paymentsTransitionAudits)
      .set({ requestHash: observedClosed.requestHash })
      .where(eq(paymentsTransitionAudits.id, observedClosed.id));
  }
  consumerUnavailable = false;
  let lostAcknowledgement = true;
  const interrupted = async () => {
    const result = await resolution.resolveCollection(manifest);
    if (result.ok && lostAcknowledgement) {
      lostAcknowledgement = false;
      throw new Error('simulated lost resolution acknowledgement');
    }
    return result;
  };
  await assert.rejects(interrupted(), /lost resolution acknowledgement/u);
  assert.equal(
    lostAcknowledgement,
    false,
    'resolution committed before acknowledgement loss'
  );
  assert.equal((await observations()).length, 2);
  assert.equal((await aggregates()).length, 2);
  assert.equal((await settlements()).length, 1);
  assert.ok(deliveryCalls.length >= 2, 'settlement delivery retried');
  assert.deepEqual(
    successfulDeliveryOutcomes,
    ['replayed'],
    'consumer confirms the retained settlement evidence on retry'
  );
  assert.ok(
    deliveryCalls.every(
      (evidence) =>
        evidence.idempotencyKey === `payments-settlement:${settlementId}` &&
        JSON.stringify(evidence) === JSON.stringify(deliveryCalls[0])
    ),
    'consumer retries the exact evidence and stable key'
  );
  const closed = await paymentsDatabase
    .select()
    .from(paymentsCollectionAttempts)
    .where(eq(paymentsCollectionAttempts.id, attempts[0]!.id))
    .limit(1);
  const settled = await paymentsDatabase
    .select()
    .from(paymentsCollectionAttempts)
    .where(eq(paymentsCollectionAttempts.id, attempts[1]!.id))
    .limit(1);
  assert.equal(closed[0]?.state, 'failed');
  assert.equal(settled[0]?.state, 'settled');
  assert.equal(
    (await settlements())[0]?.providerSettlementReference,
    settlementReference
  );

  const replay = await resolution.resolveCollection(manifest);
  assert.equal(replay.ok, true, `resolution replay: ${JSON.stringify(replay)}`);
  if (!replay.ok) throw new Error('resolution replay failed');
  assert.equal(replay.proof.proofVersion, 'payment-collection-resolution-v1');
  assert.equal(replay.proof.bindings.length, 2);
  assert.deepEqual(
    replay.proof.bindings,
    [...manifest.bindings].sort((a, b) =>
      a.obligationId.localeCompare(b.obligationId, 'en')
    )
  );
  const [closedObligation] = await paymentsDatabase
    .select()
    .from(paymentsObligations)
    .where(eq(paymentsObligations.id, obligations[0]!.id))
    .limit(1);
  assert.ok(closedObligation, 'closed fixture obligation exists');
  assert.equal(closedObligation.state, 'open');
  assert.equal(closedObligation.settledMinor, 0);
  await paymentsDatabase
    .update(paymentsObligations)
    .set({ state: 'partially-settled', settledMinor: 1 })
    .where(eq(paymentsObligations.id, closedObligation.id));
  try {
    assert.deepEqual(
      await resolution.resolveCollection(manifest),
      { ok: false, code: 'conflict' },
      'aggregate replay refuses obligation money without a settled attempt'
    );
  } finally {
    await paymentsDatabase
      .update(paymentsObligations)
      .set({
        state: closedObligation.state,
        settledMinor: closedObligation.settledMinor
      })
      .where(eq(paymentsObligations.id, closedObligation.id));
  }
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    replay,
    'restored obligation ledger returns the exact aggregate proof'
  );
  const deliveredBeforeCompletedReplay = deliveryCalls.length;
  const providerBeforeCompletedReplay = providerCalls;
  consumerUnavailable = true;
  mode = 'throw';
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    replay,
    'completed aggregate replay uses persisted proof'
  );
  assert.equal(
    deliveryCalls.length,
    deliveredBeforeCompletedReplay,
    'completed replay does not contact settlement consumer'
  );
  assert.equal(
    providerCalls,
    providerBeforeCompletedReplay,
    'completed replay does not contact attempt provider'
  );
  const withoutConsumer = createPaymentsCollectionResolutionProvider({
    database: paymentsDatabase,
    systemActorId: actor.systemActorId,
    collectionStop: stop,
    attemptResolution
  });
  assert.deepEqual(
    await withoutConsumer.resolveCollection(manifest),
    { ok: false, code: 'conflict' },
    'aggregate bound to settlement delivery refuses consumer omission'
  );
  assert.equal(
    providerCalls,
    providerBeforeCompletedReplay,
    'consumer omission does not call attempt provider'
  );
  consumerUnavailable = false;
  mode = 'valid';
  const concurrent = await Promise.all([
    resolution.resolveCollection(manifest),
    resolution.resolveCollection(manifest)
  ]);
  for (const result of concurrent) {
    if (result.ok) assert.deepEqual(result.proof, replay.proof);
    else {
      assert.equal(
        result.code,
        'unavailable',
        'concurrent retry may report a transient database conflict'
      );
      assert.deepEqual(
        await resolution.resolveCollection(manifest),
        replay,
        'transient concurrent failure recovers on bounded retry'
      );
    }
  }
  assert.equal(
    (await settlements()).length,
    1,
    'concurrent replay writes at most one settlement'
  );
  assert.equal(
    (await aggregates()).length,
    2,
    'concurrent replay writes at most one receipt per binding'
  );
  assert.equal(
    (
      await paymentsDatabase
        .select()
        .from(paymentsTransitionAudits)
        .where(
          and(
            eq(
              paymentsTransitionAudits.action,
              'payments.collection-attempt.reconcile'
            ),
            eq(paymentsTransitionAudits.entityId, attempts[1]!.id)
          )
        )
    ).length,
    1,
    'one settlement reconciliation audit'
  );

  const changedManifest: PaymentCollectionStopRequest = {
    ...manifest,
    bindings: manifest.bindings.map((binding, index) =>
      index === 0
        ? { ...binding, amountMinor: binding.amountMinor + 1 }
        : binding
    )
  };
  assert.deepEqual(
    await resolution.resolveCollection(changedManifest),
    { ok: false, code: 'conflict' },
    'changed complete manifest refuses replay'
  );

  const aggregateRows = await aggregates();
  const removed = aggregateRows[0]!;
  await paymentsDatabase
    .delete(paymentsTransitionAudits)
    .where(eq(paymentsTransitionAudits.id, removed.id));
  try {
    assert.deepEqual(
      await resolution.resolveCollection(manifest),
      { ok: false, code: 'conflict' },
      'partial aggregate receipt fails closed'
    );
  } finally {
    await paymentsDatabase.insert(paymentsTransitionAudits).values(removed);
  }
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    replay,
    'restored fixture receipt returns exact proof'
  );
  await paymentsDatabase
    .update(paymentsTransitionAudits)
    .set({ previousState: null })
    .where(eq(paymentsTransitionAudits.id, removed.id));
  try {
    assert.deepEqual(
      await resolution.resolveCollection(manifest),
      { ok: false, code: 'conflict' },
      'aggregate receipt with missing previous state fails closed'
    );
  } finally {
    await paymentsDatabase
      .update(paymentsTransitionAudits)
      .set({ previousState: removed.previousState })
      .where(eq(paymentsTransitionAudits.id, removed.id));
  }
  assert.deepEqual(
    await resolution.resolveCollection(manifest),
    replay,
    'restored previous state returns the exact aggregate proof'
  );
  assert.deepEqual(
    await bookingDatabase
      .select({
        id: bookingReservations.id,
        state: bookingReservations.state,
        lockVersion: bookingReservations.lockVersion
      })
      .from(bookingReservations),
    reservationsBefore,
    'standalone Payments resolution does not change Booking reservations'
  );
  console.log(
    'Passed Payments collection resolution proof: missing reference, malformed provider proof, terminal close/settlement, lost acknowledgement, replay, changed evidence, and aggregate integrity.'
  );
}
