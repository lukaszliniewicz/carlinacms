import {
  normalizePaymentCancellationCompletionRequest,
  normalizePaymentCollectionResolutionProof,
  type PaymentCancellationCompletionContract,
  type PaymentCancellationCompletionRequest,
  type PaymentCancellationCompletionResult,
  type PaymentCollectionResolutionContract,
  type PaymentCollectionStopRequest,
  type PaymentRefundExecutionContract
} from '@carlinacms/core/private-domain-capabilities';

import type { PaymentsDatabase } from './database';
import {
  prepareCancellation,
  finishCancellation
} from './cancellation-completion-persistence';

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const fail = (
  code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable'
): PaymentCancellationCompletionResult => Object.freeze({ ok: false, code });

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
        for (const refund of prepared.ownRefunds) {
          if (refund.state === 'succeeded') continue;
          if (refund.state !== 'requested' && refund.state !== 'processing')
            return fail('conflict');
          if (!refundExecution) return fail('unavailable');
          const execution = await refundExecution.executeRefund({
            refundId: refund.id,
            settlementId: refund.settlementId,
            correlationId: request.correlationId
          });
          if (!execution || !execution.ok)
            return fail(
              execution?.code === 'conflict' ? 'conflict' : 'unavailable'
            );
        }
        const finished = await database.transaction((tx) =>
          finishCancellation(tx, request, resolution, systemActorId)
        );
        if ('code' in finished) return fail(finished.code);
        return Object.freeze({ ok: true, proof: finished.proof });
      } catch {
        return fail('unavailable');
      }
    }
  });
}
