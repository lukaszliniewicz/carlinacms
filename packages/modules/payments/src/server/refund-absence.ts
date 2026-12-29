import { randomUUID } from 'node:crypto';

import { and, asc, eq, inArray } from 'drizzle-orm';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';

import {
  auditByRequest,
  databaseNow,
  digest,
  timestamp,
  type Audit,
  type Transaction
} from './collection-resolution-evidence';
import { PAYMENTS_COLLECTION_STOP_ACTION } from './collection-stop';
import type { PaymentsReopenRefundInput } from './contracts';
import {
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { PAYMENTS_REFUND_DISPATCH_ACTION } from './refund-dispatch-evidence';

type RefundRow = typeof paymentsRefunds.$inferSelect;

export const PAYMENTS_REFUND_ABSENCE_ACTION = 'payments.refund.attest-absent';
export const PAYMENTS_REFUND_REOPENING_ACTION = 'payments.refund.reopen';
/**
 * How long a refund stays unconfirmed before a person may give it up. Stripe
 * keeps an idempotency key for at least 24 hours, so no copy of the original
 * request can still be answered with its result later than that.
 */
export const PAYMENTS_UNCONFIRMED_REFUND_MS = 24 * 60 * 60_000;

const absenceRequestId = (refundId: string) => `refund-absent:${refundId}`;
const reopeningRequestId = (refundId: string) => `refund-reopen:${refundId}`;

/**
 * A refund ended by a person's attestation. A failure the provider reported
 * always records the provider's reference, so only this one lacks it.
 */
export function isAttestedAbsentRefund(
  refund: Pick<RefundRow, 'state' | 'providerRefundReference'>
): boolean {
  return refund.state === 'failed' && refund.providerRefundReference === null;
}

/** Joins the receipt of a refund that was found after its attestation. */
export const refundReopening = and(
  eq(paymentsTransitionAudits.entityType, 'payments_refund'),
  eq(paymentsTransitionAudits.entityId, paymentsRefunds.id),
  eq(paymentsTransitionAudits.action, PAYMENTS_REFUND_REOPENING_ACTION)
);

/**
 * The refund as a cancellation counted it that completed at `completedAt`. One
 * that was given up by then and found later still counts as given up, so that
 * the completed cancellation can repeat its answer.
 */
export async function refundAsCompleted(
  tx: Transaction,
  refund: RefundRow,
  completedAt: Date
): Promise<RefundRow> {
  const reopening = await auditByRequest(tx, reopeningRequestId(refund.id));
  const reopenedAt = timestamp(reopening?.occurredAt);
  if (
    reopening?.action !== PAYMENTS_REFUND_REOPENING_ACTION ||
    !reopenedAt ||
    reopenedAt < completedAt
  )
    return refund;
  const attestation = await auditByRequest(tx, absenceRequestId(refund.id));
  const updatedAt = timestamp(attestation?.occurredAt);
  return updatedAt
    ? { ...refund, state: 'failed', providerRefundReference: null, updatedAt }
    : refund;
}

/** The attestation that ended this refund, or null if it does not match. */
export async function refundAbsenceReceipt(
  tx: Transaction,
  refund: Pick<
    RefundRow,
    'id' | 'state' | 'providerRefundReference' | 'updatedAt'
  >
): Promise<Audit | null> {
  if (!isAttestedAbsentRefund(refund)) return null;
  const receipt = await auditByRequest(tx, absenceRequestId(refund.id));
  return receipt &&
    receipt.action === PAYMENTS_REFUND_ABSENCE_ACTION &&
    receipt.entityType === 'payments_refund' &&
    receipt.entityId === refund.id &&
    receipt.previousState === 'processing' &&
    receipt.nextState === 'failed' &&
    receipt.actorKind === 'admin' &&
    timestamp(receipt.occurredAt)?.getTime() === refund.updatedAt.getTime()
    ? receipt
    : null;
}

/** Lock a refund with its parents and siblings in the ledger's shared order. */
async function lockedRefund(tx: Transaction, refundId: string) {
  const [located] = await tx
    .select({
      settlementId: paymentsSettlements.id,
      obligationId: paymentsSettlements.obligationId
    })
    .from(paymentsRefunds)
    .innerJoin(
      paymentsSettlements,
      eq(paymentsSettlements.id, paymentsRefunds.settlementId)
    )
    .where(eq(paymentsRefunds.id, refundId))
    .limit(1);
  if (!located) return null;
  await tx
    .select({ id: paymentsObligations.id })
    .from(paymentsObligations)
    .where(eq(paymentsObligations.id, located.obligationId))
    .limit(1)
    .for('update');
  const [settlement] = await tx
    .select()
    .from(paymentsSettlements)
    .where(eq(paymentsSettlements.id, located.settlementId))
    .limit(1)
    .for('update');
  const refunds = await tx
    .select()
    .from(paymentsRefunds)
    .where(eq(paymentsRefunds.settlementId, located.settlementId))
    .orderBy(asc(paymentsRefunds.id))
    .for('update');
  const refund = refunds.find((row) => row.id === refundId);
  return settlement && refund ? { settlement, refunds, refund } : null;
}

async function transition(
  tx: Transaction,
  refund: RefundRow,
  next: Pick<RefundRow, 'state' | 'providerRefundReference'>,
  receipt: Pick<
    Audit,
    | 'requestId'
    | 'requestHash'
    | 'action'
    | 'correlationId'
    | 'actorKind'
    | 'actorReference'
  >,
  now: Date
): Promise<void> {
  const updated = await tx
    .update(paymentsRefunds)
    .set({ ...next, updatedAt: now })
    .where(
      and(
        eq(paymentsRefunds.id, refund.id),
        eq(paymentsRefunds.state, refund.state)
      )
    );
  if (affectedRowCount(updated) !== 1)
    throw new Error('Payments refund changed under its lock.');
  await tx.insert(paymentsTransitionAudits).values({
    id: randomUUID(),
    ...receipt,
    entityType: 'payments_refund',
    entityId: refund.id,
    previousState: refund.state,
    nextState: next.state,
    occurredAt: now
  });
}

/**
 * End a refund as failed because a person attested that the provider does not
 * have it. The caller has just had the provider say the same. The money it
 * reserved is free again; the totals never counted it.
 */
export async function attestRefundAbsent(
  tx: Transaction,
  input: {
    readonly refundId: string;
    readonly requestId: string;
    readonly actorId: string;
  }
): Promise<
  'settled' | 'replayed' | 'already-settled' | 'too-early' | 'conflict'
> {
  const locked = await lockedRefund(tx, input.refundId);
  if (!locked) return 'conflict';
  const { refund } = locked;
  const requestHash = digest([
    PAYMENTS_REFUND_ABSENCE_ACTION,
    refund.id,
    refund.settlementId,
    refund.amountMinor,
    refund.currency,
    input.requestId,
    input.actorId
  ]);
  const prior = await auditByRequest(tx, absenceRequestId(refund.id));
  if (prior)
    return prior.requestHash === requestHash && isAttestedAbsentRefund(refund)
      ? 'replayed'
      : 'already-settled';
  // Whatever the provider confirmed in the meantime stands.
  if (refund.state !== 'processing' || refund.providerRefundReference !== null)
    return 'conflict';
  const receipts = await tx
    .select()
    .from(paymentsTransitionAudits)
    .where(
      and(
        eq(paymentsTransitionAudits.entityType, 'payments_refund'),
        eq(paymentsTransitionAudits.entityId, refund.id),
        eq(paymentsTransitionAudits.nextState, 'processing')
      )
    )
    .for('update');
  const [claim] = receipts;
  if (
    !claim ||
    receipts.length !== 1 ||
    claim.action !== PAYMENTS_REFUND_DISPATCH_ACTION
  )
    return 'conflict';
  const claimedAt = timestamp(claim.occurredAt);
  const now = await databaseNow(tx);
  if (!claimedAt || !now)
    throw new Error('Payments refund evidence has no usable time.');
  if (now.getTime() - claimedAt.getTime() < PAYMENTS_UNCONFIRMED_REFUND_MS)
    return 'too-early';
  await transition(
    tx,
    refund,
    { state: 'failed', providerRefundReference: null },
    {
      requestId: absenceRequestId(refund.id),
      requestHash,
      action: PAYMENTS_REFUND_ABSENCE_ACTION,
      correlationId: claim.correlationId,
      actorKind: 'admin',
      actorReference: input.actorId
    },
    now
  );
  return 'settled';
}

/**
 * A cancellation has begun and not yet completed. Its owner and its refund
 * plan count the refunds that ended before it as they were then.
 */
async function cancellationUnderWay(
  tx: Transaction,
  obligationId: string
): Promise<boolean> {
  const receipts = await tx
    .select({ action: paymentsTransitionAudits.action })
    .from(paymentsTransitionAudits)
    .where(
      and(
        eq(paymentsTransitionAudits.entityType, 'payments_obligation'),
        eq(paymentsTransitionAudits.entityId, obligationId),
        inArray(paymentsTransitionAudits.action, [
          PAYMENTS_COLLECTION_STOP_ACTION,
          'payments.cancellation.complete'
        ])
      )
    )
    .for('update');
  return receipts.length === 1;
}

/**
 * The provider turned out to have a refund that a person had attested absent.
 * The provider wins: the refund is under way again, now with the provider's
 * reference, and its actual state is recorded like any other refund's.
 */
export async function reopenAbsentRefund(
  tx: Transaction,
  input: PaymentsReopenRefundInput
): Promise<'applied' | 'replay' | 'not-found' | 'conflict'> {
  const locked = await lockedRefund(tx, input.refundId);
  if (!locked) return 'not-found';
  const { refund, refunds, settlement } = locked;
  if (
    refund.settlementId !== input.settlementId ||
    refund.providerKey !== input.providerKey ||
    refund.amountMinor !== input.amountMinor ||
    refund.currency !== input.currency
  )
    return 'conflict';
  const requestHash = digest([
    PAYMENTS_REFUND_REOPENING_ACTION,
    refund.id,
    refund.settlementId,
    refund.providerKey,
    input.providerRefundReference,
    refund.amountMinor,
    refund.currency,
    input.evidenceHash
  ]);
  const prior = await auditByRequest(tx, reopeningRequestId(refund.id));
  if (prior)
    return prior.requestHash === requestHash &&
      refund.providerRefundReference === input.providerRefundReference
      ? 'replay'
      : 'conflict';
  const attestation = await refundAbsenceReceipt(tx, refund);
  if (!attestation || attestation.correlationId !== input.correlationId)
    return 'conflict';
  // A cancellation under way already counts this refund as failed and has to
  // finish first. Its own refunds are not among those it counted.
  if (
    !refund.requestId.startsWith('cancellation-refund:') &&
    (await cancellationUnderWay(tx, settlement.obligationId))
  )
    return 'conflict';
  const reservedMinor = refunds
    .filter((row) => row.state !== 'failed' && row.state !== 'cancelled')
    .reduce((total, row) => total + row.amountMinor, 0);
  if (
    settlement.state !== 'settled' ||
    reservedMinor + refund.amountMinor > settlement.amountMinor
  )
    return 'conflict';
  const now = await databaseNow(tx);
  if (!now) throw new Error('Payments refund evidence has no usable time.');
  await transition(
    tx,
    refund,
    {
      state: 'processing',
      providerRefundReference: input.providerRefundReference
    },
    {
      requestId: reopeningRequestId(refund.id),
      requestHash,
      action: PAYMENTS_REFUND_REOPENING_ACTION,
      correlationId: input.correlationId,
      actorKind: 'system',
      actorReference: input.systemActorId
    },
    now
  );
  return 'applied';
}
