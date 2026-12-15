import { randomUUID } from 'node:crypto';

import {
  normalizePaymentAttemptResolutionProof,
  normalizePaymentCollectionResolutionProof,
  type PaymentAttemptResolutionProof,
  type PaymentCollectionResolutionResult,
  type PaymentCollectionStopRequest,
  type PaymentCollectionStopProof
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from './database';
import {
  paymentsCollectionAttempts,
  paymentsObligations,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { eq } from 'drizzle-orm';
import {
  auditByRequest,
  attemptRequest,
  databaseNow,
  digest,
  fail,
  observedHash,
  RESOLVE_ACTION,
  OBSERVED_ACTION,
  sameAudit,
  settlementMatches,
  stoppedManifest,
  terminalLedgerMatches,
  timestamp,
  type Audit,
  type Binding,
  type Attempt,
  type Failure
} from './collection-resolution-evidence';

export function proofForTerminal(
  row: Attempt,
  request: PaymentCollectionStopRequest,
  settlementReference: string | null
) {
  const expected = attemptRequest(row, request);
  if (!expected) return null;
  return normalizePaymentAttemptResolutionProof(
    {
      ...expected,
      outcome: row.state === 'settled' ? 'settled' : 'closed',
      providerSettlementReference: settlementReference
    },
    expected
  );
}
export async function completedReplay(
  database: PaymentsDatabase,
  request: PaymentCollectionStopRequest,
  stop: PaymentCollectionStopProof,
  actorId: string,
  deliveryRequired: boolean
): Promise<PaymentCollectionResolutionResult | null> {
  return database.transaction(async (tx) => {
    const manifest = await stoppedManifest(tx, request, stop, actorId);
    if (manifest.code) return fail(manifest.code);
    const receipts: Audit[] = [];
    for (const binding of request.bindings) {
      const row = await auditByRequest(
        tx,
        `collection-resolve:${request.cancellationId}:${binding.obligationId}`
      );
      if (row) receipts.push(row);
    }
    if (receipts.length === 0) return null;
    if (receipts.length !== request.bindings.length) return fail('conflict');
    const tuples: PaymentAttemptResolutionProof[] = [];
    for (const attempt of manifest.attempts) {
      const settlements = await tx
        .select()
        .from(paymentsSettlements)
        .where(eq(paymentsSettlements.attemptId, attempt.id))
        .limit(2)
        .for('update');
      if (!['settled', 'failed', 'cancelled'].includes(attempt.state))
        return fail('conflict');
      const proof = proofForTerminal(
        attempt,
        request,
        attempt.state === 'settled' && settlements.length === 1
          ? settlements[0]!.providerSettlementReference
          : null
      );
      if (!proof || !(await settlementMatches(tx, attempt, proof)))
        return fail('conflict');
      const expected = attemptRequest(attempt, request);
      const observed = await auditByRequest(
        tx,
        `collection-observe:${request.cancellationId}:${attempt.id}`
      );
      if (
        !expected ||
        !observed ||
        !sameAudit(observed, {
          requestId: `collection-observe:${request.cancellationId}:${attempt.id}`,
          requestHash: observedHash(expected, proof, actorId),
          action: OBSERVED_ACTION,
          entityType: 'payments_collection_attempt',
          entityId: attempt.id,
          nextState: proof.outcome,
          correlationId: request.correlationId,
          actorId
        })
      )
        return fail('conflict');
      tuples.push(proof);
    }
    if (!(await terminalLedgerMatches(tx, request.bindings, manifest.attempts)))
      return fail('conflict');
    const aggregateHash = digest({
      request,
      stoppedAt: stop.stoppedAt,
      attempts: tuples,
      systemActorId: actorId,
      deliveryRequired
    });
    const resolvedAt = timestamp(receipts[0]!.occurredAt);
    if (!resolvedAt) return fail('conflict');
    for (const [index, receipt] of receipts.entries()) {
      const binding = request.bindings[index]!;
      if (
        !sameAudit(receipt, {
          requestId: `collection-resolve:${request.cancellationId}:${binding.obligationId}`,
          requestHash: aggregateHash,
          action: RESOLVE_ACTION,
          entityType: 'payments_obligation',
          entityId: binding.obligationId,
          nextState: 'attempts-resolved',
          correlationId: request.correlationId,
          actorId
        }) ||
        timestamp(receipt.occurredAt)?.getTime() !== resolvedAt.getTime()
      )
        return fail('conflict');
    }
    const proof = normalizePaymentCollectionResolutionProof(
      {
        ...request,
        proofVersion: 'payment-collection-resolution-v1',
        stoppedAt: stop.stoppedAt,
        resolvedAt: resolvedAt.toISOString(),
        attemptsHash: digest(tuples)
      },
      request
    );
    return proof
      ? Object.freeze({ ok: true as const, proof })
      : fail('conflict');
  });
}

/** Recover only a terminal proof already bound to the immutable observation receipt. */
export async function terminalObservation(
  database: PaymentsDatabase,
  request: PaymentCollectionStopRequest,
  row: Attempt,
  actorId: string
): Promise<
  { proof: PaymentAttemptResolutionProof } | { code: Failure } | null
> {
  return database.transaction(async (tx) => {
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
      attempt.providerAttemptReference !== row.providerAttemptReference ||
      attempt.amountMinor !== row.amountMinor ||
      attempt.currency !== row.currency
    )
      return { code: 'conflict' as const };
    const observed = await auditByRequest(
      tx,
      `collection-observe:${request.cancellationId}:${row.id}`
    );
    if (!observed) return null;
    if (!['settled', 'failed', 'cancelled'].includes(attempt.state))
      return null;
    const settlements = await tx
      .select()
      .from(paymentsSettlements)
      .where(eq(paymentsSettlements.attemptId, row.id))
      .limit(2)
      .for('update');
    const proof = proofForTerminal(
      attempt,
      request,
      attempt.state === 'settled' && settlements.length === 1
        ? settlements[0]!.providerSettlementReference
        : null
    );
    const expected = attemptRequest(attempt, request);
    if (
      !proof ||
      !expected ||
      !(await settlementMatches(tx, attempt, proof)) ||
      !sameAudit(observed, {
        requestId: `collection-observe:${request.cancellationId}:${row.id}`,
        requestHash: observedHash(expected, proof, actorId),
        action: OBSERVED_ACTION,
        entityType: 'payments_collection_attempt',
        entityId: row.id,
        nextState: proof.outcome,
        correlationId: request.correlationId,
        actorId
      })
    )
      return { code: 'conflict' as const };
    return { proof };
  });
}
export async function commitCollectionResolution(
  database: PaymentsDatabase,
  request: PaymentCollectionStopRequest,
  stop: PaymentCollectionStopProof,
  proofs: readonly PaymentAttemptResolutionProof[],
  actorId: string,
  deliveryRequired: boolean
): Promise<PaymentCollectionResolutionResult> {
  return database.transaction(async (tx) => {
    const fresh = await stoppedManifest(tx, request, stop, actorId);
    if (fresh.code) return fail(fresh.code);
    if (fresh.attempts.length !== proofs.length) return fail('conflict');
    const tuples: PaymentAttemptResolutionProof[] = [];
    for (const [index, row] of fresh.attempts.entries()) {
      const proof = proofs[index];
      if (
        !proof ||
        row.id !== proof.attemptId ||
        row.obligationId !== proof.obligationId ||
        row.providerKey !== proof.providerKey ||
        row.providerAttemptReference !== proof.providerAttemptReference ||
        row.amountMinor !== proof.amountMinor ||
        row.currency !== proof.currency ||
        !(await settlementMatches(tx, row, proof))
      )
        return fail('conflict');
      const observed = await auditByRequest(
        tx,
        `collection-observe:${request.cancellationId}:${row.id}`
      );
      if (
        !observed ||
        !sameAudit(observed, {
          requestId: `collection-observe:${request.cancellationId}:${row.id}`,
          requestHash: observedHash(
            attemptRequest(row, request)!,
            proof,
            actorId
          ),
          action: OBSERVED_ACTION,
          entityType: 'payments_collection_attempt',
          entityId: row.id,
          nextState: proof.outcome,
          correlationId: request.correlationId,
          actorId: actorId
        })
      )
        return fail('conflict');
      tuples.push(proof);
    }
    if (!(await terminalLedgerMatches(tx, request.bindings, fresh.attempts)))
      return fail('conflict');
    const attemptsHash = digest(tuples);
    const aggregateHash = digest({
      request,
      stoppedAt: stop.stoppedAt,
      attempts: tuples,
      systemActorId: actorId,
      deliveryRequired: deliveryRequired
    });
    const receipts: Audit[] = [];
    for (const binding of request.bindings) {
      const prior = await auditByRequest(
        tx,
        `collection-resolve:${request.cancellationId}:${binding.obligationId}`
      );
      if (prior) receipts.push(prior);
    }
    if (receipts.length && receipts.length !== request.bindings.length)
      return fail('conflict');
    let resolvedAt: Date;
    if (receipts.length) {
      const first = timestamp(receipts[0]!.occurredAt);
      if (!first) return fail('conflict');
      resolvedAt = first;
      for (const [index, receipt] of receipts.entries()) {
        const binding: Binding = request.bindings[index]!;
        if (
          !sameAudit(receipt, {
            requestId: `collection-resolve:${request.cancellationId}:${binding.obligationId}`,
            requestHash: aggregateHash,
            action: RESOLVE_ACTION,
            entityType: 'payments_obligation',
            entityId: binding.obligationId,
            nextState: 'attempts-resolved',
            correlationId: request.correlationId,
            actorId: actorId
          }) ||
          timestamp(receipt.occurredAt)?.getTime() !== resolvedAt.getTime()
        )
          return fail('conflict');
      }
    } else {
      const now = await databaseNow(tx);
      if (!now) return fail('unavailable');
      resolvedAt = now;
      for (const binding of request.bindings) {
        await tx.insert(paymentsTransitionAudits).values({
          id: randomUUID(),
          requestId: `collection-resolve:${request.cancellationId}:${binding.obligationId}`,
          requestHash: aggregateHash,
          action: RESOLVE_ACTION,
          entityType: 'payments_obligation',
          entityId: binding.obligationId,
          previousState: 'collection-stopped',
          nextState: 'attempts-resolved',
          correlationId: request.correlationId,
          actorKind: 'system',
          actorReference: actorId,
          occurredAt: resolvedAt
        });
      }
    }
    const proof = normalizePaymentCollectionResolutionProof(
      {
        ...request,
        proofVersion: 'payment-collection-resolution-v1',
        stoppedAt: stop.stoppedAt,
        resolvedAt: resolvedAt.toISOString(),
        attemptsHash
      },
      request
    );
    if (!proof)
      throw new Error('Collection resolution proof invariant failed.');
    return Object.freeze({ ok: true as const, proof });
  });
}
