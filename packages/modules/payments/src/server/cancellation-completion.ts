import { eq, inArray } from 'drizzle-orm';
import {
  normalizePaymentCancellationCompletionRequest,
  normalizePaymentCollectionResolutionProof,
  normalizePaymentCollectionStopRequest,
  type PaymentCancellationCompletionContract,
  type PaymentCancellationCompletionErrorCode,
  type PaymentCancellationCompletionRequest,
  type PaymentCancellationCompletionResult,
  type PaymentCancellationFailedRefund,
  type PaymentCancellationRefundReviewResult,
  type PaymentCollectionResolutionContract,
  type PaymentCollectionStopRequest,
  type PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';

import { ownRequestId } from './cancellation-completion-evidence';
import type { PaymentsDatabase } from './database';
import { paymentsRefunds, paymentsSettlements } from './db-schema';
import {
  prepareCancellation,
  finishCancellation
} from './cancellation-completion-persistence';

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
/** The bound the completion snapshot applies to one cancellation's rows. */
const MAXIMUM_REFUNDS = 256;
const fail = (
  code: PaymentCancellationCompletionErrorCode,
  refundFailed = false
): PaymentCancellationCompletionResult =>
  Object.freeze({ ok: false, code, ...(refundFailed ? { refundFailed } : {}) });
const reviewFailure = (
  code: 'invalid-input' | 'unavailable'
): PaymentCancellationRefundReviewResult => Object.freeze({ ok: false, code });

/** Stops collection, freezes one policy refund plan and verifies durable credit. */
export function createPaymentsCancellationCompletionProvider(options: {
  readonly database: PaymentsDatabase;
  readonly systemActorId: string;
  readonly collectionResolution: PaymentCollectionResolutionContract;
  readonly refundExecution?: PaymentRefundExecutionContract;
}): PaymentCancellationCompletionContract {
  if (
    !options?.database ||
    typeof options.database.transaction !== 'function' ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !ACTOR.test(options.systemActorId) ||
    typeof options.collectionResolution?.resolveCollection !== 'function' ||
    (options.refundExecution !== undefined &&
      typeof options.refundExecution?.executeRefund !== 'function')
  )
    throw new TypeError(
      'Payments cancellation completion options are invalid.'
    );
  const { database, systemActorId, collectionResolution, refundExecution } =
    options;
  return Object.freeze({
    async completeCancellation(
      input: PaymentCancellationCompletionRequest
    ): Promise<PaymentCancellationCompletionResult> {
      const request = normalizePaymentCancellationCompletionRequest(input);
      if (!request) return fail('invalid-input');
      const stopRequest: PaymentCollectionStopRequest = {
        cancellationId: request.cancellationId,
        bindings: request.bindings,
        correlationId: request.correlationId
      };
      let failed = false;
      try {
        const result =
          await collectionResolution.resolveCollection(stopRequest);
        if (!result.ok) return fail(result.code);
        const resolution = normalizePaymentCollectionResolutionProof(
          result.proof,
          stopRequest
        );
        if (!resolution || request.evaluatedAt > resolution.resolvedAt)
          return fail('conflict');
        const prepared = await database.transaction((tx) =>
          prepareCancellation(tx, request, resolution, systemActorId)
        );
        if (prepared.code) return fail(prepared.code);
        if (prepared.proof)
          return Object.freeze({ ok: true, proof: prepared.proof });
        // A slow or refused refund does not hold back the others. A refusal
        // decides the outcome only once every other refund has ended, and is
        // reported with any earlier answer.
        let pending = false;
        failed = prepared.ownRefunds.some(
          ({ state }) => state === 'failed' || state === 'cancelled'
        );
        for (const refund of prepared.ownRefunds) {
          if (['succeeded', 'failed', 'cancelled'].includes(refund.state))
            continue;
          if (refund.state !== 'requested' && refund.state !== 'processing')
            return fail('conflict', failed);
          if (!refundExecution) return fail('unavailable', failed);
          const execution = await refundExecution.executeRefund({
            refundId: refund.id,
            settlementId: refund.settlementId,
            correlationId: request.correlationId
          });
          if (execution?.ok) continue;
          if (execution?.code === 'pending') pending = true;
          else if (execution?.code === 'failed') failed = true;
          else
            return fail(
              execution?.code === 'conflict' ||
                execution?.code === 'no-provider'
                ? 'conflict'
                : 'unavailable',
              failed
            );
        }
        if (pending) return fail('refund-pending', failed);
        if (failed) return fail('refund-failed', failed);
        const finished = await database.transaction((tx) =>
          finishCancellation(tx, request, resolution, systemActorId)
        );
        if ('code' in finished) return fail(finished.code);
        return Object.freeze({ ok: true, proof: finished.proof });
      } catch {
        return fail('unavailable', failed);
      }
    },
    async reviewRefunds(
      input: PaymentCollectionStopRequest
    ): Promise<PaymentCancellationRefundReviewResult> {
      const request = normalizePaymentCollectionStopRequest(input);
      if (!request) return reviewFailure('invalid-input');
      try {
        const rows = await database
          .select({
            id: paymentsRefunds.id,
            settlementId: paymentsRefunds.settlementId,
            requestId: paymentsRefunds.requestId,
            amountMinor: paymentsRefunds.amountMinor,
            currency: paymentsRefunds.currency,
            state: paymentsRefunds.state,
            updatedAt: paymentsRefunds.updatedAt
          })
          .from(paymentsRefunds)
          .innerJoin(
            paymentsSettlements,
            eq(paymentsSettlements.id, paymentsRefunds.settlementId)
          )
          .where(
            inArray(
              paymentsSettlements.obligationId,
              request.bindings.map((binding) => binding.obligationId)
            )
          )
          .limit(MAXIMUM_REFUNDS + 1);
        if (rows.length > MAXIMUM_REFUNDS) return reviewFailure('unavailable');
        const own = rows.filter(
          (row) =>
            row.requestId ===
            ownRequestId(request.cancellationId, row.settlementId)
        );
        let pending = false;
        let unanswered = false;
        let paidAt: Date | null = null;
        const failedRefunds: PaymentCancellationFailedRefund[] = [];
        for (const refund of own) {
          const settled = refund.state === 'succeeded';
          const execution =
            refund.state === 'failed' || refund.state === 'cancelled'
              ? ({ ok: false, code: 'failed' } as const)
              : await refundExecution
                  ?.executeRefund({
                    refundId: refund.id,
                    settlementId: refund.settlementId,
                    correlationId: request.correlationId
                  })
                  .catch(() => undefined);
          if (execution && !execution.ok) {
            if (execution.code === 'failed') {
              failedRefunds.push({
                refundId: refund.id,
                amountMinor: refund.amountMinor,
                currency: refund.currency
              });
              continue;
            }
            // Nobody can report on a refund that was paid by hand.
            if (settled && execution.code === 'no-provider') continue;
          }
          if (!execution?.ok && execution?.code !== 'pending')
            unanswered = true;
          if (execution?.ok || (settled && execution?.code !== 'pending')) {
            const paid = settled ? refund.updatedAt : new Date();
            if (paidAt === null || paid > paidAt) paidAt = paid;
          } else pending = true;
        }
        return Object.freeze({
          ok: true,
          pending,
          paidAt: paidAt?.toISOString() ?? null,
          unanswered,
          failedRefunds: Object.freeze(failedRefunds)
        });
      } catch {
        return reviewFailure('unavailable');
      }
    }
  });
}
