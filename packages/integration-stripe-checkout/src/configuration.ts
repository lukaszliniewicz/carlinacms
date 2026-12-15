import type { HostedPaymentCollectionPolicy } from '@carlinacms/core/private-domain-capabilities';
import {
  STRIPE_API_VERSION,
  STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS,
  STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS,
  createStripeCheckoutClient,
  normalizeStripeWebhookSecretRing,
  type StripeCheckoutMode,
  type StripeCheckoutSdkClient,
  type StripeWebhookSecretRing
} from './adapter';

const MAX_ENVIRONMENT_VALUE_LENGTH = 4_096;
const RESTRICTED_KEY = /^rk_(?:test|live)_[A-Za-z0-9_-]+$/u;
const WEBHOOK_SECRET = /^whsec_[A-Za-z0-9_-]+$/u;
// eslint-disable-next-line no-control-regex -- Intentional C0 and DEL rejection in Stripe Checkout field labels.
const LABEL = /^[^\u0000-\u001f\u007f]{1,250}$/u;

/** The environment shape the composition passes to every contribution. */
type Environment = Readonly<Record<string, string | undefined>>;

/** The provider's hosted payment pages; a fact about Stripe Checkout itself. */
export const STRIPE_CHECKOUT_ORIGINS = Object.freeze([
  'https://checkout.stripe.com'
] as const);

export interface StripeCheckoutConfiguration {
  readonly apiVersion: typeof STRIPE_API_VERSION;
  readonly mode: StripeCheckoutMode;
  /** Package-created, mode-bound SDK client; never serialize or expose it. */
  readonly stripe: StripeCheckoutSdkClient;
  readonly webhookSecretRing: StripeWebhookSecretRing;
  /** Fixed bounded retention for normalized restricted webhook evidence. */
  readonly webhookRetentionSeconds: 604800;
  readonly allowedCheckoutOrigins: readonly ['https://checkout.stripe.com'];
  readonly allowedReturnOrigins: readonly string[];
  /**
   * Controller-owned payment hold duration; distinct from the offer hold and
   * long enough to cover every required-to-confirm due-by rule used here.
   */
  readonly paymentHoldDurationSeconds: number;
  /** The hosted-online policy an owner domain issues collection against. */
  readonly collectionPolicy: HostedPaymentCollectionPolicy;
  /** Fixed non-localized bridge; the bridge derives locale from the protected bearer. */
  readonly successUrl: string;
  /** Fixed non-localized bridge; browser/provider query data is never authority. */
  readonly cancelUrl: string;
  readonly productLabel: string;
  readonly systemActorId: 'stripe-checkout-collection';
}

function configurationError(message: string): never {
  throw new Error(`Stripe Checkout configuration is invalid: ${message}`);
}

function required(source: Environment, name: string): string {
  const value = source[name];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_ENVIRONMENT_VALUE_LENGTH ||
    value.trim() !== value
  ) {
    configurationError(`${name} must be configured.`);
  }
  return value;
}

function optional(source: Environment, name: string): string | undefined {
  const value = source[name];
  if (value === undefined || value === '') return undefined;
  if (value.length > MAX_ENVIRONMENT_VALUE_LENGTH || value.trim() !== value) {
    configurationError(`${name} is invalid.`);
  }
  return value;
}

function canonicalHttpsUrl(value: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    configurationError(`${name} must be an HTTPS URL.`);
  }
  if (
    parsed.protocol !== 'https:' ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    configurationError(
      `${name} must be an HTTPS URL without credentials, a query, or a fragment.`
    );
  }
  return parsed.href;
}

/**
 * Read credentials only from the site composition. Checkout return pages
 * remain read-only; the mounted webhook receives only this server-side client
 * and endpoint-secret ring. Claimed endpoint secrets are reported to the
 * composition so one key cannot be reused by another domain.
 */
export function readStripeCheckoutConfiguration(
  environment: Environment,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void
): StripeCheckoutConfiguration {
  const mode = required(environment, 'STRIPE_CHECKOUT_MODE');
  if (mode !== 'test' && mode !== 'live') {
    configurationError('STRIPE_CHECKOUT_MODE must be "test" or "live".');
  }
  const restrictedKey = required(
    environment,
    'STRIPE_CHECKOUT_RESTRICTED_API_KEY'
  );
  if (
    !RESTRICTED_KEY.test(restrictedKey) ||
    !restrictedKey.startsWith(`rk_${mode}_`)
  ) {
    configurationError(
      'STRIPE_CHECKOUT_RESTRICTED_API_KEY must be an rk_test_ or rk_live_ key matching STRIPE_CHECKOUT_MODE.'
    );
  }
  const currentEndpointSecret = required(
    environment,
    'STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET'
  );
  const previousEndpointSecret = optional(
    environment,
    'STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET'
  );
  if (
    !WEBHOOK_SECRET.test(currentEndpointSecret) ||
    (previousEndpointSecret !== undefined &&
      !WEBHOOK_SECRET.test(previousEndpointSecret)) ||
    previousEndpointSecret === currentEndpointSecret
  ) {
    configurationError(
      'Stripe webhook secrets must be distinct whsec_ values.'
    );
  }
  const successUrl = canonicalHttpsUrl(
    required(environment, 'STRIPE_CHECKOUT_SUCCESS_URL'),
    'STRIPE_CHECKOUT_SUCCESS_URL'
  );
  const cancelUrl = canonicalHttpsUrl(
    required(environment, 'STRIPE_CHECKOUT_CANCEL_URL'),
    'STRIPE_CHECKOUT_CANCEL_URL'
  );
  const productLabel = required(environment, 'STRIPE_CHECKOUT_PRODUCT_LABEL');
  if (!LABEL.test(productLabel)) {
    configurationError(
      'STRIPE_CHECKOUT_PRODUCT_LABEL must be bounded controller-owned text.'
    );
  }
  const paymentHoldDurationSeconds = Number(
    required(environment, 'STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS')
  );
  if (
    !Number.isSafeInteger(paymentHoldDurationSeconds) ||
    paymentHoldDurationSeconds <
      STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS ||
    paymentHoldDurationSeconds >
      STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS
  ) {
    configurationError(
      `STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS must be an integer between ${STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS} and ${STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS} seconds.`
    );
  }
  const returnOrigins = Object.freeze([
    ...new Set([new URL(successUrl).origin, new URL(cancelUrl).origin])
  ]);
  const collectionPolicy: HostedPaymentCollectionPolicy = Object.freeze({
    method: 'hosted-online',
    policyId: 'stripe-checkout-hosted-online',
    policyVersion: 1,
    paymentHoldDurationSeconds
  });
  claimKeys?.('stripe.webhook', [
    Buffer.from(currentEndpointSecret, 'utf8'),
    ...(previousEndpointSecret === undefined
      ? []
      : [Buffer.from(previousEndpointSecret, 'utf8')])
  ]);
  return Object.freeze({
    apiVersion: STRIPE_API_VERSION,
    mode,
    stripe: createStripeCheckoutClient({
      apiVersion: STRIPE_API_VERSION,
      mode,
      secretKey: restrictedKey
    }),
    webhookSecretRing: normalizeStripeWebhookSecretRing({
      currentEndpointSecret,
      mode,
      ...(previousEndpointSecret === undefined
        ? {}
        : { previousEndpointSecret })
    }),
    webhookRetentionSeconds: 604_800 as const,
    allowedCheckoutOrigins: STRIPE_CHECKOUT_ORIGINS,
    allowedReturnOrigins: returnOrigins,
    paymentHoldDurationSeconds,
    collectionPolicy,
    successUrl,
    cancelUrl,
    productLabel,
    systemActorId: 'stripe-checkout-collection'
  });
}
