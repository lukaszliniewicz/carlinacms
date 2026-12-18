import {
  defineCapability,
  defineCapabilityCollection
} from '@carlinacms/core/capabilities';
import type { PaymentAttemptResolutionContract } from './payment-collection-resolution';
import type { PaymentRefundExecutionContract } from './payment-cancellation-completion';

/** One installation adapter for exactly one payment provider key. */
export interface PaymentProviderAdapter {
  readonly providerKey: string;
  readonly attemptResolution?: PaymentAttemptResolutionContract;
  readonly refundExecution?: PaymentRefundExecutionContract;
}

/** Providers register the adapter of one provider key each. */
export const paymentProviderAdapterCollection =
  defineCapabilityCollection<PaymentProviderAdapter>({
    id: 'payments.provider-adapter',
    version: 1,
    description: 'Register the adapter of one payment provider key.'
  });

/** The hosted-online collection policy a provider-backed installation owns. */
export interface HostedPaymentCollectionPolicy {
  readonly method: 'hosted-online';
  readonly policyId: string;
  readonly policyVersion: number;
  readonly paymentHoldDurationSeconds: number;
}

/** Read-only access to the installation's hosted collection policy. */
export interface PaymentCollectionPolicySource {
  /** The hosted collection policy, or undefined when hosted payment is off. */
  readCollectionPolicy(): HostedPaymentCollectionPolicy | undefined;
  /** Origins of the provider's hosted payment pages, where a payment redirect may lead. */
  readCheckoutOrigins(): readonly string[];
}

/** Port for the collection policy, so owner modules need no provider import. */
export const paymentCollectionPolicyCapability =
  defineCapability<PaymentCollectionPolicySource>({
    id: 'payments.collection-policy',
    version: 1,
    description: 'Read the hosted payment collection policy.'
  });
