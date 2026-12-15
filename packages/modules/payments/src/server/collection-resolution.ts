import { and, eq } from 'drizzle-orm';
import {
  normalizePaymentAttemptResolutionProof,
  normalizePaymentCollectionStopProof,
  normalizePaymentCollectionStopRequest,
  freezePaymentSettlementEvidence,
  isValidPaymentSettlementConsumerResult,
  type PaymentAttemptResolutionContract,
  type PaymentAttemptResolutionProof,
  type PaymentCollectionResolutionContract,
  type PaymentCollectionResolutionResult,
  type PaymentCollectionStopContract,
  type PaymentCollectionStopRequest,
  type PaymentSettlementConsumerContract
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from './database';
import {
  paymentsCollectionAttempts,
  paymentsObligations,
  paymentsProviderEvents,
  paymentsSettlements
} from './db-schema';
import { createPaymentsRepository } from './repository';
import { createPaymentsReconciliationFingerprint } from './reconciliation-evidence';
import { createPaymentsService } from './service';
import {
  ACTOR,
  fail,
  digest,
  attemptRequest,
  stoppedManifest,
  settlementMatches,
  recordObservation,
  type Attempt,
  type Failure
} from './collection-resolution-evidence';
import {
  completedReplay,
  terminalObservation,
  commitCollectionResolution
} from './collection-resolution-replay';

async function deliverOwnSettlement(
  database: PaymentsDatabase,
  consumer: PaymentSettlementConsumerContract | undefined,
  request: PaymentCollectionStopRequest,
  row: Attempt,
  proof: PaymentAttemptResolutionProof,
  observedAt: Date
): Promise<Failure | null> {
  if (proof.outcome !== 'settled' || !consumer) return null;
  const found = await database.transaction(async (tx) => {
    const obligation = (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, row.obligationId))
        .limit(1)
        .for('update')
    )[0];
    const attempt = (
      await tx
        .select()
        .from(paymentsCollectionAttempts)
        .where(eq(paymentsCollectionAttempts.id, row.id))
        .limit(1)
        .for('update')
    )[0];
    const settlements = await tx
      .select()
      .from(paymentsSettlements)
      .where(eq(paymentsSettlements.attemptId, row.id))
      .limit(2)
      .for('update');
    if (
      !obligation ||
      !attempt ||
      !(await settlementMatches(tx, attempt, proof)) ||
      settlements.length !== 1
    )
      return { code: 'conflict' as const };
    const settlement = settlements[0]!;
    const event = (
      await tx
        .select()
        .from(paymentsProviderEvents)
        .where(eq(paymentsProviderEvents.id, settlement.providerEventId))
        .limit(1)
        .for('update')
    )[0];
    if (!event) return { code: 'conflict' as const };
    if (
      event.providerEventReference !==
      `collection-resolution:${request.cancellationId}:${row.id}`
    )
      return { own: false as const };
    if (
      event.providerKey !== proof.providerKey ||
      event.eventKind !== 'collection-resolution' ||
      event.payloadHash !== digest(proof) ||
      event.reconciliationFingerprint !==
        createPaymentsReconciliationFingerprint({
          providerKey: proof.providerKey,
          providerAttemptReference: proof.providerAttemptReference,
          outcome: 'settled',
          amountMinor: proof.amountMinor,
          currency: proof.currency
        }) ||
      event.occurredAt.getTime() !== observedAt.getTime() ||
      event.state !== 'reconciled' ||
      event.rejectionCode !== null
    )
      return { code: 'conflict' as const };
    return { own: true as const, settlement };
  });
  if (found.code) return found.code;
  if (!found.own) return null;
  let evidence;
  try {
    evidence = freezePaymentSettlementEvidence({
      settlementId: found.settlement.id,
      obligationId: found.settlement.obligationId,
      amountMinor: found.settlement.amountMinor,
      currency: found.settlement.currency,
      settledAt: found.settlement.settledAt.toISOString(),
      idempotencyKey: `payments-settlement:${found.settlement.id}`,
      correlationId: request.correlationId
    });
  } catch {
    return 'unavailable';
  }
  let result: unknown;
  try {
    result = await consumer.consumeSettlement(evidence);
  } catch {
    return 'unavailable';
  }
  if (!isValidPaymentSettlementConsumerResult(result)) return 'unavailable';
  if (!result.ok)
    return result.error.code === 'unavailable' ? 'unavailable' : 'conflict';
  return result.value.settlementId === evidence.settlementId &&
    result.value.obligationId === evidence.obligationId &&
    result.value.amountMinor === evidence.amountMinor &&
    result.value.currency === evidence.currency &&
    result.value.settledAt === evidence.settledAt &&
    result.value.idempotencyKey === evidence.idempotencyKey &&
    result.value.correlationId === evidence.correlationId
    ? null
    : 'conflict';
}

/** Close an event recorded by this resolver when a webhook won reconciliation. */
async function cleanupUnusedEvent(
  database: PaymentsDatabase,
  repository: ReturnType<typeof createPaymentsRepository>,
  request: PaymentCollectionStopRequest,
  row: Attempt,
  proof: PaymentAttemptResolutionProof,
  observedAt: Date,
  actor: { readonly surface: 'system'; readonly systemActorId: string }
): Promise<Failure | null> {
  const event = await database.transaction(async (tx) => {
    const obligation = (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, row.obligationId))
        .limit(1)
        .for('update')
    )[0];
    const attempt = (
      await tx
        .select()
        .from(paymentsCollectionAttempts)
        .where(eq(paymentsCollectionAttempts.id, row.id))
        .limit(1)
        .for('update')
    )[0];
    if (
      !obligation ||
      !attempt ||
      !(await settlementMatches(tx, attempt, proof))
    )
      return { code: 'conflict' as const };
    const rows = await tx
      .select()
      .from(paymentsProviderEvents)
      .where(
        and(
          eq(paymentsProviderEvents.providerKey, proof.providerKey),
          eq(
            paymentsProviderEvents.providerEventReference,
            `collection-resolution:${request.cancellationId}:${row.id}`
          )
        )
      )
      .limit(2)
      .for('update');
    if (rows.length > 1) return { code: 'conflict' as const };
    const found = rows[0];
    if (!found) return { event: null };
    if (
      found.eventKind !== 'collection-resolution' ||
      found.payloadHash !== digest(proof) ||
      found.occurredAt.getTime() !== observedAt.getTime() ||
      found.reconciliationFingerprint !==
        createPaymentsReconciliationFingerprint({
          providerKey: proof.providerKey,
          providerAttemptReference: proof.providerAttemptReference,
          outcome: proof.outcome === 'closed' ? 'failed' : 'settled',
          amountMinor: proof.amountMinor,
          currency: proof.currency
        })
    )
      return { code: 'conflict' as const };
    if (found.state === 'received' && proof.outcome === 'settled') {
      const settlement = (
        await tx
          .select()
          .from(paymentsSettlements)
          .where(eq(paymentsSettlements.attemptId, row.id))
          .limit(1)
          .for('update')
      )[0];
      if (settlement?.providerEventId === found.id)
        return { code: 'conflict' as const };
    }
    return { event: found };
  });
  if (event.code) return event.code;
  if (!event.event || event.event.state === 'reconciled') return null;
  if (event.event.state !== 'received' && event.event.state !== 'rejected')
    return 'conflict';
  if (
    event.event.state === 'rejected' &&
    event.event.rejectionCode !== 'expired-domain-condition'
  )
    return 'conflict';
  const service = createPaymentsService({
    repository,
    clock: { now: () => observedAt }
  });
  const rejected = await service.rejectProviderEvent(
    {
      providerEventId: event.event.id,
      rejectionCode: 'expired-domain-condition',
      requestId: `collection-reject:${request.cancellationId}:${row.id}`,
      correlationId: request.correlationId
    },
    actor
  );
  if (!rejected.ok)
    return rejected.code === 'unavailable' ? 'unavailable' : 'conflict';
  return rejected.data.event.id === event.event.id &&
    rejected.data.event.state === 'rejected' &&
    rejected.data.event.rejectionCode === 'expired-domain-condition'
    ? null
    : 'conflict';
}

/** Provider calls happen only after the stop receipt and outside every database transaction. */
export function createPaymentsCollectionResolutionProvider(options: {
  readonly database: PaymentsDatabase;
  readonly systemActorId: string;
  readonly collectionStop: PaymentCollectionStopContract;
  readonly attemptResolution: PaymentAttemptResolutionContract;
  readonly settlementConsumer?: PaymentSettlementConsumerContract;
}): PaymentCollectionResolutionContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function' ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !ACTOR.test(options.systemActorId) ||
    typeof options.collectionStop?.stopCollection !== 'function' ||
    typeof options.attemptResolution?.resolveAttempt !== 'function'
  )
    throw new TypeError('Payments collection resolution options are invalid.');
  const {
    database,
    systemActorId,
    collectionStop,
    attemptResolution,
    settlementConsumer
  } = options;
  if (
    settlementConsumer !== undefined &&
    typeof settlementConsumer.consumeSettlement !== 'function'
  )
    throw new TypeError('Payments settlement consumer is invalid.');
  const repository = createPaymentsRepository({ database });
  const actor = Object.freeze({ surface: 'system' as const, systemActorId });
  return Object.freeze({
    async resolveCollection(
      input: PaymentCollectionStopRequest
    ): Promise<PaymentCollectionResolutionResult> {
      const request = normalizePaymentCollectionStopRequest(input);
      if (!request) return fail('invalid-input');
      try {
        const stopped = await collectionStop.stopCollection(request);
        if (!stopped.ok) return fail(stopped.code);
        const stop = normalizePaymentCollectionStopProof(
          stopped.proof,
          request
        );
        if (!stop) return fail('unavailable');
        const replay = await completedReplay(
          database,
          request,
          stop,
          systemActorId,
          settlementConsumer !== undefined
        );
        if (replay) return replay;
        const snapshot = await database.transaction((tx) =>
          stoppedManifest(tx, request, stop, systemActorId)
        );
        if (snapshot.code) return fail(snapshot.code);
        const proofs: PaymentAttemptResolutionProof[] = [];
        for (const row of snapshot.attempts) {
          const attemptRequestValue = attemptRequest(row, request);
          if (!attemptRequestValue) return fail('unavailable');
          const recovered = await terminalObservation(
            database,
            request,
            row,
            systemActorId
          );
          if (recovered && 'code' in recovered) return fail(recovered.code);
          let proof: PaymentAttemptResolutionProof | null;
          if (recovered) {
            proof = recovered.proof;
          } else {
            const remote =
              await attemptResolution.resolveAttempt(attemptRequestValue);
            if (!remote.ok) return fail(remote.code);
            proof = normalizePaymentAttemptResolutionProof(
              remote.proof,
              attemptRequestValue
            );
          }
          if (!proof) return fail('unavailable');
          proofs.push(proof);
          const observedAt = await recordObservation(
            database,
            request,
            stop,
            row,
            proof,
            systemActorId
          );
          if (!(observedAt instanceof Date)) return fail(observedAt);
          const current = await database.transaction(async (tx) => {
            const obligation = (
              await tx
                .select()
                .from(paymentsObligations)
                .where(eq(paymentsObligations.id, row.obligationId))
                .limit(1)
                .for('update')
            )[0];
            const attempt = (
              await tx
                .select()
                .from(paymentsCollectionAttempts)
                .where(eq(paymentsCollectionAttempts.id, row.id))
                .limit(1)
                .for('update')
            )[0];
            if (
              !obligation ||
              !attempt ||
              attempt.obligationId !== row.obligationId ||
              attempt.providerKey !== row.providerKey ||
              attempt.providerAttemptReference !==
                row.providerAttemptReference ||
              attempt.amountMinor !== row.amountMinor ||
              attempt.currency !== row.currency
            )
              return 'conflict' as const;
            if (
              attempt.state === 'settled' ||
              attempt.state === 'failed' ||
              attempt.state === 'cancelled'
            )
              return (await settlementMatches(tx, attempt, proof))
                ? ('terminal' as const)
                : ('conflict' as const);
            return attempt.state === 'processing' ||
              attempt.state === 'authorized'
              ? ('active' as const)
              : ('unavailable' as const);
          });
          if (current === 'conflict') return fail('conflict');
          if (current === 'unavailable') return fail('unavailable');
          if (current === 'terminal') {
            const cleanup = await cleanupUnusedEvent(
              database,
              repository,
              request,
              row,
              proof,
              observedAt,
              actor
            );
            if (cleanup) return fail(cleanup);
            const delivery = await deliverOwnSettlement(
              database,
              settlementConsumer,
              request,
              row,
              proof,
              observedAt
            );
            if (delivery) return fail(delivery);
            continue;
          }
          const service = createPaymentsService({
            repository,
            clock: { now: () => observedAt }
          });
          const eventResult = await service.recordProviderEvent(
            {
              providerKey: proof.providerKey,
              providerAttemptReference: proof.providerAttemptReference,
              providerEventReference: `collection-resolution:${request.cancellationId}:${row.id}`,
              eventKind: 'collection-resolution',
              payloadHash: digest(proof),
              occurredAt: observedAt,
              outcome: proof.outcome === 'closed' ? 'failed' : 'settled',
              amountMinor: proof.amountMinor,
              currency: proof.currency,
              requestId: `collection-event:${request.cancellationId}:${row.id}`,
              correlationId: request.correlationId
            },
            actor
          );
          if (!eventResult.ok)
            return fail(
              eventResult.code === 'unavailable' ? 'unavailable' : 'conflict'
            );
          const event = eventResult.data.event;
          if (
            event.providerKey !== proof.providerKey ||
            event.providerEventReference !==
              `collection-resolution:${request.cancellationId}:${row.id}` ||
            event.eventKind !== 'collection-resolution' ||
            event.payloadHash !== digest(proof) ||
            event.occurredAt.getTime() !== observedAt.getTime()
          )
            return fail('conflict');
          const reconciled = await service.reconcileCollection(
            {
              attemptId: row.id,
              providerEventId: event.id,
              outcome: proof.outcome === 'closed' ? 'failed' : 'settled',
              amountMinor: proof.amountMinor,
              currency: proof.currency,
              ...(proof.outcome === 'settled'
                ? {
                    providerSettlementReference:
                      proof.providerSettlementReference!
                  }
                : {}),
              requestId: `collection-reconcile:${request.cancellationId}:${row.id}`,
              correlationId: request.correlationId
            },
            actor
          );
          // A webhook may have won the race. Re-read its terminal state before deciding.
          const matched = await database.transaction(async (tx) => {
            const obligation = (
              await tx
                .select()
                .from(paymentsObligations)
                .where(eq(paymentsObligations.id, row.obligationId))
                .limit(1)
                .for('update')
            )[0];
            const attempt = (
              await tx
                .select()
                .from(paymentsCollectionAttempts)
                .where(eq(paymentsCollectionAttempts.id, row.id))
                .limit(1)
                .for('update')
            )[0];
            return (
              !!obligation &&
              !!attempt &&
              (await settlementMatches(tx, attempt, proof))
            );
          });
          if (!matched)
            return fail(
              reconciled.ok
                ? 'unavailable'
                : reconciled.code === 'unavailable'
                  ? 'unavailable'
                  : 'conflict'
            );
          const cleanup = await cleanupUnusedEvent(
            database,
            repository,
            request,
            row,
            proof,
            observedAt,
            actor
          );
          if (cleanup) return fail(cleanup);
          const delivery = await deliverOwnSettlement(
            database,
            settlementConsumer,
            request,
            row,
            proof,
            observedAt
          );
          if (delivery) return fail(delivery);
        }
        return commitCollectionResolution(
          database,
          request,
          stop,
          proofs,
          systemActorId,
          settlementConsumer !== undefined
        );
      } catch {
        return fail('unavailable');
      }
    }
  });
}
