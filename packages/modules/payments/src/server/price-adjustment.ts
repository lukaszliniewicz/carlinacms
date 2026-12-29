import { randomUUID } from 'node:crypto';

import { and, asc, desc, eq, inArray, like } from 'drizzle-orm';
import {
  normalizePaymentPriceAdjustmentProof,
  normalizePaymentPriceAdjustmentRequest,
  type PaymentPriceAdjustmentContract,
  type PaymentPriceAdjustmentErrorCode,
  type PaymentPriceAdjustmentRefundResult,
  type PaymentPriceAdjustmentRequest,
  type PaymentPriceAdjustmentResult,
  type PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';

import { hasPaymentsCollectionStop } from './collection-stop';
import {
  auditByRequest,
  databaseNow,
  digest,
  timestamp
} from './collection-resolution-evidence';
import type { PaymentsDatabase } from './database';
import {
  paymentsCollectionAttempts,
  paymentsDisputes,
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { isAttestedAbsentRefund, refundReopening } from './refund-absence';

type Obligation = typeof paymentsObligations.$inferSelect;
type Attempt = typeof paymentsCollectionAttempts.$inferSelect;
type Settlement = typeof paymentsSettlements.$inferSelect;

interface RefundView {
  readonly id: string;
  readonly settlementId: string;
  readonly requestId: string;
  readonly amountMinor: number;
  readonly state: string;
  readonly providerRefundReference: string | null;
  readonly updatedAt: Date;
  readonly reopenedId: string | null;
}

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const MAX_CHILDREN = 256;
const MAX_REFUNDS = 256;
const MAX_VERSION = 2_147_483_647;
const APPLY_ACTION = 'payments.price-adjustment.apply';
const REFUND_ACTION = 'payments.price-adjustment.refund.request';
/** Refusals that another moment could answer differently, by their receipt. */
const REFUSAL_ACTIONS = {
  conflict: 'payments.price-adjustment.refuse',
  'payment-in-progress': 'payments.price-adjustment.refuse.payment-in-progress'
} as const;
type Refusal = keyof typeof REFUSAL_ACTIONS;
const ACTIVE_ATTEMPT_STATES = ['created', 'processing', 'authorized'];
const OBLIGATION_STATES = ['open', 'partially-settled', 'settled', 'cancelled'];
const ATTEMPT_STATES = [
  'created',
  'processing',
  'authorized',
  'settled',
  'failed',
  'cancelled'
];
const REFUND_STATES = [
  'requested',
  'processing',
  'succeeded',
  'failed',
  'cancelled'
];
const DISPUTE_STATES = ['open', 'won', 'lost', 'withdrawn'];

const applyRequestId = (adjustmentId: string) =>
  `price-adjustment:${adjustmentId}`;
const refundRequestId = (adjustmentId: string, settlementId: string) =>
  `price-adjustment-refund:${adjustmentId}:${settlementId}`;

function failure(code: PaymentPriceAdjustmentErrorCode) {
  return Object.freeze({ ok: false as const, code });
}
function refundFailure(code: 'invalid-input' | 'unavailable') {
  return Object.freeze({ ok: false as const, code });
}
function money(value: unknown, positive = false): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= (positive ? 1 : 0)
  );
}
function version(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_VERSION
  );
}
function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function safeAdd(left: number, right: number): number | null {
  return left <= Number.MAX_SAFE_INTEGER - right ? left + right : null;
}
function obligationValid(row: Obligation): boolean {
  return (
    money(row.amountMinor, true) &&
    money(row.settledMinor) &&
    money(row.refundedMinor) &&
    row.settledMinor <= row.amountMinor &&
    row.refundedMinor <= row.settledMinor &&
    version(row.lockVersion) &&
    validDate(row.createdAt) &&
    validDate(row.updatedAt) &&
    row.createdAt <= row.updatedAt &&
    ((row.state === 'open' && row.settledMinor === 0) ||
      (row.state === 'partially-settled' &&
        row.settledMinor > 0 &&
        row.settledMinor < row.amountMinor) ||
      (row.state === 'settled' && row.settledMinor === row.amountMinor) ||
      ((row.state === 'cancelled' || row.state === 'expired') &&
        row.settledMinor < row.amountMinor))
  );
}
function validStateList(states: readonly string[], value: unknown): boolean {
  return typeof value === 'string' && states.includes(value);
}
function sameRefundId(
  row: {
    readonly requestId: string;
    readonly settlementId: string;
  },
  adjustmentId: string
): boolean {
  return row.requestId === refundRequestId(adjustmentId, row.settlementId);
}

type Allocation = Readonly<{
  settlement: Settlement;
  amountMinor: number;
}>;

/** Applies owner-wide price plans atomically and reserves their refunds. */
export function createPaymentsPriceAdjustmentProvider(options: {
  readonly database: PaymentsDatabase;
  readonly systemActorId: string;
  readonly refundExecution?: PaymentRefundExecutionContract;
}): PaymentPriceAdjustmentContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function' ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !ACTOR.test(options.systemActorId) ||
    (options.refundExecution !== undefined &&
      typeof options.refundExecution?.executeRefund !== 'function')
  )
    throw new TypeError('Payments price adjustment options are invalid.');
  const { database, systemActorId, refundExecution } = options;

  async function readOwnRefunds(
    request: PaymentPriceAdjustmentRequest
  ): Promise<RefundView[] | null> {
    const rows = await database
      .select({
        id: paymentsRefunds.id,
        settlementId: paymentsRefunds.settlementId,
        requestId: paymentsRefunds.requestId,
        amountMinor: paymentsRefunds.amountMinor,
        state: paymentsRefunds.state,
        providerRefundReference: paymentsRefunds.providerRefundReference,
        updatedAt: paymentsRefunds.updatedAt,
        reopenedId: paymentsTransitionAudits.id
      })
      .from(paymentsRefunds)
      .innerJoin(
        paymentsSettlements,
        eq(paymentsSettlements.id, paymentsRefunds.settlementId)
      )
      .leftJoin(paymentsTransitionAudits, refundReopening)
      .where(
        and(
          inArray(
            paymentsSettlements.obligationId,
            request.bindings.map((binding) => binding.obligationId)
          ),
          like(
            paymentsRefunds.requestId,
            `${refundRequestId(request.adjustmentId, '')}%`
          )
        )
      )
      .limit(MAX_REFUNDS + 1);
    if (rows.length > MAX_REFUNDS) return null;
    const own = rows.filter((row) => sameRefundId(row, request.adjustmentId));
    let total = 0;
    for (const row of own) {
      if (
        typeof row.id !== 'string' ||
        row.id.length === 0 ||
        typeof row.settlementId !== 'string' ||
        typeof row.requestId !== 'string' ||
        !money(row.amountMinor, true) ||
        !validStateList(REFUND_STATES, row.state)
      )
        return null;
      const next = safeAdd(total, row.amountMinor);
      if (next === null) return null;
      total = next;
    }
    return total === request.refundMinor ? own : null;
  }

  return Object.freeze({
    async applyPriceAdjustment(
      input: PaymentPriceAdjustmentRequest
    ): Promise<PaymentPriceAdjustmentResult> {
      const request = normalizePaymentPriceAdjustmentRequest(input);
      if (!request) return failure('invalid-input');
      const requestHash = digest({ request, systemActorId });
      const receiptEntityId = request.change
        ? request.change.obligationId
        : request.bindings[0]!.obligationId;
      const receiptRequestId = applyRequestId(request.adjustmentId);
      try {
        return await database.transaction(async (tx) => {
          const obligations: Obligation[] = [];
          for (const binding of request.bindings) {
            const row = (
              await tx
                .select()
                .from(paymentsObligations)
                .where(eq(paymentsObligations.id, binding.obligationId))
                .limit(1)
                .for('update')
            )[0];
            if (!row) return failure('not-found');
            obligations.push(row);
          }
          for (const [index, binding] of request.bindings.entries()) {
            const row = obligations[index]!;
            if (
              row.id !== binding.obligationId ||
              row.ownerReference !== binding.ownerReference ||
              row.currency !== binding.currency
            )
              return failure('conflict');
          }

          const prior = await auditByRequest(tx, receiptRequestId);
          if (prior) {
            const appliedAt = timestamp(prior.occurredAt);
            if (
              prior.requestId !== receiptRequestId ||
              prior.requestHash !== requestHash ||
              prior.entityType !== 'payments_obligation' ||
              prior.entityId !== receiptEntityId ||
              prior.correlationId !== request.correlationId ||
              prior.actorKind !== 'system' ||
              prior.actorReference !== systemActorId ||
              appliedAt === null
            )
              return failure('conflict');
            if (prior.action === REFUSAL_ACTIONS['payment-in-progress'])
              return failure('payment-in-progress');
            const previous = prior.previousState;
            const next = prior.nextState;
            const change = request.change;
            const matches =
              prior.action === APPLY_ACTION &&
              typeof previous === 'string' &&
              OBLIGATION_STATES.includes(previous) &&
              OBLIGATION_STATES.includes(next) &&
              (change === null
                ? previous === next
                : change.nextAmountMinor === null
                  ? next === 'cancelled'
                  : next !== 'cancelled');
            if (!matches) return failure('conflict');
            const proof = normalizePaymentPriceAdjustmentProof(
              {
                ...request,
                proofVersion: 'payment-price-adjustment-v1',
                appliedAt: appliedAt.toISOString()
              },
              request
            );
            return proof
              ? Object.freeze({ ok: true as const, proof })
              : failure('conflict');
          }

          // The owner drops a refused adjustment for good. Without a receipt a
          // second attempt could still apply it once the reason has passed.
          const refuse = async (code: Refusal) => {
            const occurredAt = await databaseNow(tx);
            if (!occurredAt) return failure('unavailable');
            const { state } = obligations.find(
              (row) => row.id === receiptEntityId
            )!;
            await tx.insert(paymentsTransitionAudits).values({
              id: randomUUID(),
              requestId: receiptRequestId,
              requestHash,
              action: REFUSAL_ACTIONS[code],
              entityType: 'payments_obligation',
              entityId: receiptEntityId,
              previousState: state,
              nextState: state,
              correlationId: request.correlationId,
              actorKind: 'system',
              actorReference: systemActorId,
              occurredAt
            });
            return failure(code);
          };

          for (const [index, binding] of request.bindings.entries()) {
            const row = obligations[index]!;
            if (row.amountMinor !== binding.amountMinor)
              return refuse('conflict');
            if (!obligationValid(row)) return failure('unavailable');
            if (row.state === 'expired') return refuse('conflict');
          }
          for (const binding of request.bindings) {
            if (await hasPaymentsCollectionStop(tx, binding.obligationId))
              return refuse('conflict');
          }

          const attemptsByObligation = new Map<string, Attempt[]>();
          for (const binding of request.bindings) {
            const rows = await tx
              .select()
              .from(paymentsCollectionAttempts)
              .where(
                eq(
                  paymentsCollectionAttempts.obligationId,
                  binding.obligationId
                )
              )
              .orderBy(asc(paymentsCollectionAttempts.id))
              .limit(MAX_CHILDREN + 1)
              .for('update');
            if (rows.length > MAX_CHILDREN) return failure('unavailable');
            for (const row of rows) {
              if (
                !validStateList(ATTEMPT_STATES, row.state) ||
                row.obligationId !== binding.obligationId
              )
                return failure('unavailable');
            }
            attemptsByObligation.set(binding.obligationId, rows);
          }

          let changedIndex = -1;
          let nextState: Obligation['state'] | null = null;
          let nextAmountMinor: number | null = null;
          if (request.change) {
            changedIndex = request.bindings.findIndex(
              (binding) => binding.obligationId === request.change!.obligationId
            );
            const row = obligations[changedIndex]!;
            if (row.state === 'cancelled') return refuse('conflict');
            if (
              (attemptsByObligation.get(row.id) ?? []).some((attempt) =>
                ACTIVE_ATTEMPT_STATES.includes(attempt.state)
              )
            )
              return refuse('payment-in-progress');
            if (row.lockVersion >= MAX_VERSION) return refuse('conflict');
            if (request.change.nextAmountMinor === null) {
              if (row.settledMinor !== 0) return refuse('conflict');
              nextAmountMinor = row.amountMinor;
              nextState = 'cancelled';
            } else {
              const target = request.change.nextAmountMinor;
              if (target < row.settledMinor) return refuse('conflict');
              nextAmountMinor = target;
              nextState =
                target === row.settledMinor
                  ? 'settled'
                  : row.settledMinor === 0
                    ? 'open'
                    : 'partially-settled';
            }
          }

          const allocations: Allocation[] = [];
          if (request.refundMinor > 0) {
            const bindingByObligation = new Map(
              request.bindings.map((binding) => [binding.obligationId, binding])
            );
            const settlements = await tx
              .select()
              .from(paymentsSettlements)
              .where(
                inArray(
                  paymentsSettlements.obligationId,
                  request.bindings.map((binding) => binding.obligationId)
                )
              )
              .orderBy(
                desc(paymentsSettlements.settledAt),
                desc(paymentsSettlements.id)
              )
              .limit(MAX_CHILDREN + 1)
              .for('update');
            if (settlements.length > MAX_CHILDREN)
              return failure('unavailable');
            for (const settlement of settlements) {
              const binding = bindingByObligation.get(settlement.obligationId);
              if (
                !binding ||
                !UUID.test(settlement.id) ||
                !money(settlement.amountMinor, true) ||
                settlement.currency !== binding.currency ||
                !TOKEN.test(settlement.providerKey) ||
                !validDate(settlement.settledAt) ||
                !['settled', 'reversed'].includes(settlement.state)
              )
                return failure('unavailable');
              if (
                settlement.state === 'reversed' ||
                (settlement.state === 'settled' &&
                  settlement.reversedAt !== null)
              )
                return refuse('conflict');
            }
            const settlementIds = settlements.map((row) => row.id);
            const refunds = settlementIds.length
              ? await tx
                  .select()
                  .from(paymentsRefunds)
                  .where(inArray(paymentsRefunds.settlementId, settlementIds))
                  .orderBy(
                    asc(paymentsRefunds.settlementId),
                    asc(paymentsRefunds.id)
                  )
                  .limit(MAX_CHILDREN + 1)
                  .for('update')
              : [];
            if (refunds.length > MAX_CHILDREN) return failure('unavailable');
            const settlementById = new Map(
              settlements.map((row) => [row.id, row])
            );
            const activeBySettlement = new Map<string, number>();
            for (const refund of refunds) {
              const settlement = settlementById.get(refund.settlementId);
              if (
                !settlement ||
                !UUID.test(refund.id) ||
                !money(refund.amountMinor, true) ||
                refund.currency !== settlement.currency ||
                refund.providerKey !== settlement.providerKey ||
                !validStateList(REFUND_STATES, refund.state)
              )
                return failure('unavailable');
              if (refund.state === 'failed' || refund.state === 'cancelled')
                continue;
              const active = safeAdd(
                activeBySettlement.get(refund.settlementId) ?? 0,
                refund.amountMinor
              );
              if (active === null || active > settlement.amountMinor)
                return refuse('conflict');
              activeBySettlement.set(refund.settlementId, active);
            }
            const disputes = settlementIds.length
              ? await tx
                  .select()
                  .from(paymentsDisputes)
                  .where(inArray(paymentsDisputes.settlementId, settlementIds))
                  .orderBy(
                    asc(paymentsDisputes.settlementId),
                    asc(paymentsDisputes.id)
                  )
                  .limit(MAX_CHILDREN + 1)
                  .for('update')
              : [];
            if (disputes.length > MAX_CHILDREN) return failure('unavailable');
            for (const dispute of disputes) {
              const settlement = settlementById.get(dispute.settlementId);
              if (
                !settlement ||
                !UUID.test(dispute.id) ||
                !money(dispute.amountMinor, true) ||
                dispute.currency !== settlement.currency ||
                dispute.providerKey !== settlement.providerKey ||
                !validStateList(DISPUTE_STATES, dispute.state)
              )
                return failure('unavailable');
              if (dispute.state === 'open' || dispute.state === 'lost')
                return refuse('conflict');
            }
            const ordered = [...settlements].sort((left, right) => {
              const byDate =
                right.settledAt.getTime() - left.settledAt.getTime();
              if (byDate !== 0) return byDate;
              return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
            });
            let remaining = request.refundMinor;
            for (const settlement of ordered) {
              if (remaining === 0) break;
              const active = activeBySettlement.get(settlement.id) ?? 0;
              const capacity = settlement.amountMinor - active;
              if (capacity <= 0) continue;
              const amountMinor = Math.min(remaining, capacity);
              allocations.push(Object.freeze({ settlement, amountMinor }));
              remaining -= amountMinor;
            }
            if (remaining !== 0) return refuse('conflict');
          }

          const at = await databaseNow(tx);
          if (!at) return failure('unavailable');
          if (changedIndex >= 0) {
            const row = obligations[changedIndex]!;
            if (at.getTime() < row.updatedAt.getTime())
              return refuse('conflict');
            const updated = await tx
              .update(paymentsObligations)
              .set({
                amountMinor: nextAmountMinor!,
                state: nextState!,
                lockVersion: row.lockVersion + 1,
                updatedAt: at
              })
              .where(
                and(
                  eq(paymentsObligations.id, row.id),
                  eq(paymentsObligations.lockVersion, row.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1) return failure('unavailable');
          }

          for (const allocation of allocations) {
            const settlement = allocation.settlement;
            const id = randomUUID();
            const requestId = refundRequestId(
              request.adjustmentId,
              settlement.id
            );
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
              requestHash: digest({
                planHash: requestHash,
                settlementId: settlement.id,
                amountMinor: allocation.amountMinor,
                systemActorId
              }),
              action: REFUND_ACTION,
              entityType: 'payments_refund',
              entityId: id,
              previousState: null,
              nextState: 'requested',
              correlationId: request.correlationId,
              actorKind: 'system',
              actorReference: systemActorId,
              occurredAt: at
            });
          }

          const changedRow =
            changedIndex >= 0 ? obligations[changedIndex]! : null;
          await tx.insert(paymentsTransitionAudits).values({
            id: randomUUID(),
            requestId: receiptRequestId,
            requestHash,
            action: APPLY_ACTION,
            entityType: 'payments_obligation',
            entityId: receiptEntityId,
            previousState: changedRow
              ? changedRow.state
              : obligations[0]!.state,
            nextState: changedRow ? nextState! : obligations[0]!.state,
            correlationId: request.correlationId,
            actorKind: 'system',
            actorReference: systemActorId,
            occurredAt: at
          });

          const proof = normalizePaymentPriceAdjustmentProof(
            {
              ...request,
              proofVersion: 'payment-price-adjustment-v1',
              appliedAt: at.toISOString()
            },
            request
          );
          if (!proof)
            throw new Error('Price adjustment proof invariant failed.');
          return Object.freeze({ ok: true as const, proof });
        });
      } catch {
        return failure('unavailable');
      }
    },

    async advanceRefunds(
      input: PaymentPriceAdjustmentRequest
    ): Promise<PaymentPriceAdjustmentRefundResult> {
      const request = normalizePaymentPriceAdjustmentRequest(input);
      if (!request) return refundFailure('invalid-input');
      if (request.refundMinor === 0)
        return Object.freeze({
          ok: true as const,
          state: 'paid' as const,
          refundedMinor: 0,
          refunds: Object.freeze([])
        });
      try {
        const initial = await readOwnRefunds(request);
        if (!initial) return refundFailure('unavailable');
        let unavailable = false;
        let absentSince: Date | null = null;
        if (refundExecution) {
          for (const refund of initial) {
            // A refund attested absent is asked about again: if the provider
            // turns out to have it, the provider is right.
            if (
              refund.state !== 'requested' &&
              refund.state !== 'processing' &&
              !isAttestedAbsentRefund(refund)
            )
              continue;
            try {
              const execution = await refundExecution.executeRefund({
                refundId: refund.id,
                settlementId: refund.settlementId,
                correlationId: request.correlationId
              });
              if (execution?.ok) continue;
              if (execution?.code === 'absent') {
                // Nothing has touched the row since the refund was claimed.
                if (
                  refund.state === 'processing' &&
                  (absentSince === null || refund.updatedAt < absentSince)
                )
                  absentSince = refund.updatedAt;
                continue;
              }
              if (
                execution?.code === 'pending' ||
                execution?.code === 'failed' ||
                execution?.code === 'no-provider'
              )
                continue;
              unavailable = true;
            } catch {
              unavailable = true;
            }
          }
        }
        const fresh = await readOwnRefunds(request);
        if (!fresh) return refundFailure('unavailable');
        let pending = false;
        let succeededMinor = 0;
        let attestedAt: Date | null = null;
        for (const refund of fresh) {
          if (
            isAttestedAbsentRefund(refund) &&
            (attestedAt === null || refund.updatedAt > attestedAt)
          )
            attestedAt = refund.updatedAt;
          if (refund.state === 'requested' || refund.state === 'processing') {
            pending = true;
          } else if (refund.state === 'succeeded') {
            const next = safeAdd(succeededMinor, refund.amountMinor);
            if (next === null) return refundFailure('unavailable');
            succeededMinor = next;
          }
        }
        const refunds = Object.freeze(
          fresh.map((refund) =>
            Object.freeze({
              refundId: refund.id,
              amountMinor: refund.amountMinor,
              state:
                refund.state === 'succeeded'
                  ? ('paid' as const)
                  : refund.state === 'requested' ||
                      refund.state === 'processing'
                    ? ('pending' as const)
                    : ('failed' as const),
              attestedAbsentBefore: refund.reopenedId !== null
            })
          )
        );
        const attestation =
          attestedAt === null
            ? {}
            : { attestedAbsentAt: attestedAt.toISOString() };
        if (pending) {
          return unavailable
            ? refundFailure('unavailable')
            : Object.freeze({
                ok: true as const,
                state: 'pending' as const,
                refundedMinor: succeededMinor,
                refunds,
                ...attestation,
                ...(absentSince === null
                  ? {}
                  : { absentSince: absentSince.toISOString() })
              });
        }
        const allSucceeded = fresh.every(
          (refund) => refund.state === 'succeeded'
        );
        return Object.freeze({
          ok: true as const,
          state: allSucceeded ? ('paid' as const) : ('failed' as const),
          refundedMinor: succeededMinor,
          refunds,
          ...attestation
        });
      } catch {
        return refundFailure('unavailable');
      }
    }
  });
}
