import {
  normalizePaymentObligationCancellationRequest,
  normalizePaymentObligationCancellationResult,
  type PaymentObligationCancellationContract,
  type PaymentObligationCancellationRequest,
  type PaymentObligationCancellationResult
} from '@carlinacms/domain-contracts';
import type { PaymentsSystemActor } from './contracts';
import type { createPaymentsService } from './service';

type CancellationService = Pick<
  ReturnType<typeof createPaymentsService>,
  'cancelObligation'
>;

export interface PaymentsObligationCancellationProviderOptions {
  readonly service: CancellationService;
  /** Stable, non-personal audit identity supplied by trusted installation code. */
  readonly systemActorId: string;
}

type CancellationErrorCode = Extract<
  PaymentObligationCancellationResult,
  { readonly ok: false }
>['error']['code'];

function failure(
  correlationId: string,
  code: CancellationErrorCode
): PaymentObligationCancellationResult {
  return normalizePaymentObligationCancellationResult({
    ok: false,
    error: { code, retryable: code === 'unavailable', correlationId }
  });
}

/**
 * Trusted server bridge to the versioned Core port. This stops one existing
 * obligation only; it neither fences owner provisioning nor completes refunds.
 * Do not mount this provider directly as a public or guest endpoint.
 */
export function createPaymentsObligationCancellationProvider(
  options: PaymentsObligationCancellationProviderOptions
): PaymentObligationCancellationContract {
  const { service, systemActorId } = options;
  if (
    !service ||
    typeof service.cancelObligation !== 'function' ||
    typeof systemActorId !== 'string' ||
    systemActorId.length > 120 ||
    systemActorId.trim() !== systemActorId ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(systemActorId)
  ) {
    throw new TypeError('Payments cancellation provider options are invalid.');
  }
  const actor: PaymentsSystemActor = Object.freeze({
    surface: 'system',
    systemActorId
  });
  return Object.freeze({
    async cancelObligation(request: PaymentObligationCancellationRequest) {
      let normalized: PaymentObligationCancellationRequest;
      try {
        normalized = normalizePaymentObligationCancellationRequest(request);
      } catch {
        return failure('invalid-input', 'invalid-input');
      }
      try {
        const result = await service.cancelObligation(
          {
            obligationId: normalized.obligationId,
            ownerReference: normalized.ownerReference,
            lockVersion: normalized.lockVersion,
            requestId: normalized.idempotencyKey,
            correlationId: normalized.correlationId
          },
          actor
        );
        if (!result.ok) {
          const code = result.code;
          return failure(
            normalized.correlationId,
            code === 'invalid-input' ||
              code === 'conflict' ||
              code === 'not-found'
              ? code
              : // The port's vocabulary has no stale-version code, and a
                // stale lock is a refusal there as it always was.
                code === 'payments.changed_elsewhere'
                ? 'conflict'
                : 'unavailable'
          );
        }
        const obligation = result.data.obligation;
        if (
          result.status !== 200 ||
          typeof result.replayed !== 'boolean' ||
          result.data.kind !== (result.replayed ? 'replay' : 'applied') ||
          obligation.id !== normalized.obligationId ||
          obligation.ownerReference !== normalized.ownerReference ||
          obligation.state !== 'cancelled' ||
          !Number.isSafeInteger(obligation.lockVersion) ||
          obligation.lockVersion > 2_147_483_647 ||
          (result.replayed
            ? obligation.lockVersion < normalized.lockVersion + 1
            : obligation.lockVersion !== normalized.lockVersion + 1)
        ) {
          return failure(normalized.correlationId, 'unavailable');
        }
        return normalizePaymentObligationCancellationResult({
          ok: true,
          outcome: result.replayed ? 'replayed' : 'cancelled',
          proof: {
            ...normalized,
            proofVersion: 'payment-obligation-cancellation-proof-v1',
            state: 'cancelled',
            // The exact audited cancellation happened at this version. Refund
            // completion may have advanced the current ledger row since then.
            cancelledLockVersion: normalized.lockVersion + 1
          }
        });
      } catch {
        return failure(normalized.correlationId, 'unavailable');
      }
    }
  });
}
