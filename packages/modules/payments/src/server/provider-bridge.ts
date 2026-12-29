import { defineCapability } from '@carlinacms/core/capabilities';
import type { PaymentsRepository } from './contracts';
import type { createPaymentsService } from './service';

/** The Payments service an installation composes over its repository. */
export type PaymentsService = ReturnType<typeof createPaymentsService>;

/**
 * The flat Payments surface a payment provider integration reads: the
 * collection service members its factories call, the provider-evidence lookup
 * its webhook ingress needs, and the five repository methods its refund
 * executor claims and settles with. Every member delegates by name.
 */
export interface PaymentsProviderBridge {
  readonly findCollectionAttemptByIdempotency: PaymentsRepository['findCollectionAttemptByIdempotency'];
  readonly authorizeCollectionDispatch: PaymentsRepository['authorizeCollectionDispatch'];
  readonly beginCollection: PaymentsService['beginCollection'];
  readonly attachProviderAttemptReference: PaymentsService['attachProviderAttemptReference'];
  readonly findCollectionAttemptProviderEvidence: PaymentsRepository['findCollectionAttemptProviderEvidence'];
  /** Optional on the repository; the bridge requires it, as the refund executor does. */
  readonly claimRefundDispatch: NonNullable<
    PaymentsRepository['claimRefundDispatch']
  >;
  /** Optional on the repository; the bridge requires it, as the refund executor does. */
  readonly completeRefund: NonNullable<PaymentsRepository['completeRefund']>;
  /** Optional on the repository; the bridge requires it, as the refund executor does. */
  readonly failRefund: NonNullable<PaymentsRepository['failRefund']>;
  /** Optional on the repository; the bridge requires it, as the refund executor does. */
  readonly suspendRefund: NonNullable<PaymentsRepository['suspendRefund']>;
  /** Optional on the repository; the bridge requires it, as the refund executor does. */
  readonly reopenRefund: NonNullable<PaymentsRepository['reopenRefund']>;
}

/** Port for the bridge, so provider packages need no Payments repository. */
export const paymentsProviderBridgeCapability =
  defineCapability<PaymentsProviderBridge>({
    id: 'payments.provider-bridge',
    version: 1,
    description: 'Payments operations a payment provider integration uses.'
  });

/** A repository method the bridge needs, checked when the bridge is built. */
function requiredMethod<T>(method: T | undefined, key: string): T {
  if (typeof method !== 'function') {
    throw new Error(`The Payments repository has no "${key}" method.`);
  }
  return method;
}

/** Compose the bridge over the installation's repository and service. */
export function createPaymentsProviderBridge(options: {
  readonly repository: PaymentsRepository;
  readonly service: PaymentsService;
}): PaymentsProviderBridge {
  const { repository, service } = options;
  const findCollectionAttemptByIdempotency = requiredMethod(
    repository.findCollectionAttemptByIdempotency,
    'findCollectionAttemptByIdempotency'
  );
  const authorizeCollectionDispatch = requiredMethod(
    repository.authorizeCollectionDispatch,
    'authorizeCollectionDispatch'
  );
  const findCollectionAttemptProviderEvidence = requiredMethod(
    repository.findCollectionAttemptProviderEvidence,
    'findCollectionAttemptProviderEvidence'
  );
  const claimRefundDispatch = requiredMethod(
    repository.claimRefundDispatch,
    'claimRefundDispatch'
  );
  const completeRefund = requiredMethod(
    repository.completeRefund,
    'completeRefund'
  );
  const failRefund = requiredMethod(repository.failRefund, 'failRefund');
  const suspendRefund = requiredMethod(
    repository.suspendRefund,
    'suspendRefund'
  );
  const reopenRefund = requiredMethod(repository.reopenRefund, 'reopenRefund');
  // Every member calls with its receiver, as the composition did before.
  const bridge: PaymentsProviderBridge = {
    findCollectionAttemptByIdempotency: (...args) =>
      findCollectionAttemptByIdempotency.apply(repository, args),
    authorizeCollectionDispatch: (...args) =>
      authorizeCollectionDispatch.apply(repository, args),
    beginCollection: (...args) => service.beginCollection(...args),
    attachProviderAttemptReference: (...args) =>
      service.attachProviderAttemptReference(...args),
    findCollectionAttemptProviderEvidence: (...args) =>
      findCollectionAttemptProviderEvidence.apply(repository, args),
    claimRefundDispatch: (...args) =>
      claimRefundDispatch.apply(repository, args),
    completeRefund: (...args) => completeRefund.apply(repository, args),
    failRefund: (...args) => failRefund.apply(repository, args),
    suspendRefund: (...args) => suspendRefund.apply(repository, args),
    reopenRefund: (...args) => reopenRefund.apply(repository, args)
  };
  return Object.freeze(bridge);
}
