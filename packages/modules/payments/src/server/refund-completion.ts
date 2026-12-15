import type {
  PaymentsClock,
  PaymentsCompleteRefundInput,
  PaymentsRepository,
  PaymentsResult,
  PaymentsRefundCompletionResult,
  PaymentsSystemActor
} from './contracts';
import {
  createPaymentsRefundCompletionFingerprint,
  normalizePaymentsRefundCompletionInput,
  PAYMENTS_REFUND_COMPLETION_ACTION
} from './refund-completion-evidence';

export interface PaymentsRefundCompletionServiceOptions {
  readonly repository: PaymentsRepository;
  /** Stable, non-personal identity supplied by trusted installation code. */
  readonly systemActorId: string;
  readonly clock?: PaymentsClock;
}

type SuccessfulCompletion = Extract<
  PaymentsRefundCompletionResult,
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
export function createPaymentsRefundCompletionService(
  options: PaymentsRefundCompletionServiceOptions
) {
  if (
    !options ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(options.systemActorId)
  )
    throw new TypeError('Payments refund completion options are invalid.');
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId: options.systemActorId
  });
  const clock = options.clock ?? { now: () => new Date() };
  const repository = options.repository;
  return Object.freeze({
    async completeRefund(
      input: PaymentsCompleteRefundInput
    ): Promise<PaymentsResult<SuccessfulCompletion>> {
      const value = normalizePaymentsRefundCompletionInput(input);
      if (!value) return invalid();
      if (typeof repository?.completeRefund !== 'function')
        return unavailable();
      try {
        const at = clock.now();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime()))
          return unavailable();
        const result = await repository.completeRefund(
          {
            refundId: value.refundId,
            settlementId: value.settlementId,
            providerKey: value.providerKey,
            providerRefundReference: value.providerRefundReference,
            amountMinor: value.amountMinor,
            currency: value.currency,
            evidenceHash: value.evidenceHash
          },
          {
            action: PAYMENTS_REFUND_COMPLETION_ACTION,
            entityType: 'payments_refund',
            entityId: value.refundId,
            nextState: 'succeeded',
            requestId: value.requestId,
            requestHash: createPaymentsRefundCompletionFingerprint(value),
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
          refund.state !== 'succeeded' ||
          !(result.completedAt instanceof Date) ||
          !Number.isFinite(result.completedAt.getTime())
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
