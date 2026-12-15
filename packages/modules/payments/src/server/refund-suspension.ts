import type {
  PaymentsClock,
  PaymentsSuspendRefundInput,
  PaymentsRefundSuspensionResult,
  PaymentsRepository,
  PaymentsResult,
  PaymentsSystemActor
} from './contracts';
import {
  createPaymentsRefundSuspensionFingerprint,
  normalizePaymentsRefundSuspensionInput,
  PAYMENTS_REFUND_SUSPENSION_ACTION
} from './refund-suspension-evidence';

export interface PaymentsRefundSuspensionServiceOptions {
  readonly repository: PaymentsRepository;
  readonly systemActorId: string;
  readonly clock?: PaymentsClock;
}

type SuccessfulSuspension = Extract<
  PaymentsRefundSuspensionResult,
  { readonly kind: 'applied' | 'replay' | 'unchanged' }
>;

const invalid = (): PaymentsResult<never> => ({
  ok: false,
  status: 400,
  code: 'invalid-input',
  message: 'Payment input is invalid.'
});
const unavailable = (): PaymentsResult<never> => ({
  ok: false,
  status: 503,
  code: 'unavailable',
  message: 'Payments are temporarily unavailable.'
});
const notFound = (): PaymentsResult<never> => ({
  ok: false,
  status: 404,
  code: 'not-found',
  message: 'Payment record was not found.'
});
const conflict = (): PaymentsResult<never> => ({
  ok: false,
  status: 409,
  code: 'conflict',
  message: 'Payment state cannot accept that transition.'
});

/** Trusted server-only suspension writer; provider verification belongs to the adapter. */
export function createPaymentsRefundSuspensionService(
  options: PaymentsRefundSuspensionServiceOptions
) {
  if (
    !options ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(options.systemActorId)
  )
    throw new TypeError('Payments refund suspension options are invalid.');
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId: options.systemActorId
  });
  const clock = options.clock ?? { now: () => new Date() };
  const repository = options.repository;
  return Object.freeze({
    async suspendRefund(
      input: PaymentsSuspendRefundInput
    ): Promise<PaymentsResult<SuccessfulSuspension>> {
      const value = normalizePaymentsRefundSuspensionInput(input);
      if (!value) return invalid();
      if (typeof repository?.suspendRefund !== 'function') return unavailable();
      try {
        const at = clock.now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime()))
          return unavailable();
        const result = await repository.suspendRefund(
          {
            refundId: value.refundId,
            settlementId: value.settlementId,
            providerKey: value.providerKey,
            providerRefundReference: value.providerRefundReference,
            amountMinor: value.amountMinor,
            currency: value.currency,
            observedState: value.observedState,
            evidenceHash: value.evidenceHash,
            completionRequestId: value.completionRequestId,
            completionEvidenceHash: value.completionEvidenceHash
          },
          {
            action: PAYMENTS_REFUND_SUSPENSION_ACTION,
            entityType: 'payments_refund',
            entityId: value.refundId,
            nextState: 'processing',
            requestId: value.requestId,
            requestHash: createPaymentsRefundSuspensionFingerprint(value),
            correlationId: value.correlationId,
            actor,
            at
          }
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind === 'conflict' || result.kind === 'changed-evidence')
          return conflict();
        if (
          result.kind !== 'applied' &&
          result.kind !== 'replay' &&
          result.kind !== 'unchanged'
        )
          return unavailable();
        const refund = result.refund;
        if (
          !refund ||
          refund.id !== value.refundId ||
          refund.settlementId !== value.settlementId ||
          refund.providerKey !== value.providerKey ||
          (refund.providerRefundReference !== value.providerRefundReference &&
            !(
              result.kind === 'unchanged' &&
              refund.providerRefundReference === undefined
            )) ||
          refund.amountMinor !== value.amountMinor ||
          refund.currency !== value.currency ||
          (refund.state !== 'processing' && result.kind !== 'unchanged') ||
          (result.kind !== 'unchanged' &&
            (!(result.resolvedAt instanceof Date) ||
              !Number.isFinite(result.resolvedAt.getTime()) ||
              result.reversedMinor !== value.amountMinor)) ||
          (result.kind === 'unchanged' &&
            ((refund.state !== 'requested' && refund.state !== 'processing') ||
              result.reversedMinor !== 0))
        )
          return unavailable();
        return {
          ok: true,
          status: 200,
          data: result,
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    }
  });
}
