import type {
  PaymentsClaimRefundDispatchInput,
  PaymentsClock,
  PaymentsRefundDispatchResult,
  PaymentsRepository,
  PaymentsResult,
  PaymentsSystemActor
} from './contracts';
import {
  createPaymentsRefundDispatchFingerprint,
  normalizePaymentsRefundDispatchInput,
  PAYMENTS_REFUND_DISPATCH_ACTION
} from './refund-dispatch-evidence';

export interface PaymentsRefundDispatchServiceOptions {
  readonly repository: PaymentsRepository;
  /** Stable, non-personal identity supplied by trusted installation code. */
  readonly systemActorId: string;
  readonly clock?: PaymentsClock;
}

type SuccessfulDispatch = Extract<
  PaymentsRefundDispatchResult,
  { readonly kind: 'claimed' | 'replay' }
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

function positiveMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
function reference(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    ![...value].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127;
    })
  );
}

/** A server-only gate; the installation adapter owns provider execution. */
export function createPaymentsRefundDispatchService(
  options: PaymentsRefundDispatchServiceOptions
) {
  if (
    !options ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(options.systemActorId)
  )
    throw new TypeError('Payments refund dispatch options are invalid.');
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId: options.systemActorId
  });
  const clock = options.clock ?? { now: () => new Date() };
  const repository = options.repository;
  return Object.freeze({
    async claimRefundDispatch(
      input: PaymentsClaimRefundDispatchInput
    ): Promise<PaymentsResult<SuccessfulDispatch>> {
      const value = normalizePaymentsRefundDispatchInput(input);
      if (!value) return invalid();
      if (typeof repository?.claimRefundDispatch !== 'function')
        return unavailable();
      try {
        const at = clock.now();
        if (!validDate(at)) return unavailable();
        const result = await repository.claimRefundDispatch(
          {
            refundId: value.refundId,
            settlementId: value.settlementId,
            providerKey: value.providerKey,
            executionScope: value.executionScope
          },
          {
            action: PAYMENTS_REFUND_DISPATCH_ACTION,
            entityType: 'payments_refund',
            entityId: value.refundId,
            nextState: 'processing',
            requestId: value.requestId,
            requestHash: createPaymentsRefundDispatchFingerprint(value),
            correlationId: value.correlationId,
            actor,
            at
          }
        );
        if (result.kind === 'not-found') return notFound();
        if (result.kind === 'conflict' || result.kind === 'changed-evidence')
          return conflict();
        if (result.kind !== 'claimed' && result.kind !== 'replay')
          return unavailable();
        const { refund, settlement, attempt, claimedAt } = result;
        const absenceAttested =
          result.kind === 'replay' &&
          result.absenceAttested === true &&
          refund?.state === 'failed' &&
          refund.providerRefundReference === undefined;
        if (
          !refund ||
          refund.id !== value.refundId ||
          refund.settlementId !== value.settlementId ||
          refund.providerKey !== value.providerKey ||
          !positiveMoney(refund.amountMinor) ||
          !/^[A-Z]{3}$/u.test(refund.currency) ||
          (result.kind === 'claimed' && refund.state !== 'processing') ||
          (result.kind === 'replay' &&
            refund.state !== 'processing' &&
            refund.state !== 'succeeded' &&
            refund.state !== 'failed' &&
            refund.state !== 'cancelled') ||
          (result.kind === 'replay' &&
            (refund.state === 'failed' || refund.state === 'cancelled') &&
            refund.providerRefundReference === undefined &&
            !absenceAttested) ||
          (refund.providerRefundReference !== undefined &&
            !reference(refund.providerRefundReference, 191)) ||
          !settlement ||
          settlement.id !== value.settlementId ||
          !UUID_V4.test(settlement.obligationId) ||
          !UUID_V4.test(settlement.attemptId) ||
          !UUID_V4.test(settlement.providerEventId) ||
          settlement.state !== 'settled' ||
          settlement.providerKey !== value.providerKey ||
          settlement.currency !== refund.currency ||
          !positiveMoney(settlement.amountMinor) ||
          refund.amountMinor > settlement.amountMinor ||
          !reference(settlement.providerSettlementReference, 191) ||
          !validDate(settlement.settledAt) ||
          !attempt ||
          attempt.id !== settlement.attemptId ||
          attempt.obligationId !== settlement.obligationId ||
          attempt.providerKey !== value.providerKey ||
          !reference(attempt.idempotencyKey, 128) ||
          (attempt.providerAttemptReference !== undefined &&
            !reference(attempt.providerAttemptReference, 191)) ||
          attempt.currency !== settlement.currency ||
          attempt.amountMinor !== settlement.amountMinor ||
          attempt.state !== 'settled' ||
          !Number.isSafeInteger(attempt.lockVersion) ||
          attempt.lockVersion < 1 ||
          !validDate(claimedAt) ||
          claimedAt < settlement.settledAt
        )
          return unavailable();
        return {
          ok: true,
          status: 200,
          data: {
            kind: result.kind,
            refund: {
              id: refund.id,
              settlementId: refund.settlementId,
              providerKey: refund.providerKey,
              amountMinor: refund.amountMinor,
              currency: refund.currency,
              state: refund.state,
              ...(refund.providerRefundReference === undefined
                ? {}
                : { providerRefundReference: refund.providerRefundReference })
            },
            settlement: {
              id: settlement.id,
              obligationId: settlement.obligationId,
              attemptId: settlement.attemptId,
              providerEventId: settlement.providerEventId,
              providerKey: settlement.providerKey,
              amountMinor: settlement.amountMinor,
              currency: settlement.currency,
              state: settlement.state,
              providerSettlementReference:
                settlement.providerSettlementReference,
              settledAt: new Date(settlement.settledAt.getTime())
            },
            attempt: {
              id: attempt.id,
              obligationId: attempt.obligationId,
              providerKey: attempt.providerKey,
              idempotencyKey: attempt.idempotencyKey,
              amountMinor: attempt.amountMinor,
              currency: attempt.currency,
              state: attempt.state,
              ...(attempt.providerAttemptReference === undefined
                ? {}
                : {
                    providerAttemptReference: attempt.providerAttemptReference
                  }),
              lockVersion: attempt.lockVersion
            },
            claimedAt: new Date(claimedAt.getTime()),
            ...(absenceAttested ? { absenceAttested } : {})
          },
          replayed: result.kind === 'replay'
        };
      } catch {
        return unavailable();
      }
    }
  });
}
