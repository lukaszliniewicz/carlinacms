import { and, asc, eq, isNull, like, lte, sum } from 'drizzle-orm';
import type {
  PaymentRefundExecutionContract,
  PaymentRefundSettlementContract,
  PaymentRefundSettlementResult,
  PaymentRefundSettlementState,
  PaymentUnconfirmedRefund,
  PaymentUnconfirmedRefundListResult
} from '@carlinacms/domain-contracts';
import {
  parseDatabaseUtcTimestamp,
  selectDatabaseUtcNow
} from '@carlinacms/sveltekit/server/db/database-time';
import { retryTransaction } from '@carlinacms/sveltekit/server/db/transaction-retry';

import { ACTOR, timestamp } from './collection-resolution-evidence';
import type { PaymentsDatabase } from './database';
import {
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import {
  attestRefundAbsent,
  isAttestedAbsentRefund,
  PAYMENTS_UNCONFIRMED_REFUND_MS
} from './refund-absence';
import { PAYMENTS_REFUND_DISPATCH_ACTION } from './refund-dispatch-evidence';
import { isRetryablePaymentsTransactionError } from './repository';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const MAXIMUM_LISTED = 100;
const OWNER_PREFIX = /^[a-z][a-z0-9-]{0,39}:$/u;
const OWN_REFUND =
  /^(cancellation-refund|price-adjustment-refund):([0-9a-f-]{36}):[0-9a-f-]{36}$/u;

type ListInput = Parameters<
  PaymentRefundSettlementContract['listUnconfirmedRefunds']
>[0];
type CheckInput = Parameters<PaymentRefundSettlementContract['checkRefund']>[0];
type SettleInput = Parameters<
  PaymentRefundSettlementContract['settleAbsentRefund']
>[0];
type FailureCode = Extract<
  PaymentRefundSettlementResult,
  { ok: false }
>['code'];

const failure = (code: FailureCode): PaymentRefundSettlementResult =>
  Object.freeze({ ok: false, code });

const validTarget = (input: CheckInput): boolean =>
  typeof input?.refundId === 'string' &&
  UUID.test(input.refundId) &&
  Array.isArray(input.obligationIds) &&
  input.obligationIds.every((id) => typeof id === 'string');

function purposeOf(requestId: string): PaymentUnconfirmedRefund['purpose'] {
  const [, kind, id] = OWN_REFUND.exec(requestId) ?? [];
  if (!id) return Object.freeze({ kind: 'other' });
  return Object.freeze(
    kind === 'cancellation-refund'
      ? { kind: 'cancellation', cancellationId: id }
      : { kind: 'price-adjustment', adjustmentId: id }
  );
}

const refundColumns = {
  id: paymentsRefunds.id,
  settlementId: paymentsRefunds.settlementId,
  obligationId: paymentsSettlements.obligationId,
  providerKey: paymentsRefunds.providerKey,
  providerRefundReference: paymentsRefunds.providerRefundReference,
  paymentReference: paymentsSettlements.providerSettlementReference,
  amountMinor: paymentsRefunds.amountMinor,
  currency: paymentsRefunds.currency,
  state: paymentsRefunds.state,
  requestId: paymentsRefunds.requestId,
  sentAt: paymentsTransitionAudits.occurredAt,
  correlationId: paymentsTransitionAudits.correlationId
};
interface SentRefund {
  readonly id: string;
  readonly settlementId: string;
  readonly obligationId: string;
  readonly providerKey: string;
  readonly providerRefundReference: string | null;
  readonly paymentReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly state: string;
  readonly requestId: string;
  readonly sentAt: Date;
  readonly correlationId: string;
}

function describe(row: SentRefund): PaymentUnconfirmedRefund {
  const sentAt = timestamp(row.sentAt);
  if (!sentAt) throw new Error('Payments refund evidence has no usable time.');
  return Object.freeze({
    refundId: row.id,
    obligationId: row.obligationId,
    providerKey: row.providerKey,
    paymentReference: row.paymentReference,
    amountMinor: row.amountMinor,
    currency: row.currency,
    sentAt: sentAt.toISOString(),
    purpose: purposeOf(row.requestId)
  });
}

/**
 * Finds refunds that were sent and never confirmed, and ends one that a person
 * attests does not exist. It asks the provider first, every time. Only refunds
 * whose single dispatch is already claimed are looked up, so that nothing here
 * can make the provider pay.
 */
export function createPaymentsRefundSettlementProvider(options: {
  readonly database: PaymentsDatabase;
  readonly refundExecution?: PaymentRefundExecutionContract;
}): PaymentRefundSettlementContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function' ||
    (options.refundExecution !== undefined &&
      typeof options.refundExecution?.executeRefund !== 'function')
  )
    throw new TypeError('Payments refund settlement options are invalid.');
  const { database, refundExecution } = options;

  const sentRefunds = () =>
    database
      .select(refundColumns)
      .from(paymentsRefunds)
      .innerJoin(
        paymentsSettlements,
        eq(paymentsSettlements.id, paymentsRefunds.settlementId)
      )
      .innerJoin(
        paymentsObligations,
        eq(paymentsObligations.id, paymentsSettlements.obligationId)
      )
      .innerJoin(
        paymentsTransitionAudits,
        and(
          eq(paymentsTransitionAudits.entityType, 'payments_refund'),
          eq(paymentsTransitionAudits.entityId, paymentsRefunds.id),
          eq(paymentsTransitionAudits.action, PAYMENTS_REFUND_DISPATCH_ACTION)
        )
      );

  async function sentRefund(input: CheckInput): Promise<SentRefund | null> {
    const rows = await sentRefunds()
      .where(eq(paymentsRefunds.id, input.refundId))
      .limit(2);
    const [row] = rows;
    return row &&
      rows.length === 1 &&
      input.obligationIds.includes(row.obligationId)
      ? row
      : null;
  }

  /** What the provider says now, or why it could not be asked. */
  async function lookUp(
    row: SentRefund
  ): Promise<PaymentRefundSettlementState | 'conflict' | 'unavailable'> {
    if (row.state === 'succeeded') return 'paid';
    // Its owner keeps asking about it, and acts if it turns up.
    if (isAttestedAbsentRefund(row)) return 'settled';
    if (row.state === 'failed' || row.state === 'cancelled') return 'failed';
    if (row.state !== 'processing') return 'conflict';
    const execution = await refundExecution?.executeRefund({
      refundId: row.id,
      settlementId: row.settlementId,
      correlationId: row.correlationId
    });
    if (execution?.ok) return 'paid';
    switch (execution?.code) {
      case 'absent':
      case 'pending':
      case 'failed':
      case 'conflict':
        return execution.code;
      default:
        return 'unavailable';
    }
  }

  /** What the refund's own cancellation or price change has yet to send. */
  async function unsentWith({ requestId }: SentRefund): Promise<number> {
    const [, kind, id] = OWN_REFUND.exec(requestId) ?? [];
    if (!id) return 0;
    const [total] = await database
      .select({ amountMinor: sum(paymentsRefunds.amountMinor) })
      .from(paymentsRefunds)
      .where(
        and(
          like(paymentsRefunds.requestId, `${kind}:${id}:%`),
          eq(paymentsRefunds.state, 'requested')
        )
      );
    return Number(total?.amountMinor ?? 0);
  }

  /**
   * Reads nothing, so that an outcome that has been recorded is reported even
   * if the database is gone a moment later.
   */
  function answer(
    row: SentRefund,
    unsentMinor: number,
    state: PaymentRefundSettlementState | 'conflict' | 'unavailable',
    replayed = false
  ): PaymentRefundSettlementResult {
    if (state === 'conflict' || state === 'unavailable') return failure(state);
    return Object.freeze({
      ok: true,
      state,
      refund: describe(row),
      unsentMinor,
      replayed
    });
  }

  return Object.freeze({
    async listUnconfirmedRefunds(
      input: ListInput
    ): Promise<PaymentUnconfirmedRefundListResult> {
      const limit = input?.limit;
      const ownerPrefix = input?.ownerPrefix;
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAXIMUM_LISTED ||
        typeof ownerPrefix !== 'string' ||
        !OWNER_PREFIX.test(ownerPrefix)
      )
        return Object.freeze({ ok: false, code: 'invalid-input' });
      try {
        const now = parseDatabaseUtcTimestamp(
          await selectDatabaseUtcNow(database)
        );
        if (!now) return Object.freeze({ ok: false, code: 'unavailable' });
        const rows = await sentRefunds()
          .where(
            and(
              like(paymentsObligations.ownerReference, `${ownerPrefix}%`),
              eq(paymentsRefunds.state, 'processing'),
              isNull(paymentsRefunds.providerRefundReference),
              lte(
                paymentsTransitionAudits.occurredAt,
                new Date(now.getTime() - PAYMENTS_UNCONFIRMED_REFUND_MS)
              )
            )
          )
          .orderBy(
            asc(paymentsTransitionAudits.occurredAt),
            asc(paymentsRefunds.id)
          )
          .limit(limit);
        return Object.freeze({
          ok: true,
          refunds: Object.freeze(rows.map(describe))
        });
      } catch {
        return Object.freeze({ ok: false, code: 'unavailable' });
      }
    },

    async checkRefund(
      input: CheckInput
    ): Promise<PaymentRefundSettlementResult> {
      if (!validTarget(input)) return failure('invalid-input');
      try {
        const row = await sentRefund(input);
        if (!row) return failure('not-found');
        const unsentMinor = await unsentWith(row);
        return answer(row, unsentMinor, await lookUp(row));
      } catch {
        return failure('unavailable');
      }
    },

    async settleAbsentRefund(
      input: SettleInput
    ): Promise<PaymentRefundSettlementResult> {
      if (
        !validTarget(input) ||
        typeof input.requestId !== 'string' ||
        input.requestId.length > 128 ||
        !ACTOR.test(input.requestId) ||
        typeof input.actorId !== 'string' ||
        input.actorId.length > 120 ||
        !ACTOR.test(input.actorId)
      )
        return failure('invalid-input');
      try {
        const row = await sentRefund(input);
        if (!row) return failure('not-found');
        const unsentMinor = await unsentWith(row);
        const state = await lookUp(row);
        // A refund the provider has is never given up, whoever attests it.
        if (state !== 'absent' && state !== 'settled')
          return answer(row, unsentMinor, state);
        const outcome = await retryTransaction(
          () =>
            database.transaction((tx) =>
              attestRefundAbsent(tx, {
                refundId: row.id,
                requestId: input.requestId,
                actorId: input.actorId
              })
            ),
          {
            isRetryable: (error) =>
              isRetryablePaymentsTransactionError(error, {
                allowKnownIdempotentRace: true
              })
          }
        );
        if (outcome === 'settled' || outcome === 'replayed')
          return answer(row, unsentMinor, 'settled', outcome === 'replayed');
        if (outcome !== 'conflict') return failure(outcome);
        // Somebody else recorded the provider's answer after the lookup.
        const current = await sentRefund(input);
        return current &&
          current.state !== 'processing' &&
          !isAttestedAbsentRefund(current)
          ? answer(current, unsentMinor, await lookUp(current))
          : failure('conflict');
      } catch {
        return failure('unavailable');
      }
    }
  });
}
