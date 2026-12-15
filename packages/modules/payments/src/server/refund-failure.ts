import type {
  PaymentsClock,
  PaymentsFailRefundInput,
  PaymentsRefundFailureResult,
  PaymentsRepository,
  PaymentsResult,
  PaymentsSystemActor
} from './contracts';
import {
  createPaymentsRefundFailureFingerprint,
  normalizePaymentsRefundFailureInput,
  PAYMENTS_REFUND_FAILURE_ACTION
} from './refund-failure-evidence';

export interface PaymentsRefundFailureServiceOptions {
  readonly repository: PaymentsRepository;
  readonly systemActorId: string;
  readonly clock?: PaymentsClock;
}

type SuccessfulFailure = Extract<
  PaymentsRefundFailureResult,
  { readonly kind: 'applied' | 'replay' }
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

/** Trusted server-only receipt writer; provider verification belongs to the adapter. */
export function createPaymentsRefundFailureService(
  options: PaymentsRefundFailureServiceOptions
) {
  if (
    !options ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(options.systemActorId)
  )
    throw new TypeError('Payments refund failure options are invalid.');
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId: options.systemActorId
  });
  const clock = options.clock ?? { now: () => new Date() };
  const repository = options.repository;
  return Object.freeze({
    async failRefund(
      input: PaymentsFailRefundInput
    ): Promise<PaymentsResult<SuccessfulFailure>> {
      const value = normalizePaymentsRefundFailureInput(input);
      if (!value) return invalid();
      if (typeof repository?.failRefund !== 'function') return unavailable();
      try {
        const at = clock.now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime()))
          return unavailable();
        const result = await repository.failRefund(
          {
            refundId: value.refundId,
            settlementId: value.settlementId,
            providerKey: value.providerKey,
            providerRefundReference: value.providerRefundReference,
            amountMinor: value.amountMinor,
            currency: value.currency,
            outcome: value.outcome,
            evidenceHash: value.evidenceHash,
            completionRequestId: value.completionRequestId,
            completionEvidenceHash: value.completionEvidenceHash
          },
          {
            action: PAYMENTS_REFUND_FAILURE_ACTION,
            entityType: 'payments_refund',
            entityId: value.refundId,
            nextState: value.outcome,
            requestId: value.requestId,
            requestHash: createPaymentsRefundFailureFingerprint(value),
            correlationId: value.correlationId,
            actor,
            at
          }
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind === 'conflict' || result.kind === 'changed-evidence')
          return conflict();
        if (result.kind !== 'applied' && result.kind !== 'replay')
          return unavailable();
        const refund = result.refund;
        if (
          !refund ||
          refund.id !== value.refundId ||
          refund.settlementId !== value.settlementId ||
          refund.providerKey !== value.providerKey ||
          refund.providerRefundReference !== value.providerRefundReference ||
          refund.amountMinor !== value.amountMinor ||
          refund.currency !== value.currency ||
          refund.state !== value.outcome ||
          !(result.resolvedAt instanceof Date) ||
          !Number.isFinite(result.resolvedAt.getTime()) ||
          (result.reversedMinor !== 0 &&
            result.reversedMinor !== value.amountMinor)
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
