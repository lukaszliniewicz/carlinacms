import { describe, expect, it, vi } from 'vitest';
import {
  createStripeCheckoutClient,
  createStripeCheckoutSessionClosureProvider,
  createStripeCheckoutSessionClosureTestProvider,
  STRIPE_API_VERSION,
  type StripeCheckoutClient
} from '../../packages/integration-stripe-checkout/src/index';

const payments = {
  findCollectionAttemptProviderEvidence: vi.fn(async () => null)
};
function fakeClient(): StripeCheckoutClient {
  return {
    checkout: {
      sessions: { create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() }
    },
    paymentIntents: { retrieve: vi.fn() }
  };
}
describe('Stripe session closure composition boundary', () => {
  it('requires a factory-branded, mode-bound production SDK with the package API pin', () => {
    const stripe = createStripeCheckoutClient({
      secretKey: 'rk_test_fixture',
      mode: 'test',
      apiVersion: STRIPE_API_VERSION
    });
    const options = {
      stripe,
      payments,
      mode: 'test' as const,
      apiVersion: STRIPE_API_VERSION
    };
    expect(
      Object.isFrozen(createStripeCheckoutSessionClosureProvider(options))
    ).toBe(true);
    for (const invalid of [
      { ...options, stripe: fakeClient() },
      { ...options, mode: 'live' },
      { ...options, apiVersion: '2024-06-20' },
      { ...options, extra: 'untrusted' }
    ]) {
      expect(() =>
        createStripeCheckoutSessionClosureProvider(invalid as typeof options)
      ).toThrow('configuration is invalid');
    }
    expect(
      payments.findCollectionAttemptProviderEvidence
    ).not.toHaveBeenCalled();
  });
  it('allows the explicit fake-client seam only in test mode with expiry and intent retrieval', () => {
    const options = {
      stripe: fakeClient(),
      payments,
      mode: 'test' as const,
      apiVersion: STRIPE_API_VERSION
    };
    expect(
      Object.isFrozen(createStripeCheckoutSessionClosureTestProvider(options))
    ).toBe(true);
    for (const invalid of [
      { ...options, mode: 'live' },
      { ...options, stripe: { ...options.stripe, paymentIntents: undefined } },
      {
        ...options,
        stripe: {
          ...options.stripe,
          checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } }
        }
      },
      { ...options, payments: {} }
    ]) {
      expect(() =>
        createStripeCheckoutSessionClosureTestProvider(
          invalid as typeof options
        )
      ).toThrow('configuration is invalid');
    }
  });
});
