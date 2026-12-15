import { createHash, randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import {
  normalizePaymentAttemptResolutionProof,
  type PaymentAttemptResolutionProof,
  type PaymentAttemptResolutionRequest,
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

export type Transaction = Parameters<
  Parameters<PaymentsDatabase['transaction']>[0]
>[0];
export type Failure = Extract<
  PaymentCollectionResolutionResult,
  { ok: false }
>['code'];
export type Attempt = typeof paymentsCollectionAttempts.$inferSelect;
export type Audit = typeof paymentsTransitionAudits.$inferSelect;
export type Binding = PaymentCollectionStopRequest['bindings'][number];
export const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const STOP_ACTION = 'payments.collection.stop';
export const OBSERVED_ACTION = 'payments.collection.resolve.observed';
export const RESOLVE_ACTION = 'payments.collection.resolve';
const MAX_ATTEMPTS = 256;
export const fail = (code: Failure): PaymentCollectionResolutionResult =>
  Object.freeze({ ok: false, code });
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime());
export function timestamp(value: unknown): Date | null {
  if (validDate(value)) return value;
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/u.exec(value);
  if (!match) return null;
  const date = new Date(
    `${match[1]}T${match[2]}.${(match[3] ?? '').padEnd(3, '0').slice(0, 3)}Z`
  );
  return validDate(date) ? date : null;
}
export async function databaseNow(tx: Transaction): Promise<Date | null> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  return timestamp(
    (result as unknown as [Array<{ now: unknown }>, unknown])[0]?.[0]?.now
  );
}
export function sameAudit(
  row: Audit,
  expected: {
    requestId: string;
    requestHash: string;
    action: string;
    entityType: string;
    entityId: string;
    nextState: string;
    correlationId: string;
    actorId: string;
  }
): boolean {
  return (
    row.requestId === expected.requestId &&
    row.requestHash === expected.requestHash &&
    row.action === expected.action &&
    row.entityType === expected.entityType &&
    row.entityId === expected.entityId &&
    row.nextState === expected.nextState &&
    row.correlationId === expected.correlationId &&
    row.actorKind === 'system' &&
    row.actorReference === expected.actorId &&
    (expected.action !== OBSERVED_ACTION ||
      [
        'created',
        'processing',
        'authorized',
        'settled',
        'failed',
        'cancelled'
      ].includes(row.previousState ?? '')) &&
    (expected.action !== RESOLVE_ACTION ||
      row.previousState === 'collection-stopped') &&
    validDate(timestamp(row.occurredAt))
  );
}
export async function auditByRequest(
  tx: Transaction,
  requestId: string
): Promise<Audit | undefined> {
  return (
    await tx
      .select()
      .from(paymentsTransitionAudits)
      .where(eq(paymentsTransitionAudits.requestId, requestId))
      .limit(1)
      .for('update')
  )[0];
}
export function attemptRequest(
  row: Attempt,
  request: PaymentCollectionStopRequest
): PaymentAttemptResolutionRequest | null {
  if (
    !UUID.test(row.id) ||
    !UUID.test(row.obligationId) ||
    !row.providerAttemptReference
  )
    return null;
  const value = {
    attemptId: row.id,
    obligationId: row.obligationId,
    providerKey: row.providerKey,
    providerAttemptReference: row.providerAttemptReference,
    amountMinor: row.amountMinor,
    currency: row.currency,
    idempotencyKey: `collection-resolve:${request.cancellationId}:${row.id}`,
    correlationId: request.correlationId
  };
  // The Core normalizer checks all provider and wire bounds.
  return normalizePaymentAttemptResolutionProof(
    { ...value, outcome: 'closed', providerSettlementReference: null },
    value
  )
    ? value
    : null;
}
export async function stoppedManifest(
  tx: Transaction,
  request: PaymentCollectionStopRequest,
  stop: PaymentCollectionStopProof,
  actorId: string
): Promise<
  { code: Failure; attempts?: never } | { attempts: Attempt[]; code?: never }
> {
  const stopHash = digest({ request, systemActorId: actorId });
  const attempts: Attempt[] = [];
  const stopAt = new Date(stop.stoppedAt);
  for (const binding of request.bindings) {
    const obligation = (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, binding.obligationId))
        .limit(1)
        .for('update')
    )[0];
    if (!obligation) return { code: 'not-found' as const };
    if (
      obligation.ownerReference !== binding.ownerReference ||
      obligation.amountMinor !== binding.amountMinor ||
      obligation.currency !== binding.currency ||
      obligation.state === 'expired'
    )
      return { code: 'conflict' as const };
    const stopReceipt = await auditByRequest(
      tx,
      `collection-stop:${request.cancellationId}:${binding.obligationId}`
    );
    if (
      !stopReceipt ||
      !sameAudit(stopReceipt, {
        requestId: `collection-stop:${request.cancellationId}:${binding.obligationId}`,
        requestHash: stopHash,
        action: STOP_ACTION,
        entityType: 'payments_obligation',
        entityId: binding.obligationId,
        nextState: 'collection-stopped',
        correlationId: request.correlationId,
        actorId
      }) ||
      timestamp(stopReceipt.occurredAt)?.getTime() !== stopAt.getTime()
    )
      return { code: 'conflict' as const };
    const rows = await tx
      .select()
      .from(paymentsCollectionAttempts)
      .where(eq(paymentsCollectionAttempts.obligationId, binding.obligationId))
      .orderBy(paymentsCollectionAttempts.id)
      .limit(MAX_ATTEMPTS + 1)
      .for('update');
    if (attempts.length + rows.length > MAX_ATTEMPTS)
      return { code: 'unavailable' as const };
    for (const row of rows) {
      if (
        !attemptRequest(row, request) ||
        row.amountMinor > binding.amountMinor ||
        row.currency !== binding.currency ||
        ![
          'created',
          'processing',
          'authorized',
          'failed',
          'cancelled',
          'settled'
        ].includes(row.state)
      )
        return { code: 'unavailable' as const };
      attempts.push(row);
    }
  }
  return { attempts };
}
export async function settlementMatches(
  tx: Transaction,
  row: Attempt,
  proof: PaymentAttemptResolutionProof
): Promise<boolean> {
  const rows = await tx
    .select()
    .from(paymentsSettlements)
    .where(eq(paymentsSettlements.attemptId, row.id))
    .limit(2)
    .for('update');
  if (proof.outcome === 'closed')
    return (
      (row.state === 'failed' || row.state === 'cancelled') && rows.length === 0
    );
  const settlement = rows[0];
  return (
    row.state === 'settled' &&
    rows.length === 1 &&
    !!settlement &&
    settlement.state === 'settled' &&
    settlement.obligationId === row.obligationId &&
    settlement.attemptId === row.id &&
    settlement.providerKey === row.providerKey &&
    settlement.amountMinor === row.amountMinor &&
    settlement.currency === row.currency &&
    settlement.providerSettlementReference === proof.providerSettlementReference
  );
}

/** Reconcile the terminal attempt graph with the locked obligation ledger. */
export async function terminalLedgerMatches(
  tx: Transaction,
  bindings: PaymentCollectionStopRequest['bindings'],
  attempts: readonly Attempt[]
): Promise<boolean> {
  for (const binding of bindings) {
    const obligation = (
      await tx
        .select()
        .from(paymentsObligations)
        .where(eq(paymentsObligations.id, binding.obligationId))
        .limit(1)
        .for('update')
    )[0];
    if (
      !obligation ||
      obligation.ownerReference !== binding.ownerReference ||
      obligation.amountMinor !== binding.amountMinor ||
      obligation.currency !== binding.currency
    )
      return false;
    let settled = 0;
    for (const attempt of attempts) {
      if (
        attempt.obligationId !== binding.obligationId ||
        attempt.state !== 'settled'
      )
        continue;
      settled += attempt.amountMinor;
      if (!Number.isSafeInteger(settled) || settled > binding.amountMinor)
        return false;
    }
    if (
      !Number.isSafeInteger(obligation.settledMinor) ||
      obligation.settledMinor !== settled ||
      !Number.isSafeInteger(obligation.refundedMinor) ||
      obligation.refundedMinor < 0 ||
      obligation.refundedMinor > settled
    )
      return false;
    if (!(
      (obligation.state === 'open' && settled === 0) ||
      (obligation.state === 'partially-settled' &&
        settled > 0 &&
        settled < binding.amountMinor) ||
      (obligation.state === 'settled' && settled === binding.amountMinor) ||
      (obligation.state === 'cancelled' && settled < binding.amountMinor)
    ))
      return false;
  }
  return true;
}
export function observedHash(
  request: PaymentAttemptResolutionRequest,
  proof: PaymentAttemptResolutionProof,
  actorId: string
) {
  return digest({ request, proof, systemActorId: actorId });
}
export async function recordObservation(
  database: PaymentsDatabase,
  manifest: PaymentCollectionStopRequest,
  stop: PaymentCollectionStopProof,
  row: Attempt,
  proof: PaymentAttemptResolutionProof,
  actorId: string
): Promise<Failure | Date> {
  return database.transaction(async (tx) => {
    const current = await stoppedManifest(tx, manifest, stop, actorId);
    if (current.code) return current.code;
    const attempt = current.attempts.find((item) => item.id === row.id);
    if (
      !attempt ||
      attempt.obligationId !== row.obligationId ||
      attempt.providerKey !== row.providerKey ||
      attempt.providerAttemptReference !== row.providerAttemptReference ||
      attempt.amountMinor !== row.amountMinor ||
      attempt.currency !== row.currency
    )
      return 'conflict';
    const expected = attemptRequest(attempt, manifest);
    if (!expected || !normalizePaymentAttemptResolutionProof(proof, expected))
      return 'conflict';
    const requestId = `collection-observe:${manifest.cancellationId}:${row.id}`;
    const requestHash = observedHash(expected, proof, actorId);
    const prior = await auditByRequest(tx, requestId);
    if (prior)
      return sameAudit(prior, {
        requestId,
        requestHash,
        action: OBSERVED_ACTION,
        entityType: 'payments_collection_attempt',
        entityId: row.id,
        nextState: proof.outcome,
        correlationId: manifest.correlationId,
        actorId
      })
        ? (timestamp(prior.occurredAt) ?? 'unavailable')
        : 'conflict';
    const at = await databaseNow(tx);
    if (!at) return 'unavailable';
    await tx.insert(paymentsTransitionAudits).values({
      id: randomUUID(),
      requestId,
      requestHash,
      action: OBSERVED_ACTION,
      entityType: 'payments_collection_attempt',
      entityId: row.id,
      previousState: attempt.state,
      nextState: proof.outcome,
      correlationId: manifest.correlationId,
      actorKind: 'system',
      actorReference: actorId,
      occurredAt: at
    });
    return at;
  });
}
