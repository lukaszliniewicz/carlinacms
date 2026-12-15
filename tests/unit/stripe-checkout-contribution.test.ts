import { describe, expect, it, vi } from 'vitest';

import {
  paymentCollectionCapabilityV2,
  paymentCollectionPolicyCapability,
  paymentProviderAdapterCollection,
  paymentSettlementConsumerCapability,
  type PaymentCollectionRequestV2,
  type PaymentProviderAdapter,
  type PaymentSettlementConsumerContract
} from '@carlinacms/core/private-domain-capabilities';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  composeSite,
  defineContribution,
  provide,
  type SiteComposition,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import {
  STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS,
  STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
} from '../../packages/integration-stripe-checkout/src/adapter';
import { readStripeCheckoutConfiguration } from '../../packages/integration-stripe-checkout/src/configuration';
import { stripeCheckoutContribution } from '../../packages/integration-stripe-checkout/src/contribution';
import { paymentsContribution } from '../../packages/modules/payments/src/server/contribution';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import {
  paymentsProviderBridgeCapability,
  type PaymentsProviderBridge
} from '../../packages/modules/payments/src/server/provider-bridge';

const captured = vi.hoisted(() => ({
  routers: [] as {
    attemptResolution: {
      resolveAttempt(input: unknown): Promise<unknown>;
    };
  }[]
}));

vi.mock(
  '../../packages/modules/payments/src/server/provider-router',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/payments/src/server/provider-router')
      >();
    return {
      ...actual,
      createPaymentProviderRouter: (
        options: Parameters<typeof actual.createPaymentProviderRouter>[0]
      ) => {
        const router = actual.createPaymentProviderRouter(options);
        captured.routers.push(router);
        return router;
      }
    };
  }
);

function stripeEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    STRIPE_CHECKOUT_MODE: 'test',
    STRIPE_CHECKOUT_RESTRICTED_API_KEY: 'rk_test_fixture',
    STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET: 'whsec_current_fixture',
    STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: 'whsec_previous_fixture',
    STRIPE_CHECKOUT_SUCCESS_URL:
      'https://example.test/booking/payment/complete',
    STRIPE_CHECKOUT_CANCEL_URL: 'https://example.test/booking/payment/cancel',
    STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: String(
      STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    ),
    STRIPE_CHECKOUT_PRODUCT_LABEL: 'Reservation payment',
    ...overrides
  };
}

const site = {} as unknown as SiteDefinition;

const settlementConsumer: PaymentSettlementConsumerContract = Object.freeze({
  async consumeSettlement() {
    return Object.freeze({
      ok: false as const,
      error: Object.freeze({
        code: 'unavailable' as const,
        retryable: true,
        correlationId: 'test.settlement-consumer'
      })
    });
  }
});

const settlementContribution = defineContribution({
  id: 'test.settlement-consumer',
  provides: [paymentSettlementConsumerCapability],
  bind: () => ({
    ports: [provide(paymentSettlementConsumerCapability, settlementConsumer)]
  })
});

const bridgeContribution = defineContribution({
  id: 'test.payment-bridge',
  provides: [paymentsProviderBridgeCapability],
  bind: () => ({
    // Disabled hosted payment must never reach the bridge.
    ports: [
      provide(
        paymentsProviderBridgeCapability,
        {} as unknown as PaymentsProviderBridge
      )
    ]
  })
});

const collectionRequest: PaymentCollectionRequestV2 = Object.freeze({
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'stripe-collection-idempotency',
  collectionDeadlineAt: '2026-12-31T00:00:00.000Z',
  correlationId: 'stripe.collection'
});

const stripeRequest = Object.freeze({
  attemptId: '541f448e-e096-4338-8b3f-7c05a183b902',
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  providerKey: 'stripe',
  providerAttemptReference: 'cs_test_contribution',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'stripe-attempt-idempotency',
  correlationId: 'stripe.correlation'
});

function fakeDatabase() {
  const transaction = vi.fn();
  const rows: unknown[] = [];
  const limit = vi.fn(async () => rows);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return {
    database: { transaction, select } as unknown as PaymentsDatabase,
    transaction,
    select,
    rows
  };
}

function compose(
  contributions: readonly SiteContribution<unknown, unknown>[],
  options: {
    readonly database?: () => unknown;
    readonly environment?: () => Record<string, string | undefined>;
  } = {}
): SiteComposition {
  return composeSite({
    site,
    registry: { hasModule: () => true },
    database: options.database ?? (() => fakeDatabase().database),
    contributions,
    ...(options.environment ? { environment: options.environment } : {})
  });
}

describe('Stripe Checkout configuration reader', () => {
  it('accepts only distinct server-only restricted-key and webhook-ring configuration', () => {
    const configuration = readStripeCheckoutConfiguration(stripeEnvironment());
    expect(configuration.mode).toBe('test');
    expect(configuration.stripe.mode).toBe('test');
    expect(configuration.paymentHoldDurationSeconds).toBe(
      STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    );
    expect(configuration.webhookSecretRing).toMatchObject({
      currentEndpointSecret: 'whsec_current_fixture',
      previousEndpointSecret: 'whsec_previous_fixture'
    });
    expect(() =>
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_CHECKOUT_RESTRICTED_API_KEY: 'rk_live_fixture'
        })
      )
    ).toThrow('matching STRIPE_CHECKOUT_MODE');
    expect(() =>
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: 'whsec_current_fixture'
        })
      )
    ).toThrow('distinct whsec_ values');
    expect(() =>
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: String(
            STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS - 1
          )
        })
      )
    ).toThrow('PAYMENT_HOLD_DURATION_SECONDS');
    expect(
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: String(
            STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS
          )
        })
      ).paymentHoldDurationSeconds
    ).toBe(STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS);
    expect(() =>
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: String(
            STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS + 1
          )
        })
      )
    ).toThrow('PAYMENT_HOLD_DURATION_SECONDS');
    expect(() =>
      readStripeCheckoutConfiguration(
        stripeEnvironment({
          STRIPE_CHECKOUT_SUCCESS_URL:
            'https://example.test/booking/payment/complete?session_id={CHECKOUT_SESSION_ID}'
        })
      )
    ).toThrow('without credentials, a query, or a fragment');
  });

  it('returns the hosted collection policy with its keys in order', () => {
    const configuration = readStripeCheckoutConfiguration(stripeEnvironment());
    expect(Object.keys(configuration.collectionPolicy)).toEqual([
      'method',
      'policyId',
      'policyVersion',
      'paymentHoldDurationSeconds'
    ]);
    expect(configuration.collectionPolicy).toEqual({
      method: 'hosted-online',
      policyId: 'stripe-checkout-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds:
        STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    });
    expect(Object.isFrozen(configuration.collectionPolicy)).toBe(true);
  });

  it('claims the webhook endpoint secrets as one key domain', () => {
    const claimKeys =
      vi.fn<(domain: string, keys: readonly Uint8Array[]) => void>();
    readStripeCheckoutConfiguration(stripeEnvironment(), claimKeys);
    expect(claimKeys).toHaveBeenCalledTimes(1);
    const [domain, keys] = claimKeys.mock.calls[0];
    expect(domain).toBe('stripe.webhook');
    expect(keys.map((key) => Buffer.from(key).toString('utf8'))).toEqual([
      'whsec_current_fixture',
      'whsec_previous_fixture'
    ]);

    const currentOnly =
      vi.fn<(domain: string, keys: readonly Uint8Array[]) => void>();
    readStripeCheckoutConfiguration(
      stripeEnvironment({ STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: undefined }),
      currentOnly
    );
    expect(currentOnly.mock.calls[0][1]).toHaveLength(1);
  });
});

describe('Stripe Checkout contribution', () => {
  it('reads no environment variable and registers no side effect when disabled', async () => {
    const reads: string[] = [];
    const environment = new Proxy(stripeEnvironment(), {
      get(target, key, receiver) {
        if (typeof key === 'string') reads.push(key);
        return Reflect.get(target, key, receiver);
      }
    });
    const enabled = vi.fn(() => false);
    const contribution = stripeCheckoutContribution({ enabled });
    const composition = compose([contribution, bridgeContribution], {
      environment: () => environment
    });

    expect(enabled).not.toHaveBeenCalled();
    expect(composition.operations.map((operation) => operation.id)).toContain(
      'stripe.checkout.webhook.receive'
    );

    const services = composition.services(contribution);
    expect(reads).toEqual([]);
    expect(enabled).toHaveBeenCalledTimes(1);
    expect(services.enabled).toBe(false);
    for (const member of [
      () => services.client,
      () => services.mode,
      () => services.webhookSecretRing,
      () => services.webhookRetentionSeconds
    ]) {
      expect(member).toThrow('Online payment provider is unavailable.');
    }

    const collection = composition.container.resolve(
      paymentCollectionCapabilityV2
    );
    await expect(
      collection.initiateCollection(collectionRequest)
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'stripe.collection'
      }
    });
    const policy = composition.container.resolve(
      paymentCollectionPolicyCapability
    );
    expect(policy.readCollectionPolicy()).toBeUndefined();
    expect(policy.readCheckoutOrigins()).toEqual([
      'https://checkout.stripe.com'
    ]);

    const adapters = composition.collect(paymentProviderAdapterCollection);
    expect(adapters).toEqual([{ providerKey: 'stripe' }]);
    expect(adapters[0]).not.toHaveProperty('attemptResolution');
    expect(adapters[0]).not.toHaveProperty('refundExecution');
    expect(composition.collect(durableWorkHandlerCollection)).toHaveLength(1);
  });

  it('composes with Payments and routes a Stripe attempt to the Stripe resolver', async () => {
    const fake = fakeDatabase();
    const stripe = stripeCheckoutContribution({ paymentMethodTypes: ['card'] });
    const payments = paymentsContribution();
    const composition = compose([stripe, payments, settlementContribution], {
      database: () => fake.database,
      environment: () => stripeEnvironment()
    });

    const adapters: readonly PaymentProviderAdapter[] = composition.collect(
      paymentProviderAdapterCollection
    );
    expect(adapters.map((adapter) => adapter.providerKey)).toEqual(['stripe']);
    expect(typeof adapters[0].attemptResolution?.resolveAttempt).toBe(
      'function'
    );
    expect(typeof adapters[0].refundExecution?.executeRefund).toBe('function');

    const services = composition.services(stripe);
    expect(services.enabled).toBe(true);
    expect(services.mode).toBe('test');
    expect(services.webhookSecretRing.currentEndpointSecret).toBe(
      'whsec_current_fixture'
    );
    expect(services.webhookRetentionSeconds).toBe(604_800);
    const policy = composition.container.resolve(
      paymentCollectionPolicyCapability
    );
    expect(policy.readCollectionPolicy()).toEqual({
      method: 'hosted-online',
      policyId: 'stripe-checkout-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds:
        STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    });
    expect(policy.readCheckoutOrigins()).toEqual([
      'https://checkout.stripe.com'
    ]);

    // Binding Payments is what builds the provider router over these adapters.
    expect(composition.services(payments).repository).toBeDefined();

    // The production factories were used with a package-created test-mode
    // client; the Stripe resolver consults the Payments bridge before Stripe.
    const router = captured.routers[captured.routers.length - 1];
    const readsBefore = fake.select.mock.calls.length;
    await expect(
      router.attemptResolution.resolveAttempt(stripeRequest)
    ).resolves.toEqual({ ok: false, code: 'unavailable' });
    expect(fake.select.mock.calls.length).toBe(readsBefore + 1);
    await expect(
      router.attemptResolution.resolveAttempt({
        ...stripeRequest,
        providerKey: 'bank-transfer'
      })
    ).resolves.toEqual({ ok: false, code: 'unavailable' });
    expect(fake.select.mock.calls.length).toBe(readsBefore + 1);
  });
});
