import { defineCapabilityRequirement } from '@carlinacms/core/capabilities';
import {
  normalizePaymentCollectionResultV2,
  paymentCollectionCapabilityV2,
  paymentCollectionPolicyCapability,
  paymentProviderAdapterCollection,
  type PaymentAttemptResolutionContract,
  type PaymentCollectionContractV2,
  type PaymentCollectionRequestV2,
  type PaymentCollectionResultV2,
  type PaymentProviderAdapter,
  type PaymentRefundExecutionContract,
  type PaymentRefundExecutionRequest
} from '@carlinacms/domain-contracts';
import type { PaymentsRepository } from '@carlinacms/module-payments/server/contracts';
import { paymentsProviderBridgeCapability } from '@carlinacms/module-payments/server/provider-bridge';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import {
  defineContribution,
  entry,
  provide,
  type CompositionEnvironment,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import {
  createStripeCheckoutAttemptResolutionProvider,
  createStripeCheckoutProvider,
  createStripeCheckoutRefundExecutionProvider,
  type StripeCheckoutSdkClient,
  type StripeCheckoutMode,
  type StripeWebhookSecretRing
} from './adapter';
import {
  readStripeCheckoutConfiguration,
  STRIPE_CHECKOUT_ORIGINS,
  type StripeCheckoutConfiguration
} from './configuration';
import { createStripeDeferredCheckoutDeliveryHandlerRegistry } from './deferred-delivery';
import { stripeCheckoutCmsModule } from './definition';
import {
  createStripeWebhookOperationRegistrations,
  type StripeWebhookIngressDatabase
} from './webhook-ingress';

/** The provider-hosted methods this adapter offers; installation selected. */
export type StripeCheckoutPaymentMethodType = 'card' | 'blik';

export interface StripeCheckoutContributionOptions {
  /**
   * When false the installation takes no hosted payment: the collection port
   * answers unavailable, Stripe attempts and refunds are unavailable, and no
   * Stripe configuration is read. Defaults to true.
   */
  readonly enabled?:
    boolean | ((environment: CompositionEnvironment) => boolean);
  /**
   * Limits Checkout to these methods. Stripe offers only those that are also
   * enabled in its Dashboard and leaves out the others without an error.
   */
  readonly paymentMethodTypes?: readonly StripeCheckoutPaymentMethodType[];
}

export interface StripeCheckoutServices {
  readonly enabled: boolean;
  /** The four members below throw 'Online payment provider is unavailable.' when disabled. */
  readonly client: StripeCheckoutSdkClient;
  readonly mode: StripeCheckoutMode;
  readonly webhookSecretRing: StripeWebhookSecretRing;
  readonly webhookRetentionSeconds: number;
}

/** What configure hands to bind: no credentials are read while disabled. */
export type StripeCheckoutConfigurationState =
  | Readonly<{ enabled: false }>
  | Readonly<{
      enabled: true;
      configuration: StripeCheckoutConfiguration;
    }>;

/** Neutral capability remains available; disabled hosted collection has no side effects. */
const unavailablePaymentCollectionProvider: CapabilityProvider<PaymentCollectionContractV2> =
  Object.freeze({
    capability: paymentCollectionCapabilityV2,
    value: Object.freeze({
      async initiateCollection(
        request: PaymentCollectionRequestV2
      ): Promise<PaymentCollectionResultV2> {
        return normalizePaymentCollectionResultV2({
          ok: false,
          error: {
            code: 'unavailable',
            retryable: true,
            correlationId: request.correlationId
          }
        });
      }
    })
  });

function unavailableOnlinePayment(): never {
  throw new Error('Online payment provider is unavailable.');
}

/**
 * The Stripe Checkout integration: the hosted collection port, the hosted
 * collection policy, one provider adapter and one durable-work entry. Disabled,
 * it still registers both ports and both entries with no side effect.
 */
export function stripeCheckoutContribution(
  options?: StripeCheckoutContributionOptions
): SiteContribution<StripeCheckoutConfigurationState, StripeCheckoutServices> {
  return defineContribution<
    StripeCheckoutConfigurationState,
    StripeCheckoutServices
  >({
    id: '@carlinacms/integration-stripe-checkout',
    moduleId: stripeCheckoutCmsModule.id,
    provides: [
      paymentCollectionCapabilityV2,
      paymentCollectionPolicyCapability
    ],
    adds: [paymentProviderAdapterCollection, durableWorkHandlerCollection],
    requires: [defineCapabilityRequirement(paymentsProviderBridgeCapability)],
    configure: (context) => {
      const enabled =
        typeof options?.enabled === 'function'
          ? options.enabled(context.environment)
          : (options?.enabled ?? true);
      if (!enabled) return Object.freeze({ enabled: false as const });
      return Object.freeze({
        enabled: true as const,
        configuration: readStripeCheckoutConfiguration(
          context.environment,
          context.claimKeys
        )
      });
    },
    bind: (context) => {
      const durableWork = entry(
        durableWorkHandlerCollection,
        createStripeDeferredCheckoutDeliveryHandlerRegistry()
      );
      if (!context.configuration.enabled) {
        return {
          services: Object.freeze({
            enabled: false,
            get client(): StripeCheckoutSdkClient {
              return unavailableOnlinePayment();
            },
            get mode(): StripeCheckoutMode {
              return unavailableOnlinePayment();
            },
            get webhookSecretRing(): StripeWebhookSecretRing {
              return unavailableOnlinePayment();
            },
            get webhookRetentionSeconds(): number {
              return unavailableOnlinePayment();
            }
          }),
          ports: [
            provide(
              paymentCollectionCapabilityV2,
              unavailablePaymentCollectionProvider.value
            ),
            provide(
              paymentCollectionPolicyCapability,
              Object.freeze({
                readCollectionPolicy: () => undefined,
                readCheckoutOrigins: () => STRIPE_CHECKOUT_ORIGINS
              })
            )
          ],
          entries: [
            entry(
              paymentProviderAdapterCollection,
              Object.freeze({ providerKey: 'stripe' })
            ),
            durableWork
          ]
        };
      }

      const configuration = context.configuration.configuration;
      const bridge = context.port(paymentsProviderBridgeCapability);
      const paymentMethodTypes = options?.paymentMethodTypes;
      // The bridge forwards every repository member the refund executor reads.
      const repository = bridge as unknown as PaymentsRepository;
      const collection = createStripeCheckoutProvider({
        apiVersion: configuration.apiVersion,
        mode: configuration.mode,
        stripe: configuration.stripe,
        allowedCheckoutOrigins: configuration.allowedCheckoutOrigins,
        allowedReturnOrigins: configuration.allowedReturnOrigins,
        successUrl: configuration.successUrl,
        cancelUrl: configuration.cancelUrl,
        productLabel: configuration.productLabel,
        systemActorId: configuration.systemActorId,
        payments: bridge,
        ...(paymentMethodTypes === undefined ? {} : { paymentMethodTypes })
      });
      const attemptResolution: PaymentAttemptResolutionContract =
        createStripeCheckoutAttemptResolutionProvider({
          apiVersion: configuration.apiVersion,
          mode: configuration.mode,
          stripe: configuration.stripe,
          payments: bridge
        });
      const stripeRefundExecution = createStripeCheckoutRefundExecutionProvider(
        {
          apiVersion: configuration.apiVersion,
          mode: configuration.mode,
          stripe: configuration.stripe,
          repository,
          systemActorId: 'booking-cancellation-refund'
        }
      );
      // Typed directly so the result literals keep their contract types.
      const refundExecutionContract: PaymentRefundExecutionContract = {
        async executeRefund(input: PaymentRefundExecutionRequest) {
          const result = await stripeRefundExecution.executeRefund(input);
          if (!result.ok) {
            const { code } = result.error;
            if (code === 'not-found') return { ok: false, code: 'absent' };
            return {
              ok: false,
              code: code === 'unavailable' ? 'unavailable' : 'conflict'
            };
          }
          switch (result.outcome) {
            case 'succeeded':
              return { ok: true };
            case 'pending':
            case 'suspended':
              return { ok: false, code: 'pending' };
            case 'failed':
            case 'cancelled':
              return { ok: false, code: 'failed' };
          }
        }
      };
      const refundExecution = Object.freeze(refundExecutionContract);
      const adapter: PaymentProviderAdapter = Object.freeze({
        providerKey: 'stripe',
        attemptResolution,
        refundExecution
      });
      return {
        services: Object.freeze({
          enabled: true,
          client: configuration.stripe,
          mode: configuration.mode,
          webhookSecretRing: configuration.webhookSecretRing,
          webhookRetentionSeconds: configuration.webhookRetentionSeconds
        }),
        ports: [
          provide(paymentCollectionCapabilityV2, collection.value),
          provide(
            paymentCollectionPolicyCapability,
            Object.freeze({
              readCollectionPolicy: () => configuration.collectionPolicy,
              readCheckoutOrigins: () => STRIPE_CHECKOUT_ORIGINS
            })
          )
        ],
        entries: [entry(paymentProviderAdapterCollection, adapter), durableWork]
      };
    },
    operations: (lazy) => {
      const database: StripeWebhookIngressDatabase = {
        transaction: (callback) =>
          lazy.database<StripeWebhookIngressDatabase>().transaction(callback),
        select: (...args) =>
          lazy.database<StripeWebhookIngressDatabase>().select(...args)
      };
      return createStripeWebhookOperationRegistrations({
        database,
        payments: lazy.port(paymentsProviderBridgeCapability),
        stripe: {
          checkout: {
            sessions: {
              create: (...args) =>
                lazy.resolve().client.checkout.sessions.create(...args),
              retrieve: (...args) =>
                lazy.resolve().client.checkout.sessions.retrieve(...args)
            }
          },
          paymentIntents: {
            retrieve: (...args) =>
              lazy.resolve().client.paymentIntents!.retrieve(...args)
          }
        },
        get mode() {
          return lazy.resolve().mode;
        },
        get retentionSeconds() {
          return lazy.resolve().webhookRetentionSeconds;
        }
      });
    }
  });
}
