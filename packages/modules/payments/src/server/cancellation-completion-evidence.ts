import { and, eq, inArray } from 'drizzle-orm';
import {
  normalizePaymentAttemptResolutionProof,
  normalizePaymentCollectionStopProof,
  type PaymentAttemptResolutionProof,
  type PaymentCancellationCompletionRequest,
  type PaymentCollectionResolutionProof,
  type PaymentCollectionStopRequest
} from '@carlinacms/domain-contracts';

import {
  auditByRequest,
  attemptRequest,
  digest,
  observedHash,
  sameAudit,
  stoppedManifest,
  terminalLedgerMatches,
  timestamp,
  type Audit,
  type Attempt,
  type Transaction
} from './collection-resolution-evidence';
import {
  paymentsDisputes,
  paymentsObligations,
  paymentsProviderEvents,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { createPaymentsReconciliationFingerprint } from './reconciliation-evidence';
import {
  isAttestedAbsentRefund,
  refundAbsenceReceipt,
  refundAsCompleted
} from './refund-absence';

export type Settlement = typeof paymentsSettlements.$inferSelect;
export type Refund = typeof paymentsRefunds.$inferSelect;
export type Dispute = typeof paymentsDisputes.$inferSelect;
export type CompletionFailure =
  'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
export type RefundTuple = Readonly<{
  id: string;
  settlementId: string;
  requestId: string;
  providerKey: string;
  amountMinor: number;
  currency: string;
  state: string;
  providerRefundReference: string | null;
  requestedAt: string;
  updatedAt: string;
  terminalReceipt: Readonly<{
    requestId: string;
    requestHash: string;
    action: string;
    previousState: string | null;
    nextState: string;
    occurredAt: string;
    correlationId: string;
    actorReference: string;
  }> | null;
}>;
export type Allocation = Readonly<{
  settlementId: string;
  amountMinor: number;
}>;
export type Snapshot = Readonly<{
  settlements: readonly Settlement[];
  refunds: readonly Refund[];
  ownRefunds: readonly Refund[];
  base: readonly RefundTuple[];
  actual: readonly RefundTuple[];
  allocations: readonly Allocation[];
  gross: number;
  priorSuccess: number;
  target: number;
  refunded: number;
}>;
export const PLAN_ACTION = 'payments.cancellation.plan';
export const OWN_REFUND_ACTION = 'payments.cancellation.refund.request';
export const COMPLETE_ACTION = 'payments.cancellation.complete';
export const ownRequestId = (cancellationId: string, settlementId: string) =>
  `cancellation-refund:${cancellationId}:${settlementId}`;
export const planRequestId = (cancellationId: string, obligationId: string) =>
  `cancellation-plan:${cancellationId}:${obligationId}`;
export const completeRequestId = (
  cancellationId: string,
  obligationId: string
) => `cancellation-complete:${cancellationId}:${obligationId}`;
const HASH = /^[0-9a-f]{64}$/u;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const validDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());
const safeAdd = (left: number, right: number): number | null => {
  const value = left + right;
  return Number.isSafeInteger(value) ? value : null;
};
function terminalReceipt(row: Audit): RefundTuple['terminalReceipt'] {
  const at = timestamp(row.occurredAt);
  if (!at) return null;
  return Object.freeze({
    requestId: row.requestId,
    requestHash: row.requestHash,
    action: row.action,
    previousState: row.previousState,
    nextState: row.nextState,
    occurredAt: at.toISOString(),
    correlationId: row.correlationId,
    actorReference: row.actorReference
  });
}
async function refundTuple(
  tx: Transaction,
  row: Refund,
  settlement: Settlement,
  completedAt: Date | null
): Promise<RefundTuple | null> {
  if (
    !UUID.test(row.id) ||
    row.settlementId !== settlement.id ||
    row.providerKey !== settlement.providerKey ||
    row.currency !== settlement.currency ||
    !Number.isSafeInteger(row.amountMinor) ||
    row.amountMinor < 1 ||
    row.amountMinor > settlement.amountMinor ||
    !validDate(row.requestedAt) ||
    !validDate(row.updatedAt) ||
    row.updatedAt < row.requestedAt ||
    typeof row.requestId !== 'string' ||
    row.requestId.length > 128 ||
    row.requestId.length === 0
  )
    return null;
  const audits = await tx
    .select()
    .from(paymentsTransitionAudits)
    .where(
      and(
        eq(paymentsTransitionAudits.entityType, 'payments_refund'),
        eq(paymentsTransitionAudits.entityId, row.id),
        inArray(paymentsTransitionAudits.action, [
          'payments.refund.complete',
          'payments.refund.suspend',
          'payments.refund.fail'
        ])
      )
    )
    .limit(5)
    .for('update');
  if (audits.length > 4) return null;
  const completions = audits.filter(
    (audit) => audit.action === 'payments.refund.complete'
  );
  const suspensions = audits.filter(
    (audit) => audit.action === 'payments.refund.suspend'
  );
  const failures = audits.filter(
    (audit) => audit.action === 'payments.refund.fail'
  );
  let receipt: Audit | null = null;
  if (row.state === 'succeeded') {
    if (
      !row.providerRefundReference ||
      completions.length !== 1 ||
      suspensions.length ||
      failures.length
    )
      return null;
    receipt = completions[0]!;
    if (
      (receipt.previousState !== 'requested' &&
        receipt.previousState !== 'processing') ||
      receipt.nextState !== 'succeeded' ||
      !HASH.test(receipt.requestHash) ||
      receipt.actorKind !== 'system' ||
      receipt.entityId !== row.id ||
      timestamp(receipt.occurredAt)?.getTime() !== row.updatedAt.getTime() ||
      timestamp(receipt.occurredAt)! < row.requestedAt
    )
      return null;
  } else if (isAttestedAbsentRefund(row)) {
    receipt = await refundAbsenceReceipt(tx, row);
    if (
      !receipt ||
      !HASH.test(receipt.requestHash) ||
      // What became of it once it was found came after the completion.
      audits.some(
        ({ occurredAt }) =>
          !completedAt || (timestamp(occurredAt) ?? 0) < completedAt
      )
    )
      return null;
  } else if (row.state === 'failed' || row.state === 'cancelled') {
    if (failures.length !== 1) return null;
    receipt = failures[0]!;
    if (
      receipt.nextState !== row.state ||
      !HASH.test(receipt.requestHash) ||
      receipt.actorKind !== 'system' ||
      receipt.entityId !== row.id ||
      timestamp(receipt.occurredAt)?.getTime() !== row.updatedAt.getTime()
    )
      return null;
  } else if (row.state === 'requested' || row.state === 'processing') {
    if (failures.length || completions.length > 1 || suspensions.length > 1)
      return null;
    if (suspensions.length) return null;
  } else return null;
  if (
    row.providerRefundReference !== null &&
    (typeof row.providerRefundReference !== 'string' ||
      row.providerRefundReference.length > 191 ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(row.providerRefundReference))
  )
    return null;
  const terminal = receipt ? terminalReceipt(receipt) : null;
  if (receipt && !terminal) return null;
  return Object.freeze({
    id: row.id,
    settlementId: row.settlementId,
    requestId: row.requestId,
    providerKey: row.providerKey,
    amountMinor: row.amountMinor,
    currency: row.currency,
    state: row.state,
    providerRefundReference: row.providerRefundReference,
    requestedAt: row.requestedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    terminalReceipt: terminal
  });
}

/**
 * Root, attempt, settlement, refund and dispute locks are acquired in that
 * order. Once the cancellation has completed, a refund that was given up by
 * then and found later still counts as it did.
 */
export async function lockedCancellationSnapshot(
  tx: Transaction,
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  actorId: string
): Promise<
  | { snapshot: Snapshot; code?: never }
  | { code: CompletionFailure; snapshot?: never }
> {
  const stopRequest: PaymentCollectionStopRequest = {
    cancellationId: request.cancellationId,
    bindings: request.bindings,
    correlationId: request.correlationId
  };
  const stop = normalizePaymentCollectionStopProof(
    {
      ...stopRequest,
      proofVersion: 'payment-collection-stop-v1',
      stoppedAt: resolution.stoppedAt
    },
    stopRequest
  );
  if (!stop) return { code: 'conflict' };
  const manifest = await stoppedManifest(tx, stopRequest, stop, actorId);
  if (manifest.code) return { code: manifest.code };
  for (const attempt of manifest.attempts) {
    if (!['failed', 'cancelled', 'settled'].includes(attempt.state))
      return { code: 'conflict' };
  }
  if (!(await terminalLedgerMatches(tx, request.bindings, manifest.attempts)))
    return { code: 'conflict' };
  const attempts = new Map(
    manifest.attempts.map((row) => [row.id, row] as const)
  );
  const settlements: Settlement[] = [];
  const refunds: Refund[] = [];
  const ownRefunds: Refund[] = [];
  const base: RefundTuple[] = [];
  const actual: RefundTuple[] = [];
  const completion = await auditByRequest(
    tx,
    completeRequestId(request.cancellationId, request.bindings[0]!.obligationId)
  );
  const completedAt = completion ? timestamp(completion.occurredAt) : null;
  const succeededNow = new Map<string, number>();
  let gross = 0,
    priorSuccess = 0,
    refunded = 0,
    disputeCount = 0;
  for (const binding of request.bindings) {
    const rows = await tx
      .select()
      .from(paymentsSettlements)
      .where(eq(paymentsSettlements.obligationId, binding.obligationId))
      .orderBy(paymentsSettlements.id)
      .limit(257)
      .for('update');
    if (settlements.length + rows.length > 256) return { code: 'unavailable' };
    for (const settlement of rows) {
      const attempt: Attempt | undefined = attempts.get(settlement.attemptId);
      if (
        !attempt ||
        attempt.state !== 'settled' ||
        attempt.obligationId !== binding.obligationId ||
        settlement.state !== 'settled' ||
        settlement.reversedAt !== null ||
        settlement.providerKey !== attempt.providerKey ||
        settlement.amountMinor !== attempt.amountMinor ||
        settlement.currency !== attempt.currency ||
        !validDate(settlement.settledAt) ||
        !validDate(settlement.createdAt) ||
        !UUID.test(settlement.id) ||
        !UUID.test(settlement.providerEventId) ||
        typeof settlement.providerSettlementReference !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(
          settlement.providerSettlementReference
        )
      )
        return { code: 'conflict' };
      const event = (
        await tx
          .select()
          .from(paymentsProviderEvents)
          .where(eq(paymentsProviderEvents.id, settlement.providerEventId))
          .limit(1)
          .for('update')
      )[0];
      if (
        !event ||
        event.providerKey !== settlement.providerKey ||
        event.state !== 'reconciled' ||
        event.rejectionCode !== null ||
        !validDate(event.reconciledAt) ||
        event.reconciliationFingerprint !==
          createPaymentsReconciliationFingerprint({
            providerKey: attempt.providerKey,
            providerAttemptReference: attempt.providerAttemptReference!,
            outcome: 'settled',
            amountMinor: attempt.amountMinor,
            currency: attempt.currency
          })
      )
        return { code: 'conflict' };
      gross = safeAdd(gross, settlement.amountMinor) ?? -1;
      if (gross < 0) return { code: 'unavailable' };
      settlements.push(settlement);
      const disputeRows = await tx
        .select()
        .from(paymentsDisputes)
        .where(eq(paymentsDisputes.settlementId, settlement.id))
        .limit(257)
        .for('update');
      disputeCount += disputeRows.length;
      if (disputeCount > 256) return { code: 'unavailable' };
      for (const dispute of disputeRows) {
        if (dispute.state === 'open' || dispute.state === 'lost')
          return { code: 'conflict' };
        if (
          !['won', 'withdrawn'].includes(dispute.state) ||
          dispute.providerKey !== settlement.providerKey ||
          dispute.currency !== settlement.currency ||
          dispute.amountMinor < 1 ||
          dispute.amountMinor > settlement.amountMinor ||
          !validDate(dispute.openedAt) ||
          !validDate(dispute.resolvedAt) ||
          dispute.resolvedAt < dispute.openedAt
        )
          return { code: 'conflict' };
      }
      const refundRows = await tx
        .select()
        .from(paymentsRefunds)
        .where(eq(paymentsRefunds.settlementId, settlement.id))
        .orderBy(paymentsRefunds.id)
        .limit(257)
        .for('update');
      if (refunds.length + refundRows.length > 256)
        return { code: 'unavailable' };
      let settlementActive = 0;
      for (const row of refundRows) {
        if (row.state === 'succeeded')
          succeededNow.set(
            binding.obligationId,
            (succeededNow.get(binding.obligationId) ?? 0) + row.amountMinor
          );
        const refund = completedAt
          ? await refundAsCompleted(tx, row, completedAt)
          : row;
        const tuple = await refundTuple(tx, refund, settlement, completedAt);
        if (!tuple) return { code: 'conflict' };
        const isOwn =
          refund.requestId ===
          ownRequestId(request.cancellationId, settlement.id);
        if (
          !isOwn &&
          refund.requestId.startsWith(
            `cancellation-refund:${request.cancellationId}:`
          )
        )
          return { code: 'conflict' };
        if (isOwn) ownRefunds.push(refund);
        else {
          if (
            refund.state !== 'succeeded' &&
            refund.state !== 'failed' &&
            refund.state !== 'cancelled'
          )
            return { code: 'conflict' };
          base.push(tuple);
          if (refund.state === 'succeeded') {
            priorSuccess = safeAdd(priorSuccess, refund.amountMinor) ?? -1;
            if (priorSuccess < 0) return { code: 'unavailable' };
          }
        }
        actual.push(tuple);
        refunds.push(refund);
        if (refund.state === 'succeeded') {
          refunded = safeAdd(refunded, refund.amountMinor) ?? -1;
          if (refunded < 0) return { code: 'unavailable' };
        }
        if (refund.state !== 'failed' && refund.state !== 'cancelled') {
          settlementActive =
            safeAdd(settlementActive, refund.amountMinor) ?? -1;
          if (settlementActive < 0 || settlementActive > settlement.amountMinor)
            return { code: 'conflict' };
        }
      }
    }
  }
  if (
    settlements.length !==
    manifest.attempts.filter((row) => row.state === 'settled').length
  )
    return { code: 'conflict' };
  for (const binding of request.bindings) {
    const obligation = (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, binding.obligationId))
        .limit(1)
        .for('update')
    )[0];
    if (!obligation) return { code: 'not-found' };
    const sum = succeededNow.get(binding.obligationId) ?? 0;
    if (!Number.isSafeInteger(sum) || obligation.refundedMinor !== sum)
      return { code: 'conflict' };
  }
  // Recheck the complete resolution receipt; both supported delivery modes have distinct hashes.
  const proofs: PaymentAttemptResolutionProof[] = [];
  for (const attempt of manifest.attempts) {
    const expected = attemptRequest(attempt, stopRequest);
    const settlement = settlements.find((row) => row.attemptId === attempt.id);
    if (!expected) return { code: 'conflict' };
    const proof = normalizePaymentAttemptResolutionProof(
      {
        ...expected,
        outcome: attempt.state === 'settled' ? 'settled' : 'closed',
        providerSettlementReference:
          settlement?.providerSettlementReference ?? null
      },
      expected
    );
    const observed = await auditByRequest(
      tx,
      `collection-observe:${request.cancellationId}:${attempt.id}`
    );
    if (
      !proof ||
      !observed ||
      !sameAudit(observed, {
        requestId: `collection-observe:${request.cancellationId}:${attempt.id}`,
        requestHash: observedHash(expected, proof, actorId),
        action: 'payments.collection.resolve.observed',
        entityType: 'payments_collection_attempt',
        entityId: attempt.id,
        nextState: proof.outcome,
        correlationId: request.correlationId,
        actorId
      })
    )
      return { code: 'conflict' };
    proofs.push(proof);
  }
  const expectedHashes = [false, true].map((deliveryRequired) =>
    digest({
      request: stopRequest,
      stoppedAt: resolution.stoppedAt,
      attempts: proofs,
      systemActorId: actorId,
      deliveryRequired
    })
  );
  if (digest(proofs) !== resolution.attemptsHash) return { code: 'conflict' };
  let selectedHash: string | null = null;
  for (const binding of request.bindings) {
    const receipt = await auditByRequest(
      tx,
      `collection-resolve:${request.cancellationId}:${binding.obligationId}`
    );
    if (
      !receipt ||
      !expectedHashes.includes(receipt.requestHash) ||
      (selectedHash !== null && receipt.requestHash !== selectedHash) ||
      receipt.action !== 'payments.collection.resolve' ||
      receipt.entityType !== 'payments_obligation' ||
      receipt.entityId !== binding.obligationId ||
      receipt.previousState !== 'collection-stopped' ||
      receipt.nextState !== 'attempts-resolved' ||
      receipt.correlationId !== request.correlationId ||
      receipt.actorKind !== 'system' ||
      receipt.actorReference !== actorId ||
      timestamp(receipt.occurredAt)?.toISOString() !== resolution.resolvedAt
    )
      return { code: 'conflict' };
    selectedHash = receipt.requestHash;
  }
  const targetBig =
    'refundRule' in request
      ? BigInt(Math.max(0, gross - request.refundRule.amountMinor))
      : (BigInt(gross) * BigInt(request.refundBasisPoints) + 5000n) / 10000n;
  if (targetBig > BigInt(Number.MAX_SAFE_INTEGER))
    return { code: 'unavailable' };
  const target = Number(targetBig);
  let additional = Math.max(0, target - priorSuccess);
  const allocations: Allocation[] = [];
  for (const settlement of settlements) {
    const succeeded = base
      .filter(
        (refund) =>
          refund.settlementId === settlement.id && refund.state === 'succeeded'
      )
      .reduce((sum, refund) => sum + refund.amountMinor, 0);
    if (!Number.isSafeInteger(succeeded)) return { code: 'conflict' };
    const amount = Math.min(additional, settlement.amountMinor - succeeded);
    if (amount > 0)
      allocations.push(
        Object.freeze({ settlementId: settlement.id, amountMinor: amount })
      );
    additional -= amount;
  }
  if (additional !== 0) return { code: 'conflict' };
  return {
    snapshot: Object.freeze({
      settlements,
      refunds,
      ownRefunds,
      base,
      actual,
      allocations,
      gross,
      priorSuccess,
      target,
      refunded
    })
  };
}
