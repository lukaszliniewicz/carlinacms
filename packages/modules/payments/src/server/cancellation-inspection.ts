import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  normalizePaymentCancellationInspectionRequest,
  normalizePaymentCancellationInspectionSnapshot,
  type PaymentCancellationInspectionContract,
  type PaymentCancellationInspectionObservation,
  type PaymentCancellationInspectionRequest,
  type PaymentCancellationInspectionResult
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from './database';
import {
  paymentsCollectionAttempts,
  paymentsDisputes,
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import { PAYMENTS_REFUND_SUSPENSION_ACTION } from './refund-suspension-evidence';

type PaymentsTransaction = Parameters<
  Parameters<PaymentsDatabase['transaction']>[0]
>[0];
type ErrorCode = Extract<
  PaymentCancellationInspectionResult,
  { ok: false }
>['code'];
type InspectionOutcome =
  | {
      readonly ok: true;
      readonly obligations: PaymentCancellationInspectionObservation[];
      readonly observedAt: string;
    }
  | { readonly ok: false; readonly code: Exclude<ErrorCode, 'invalid-input'> };

const MAX_CHILDREN = 256;
const MAX_VERSION = 2_147_483_647;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const HASH = /^[0-9a-f]{64}$/u;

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
function failure(
  correlationId: string,
  code: ErrorCode
): PaymentCancellationInspectionResult {
  return Object.freeze({ ok: false, correlationId, code });
}
function safeCorrelation(value: unknown): string {
  try {
    if (!value || typeof value !== 'object') return 'invalid-correlation';
    const field = Object.getOwnPropertyDescriptor(value, 'correlationId');
    const candidate = field?.value;
    return typeof candidate === 'string' &&
      candidate.length <= 120 &&
      TOKEN.test(candidate)
      ? candidate
      : 'invalid-correlation';
  } catch {
    return 'invalid-correlation';
  }
}
function databaseTimestamp(value: unknown): Date | null {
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
async function observedAt(tx: PaymentsTransaction): Promise<string | null> {
  const result = await tx.execute(sql`SELECT UTC_TIMESTAMP(6) AS now`);
  const rows = (result as unknown as [Array<{ now: unknown }>, unknown])[0];
  return databaseTimestamp(rows?.[0]?.now)?.toISOString() ?? null;
}

/** Trusted server read port. The result reports ledger evidence, not provider completion. */
export function createPaymentsCancellationInspectionProvider(options: {
  readonly database: PaymentsDatabase;
}): PaymentCancellationInspectionContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function'
  ) {
    throw new TypeError(
      'Payments cancellation inspection database is invalid.'
    );
  }
  const { database } = options;
  return Object.freeze({
    async inspectCancellation(
      request: PaymentCancellationInspectionRequest
    ): Promise<PaymentCancellationInspectionResult> {
      const normalized = normalizePaymentCancellationInspectionRequest(request);
      if (!normalized)
        return failure(safeCorrelation(request), 'invalid-input');
      try {
        const outcome: InspectionOutcome = await database.transaction(
          async (tx) => {
            // One read-only MVCC view prevents mixed ledger observations without
            // participating in the different lock orders used by payment writers.
            // REPEATABLE READ establishes the view at the first table SELECT.
            // The pinned Drizzle version cannot combine READ ONLY with its
            // WITH CONSISTENT SNAPSHOT option (it omits the required comma).
            const timestamp = await observedAt(tx);
            if (!timestamp) return { ok: false, code: 'unavailable' } as const;
            const obligationRows: (typeof paymentsObligations.$inferSelect)[] =
              [];
            for (const binding of normalized.bindings) {
              const row = (
                await tx
                  .select()
                  .from(paymentsObligations)
                  .where(eq(paymentsObligations.id, binding.obligationId))
                  .limit(1)
              )[0];
              if (!row) return { ok: false, code: 'not-found' } as const;
              obligationRows.push(row);
            }

            const observations: PaymentCancellationInspectionObservation[] = [];
            for (const [index, binding] of normalized.bindings.entries()) {
              const row = obligationRows[index]!;
              if (
                row.id !== binding.obligationId ||
                row.ownerReference !== binding.ownerReference ||
                row.amountMinor !== binding.amountMinor ||
                row.currency !== binding.currency
              ) {
                return { ok: false, code: 'conflict' } as const;
              }
              if (
                !money(row.amountMinor, true) ||
                !money(row.settledMinor) ||
                !money(row.refundedMinor) ||
                row.settledMinor > row.amountMinor ||
                row.refundedMinor > row.settledMinor ||
                !version(row.lockVersion) ||
                ![
                  'open',
                  'partially-settled',
                  'settled',
                  'cancelled',
                  'expired'
                ].includes(row.state)
              ) {
                return { ok: false, code: 'unavailable' } as const;
              }
              if (row.state === 'expired')
                return { ok: false, code: 'conflict' } as const;
              if (
                (row.state === 'open' && row.settledMinor !== 0) ||
                (row.state === 'partially-settled' &&
                  (row.settledMinor === 0 ||
                    row.settledMinor === row.amountMinor)) ||
                (row.state === 'settled' &&
                  row.settledMinor !== row.amountMinor) ||
                (row.state === 'cancelled' &&
                  row.settledMinor >= row.amountMinor)
              ) {
                return { ok: false, code: 'unavailable' } as const;
              }

              const attempts = await tx
                .select()
                .from(paymentsCollectionAttempts)
                .where(eq(paymentsCollectionAttempts.obligationId, row.id))
                .orderBy(asc(paymentsCollectionAttempts.id))
                .limit(MAX_CHILDREN + 1);
              if (attempts.length > MAX_CHILDREN)
                return { ok: false, code: 'unavailable' } as const;
              let unresolvedAttemptCount = 0;
              const attemptIds = new Set<string>();
              for (const attempt of attempts) {
                if (
                  !UUID.test(attempt.id) ||
                  attempt.obligationId !== row.id ||
                  !money(attempt.amountMinor, true) ||
                  attempt.amountMinor > row.amountMinor ||
                  attempt.currency !== row.currency ||
                  !version(attempt.lockVersion) ||
                  ![
                    'created',
                    'processing',
                    'authorized',
                    'settled',
                    'failed',
                    'cancelled'
                  ].includes(attempt.state)
                ) {
                  return { ok: false, code: 'unavailable' } as const;
                }
                attemptIds.add(attempt.id);
                if (
                  ['created', 'processing', 'authorized'].includes(
                    attempt.state
                  )
                )
                  unresolvedAttemptCount += 1;
              }

              const settlements = await tx
                .select()
                .from(paymentsSettlements)
                .where(eq(paymentsSettlements.obligationId, row.id))
                .orderBy(asc(paymentsSettlements.id))
                .limit(MAX_CHILDREN + 1);
              if (settlements.length > MAX_CHILDREN)
                return { ok: false, code: 'unavailable' } as const;
              let settledTotal = 0;
              const settlementIds: string[] = [];
              for (const settlement of settlements) {
                const attempt = attempts.find(
                  (candidate) => candidate.id === settlement.attemptId
                );
                if (
                  !UUID.test(settlement.id) ||
                  settlement.obligationId !== row.id ||
                  !attemptIds.has(settlement.attemptId) ||
                  !attempt ||
                  attempt.state !== 'settled' ||
                  attempt.amountMinor !== settlement.amountMinor ||
                  !money(settlement.amountMinor, true) ||
                  settlement.currency !== row.currency ||
                  settlement.providerKey !== attempt.providerKey ||
                  !validDate(settlement.settledAt) ||
                  (settlement.state === 'settled' &&
                    settlement.reversedAt !== null) ||
                  (settlement.state === 'reversed' &&
                    (!validDate(settlement.reversedAt) ||
                      settlement.reversedAt < settlement.settledAt)) ||
                  !['settled', 'reversed'].includes(settlement.state)
                ) {
                  return { ok: false, code: 'unavailable' } as const;
                }
                // No writer currently creates reversed settlements or defines how
                // their value changes settledMinor. Refuse an ambiguous snapshot.
                if (settlement.state === 'reversed')
                  return { ok: false, code: 'unavailable' } as const;
                const next = safeAdd(settledTotal, settlement.amountMinor);
                if (next === null)
                  return { ok: false, code: 'unavailable' } as const;
                settledTotal = next;
                settlementIds.push(settlement.id);
              }
              if (settledTotal !== row.settledMinor)
                return { ok: false, code: 'unavailable' } as const;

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
                : [];
              if (refunds.length > MAX_CHILDREN)
                return { ok: false, code: 'unavailable' } as const;
              let refundedTotal = 0;
              let unresolvedRefundCount = 0;
              const processingRefundIds: string[] = [];
              const refundedBySettlement = new Map<string, number>();
              const activeBySettlement = new Map<string, number>();
              for (const refund of refunds) {
                const settlement = settlements.find(
                  (candidate) => candidate.id === refund.settlementId
                );
                if (
                  !UUID.test(refund.id) ||
                  !settlement ||
                  !money(refund.amountMinor, true) ||
                  refund.currency !== row.currency ||
                  refund.amountMinor > settlement.amountMinor ||
                  refund.providerKey !== settlement.providerKey ||
                  !validDate(refund.requestedAt) ||
                  !validDate(refund.updatedAt) ||
                  refund.updatedAt < refund.requestedAt ||
                  ![
                    'requested',
                    'processing',
                    'succeeded',
                    'failed',
                    'cancelled'
                  ].includes(refund.state)
                ) {
                  return { ok: false, code: 'unavailable' } as const;
                }
                if (
                  refund.state === 'requested' ||
                  refund.state === 'processing'
                )
                  unresolvedRefundCount += 1;
                if (refund.state === 'processing')
                  processingRefundIds.push(refund.id);
                if (refund.state !== 'failed' && refund.state !== 'cancelled') {
                  const active = safeAdd(
                    activeBySettlement.get(refund.settlementId) ?? 0,
                    refund.amountMinor
                  );
                  if (active === null || active > settlement.amountMinor)
                    return { ok: false, code: 'unavailable' } as const;
                  activeBySettlement.set(refund.settlementId, active);
                }
                if (refund.state === 'succeeded') {
                  const nextTotal = safeAdd(refundedTotal, refund.amountMinor);
                  const nextSettlement = safeAdd(
                    refundedBySettlement.get(refund.settlementId) ?? 0,
                    refund.amountMinor
                  );
                  if (
                    nextTotal === null ||
                    nextSettlement === null ||
                    nextSettlement > settlement.amountMinor
                  ) {
                    return { ok: false, code: 'unavailable' } as const;
                  }
                  refundedTotal = nextTotal;
                  refundedBySettlement.set(refund.settlementId, nextSettlement);
                }
              }
              if (refundedTotal !== row.refundedMinor)
                return { ok: false, code: 'unavailable' } as const;

              const disputes = settlementIds.length
                ? await tx
                    .select()
                    .from(paymentsDisputes)
                    .where(
                      inArray(paymentsDisputes.settlementId, settlementIds)
                    )
                    .orderBy(
                      asc(paymentsDisputes.settlementId),
                      asc(paymentsDisputes.id)
                    )
                    .limit(MAX_CHILDREN + 1)
                : [];
              if (disputes.length > MAX_CHILDREN)
                return { ok: false, code: 'unavailable' } as const;
              let openDisputeCount = 0;
              for (const dispute of disputes) {
                const settlement = settlements.find(
                  (candidate) => candidate.id === dispute.settlementId
                );
                if (
                  !UUID.test(dispute.id) ||
                  !settlement ||
                  !money(dispute.amountMinor, true) ||
                  dispute.amountMinor > settlement.amountMinor ||
                  dispute.currency !== row.currency ||
                  dispute.providerKey !== settlement.providerKey ||
                  !version(dispute.lockVersion) ||
                  !validDate(dispute.openedAt) ||
                  !['open', 'won', 'lost', 'withdrawn'].includes(
                    dispute.state
                  ) ||
                  (dispute.state === 'open'
                    ? dispute.resolvedAt !== null
                    : !validDate(dispute.resolvedAt) ||
                      dispute.resolvedAt < dispute.openedAt)
                ) {
                  return { ok: false, code: 'unavailable' } as const;
                }
                if (dispute.state === 'open') openDisputeCount += 1;
              }

              const suspensions = processingRefundIds.length
                ? await tx
                    .select()
                    .from(paymentsTransitionAudits)
                    .where(
                      and(
                        eq(
                          paymentsTransitionAudits.entityType,
                          'payments_refund'
                        ),
                        inArray(
                          paymentsTransitionAudits.entityId,
                          processingRefundIds
                        ),
                        eq(
                          paymentsTransitionAudits.action,
                          PAYMENTS_REFUND_SUSPENSION_ACTION
                        )
                      )
                    )
                    .orderBy(
                      asc(paymentsTransitionAudits.entityId),
                      asc(paymentsTransitionAudits.id)
                    )
                    .limit(MAX_CHILDREN + 1)
                : [];
              if (suspensions.length > MAX_CHILDREN)
                return { ok: false, code: 'unavailable' } as const;
              const suspendedIds = new Set<string>();
              for (const audit of suspensions) {
                const refund = refunds.find(
                  (candidate) => candidate.id === audit.entityId
                );
                if (
                  !UUID.test(audit.id) ||
                  suspendedIds.has(audit.entityId) ||
                  !refund ||
                  refund.state !== 'processing' ||
                  audit.previousState !== 'succeeded' ||
                  audit.nextState !== 'processing' ||
                  audit.actorKind !== 'system' ||
                  !HASH.test(audit.requestHash) ||
                  !validDate(audit.occurredAt) ||
                  audit.occurredAt.getTime() !== refund.updatedAt.getTime()
                ) {
                  return { ok: false, code: 'unavailable' } as const;
                }
                suspendedIds.add(audit.entityId);
              }

              observations.push({
                obligationId: row.id,
                ownerReference: row.ownerReference,
                amountMinor: row.amountMinor,
                currency: row.currency,
                lockVersion: row.lockVersion,
                state:
                  row.state as PaymentCancellationInspectionObservation['state'],
                settledMinor: row.settledMinor,
                refundedMinor: row.refundedMinor,
                unresolvedAttemptCount,
                unresolvedRefundCount,
                suspendedRefundCount: suspendedIds.size,
                openDisputeCount
              });
            }
            return timestamp
              ? ({
                  ok: true,
                  obligations: observations,
                  observedAt: timestamp
                } as const)
              : ({ ok: false, code: 'unavailable' } as const);
          },
          {
            isolationLevel: 'repeatable read',
            accessMode: 'read only'
          }
        );
        if (!outcome.ok) return failure(normalized.correlationId, outcome.code);
        const snapshot = normalizePaymentCancellationInspectionSnapshot(
          {
            observedAt: outcome.observedAt,
            obligations: outcome.obligations
          },
          normalized
        );
        return snapshot
          ? Object.freeze({
              ok: true,
              correlationId: normalized.correlationId,
              snapshot
            })
          : failure(normalized.correlationId, 'unavailable');
      } catch {
        return failure(normalized.correlationId, 'unavailable');
      }
    }
  });
}
