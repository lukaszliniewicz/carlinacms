import { randomUUID } from 'node:crypto';

import {
  normalizePaymentCancellationCompletionProof,
  type PaymentCancellationCompletionProof,
  type PaymentCancellationCompletionRequest,
  type PaymentCollectionResolutionProof
} from '@carlinacms/domain-contracts';

import {
  auditByRequest,
  databaseNow,
  digest,
  sameAudit,
  timestamp,
  type Audit,
  type Transaction
} from './collection-resolution-evidence';
import {
  completeRequestId,
  COMPLETE_ACTION,
  lockedCancellationSnapshot,
  ownRequestId,
  OWN_REFUND_ACTION,
  planRequestId,
  PLAN_ACTION,
  type CompletionFailure,
  type Refund,
  type Snapshot
} from './cancellation-completion-evidence';
import { paymentsRefunds, paymentsTransitionAudits } from './db-schema';
import { isAttestedAbsentRefund } from './refund-absence';

export type Prepared =
  | {
      readonly code: CompletionFailure;
      readonly ownRefunds?: never;
      readonly proof?: never;
    }
  | {
      readonly ownRefunds: readonly Refund[];
      readonly code?: never;
      readonly proof?: never;
    }
  | {
      readonly proof: PaymentCancellationCompletionProof;
      readonly ownRefunds?: never;
      readonly code?: never;
    };
const planHash = (
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  snapshot: Snapshot,
  actorId: string
) =>
  digest({
    request,
    resolution,
    settlements: snapshot.settlements.map((settlement) => ({
      id: settlement.id,
      obligationId: settlement.obligationId,
      attemptId: settlement.attemptId,
      providerEventId: settlement.providerEventId,
      providerKey: settlement.providerKey,
      providerSettlementReference: settlement.providerSettlementReference,
      amountMinor: settlement.amountMinor,
      currency: settlement.currency,
      state: settlement.state,
      settledAt: settlement.settledAt.toISOString(),
      reversedAt: settlement.reversedAt,
      createdAt: settlement.createdAt.toISOString()
    })),
    base: snapshot.base,
    allocations: snapshot.allocations,
    systemActorId: actorId
  });
const refundHash = (
  plan: string,
  settlementId: string,
  amountMinor: number,
  actorId: string
) =>
  digest({ planHash: plan, settlementId, amountMinor, systemActorId: actorId });
const completeHash = (
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  plan: string,
  snapshot: Snapshot,
  actorId: string
) =>
  digest({
    request,
    resolution,
    planHash: plan,
    actualRefunds: snapshot.actual,
    systemActorId: actorId
  });
function samePlanReceipt(
  row: Audit,
  request: PaymentCancellationCompletionRequest,
  bindingId: string,
  plan: string,
  actorId: string
): boolean {
  return (
    sameAudit(row, {
      requestId: planRequestId(request.cancellationId, bindingId),
      requestHash: plan,
      action: PLAN_ACTION,
      entityType: 'payments_obligation',
      entityId: bindingId,
      nextState: 'refunds-planned',
      correlationId: request.correlationId,
      actorId
    }) && row.previousState === 'collection-stopped'
  );
}
async function validateOwnRows(
  tx: Transaction,
  request: PaymentCancellationCompletionRequest,
  snapshot: Snapshot,
  plan: string,
  at: Date,
  actorId: string
): Promise<boolean> {
  if (snapshot.ownRefunds.length !== snapshot.allocations.length) return false;
  for (const allocation of snapshot.allocations) {
    const row = snapshot.ownRefunds.find(
      (item) => item.settlementId === allocation.settlementId
    );
    const settlement = snapshot.settlements.find(
      (item) => item.id === allocation.settlementId
    );
    if (
      !row ||
      !settlement ||
      row.requestId !== ownRequestId(request.cancellationId, settlement.id) ||
      row.amountMinor !== allocation.amountMinor ||
      row.providerKey !== settlement.providerKey ||
      row.currency !== settlement.currency ||
      row.requestedAt.getTime() !== at.getTime()
    )
      return false;
    const receipt = await auditByRequest(tx, row.requestId);
    if (
      !receipt ||
      !sameAudit(receipt, {
        requestId: row.requestId,
        requestHash: refundHash(
          plan,
          settlement.id,
          allocation.amountMinor,
          actorId
        ),
        action: OWN_REFUND_ACTION,
        entityType: 'payments_refund',
        entityId: row.id,
        nextState: 'requested',
        correlationId: request.correlationId,
        actorId
      }) ||
      receipt.previousState !== null ||
      timestamp(receipt.occurredAt)?.getTime() !== at.getTime()
    )
      return false;
  }
  return true;
}
/** A refund that has ended without reaching the guest. */
export const isUnpaidRefund = (refund: Pick<Refund, 'state'>): boolean =>
  refund.state === 'failed' || refund.state === 'cancelled';
/**
 * What this cancellation owes and did not return: the part that a person
 * attested was never sent, and the part that a provider reported as failed.
 */
function unpaid(snapshot: Snapshot) {
  let attestedAbsentMinor = 0;
  let failedRefundMinor = 0;
  for (const refund of snapshot.ownRefunds.filter(isUnpaidRefund))
    if (isAttestedAbsentRefund(refund))
      attestedAbsentMinor += refund.amountMinor;
    else failedRefundMinor += refund.amountMinor;
  return { attestedAbsentMinor, failedRefundMinor };
}
function completedProof(
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  snapshot: Snapshot,
  at: Date
): PaymentCancellationCompletionProof | null {
  const { attestedAbsentMinor, failedRefundMinor } = unpaid(snapshot);
  return normalizePaymentCancellationCompletionProof(
    {
      ...request,
      proofVersion:
        'refundRule' in request
          ? 'payment-cancellation-completion-v2'
          : 'payment-cancellation-completion-v1',
      collectionResolvedAt: resolution.resolvedAt,
      completedAt: at.toISOString(),
      settledMinor: snapshot.gross,
      refundedMinor: snapshot.refunded,
      policyRefundMinor: snapshot.target,
      refundsHash: digest(snapshot.actual),
      ...(attestedAbsentMinor > 0 ? { attestedAbsentMinor } : {}),
      ...(failedRefundMinor > 0 ? { failedRefundMinor } : {})
    },
    request
  );
}
async function completed(
  tx: Transaction,
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  snapshot: Snapshot,
  plan: string,
  actorId: string,
  write: boolean
): Promise<
  | { proof: PaymentCancellationCompletionProof }
  | { code: CompletionFailure }
  | null
> {
  const receipts: Audit[] = [];
  for (const binding of request.bindings) {
    const row = await auditByRequest(
      tx,
      completeRequestId(request.cancellationId, binding.obligationId)
    );
    if (row) receipts.push(row);
  }
  if (receipts.length !== 0 && receipts.length !== request.bindings.length)
    return { code: 'conflict' };
  if (!write && receipts.length === 0) return null;
  const { attestedAbsentMinor, failedRefundMinor } = unpaid(snapshot);
  if (
    snapshot.ownRefunds.some(
      (row) => row.state !== 'succeeded' && !isUnpaidRefund(row)
    ) ||
    snapshot.refunded + attestedAbsentMinor + failedRefundMinor <
      snapshot.target
  )
    return { code: 'conflict' };
  const hash = completeHash(request, resolution, plan, snapshot, actorId);
  let at: Date;
  if (receipts.length) {
    const priorAt = timestamp(receipts[0]!.occurredAt);
    if (!priorAt) return { code: 'conflict' };
    at = priorAt;
    for (const [index, receipt] of receipts.entries()) {
      const binding = request.bindings[index]!;
      if (
        !sameAudit(receipt, {
          requestId: completeRequestId(
            request.cancellationId,
            binding.obligationId
          ),
          requestHash: hash,
          action: COMPLETE_ACTION,
          entityType: 'payments_obligation',
          entityId: binding.obligationId,
          nextState: 'completed',
          correlationId: request.correlationId,
          actorId
        }) ||
        receipt.previousState !== 'refunds-planned' ||
        timestamp(receipt.occurredAt)?.getTime() !== at.getTime()
      )
        return { code: 'conflict' };
    }
  } else {
    const now = await databaseNow(tx);
    if (!now) return { code: 'unavailable' };
    at = now;
    for (const binding of request.bindings) {
      await tx.insert(paymentsTransitionAudits).values({
        id: randomUUID(),
        requestId: completeRequestId(
          request.cancellationId,
          binding.obligationId
        ),
        requestHash: hash,
        action: COMPLETE_ACTION,
        entityType: 'payments_obligation',
        entityId: binding.obligationId,
        previousState: 'refunds-planned',
        nextState: 'completed',
        correlationId: request.correlationId,
        actorKind: 'system',
        actorReference: actorId,
        occurredAt: at
      });
    }
  }
  const proof = completedProof(request, resolution, snapshot, at);
  if (!proof)
    throw new Error('Cancellation completion proof invariant failed.');
  return { proof };
}

/** Atomically freezes a policy plan and reserves exact own refunds. */
export async function prepareCancellation(
  tx: Transaction,
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  actorId: string
): Promise<Prepared> {
  const read = await lockedCancellationSnapshot(
    tx,
    request,
    resolution,
    actorId
  );
  if (read.code) return { code: read.code };
  const snapshot = read.snapshot;
  const plan = planHash(request, resolution, snapshot, actorId);
  const receipts: Audit[] = [];
  for (const binding of request.bindings) {
    const row = await auditByRequest(
      tx,
      planRequestId(request.cancellationId, binding.obligationId)
    );
    if (row) receipts.push(row);
  }
  if (receipts.length !== 0 && receipts.length !== request.bindings.length)
    return { code: 'conflict' };
  if (receipts.length) {
    const at = timestamp(receipts[0]!.occurredAt);
    if (!at) return { code: 'conflict' };
    for (const [index, receipt] of receipts.entries()) {
      if (
        !samePlanReceipt(
          receipt,
          request,
          request.bindings[index]!.obligationId,
          plan,
          actorId
        ) ||
        timestamp(receipt.occurredAt)?.getTime() !== at.getTime()
      )
        return { code: 'conflict' };
    }
    if (!(await validateOwnRows(tx, request, snapshot, plan, at, actorId)))
      return { code: 'conflict' };
    const done = await completed(
      tx,
      request,
      resolution,
      snapshot,
      plan,
      actorId,
      false
    );
    if (done) return done;
    return { ownRefunds: snapshot.ownRefunds };
  }
  if (snapshot.ownRefunds.length) return { code: 'conflict' };
  for (const allocation of snapshot.allocations) {
    if (
      await auditByRequest(
        tx,
        ownRequestId(request.cancellationId, allocation.settlementId)
      )
    )
      return { code: 'conflict' };
  }
  const at = await databaseNow(tx);
  if (!at) return { code: 'unavailable' };
  for (const binding of request.bindings) {
    await tx.insert(paymentsTransitionAudits).values({
      id: randomUUID(),
      requestId: planRequestId(request.cancellationId, binding.obligationId),
      requestHash: plan,
      action: PLAN_ACTION,
      entityType: 'payments_obligation',
      entityId: binding.obligationId,
      previousState: 'collection-stopped',
      nextState: 'refunds-planned',
      correlationId: request.correlationId,
      actorKind: 'system',
      actorReference: actorId,
      occurredAt: at
    });
  }
  const ownRefunds: Refund[] = [];
  for (const allocation of snapshot.allocations) {
    const settlement = snapshot.settlements.find(
      (row) => row.id === allocation.settlementId
    )!;
    const id = randomUUID();
    const requestId = ownRequestId(request.cancellationId, settlement.id);
    await tx.insert(paymentsRefunds).values({
      id,
      settlementId: settlement.id,
      providerKey: settlement.providerKey,
      amountMinor: allocation.amountMinor,
      currency: settlement.currency,
      state: 'requested',
      providerRefundReference: null,
      requestId,
      requestedAt: at,
      updatedAt: at
    });
    await tx.insert(paymentsTransitionAudits).values({
      id: randomUUID(),
      requestId,
      requestHash: refundHash(
        plan,
        settlement.id,
        allocation.amountMinor,
        actorId
      ),
      action: OWN_REFUND_ACTION,
      entityType: 'payments_refund',
      entityId: id,
      previousState: null,
      nextState: 'requested',
      correlationId: request.correlationId,
      actorKind: 'system',
      actorReference: actorId,
      occurredAt: at
    });
    ownRefunds.push({
      id,
      settlementId: settlement.id,
      providerKey: settlement.providerKey,
      amountMinor: allocation.amountMinor,
      currency: settlement.currency,
      state: 'requested',
      providerRefundReference: null,
      requestId,
      requestedAt: at,
      updatedAt: at
    });
  }
  return { ownRefunds };
}

/** Recheck the frozen plan and current refund credit before writing one complete receipt set. */
export async function finishCancellation(
  tx: Transaction,
  request: PaymentCancellationCompletionRequest,
  resolution: PaymentCollectionResolutionProof,
  actorId: string
): Promise<
  { proof: PaymentCancellationCompletionProof } | { code: CompletionFailure }
> {
  const read = await lockedCancellationSnapshot(
    tx,
    request,
    resolution,
    actorId
  );
  if (read.code) return { code: read.code };
  const snapshot = read.snapshot;
  const plan = planHash(request, resolution, snapshot, actorId);
  const receipts: Audit[] = [];
  for (const binding of request.bindings) {
    const row = await auditByRequest(
      tx,
      planRequestId(request.cancellationId, binding.obligationId)
    );
    if (row) receipts.push(row);
  }
  if (receipts.length !== request.bindings.length) return { code: 'conflict' };
  const at = timestamp(receipts[0]!.occurredAt);
  if (!at) return { code: 'conflict' };
  for (const [index, receipt] of receipts.entries()) {
    if (
      !samePlanReceipt(
        receipt,
        request,
        request.bindings[index]!.obligationId,
        plan,
        actorId
      ) ||
      timestamp(receipt.occurredAt)?.getTime() !== at.getTime()
    )
      return { code: 'conflict' };
  }
  if (!(await validateOwnRows(tx, request, snapshot, plan, at, actorId)))
    return { code: 'conflict' };
  return (
    (await completed(
      tx,
      request,
      resolution,
      snapshot,
      plan,
      actorId,
      true
    )) ?? { code: 'conflict' }
  );
}
