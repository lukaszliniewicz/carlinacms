import { createHash, randomUUID } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';
import {
  normalizePaymentCollectionStopProof,
  normalizePaymentCollectionStopRequest,
  type PaymentCollectionStopContract,
  type PaymentCollectionStopRequest,
  type PaymentCollectionStopResult
} from '@carlinacms/core/private-domain-capabilities';

import type { PaymentsDatabase } from './database';
import { paymentsObligations, paymentsTransitionAudits } from './db-schema';

type PaymentsTransaction = Parameters<
  Parameters<PaymentsDatabase['transaction']>[0]
>[0];
type StopFailure = Extract<PaymentCollectionStopResult, { ok: false }>['code'];

export const PAYMENTS_COLLECTION_STOP_ACTION = 'payments.collection.stop';
const ENTITY_TYPE = 'payments_obligation';
const NEXT_STATE = 'collection-stopped';
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const MAX_VERSION = 2_147_483_647;

function failure(code: StopFailure): PaymentCollectionStopResult {
  return Object.freeze({ ok: false, code });
}
function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function timestamp(value: unknown): Date | null {
  if (validDate(value)) return value;
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/u.exec(value);
  if (!match) return null;
  const parsed = new Date(
    `${match[1]}T${match[2]}.${(match[3] ?? '').padEnd(3, '0').slice(0, 3)}Z`
  );
  return validDate(parsed) ? parsed : null;
}
async function databaseNow(tx: PaymentsTransaction): Promise<Date | null> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  const rows = (result as unknown as [Array<{ now: unknown }>, unknown])[0];
  return timestamp(rows?.[0]?.now);
}
function ledgerValid(row: typeof paymentsObligations.$inferSelect): boolean {
  const amount = row.amountMinor,
    settled = row.settledMinor,
    refunded = row.refundedMinor;
  return (
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    Number.isSafeInteger(settled) &&
    settled >= 0 &&
    settled <= amount &&
    Number.isSafeInteger(refunded) &&
    refunded >= 0 &&
    refunded <= settled &&
    Number.isInteger(row.lockVersion) &&
    row.lockVersion >= 1 &&
    row.lockVersion <= MAX_VERSION &&
    (row.kind === 'deposit' ||
      row.kind === 'balance' ||
      row.kind === 'custom') &&
    (row.dueAt === null || validDate(row.dueAt)) &&
    (row.expiresAt === null || validDate(row.expiresAt)) &&
    (row.dueAt === null ||
      row.expiresAt === null ||
      row.dueAt <= row.expiresAt) &&
    ((row.state === 'open' && settled === 0) ||
      (row.state === 'partially-settled' && settled > 0 && settled < amount) ||
      (row.state === 'settled' && settled === amount) ||
      (row.state === 'cancelled' && settled < amount) ||
      (row.state === 'expired' && settled < amount))
  );
}

/** A current, locking read. Even malformed fence evidence blocks dispatch. */
export async function hasPaymentsCollectionStop(
  tx: PaymentsTransaction,
  obligationId: string
): Promise<boolean> {
  const rows = await tx
    .select({ id: paymentsTransitionAudits.id })
    .from(paymentsTransitionAudits)
    .where(
      and(
        eq(paymentsTransitionAudits.entityType, ENTITY_TYPE),
        eq(paymentsTransitionAudits.entityId, obligationId),
        eq(paymentsTransitionAudits.action, PAYMENTS_COLLECTION_STOP_ACTION)
      )
    )
    .limit(1)
    .for('update');
  return rows.length > 0;
}

/** Trusted installation port; a receipt fences new dispatch, not reconciliation. */
export function createPaymentsCollectionStopProvider(options: {
  readonly database: PaymentsDatabase;
  readonly systemActorId: string;
}): PaymentCollectionStopContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function' ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !ACTOR.test(options.systemActorId)
  )
    throw new TypeError('Payments collection stop options are invalid.');
  const { database, systemActorId } = options;
  return Object.freeze({
    async stopCollection(
      request: PaymentCollectionStopRequest
    ): Promise<PaymentCollectionStopResult> {
      const normalized = normalizePaymentCollectionStopRequest(request);
      if (!normalized) return failure('invalid-input');
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ request: normalized, systemActorId }))
        .digest('hex');
      try {
        return await database.transaction(async (tx) => {
          // Every writer and dispatcher of this fence takes the root lock first.
          const rows: (typeof paymentsObligations.$inferSelect)[] = [];
          for (const binding of normalized.bindings) {
            const row = (
              await tx
                .select()
                .from(paymentsObligations)
                .where(eq(paymentsObligations.id, binding.obligationId))
                .limit(1)
                .for('update')
            )[0];
            if (!row) return failure('not-found');
            rows.push(row);
          }
          for (const [index, binding] of normalized.bindings.entries()) {
            const row = rows[index]!;
            if (
              row.id !== binding.obligationId ||
              row.ownerReference !== binding.ownerReference ||
              row.amountMinor !== binding.amountMinor ||
              row.currency !== binding.currency
            )
              return failure('conflict');
            if (!ledgerValid(row)) return failure('unavailable');
            if (row.state === 'expired') return failure('conflict');
          }

          const receipts: (typeof paymentsTransitionAudits.$inferSelect)[] = [];
          for (const binding of normalized.bindings) {
            const requestId = `collection-stop:${normalized.cancellationId}:${binding.obligationId}`;
            const fences = await tx
              .select()
              .from(paymentsTransitionAudits)
              .where(
                and(
                  eq(paymentsTransitionAudits.entityType, ENTITY_TYPE),
                  eq(paymentsTransitionAudits.entityId, binding.obligationId),
                  eq(
                    paymentsTransitionAudits.action,
                    PAYMENTS_COLLECTION_STOP_ACTION
                  )
                )
              )
              .limit(2)
              .for('update');
            if (fences.length > 1) return failure('conflict');
            const byRequest = (
              await tx
                .select()
                .from(paymentsTransitionAudits)
                .where(eq(paymentsTransitionAudits.requestId, requestId))
                .limit(1)
                .for('update')
            )[0];
            if (
              (fences.length === 0) !== (byRequest === undefined) ||
              (fences[0] && fences[0].id !== byRequest?.id)
            )
              return failure('conflict');
            if (fences[0]) receipts.push(fences[0]);
          }
          if (
            receipts.length !== 0 &&
            receipts.length !== normalized.bindings.length
          )
            return failure('conflict');

          let stoppedAt: Date | null;
          if (receipts.length) {
            stoppedAt = timestamp(receipts[0]?.occurredAt);
            if (!stoppedAt) return failure('unavailable');
            for (const [index, receipt] of receipts.entries()) {
              const binding = normalized.bindings[index]!;
              const at = timestamp(receipt.occurredAt);
              if (
                !at ||
                at.getTime() !== stoppedAt.getTime() ||
                receipt.requestId !==
                  `collection-stop:${normalized.cancellationId}:${binding.obligationId}` ||
                receipt.entityType !== ENTITY_TYPE ||
                receipt.entityId !== binding.obligationId ||
                receipt.action !== PAYMENTS_COLLECTION_STOP_ACTION ||
                receipt.nextState !== NEXT_STATE ||
                !['open', 'partially-settled', 'settled', 'cancelled'].includes(
                  receipt.previousState ?? ''
                ) ||
                !HASH.test(receipt.requestHash) ||
                receipt.requestHash !== requestHash ||
                receipt.correlationId !== normalized.correlationId ||
                receipt.actorKind !== 'system' ||
                receipt.actorReference !== systemActorId
              )
                return failure('conflict');
            }
          } else {
            stoppedAt = await databaseNow(tx);
            if (!stoppedAt) return failure('unavailable');
            for (const [index, binding] of normalized.bindings.entries()) {
              await tx.insert(paymentsTransitionAudits).values({
                id: randomUUID(),
                requestId: `collection-stop:${normalized.cancellationId}:${binding.obligationId}`,
                requestHash,
                action: PAYMENTS_COLLECTION_STOP_ACTION,
                entityType: ENTITY_TYPE,
                entityId: binding.obligationId,
                previousState: rows[index]!.state,
                nextState: NEXT_STATE,
                correlationId: normalized.correlationId,
                actorKind: 'system',
                actorReference: systemActorId,
                occurredAt: stoppedAt
              });
            }
          }
          const proof = normalizePaymentCollectionStopProof(
            {
              ...normalized,
              proofVersion: 'payment-collection-stop-v1',
              stoppedAt: stoppedAt.toISOString()
            },
            normalized
          );
          if (!proof)
            throw new Error('Collection stop proof invariant failed.');
          return Object.freeze({ ok: true, proof });
        });
      } catch {
        return failure('unavailable');
      }
    }
  });
}
