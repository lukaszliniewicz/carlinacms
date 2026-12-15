import { describe, expect, it, vi } from 'vitest';
import type { PaymentsRepository } from '../../packages/modules/payments/src/server/contracts';
import {
  createStripeCheckoutClient,
  createStripeCheckoutRefundExecutionProvider,
  createStripeCheckoutRefundExecutionTestProvider,
  STRIPE_API_VERSION,
  type StripeCheckoutClient
} from '../../packages/integration-stripe-checkout/src/index';

function repository(): PaymentsRepository {
  return {
    claimRefundDispatch: vi.fn(),
    completeRefund: vi.fn(),
    failRefund: vi.fn(),
    suspendRefund: vi.fn(),
    findCollectionAttemptProviderEvidence: vi.fn()
  } as unknown as PaymentsRepository;
}
function client(): StripeCheckoutClient {
  return {
    checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } },
    paymentIntents: { retrieve: vi.fn() },
    refunds: { create: vi.fn(), retrieve: vi.fn(), list: vi.fn() }
  };
}
describe('Stripe refund execution composition', () => {
  it('requires branded mode-bound production SDK and the package pin', () => {
    const stripe = createStripeCheckoutClient({
      secretKey: 'rk_test_fixture',
      mode: 'test',
      apiVersion: STRIPE_API_VERSION
    });
    const options = {
      stripe,
      mode: 'test' as const,
      apiVersion: STRIPE_API_VERSION,
      repository: repository(),
      systemActorId: 'refund-worker'
    };
    expect(
      Object.isFrozen(createStripeCheckoutRefundExecutionProvider(options))
    ).toBe(true);
    for (const bad of [
      { ...options, stripe: client() },
      { ...options, mode: 'live' },
      { ...options, apiVersion: 'old' },
      { ...options, extra: true },
      { ...options, systemActorId: '' },
      { ...options, repository: {} }
    ])
      expect(() =>
        createStripeCheckoutRefundExecutionProvider(bad as typeof options)
      ).toThrow('configuration is invalid');
    expect(options.repository.claimRefundDispatch).not.toHaveBeenCalled();
  });
  it('allows fake clients only in test mode with every required port', () => {
    const options = {
      stripe: client(),
      mode: 'test' as const,
      apiVersion: STRIPE_API_VERSION,
      repository: repository(),
      systemActorId: 'refund-worker'
    };
    expect(
      Object.isFrozen(createStripeCheckoutRefundExecutionTestProvider(options))
    ).toBe(true);
    for (const bad of [
      { ...options, mode: 'live' },
      { ...options, stripe: { ...options.stripe, refunds: undefined } },
      { ...options, stripe: { ...options.stripe, paymentIntents: undefined } },
      {
        ...options,
        repository: { ...options.repository, completeRefund: undefined }
      },
      {
        ...options,
        repository: { ...options.repository, failRefund: undefined }
      },
      {
        ...options,
        repository: { ...options.repository, suspendRefund: undefined }
      }
    ])
      expect(() =>
        createStripeCheckoutRefundExecutionTestProvider(bad as typeof options)
      ).toThrow('configuration is invalid');
  });
});
