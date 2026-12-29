import { and, eq, inArray } from 'drizzle-orm';
import {
  normalizePaymentCancellationCompletionRequest,
  normalizePaymentCollectionResolutionProof,
  normalizePaymentCollectionStopRequest,
  type PaymentCancellationAbsentRefund,
  type PaymentCancellationAcceptedRefund,
  type PaymentCancellationCompletionContract,
  type PaymentCancellationCompletionErrorCode,
  type PaymentCancellationCompletionRequest,
  type PaymentCancellationCompletionResult,
  type PaymentCancellationRefund,
  type PaymentCancellationRefundReviewResult,
  type PaymentCollectionResolutionContract,
  type PaymentCollectionStopRequest,
  type PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';

import { ownRequestId } from './cancellation-completion-evidence';
import type { PaymentsDatabase } from './database';
import {
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from './db-schema';
import {
  isAttestedAbsentRefund,
  PAYMENTS_REFUND_REOPENING_ACTION
} from './refund-absence';
import {
  prepareCancellation,
  finishCancellation
} from './cancellation-completion-persistence';

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
/** The bound the completion snapshot applies to one cancellation's rows. */
const MAXIMUM_REFUNDS = 256;
const fail = (
  code: PaymentCancellationCompletionErrorCode,
  refundFailed = false,
  absentRefunds: readonly PaymentCancellationAbsentRefund[] = []
): PaymentCancellationCompletionResult =>
  Object.freeze({
    ok: false,
    code,
    ...(refundFailed ? { refundFailed } : {}),
    ...(absentRefunds.length > 0 ? { absentRefunds } : {})
  });
const described = (refund: {
  readonly id: string;
  readonly amountMinor: number;
  readonly currency: string;
}): PaymentCancellationRefund =>
  Object.freeze({
    refundId: refund.id,
    amountMinor: refund.amountMinor,
    currency: refund.currency
  });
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
      let attested = false;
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
        const absent: PaymentCancellationAbsentRefund[] = [];
        // A refund that a person attested absent is settled another way, so it
        // neither fails the cancellation nor holds it up.
        failed = prepared.ownRefunds.some(
          (refund) =>
            (refund.state === 'failed' || refund.state === 'cancelled') &&
            !isAttestedAbsentRefund(refund)
        );
        attested = prepared.ownRefunds.some(isAttestedAbsentRefund);
        for (const refund of prepared.ownRefunds) {
          if (['succeeded', 'failed', 'cancelled'].includes(refund.state))
            continue;
          if (refund.state !== 'requested' && refund.state !== 'processing')
            return fail('conflict', failed || attested);
          if (!refundExecution) return fail('unavailable', failed || attested);
          const execution = await refundExecution.executeRefund({
            refundId: refund.id,
            settlementId: refund.settlementId,
            correlationId: request.correlationId
          });
          if (execution?.ok) continue;
          // Only a refund claimed earlier can be absent, and nothing has
          // touched its row since the claim.
          if (execution?.code === 'absent')
            absent.push({
              ...described(refund),
              sentAt: refund.updatedAt.toISOString()
            });
          else if (execution?.code === 'pending') pending = true;
          else if (execution?.code === 'failed') failed = true;
          else
            return fail(
              execution?.code === 'conflict' ||
                execution?.code === 'no-provider'
                ? 'conflict'
                : 'unavailable',
              failed || attested
            );
        }
        if (pending || absent.length > 0)
          return fail('refund-pending', failed || attested, absent);
        if (failed) return fail('refund-failed', failed);
        const finished = await database.transaction((tx) =>
          finishCancellation(tx, request, resolution, systemActorId)
        );
        if ('code' in finished) return fail(finished.code);
        return Object.freeze({ ok: true, proof: finished.proof });
      } catch {
        return fail('unavailable', failed || attested);
      }
    },
    async reviewRefunds(
      input: PaymentCollectionStopRequest,
      { leaveAttested = false } = {}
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
            providerRefundReference: paymentsRefunds.providerRefundReference,
            updatedAt: paymentsRefunds.updatedAt,
            reopenedId: paymentsTransitionAudits.id
          })
          .from(paymentsRefunds)
          .innerJoin(
            paymentsSettlements,
            eq(paymentsSettlements.id, paymentsRefunds.settlementId)
          )
          .leftJoin(
            paymentsTransitionAudits,
            and(
              eq(paymentsTransitionAudits.entityType, 'payments_refund'),
              eq(paymentsTransitionAudits.entityId, paymentsRefunds.id),
              eq(
                paymentsTransitionAudits.action,
                PAYMENTS_REFUND_REOPENING_ACTION
              )
            )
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
        let attestedAt: Date | null = null;
        const failedRefunds: PaymentCancellationRefund[] = [];
        const acceptedRefunds: PaymentCancellationAcceptedRefund[] = [];
        for (const refund of own) {
          const settled = refund.state === 'succeeded';
          const attested = isAttestedAbsentRefund(refund);
          const execution = (
            attested
              ? leaveAttested
              : refund.state === 'failed' || refund.state === 'cancelled'
          )
            ? ({ ok: false, code: attested ? 'absent' : 'failed' } as const)
            : await refundExecution
                ?.executeRefund({
                  refundId: refund.id,
                  settlementId: refund.settlementId,
                  correlationId: request.correlationId
                })
                .catch(() => undefined);
          // It stays failed until the provider says that it has it after all.
          if (attested && !execution?.ok && execution?.code !== 'pending') {
            failedRefunds.push(described(refund));
            if (execution?.code !== 'failed') {
              if (execution?.code !== 'absent') unanswered = true;
              if (attestedAt === null || refund.updatedAt > attestedAt)
                attestedAt = refund.updatedAt;
            }
            continue;
          }
          if (execution && !execution.ok) {
            if (execution.code === 'failed') {
              failedRefunds.push(described(refund));
              continue;
            }
            // Nobody can report on a refund that was paid by hand.
            if (settled && execution.code === 'no-provider') continue;
          }
          if (!execution?.ok && execution?.code !== 'pending')
            unanswered = true;
          acceptedRefunds.push({
            ...described(refund),
            // Reopened earlier, or by the lookup just now.
            attestedAbsentBefore: attested || refund.reopenedId !== null
          });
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
          failedRefunds: Object.freeze(failedRefunds),
          acceptedRefunds: Object.freeze(acceptedRefunds),
          attestedAbsentAt: attestedAt?.toISOString() ?? null
        });
      } catch {
        return reviewFailure('unavailable');
      }
    }
  });
}
