import { createStripeRefundExecutionService } from './refund-execution';
import { createStripeAttemptResolutionService } from './attempt-resolution';
import type { PaymentsRepository } from '@carlinacms/module-payments/server/contracts';
import {
  createStripeSessionClosureService,
  type StripeSessionClosureOptions
} from './session-closure';
import { createHash } from 'node:crypto';

import {
  normalizePaymentCollectionRequestV2,
  normalizePaymentCollectionResultV2,
  paymentCollectionCapabilityV2,
  privateDomainBounds,
  type PaymentCollectionContractV2,
  type PaymentCollectionRequestV2,
  type PaymentCollectionResultV2,
  type PaymentAttemptResolutionContract
} from '@carlinacms/domain-contracts';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import Stripe from 'stripe';

import type {
  PaymentsActor,
  PaymentsAttachProviderAttemptReferenceInput,
  PaymentsBeginCollectionInput,
  PaymentsCollectionAttemptRecord,
  PaymentsCollectionAttemptResult,
  PaymentsResult
} from '@carlinacms/module-payments/server/contracts';
import {
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
  type PaymentsReconciliationDeliveryPayload
} from '@carlinacms/module-payments/server/reconciliation-delivery';

/** The only provider key this package may register. */
export const STRIPE_PROVIDER_KEY = 'stripe' as const;
/** Pinned API version for this release of the adapter. */
export const STRIPE_API_VERSION = '2026-12-16.endive' as const;
export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;
export const STRIPE_CHECKOUT_MIN_EXPIRY_SECONDS = 30 * 60;
export const STRIPE_CHECKOUT_MAX_EXPIRY_SECONDS = 24 * 60 * 60;
/**
 * Fixed allowance for the time spent creating a Checkout Session after the
 * deadline preflight. This is deliberately conservative and not installation
 * configurable: a caller cannot safely widen a provider's lower bound.
 */
export const STRIPE_CHECKOUT_CREATION_LATENCY_SAFETY_MARGIN_MS = 5_000;
export const STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS =
  STRIPE_CHECKOUT_MIN_EXPIRY_SECONDS * 1_000 +
  STRIPE_CHECKOUT_CREATION_LATENCY_SAFETY_MARGIN_MS;
/** The smallest whole-second payment hold that can pass the strict preflight. */
export const STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS =
  Math.floor(STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS / 1_000) + 1;
/**
 * Largest whole-second controller hold that is always representable after
 * Stripe's required ceil-to-second expiry conversion. An exact 24-hour hold
 * can exceed the provider limit by up to 999ms when the current clock has a
 * fractional second.
 */
export const STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS =
  STRIPE_CHECKOUT_MAX_EXPIRY_SECONDS - 1;
export const STRIPE_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const SUPPORTED_EVENT_TYPES = Object.freeze([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired'
] as const);
type StripeCheckoutEventType = (typeof SUPPORTED_EVENT_TYPES)[number];

const CONFIG_KEYS = Object.freeze([
  'allowedCheckoutOrigins',
  'allowedReturnOrigins',
  'apiVersion',
  'cancelUrl',
  'clock',
  'description',
  'mode',
  'paymentMethodTypes',
  'payments',
  'productLabel',
  'stripe',
  'successUrl',
  'systemActorId'
] as const);
const CONFIG_REQUIRED_KEYS = Object.freeze([
  'allowedCheckoutOrigins',
  'allowedReturnOrigins',
  'apiVersion',
  'mode',
  'payments',
  'productLabel',
  'stripe',
  'successUrl',
  'systemActorId'
] as const);
const STRIPE_CLIENT_FACTORY_KEYS = Object.freeze([
  'apiVersion',
  'mode',
  'secretKey'
] as const);
const STRIPE_WEBHOOK_SECRET_RING_KEYS = Object.freeze([
  'currentEndpointSecret',
  'mode',
  'previousEndpointSecret'
] as const);

const METADATA_KEYS = Object.freeze([
  'carlinacms_attempt_id',
  'carlinacms_correlation_id',
  'carlinacms_obligation_id'
] as const);
type StripeCheckoutMetadata = Record<(typeof METADATA_KEYS)[number], string>;

type StripeSession = Stripe.Checkout.Session;
type StripePaymentIntent = Stripe.PaymentIntent;

/** The mode is deliberately installation configuration, never a Core request field. */
export type StripeCheckoutMode = 'test' | 'live';
type StripeCheckoutPaymentMethodType = 'card' | 'blik';

const adapterCreatedClients = new WeakSet<object>();
const normalizedWebhookSecretRings = new WeakSet<object>();
/**
 * A successfully verified webhook carries provider-native event data. Keep its
 * trust boundary runtime-private so an operation cannot be invoked with a
 * lookalike `{ event }` object from another server call site.
 */
const verifiedStripeWebhookResults = new WeakSet<object>();

/**
 * The adapter accepts this narrow seam so tests and installation composition do
 * not need to expose the whole Stripe SDK surface to the Core capability.
 */
export interface StripeCheckoutClient {
  readonly checkout: {
    readonly sessions: {
      readonly create: (
        params: Stripe.Checkout.SessionCreateParams,
        options?: { readonly idempotencyKey?: string }
      ) => Promise<StripeSession>;
      readonly retrieve: (id: string) => Promise<StripeSession>;
      readonly expire?: (
        id: string,
        params: Stripe.Checkout.SessionExpireParams,
        options: { readonly idempotencyKey: string }
      ) => Promise<StripeSession>;
    };
  };
  readonly refunds?: {
    readonly create: (
      params: Stripe.RefundCreateParams,
      options: {
        readonly idempotencyKey: string;
        readonly maxNetworkRetries: 0;
      }
    ) => Promise<Stripe.Refund>;
    readonly retrieve: (id: string) => Promise<Stripe.Refund>;
    readonly list: (params: Stripe.RefundListParams) => Promise<{
      readonly object: 'list';
      readonly data: Stripe.Refund[];
      readonly has_more: boolean;
    }>;
  };
  readonly paymentIntents?: {
    readonly retrieve: (id: string) => Promise<StripePaymentIntent>;
  };
  readonly webhooks?: {
    readonly constructEvent: (
      payload: string | Buffer,
      signature: string,
      secret: string,
      tolerance?: number
    ) => Stripe.Event;
  };
  /** Optional diagnostic surface; when present it must match the package pin. */
  readonly apiVersion?: string;
}

export interface StripeCheckoutSdkClient extends StripeCheckoutClient {
  readonly mode: StripeCheckoutMode;
}

export interface StripeCheckoutClientFactoryOptions {
  readonly apiVersion: typeof STRIPE_API_VERSION;
  readonly mode: StripeCheckoutMode;
  /** Stripe restricted mode-specific key (rk_test_ or rk_live_); never returned in results. */
  readonly secretKey: string;
}

export interface StripeWebhookSecretRingInput {
  readonly currentEndpointSecret: string;
  readonly mode: StripeCheckoutMode;
  readonly previousEndpointSecret?: string;
}

export type StripeWebhookSecretRing = StripeWebhookSecretRingInput;

export interface StripePaymentsCollectionService {
  /** Read-only preflight used to distinguish attached replay from new work. */
  readonly findCollectionAttemptByIdempotency: (
    providerKey: string,
    idempotencyKey: string
  ) => Promise<PaymentsCollectionAttemptRecord | null>;
  /** Atomically authorize provider I/O unless collection has been permanently stopped. */
  readonly authorizeCollectionDispatch: (input: {
    readonly attemptId: string;
    readonly obligationId: string;
    readonly providerKey: string;
    readonly idempotencyKey: string;
  }) => Promise<boolean>;
  readonly beginCollection: (
    input: PaymentsBeginCollectionInput,
    actor: PaymentsActor
  ) => Promise<PaymentsResult<PaymentsCollectionAttemptResult>>;
  readonly attachProviderAttemptReference: (
    input: PaymentsAttachProviderAttemptReferenceInput,
    actor: PaymentsActor
  ) => Promise<
    PaymentsResult<{
      readonly kind: 'applied' | 'replay';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }>
  >;
}

export interface StripeCheckoutTestProviderOptions {
  readonly stripe: StripeCheckoutClient;
  readonly payments: StripePaymentsCollectionService;
  readonly mode: StripeCheckoutMode;
  readonly paymentMethodTypes?: readonly StripeCheckoutPaymentMethodType[];
  readonly apiVersion: typeof STRIPE_API_VERSION;
  /** Exact HTTPS origins accepted for provider-hosted Checkout URLs. */
  readonly allowedCheckoutOrigins: readonly string[];
  /** HTTPS origins from which successUrl and cancelUrl may be selected. */
  readonly allowedReturnOrigins: readonly string[];
  readonly successUrl: string;
  readonly cancelUrl?: string;
  /** Fixed installation-owned product text; no request or party data. */
  readonly productLabel: string;
  readonly description?: string;
  readonly systemActorId: string;
  readonly clock?: { readonly now: () => Date };
}

/** Production composition accepts only a client created by this package. */
export type StripeCheckoutProviderOptions = Omit<
  StripeCheckoutTestProviderOptions,
  'stripe'
> & {
  readonly stripe: StripeCheckoutSdkClient;
};

interface NormalizedStripeCheckoutConfig {
  readonly stripe: StripeCheckoutClient;
  readonly payments: StripePaymentsCollectionService;
  readonly mode: StripeCheckoutMode;
  readonly paymentMethodTypes?: readonly StripeCheckoutPaymentMethodType[];
  readonly allowedCheckoutOrigins: readonly string[];
  readonly allowedReturnOrigins: readonly string[];
  readonly successUrl: string;
  readonly cancelUrl?: string;
  readonly productLabel: string;
  readonly description?: string;
  readonly systemActorId: string;
  readonly clock: { readonly now: () => Date };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isObject(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Reflect.ownKeys(value).every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    });
  } catch {
    return false;
  }
}

function onlyKnownKeys(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[]
): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => allowed.includes(key))
  );
}

function normalizePaymentMethodTypes(
  value: unknown
): readonly StripeCheckoutPaymentMethodType[] | null {
  if (!Array.isArray(value)) return null;
  try {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, 'length');
    const length = lengthDescriptor?.value;
    if (
      !lengthDescriptor ||
      lengthDescriptor.get !== undefined ||
      lengthDescriptor.set !== undefined ||
      typeof length !== 'number' ||
      !Number.isInteger(length) ||
      length < 1 ||
      length > 2
    )
      return null;

    const keys = Reflect.ownKeys(value);
    const expectedKeys = new Set<PropertyKey>(['length']);
    for (let index = 0; index < length; index += 1)
      expectedKeys.add(String(index));
    if (
      keys.length !== expectedKeys.size ||
      keys.some((key) => !expectedKeys.has(key))
    )
      return null;

    const normalized: StripeCheckoutPaymentMethodType[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        !descriptor ||
        descriptor.enumerable !== true ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined ||
        (descriptor.value !== 'card' && descriptor.value !== 'blik') ||
        normalized.includes(descriptor.value)
      )
        return null;
      normalized.push(descriptor.value);
    }
    return Object.freeze(normalized);
  } catch {
    return null;
  }
}

function token(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    !/[\u0000-\u001f\u007f]/u.test(value) &&
    TOKEN.test(value)
  );
}

function safeCallable(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === 'function';
}

function read(value: unknown, key: string): unknown {
  try {
    if (!isObject(value)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor &&
      (descriptor.get !== undefined || descriptor.set !== undefined)
    )
      return undefined;
    return value[key];
  } catch {
    return undefined;
  }
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validSystemActorId(value: unknown): value is string {
  return token(value, 120);
}

function validRestrictedSecretKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 512 &&
    /^rk_(?:test|live)_[A-Za-z0-9_-]+$/u.test(value)
  );
}

function keyMatchesMode(key: string, mode: StripeCheckoutMode): boolean {
  return key.startsWith(`rk_${mode}_`);
}

function canonicalHttpsUrl(
  value: unknown,
  origins: ReadonlySet<string>
): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 2048 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname.length > 0 &&
      !url.username &&
      !url.password &&
      !url.hash &&
      origins.has(url.origin)
    );
  } catch {
    return false;
  }
}

function normalizeOrigin(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 255 ||
    value.trim() !== value
  )
    return null;
  try {
    const url = new URL(value);
    if (!(
      url.protocol === 'https:' &&
      (url.origin === value || url.href === value) &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    ))
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

function validLabel(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function validClock(value: unknown): value is { readonly now: () => Date } {
  return isPlainRecord(value) && safeCallable(value.now);
}

function validateStripeClient(value: unknown): value is StripeCheckoutClient {
  const checkout = read(value, 'checkout');
  const sessions = read(checkout, 'sessions');
  if (
    !safeCallable(read(sessions, 'create')) ||
    !safeCallable(read(sessions, 'retrieve')) ||
    (read(sessions, 'expire') !== undefined &&
      !safeCallable(read(sessions, 'expire')))
  )
    return false;
  const paymentIntents = read(value, 'paymentIntents');
  if (
    paymentIntents !== undefined &&
    (!isObject(paymentIntents) ||
      !safeCallable(read(paymentIntents, 'retrieve')))
  )
    return false;
  const webhooks = read(value, 'webhooks');
  if (
    webhooks !== undefined &&
    (!isObject(webhooks) || !safeCallable(read(webhooks, 'constructEvent')))
  )
    return false;
  const apiVersion = read(value, 'apiVersion');
  return apiVersion === undefined || apiVersion === STRIPE_API_VERSION;
}

function isAdapterCreatedClient(
  value: unknown
): value is StripeCheckoutSdkClient {
  try {
    return (
      isObject(value) &&
      adapterCreatedClients.has(value) &&
      validateStripeClient(value) &&
      (read(value, 'mode') === 'test' || read(value, 'mode') === 'live')
    );
  } catch {
    return false;
  }
}

/**
 * Construct the only production Stripe client this package accepts as
 * adapter-bound. The key prefix is checked before the SDK constructor runs.
 */
export function createStripeCheckoutClient(
  options: StripeCheckoutClientFactoryOptions
): StripeCheckoutSdkClient {
  if (
    !onlyKnownKeys(
      options,
      STRIPE_CLIENT_FACTORY_KEYS,
      STRIPE_CLIENT_FACTORY_KEYS
    ) ||
    Stripe.API_VERSION !== STRIPE_API_VERSION ||
    options.apiVersion !== STRIPE_API_VERSION ||
    (options.mode !== 'test' && options.mode !== 'live') ||
    !validRestrictedSecretKey(options.secretKey) ||
    !keyMatchesMode(options.secretKey, options.mode)
  ) {
    throw new Error('Stripe Checkout client configuration is invalid.');
  }
  try {
    const client = new Stripe(options.secretKey, {
      apiVersion: STRIPE_API_VERSION
    });
    Object.defineProperties(client, {
      apiVersion: {
        value: STRIPE_API_VERSION,
        enumerable: false,
        writable: false,
        configurable: false
      },
      mode: {
        value: options.mode,
        enumerable: false,
        writable: false,
        configurable: false
      }
    });
    adapterCreatedClients.add(client);
    return client as unknown as StripeCheckoutSdkClient;
  } catch {
    throw new Error('Stripe Checkout client configuration is invalid.');
  }
}

/**
 * Explicit SDK-factory alias for installations that name the provider client.
 * @alias createStripeCheckoutClient
 */
export const createStripeCheckoutSdkClient = createStripeCheckoutClient;
/** @alias createStripeCheckoutClient */
export const createStripeClient = createStripeCheckoutClient;

function validatePaymentsService(
  value: unknown
): value is StripePaymentsCollectionService {
  return (
    isPlainRecord(value) &&
    safeCallable(value.findCollectionAttemptByIdempotency) &&
    safeCallable(value.authorizeCollectionDispatch) &&
    safeCallable(value.beginCollection) &&
    safeCallable(value.attachProviderAttemptReference)
  );
}

function normalizeConfig(
  options: StripeCheckoutTestProviderOptions,
  requireAdapterClient: boolean
): NormalizedStripeCheckoutConfig {
  const paymentMethodTypesInput = read(options, 'paymentMethodTypes');
  const paymentMethodTypes =
    paymentMethodTypesInput === undefined
      ? undefined
      : normalizePaymentMethodTypes(paymentMethodTypesInput);
  if (
    !onlyKnownKeys(options, CONFIG_KEYS, CONFIG_REQUIRED_KEYS) ||
    paymentMethodTypes === null ||
    !validateStripeClient(options.stripe) ||
    !validatePaymentsService(options.payments) ||
    (options.mode !== 'test' && options.mode !== 'live') ||
    options.apiVersion !== STRIPE_API_VERSION ||
    (requireAdapterClient &&
      (!isAdapterCreatedClient(options.stripe) ||
        read(options.stripe, 'mode') !== options.mode)) ||
    !Array.isArray(options.allowedCheckoutOrigins) ||
    options.allowedCheckoutOrigins.length === 0 ||
    options.allowedCheckoutOrigins.some(
      (origin) => normalizeOrigin(origin) === null
    ) ||
    !Array.isArray(options.allowedReturnOrigins) ||
    options.allowedReturnOrigins.length === 0 ||
    options.allowedReturnOrigins.some(
      (origin) => normalizeOrigin(origin) === null
    ) ||
    !validLabel(options.productLabel, 250) ||
    (options.description !== undefined &&
      !validLabel(options.description, 500)) ||
    !validSystemActorId(options.systemActorId) ||
    (options.cancelUrl !== undefined &&
      typeof options.cancelUrl !== 'string') ||
    (options.clock !== undefined && !validClock(options.clock))
  ) {
    throw new Error('Stripe Checkout adapter configuration is invalid.');
  }
  const checkoutOrigins = Object.freeze([
    ...new Set(
      options.allowedCheckoutOrigins.map(
        (origin) => normalizeOrigin(origin) as string
      )
    )
  ]);
  const returnOrigins = new Set(
    options.allowedReturnOrigins.map(
      (origin) => normalizeOrigin(origin) as string
    )
  );
  if (
    !canonicalHttpsUrl(options.successUrl, returnOrigins) ||
    (options.cancelUrl !== undefined &&
      !canonicalHttpsUrl(options.cancelUrl, returnOrigins))
  ) {
    throw new Error('Stripe Checkout adapter configuration is invalid.');
  }
  const clock = options.clock ?? { now: () => new Date() };
  return Object.freeze({
    stripe: options.stripe,
    payments: options.payments,
    mode: options.mode,
    ...(paymentMethodTypes === undefined ? {} : { paymentMethodTypes }),
    allowedCheckoutOrigins: checkoutOrigins,
    allowedReturnOrigins: Object.freeze([...returnOrigins]),
    successUrl: options.successUrl,
    ...(options.cancelUrl === undefined
      ? {}
      : { cancelUrl: options.cancelUrl }),
    productLabel: options.productLabel,
    ...(options.description === undefined
      ? {}
      : { description: options.description }),
    systemActorId: options.systemActorId,
    clock
  });
}

function correlationFor(value: unknown): string {
  const correlationId = read(value, 'correlationId');
  return typeof correlationId === 'string' &&
    correlationId.length > 0 &&
    correlationId.length <= privateDomainBounds.correlationIdCharacters &&
    correlationId.trim() === correlationId &&
    TOKEN.test(correlationId)
    ? correlationId
    : 'invalid-input';
}

function collectionError(
  correlationId: string,
  code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable',
  retryable = code === 'unavailable'
): PaymentCollectionResultV2 {
  return normalizePaymentCollectionResultV2({
    ok: false,
    error: { code, retryable, correlationId }
  });
}

function mapPaymentsError(
  result: PaymentsResult<unknown>,
  correlationId: string
): PaymentCollectionResultV2 {
  if (result.ok) return collectionError(correlationId, 'unavailable');
  const code =
    result.status === 400
      ? 'invalid-input'
      : result.status === 404
        ? 'not-found'
        : result.status === 409
          ? 'conflict'
          : 'unavailable';
  return collectionError(correlationId, code);
}

function requestIdentity(
  request: PaymentCollectionRequestV2,
  purpose: string,
  attemptId?: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        purpose,
        request.obligationId,
        request.amountMinor,
        request.currency,
        request.idempotencyKey,
        request.collectionDeadlineAt,
        request.correlationId,
        attemptId ?? null
      ]),
      'utf8'
    )
    .digest('hex');
  return `stripe-${purpose}-${digest}`;
}

function opaqueClientReference(
  request: PaymentCollectionRequestV2,
  attemptId: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-client-reference-v1',
        request.idempotencyKey,
        attemptId
      ]),
      'utf8'
    )
    .digest('base64url');
  return `cc_${digest}`.slice(0, 96);
}

function expectedExpiration(deadline: string, now: Date): number | null {
  const deadlineAt = new Date(deadline);
  if (
    !Number.isFinite(deadlineAt.getTime()) ||
    !validDate(now) ||
    deadlineAt.getTime() <= now.getTime()
  )
    return null;
  return Math.ceil(deadlineAt.getTime() / 1000);
}

function deadlineRepresentableByNewSession(
  deadline: string,
  expiration: number,
  now: Date
): boolean {
  const deadlineAt = new Date(deadline);
  if (
    !Number.isSafeInteger(expiration) ||
    !validDate(now) ||
    !Number.isFinite(deadlineAt.getTime())
  )
    return false;
  // Check the exact Booking deadline in milliseconds. Comparing ceil(deadline)
  // to floor(now) can overstate the remaining time by almost two seconds at
  // the provider's lower bound and poison the local replay window.
  const deadlineRemainingMs = deadlineAt.getTime() - now.getTime();
  if (deadlineRemainingMs <= STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS)
    return false;
  // Stripe still receives an integer-second expiry. Keep the rounded provider
  // expiry within its upper bound as well.
  const providerRemainingMs = expiration * 1_000 - now.getTime();
  return providerRemainingMs <= STRIPE_CHECKOUT_MAX_EXPIRY_SECONDS * 1_000;
}

function expectedMetadata(
  request: PaymentCollectionRequestV2,
  attemptId: string
): StripeCheckoutMetadata {
  return Object.freeze({
    carlinacms_attempt_id: attemptId,
    carlinacms_correlation_id: request.correlationId,
    carlinacms_obligation_id: request.obligationId
  });
}

function exactMetadata(
  value: unknown,
  expected: StripeCheckoutMetadata
): boolean {
  if (!isPlainRecord(value)) return false;
  const keys = Object.keys(value).sort();
  const expectedKeys = [...METADATA_KEYS].sort();
  return (
    keys.length === expectedKeys.length &&
    keys.every((key, index) => key === expectedKeys[index]) &&
    METADATA_KEYS.every(
      (key) => value[key] === expected[key] && typeof value[key] === 'string'
    )
  );
}

function modeIsLive(mode: StripeCheckoutMode): boolean {
  return mode === 'live';
}

type SessionValidation =
  | { readonly ok: true; readonly session: StripeSession }
  | { readonly ok: false };

function validateSession(
  session: unknown,
  request: PaymentCollectionRequestV2,
  config: NormalizedStripeCheckoutConfig,
  attemptId: string,
  expiration: number,
  expectedClientReference: string,
  metadata: StripeCheckoutMetadata,
  now: Date,
  allowedCheckoutOrigins: readonly string[]
): SessionValidation {
  if (!isObject(session)) return { ok: false };
  const id = read(session, 'id');
  const mode = read(session, 'mode');
  const livemode = read(session, 'livemode');
  const amount = read(session, 'amount_total');
  const currency = read(session, 'currency');
  const clientReference = read(session, 'client_reference_id');
  const sessionMetadata = read(session, 'metadata');
  const expiresAt = read(session, 'expires_at');
  const status = read(session, 'status');
  const url = read(session, 'url');
  const successUrl = read(session, 'success_url');
  const cancelUrl = read(session, 'cancel_url');
  let validUrl = false;
  if (typeof url === 'string') {
    try {
      const parsed = new URL(url);
      validUrl =
        parsed.protocol === 'https:' &&
        parsed.hostname.length > 0 &&
        !parsed.username &&
        !parsed.password &&
        // Stripe supplies an opaque fragment used by its hosted Checkout page.
        allowedCheckoutOrigins.includes(parsed.origin);
    } catch {
      validUrl = false;
    }
  }
  if (
    !token(id, 191) ||
    mode !== 'payment' ||
    livemode !== modeIsLive(config.mode) ||
    amount !== request.amountMinor ||
    currency !== request.currency.toLowerCase() ||
    clientReference !== expectedClientReference ||
    !exactMetadata(sessionMetadata, metadata) ||
    expiresAt !== expiration ||
    typeof expiresAt !== 'number' ||
    expiresAt <= Math.floor(now.getTime() / 1000) ||
    status !== 'open' ||
    !validUrl ||
    successUrl !== config.successUrl ||
    (config.cancelUrl === undefined
      ? cancelUrl != null
      : cancelUrl !== config.cancelUrl) ||
    id !== read(session, 'id')
  ) {
    return { ok: false };
  }
  return { ok: true, session: session as unknown as StripeSession };
}

function createSessionParams(
  request: PaymentCollectionRequestV2,
  config: NormalizedStripeCheckoutConfig,
  attemptId: string,
  expiration: number,
  clientReference: string,
  metadata: StripeCheckoutMetadata
): Stripe.Checkout.SessionCreateParams {
  const productData: Stripe.Checkout.SessionCreateParams.LineItem.PriceData.ProductData =
    {
      name: config.productLabel,
      ...(config.description === undefined
        ? {}
        : { description: config.description })
    };
  return {
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: request.currency.toLowerCase(),
          product_data: productData,
          unit_amount: request.amountMinor
        },
        quantity: 1
      }
    ],
    success_url: config.successUrl,
    ...(config.cancelUrl === undefined ? {} : { cancel_url: config.cancelUrl }),
    expires_at: expiration,
    client_reference_id: clientReference,
    metadata,
    payment_intent_data: { metadata: { ...metadata } },
    ...(config.paymentMethodTypes === undefined
      ? {}
      : { allowed_payment_method_types: [...config.paymentMethodTypes] })
  };
}

function validAttempt(
  value: unknown,
  request: PaymentCollectionRequestV2
): value is PaymentsCollectionAttemptRecord {
  if (!isObject(value)) return false;
  return (
    token(read(value, 'id'), 191) &&
    token(read(value, 'obligationId'), 191) &&
    read(value, 'obligationId') === request.obligationId &&
    read(value, 'providerKey') === STRIPE_PROVIDER_KEY &&
    read(value, 'idempotencyKey') === request.idempotencyKey &&
    read(value, 'amountMinor') === request.amountMinor &&
    read(value, 'currency') === request.currency &&
    (read(value, 'state') === 'created' ||
      read(value, 'state') === 'processing') &&
    (read(value, 'providerAttemptReference') === undefined ||
      token(read(value, 'providerAttemptReference'), 191))
  );
}

async function initiateCollection(
  requestValue: PaymentCollectionRequestV2,
  config: NormalizedStripeCheckoutConfig
): Promise<PaymentCollectionResultV2> {
  const correlationId = correlationFor(requestValue);
  let request: PaymentCollectionRequestV2;
  try {
    request = normalizePaymentCollectionRequestV2(requestValue);
  } catch {
    return collectionError(correlationId, 'invalid-input', false);
  }
  let sessionConfig = config;
  if (config.paymentMethodTypes !== undefined) {
    const eligiblePaymentMethodTypes = config.paymentMethodTypes.filter(
      (method) => method !== 'blik' || request.currency === 'PLN'
    );
    if (eligiblePaymentMethodTypes.length === 0)
      return collectionError(request.correlationId, 'invalid-input', false);
    sessionConfig = Object.freeze({
      ...config,
      paymentMethodTypes: Object.freeze(eligiblePaymentMethodTypes)
    });
  }
  let now: Date;
  try {
    now = config.clock.now();
  } catch {
    return collectionError(request.correlationId, 'unavailable');
  }
  if (!validDate(now))
    return collectionError(request.correlationId, 'unavailable');
  const expiration = expectedExpiration(request.collectionDeadlineAt, now);
  if (expiration === null)
    return collectionError(request.correlationId, 'conflict', false);
  let preflight: PaymentsCollectionAttemptRecord | null;
  try {
    preflight = await config.payments.findCollectionAttemptByIdempotency(
      STRIPE_PROVIDER_KEY,
      request.idempotencyKey
    );
  } catch {
    return collectionError(request.correlationId, 'unavailable');
  }
  if (preflight !== null && !validAttempt(preflight, request)) {
    return collectionError(request.correlationId, 'conflict', false);
  }
  const preflightAttempt = preflight === null ? undefined : preflight;
  const preflightReference = preflightAttempt?.providerAttemptReference;
  const representable = deadlineRepresentableByNewSession(
    request.collectionDeadlineAt,
    expiration,
    now
  );
  // A new local attempt must clear the strict creation preflight before
  // Payments mutates. Existing attempts are different: Stripe idempotency
  // requires retrying the identical create request after an ambiguous POST,
  // even when the deadline is now inside the normal creation boundary.
  if (preflightAttempt === undefined && !representable) {
    return collectionError(request.correlationId, 'conflict', false);
  }
  const actor: PaymentsActor = Object.freeze({
    surface: 'system',
    systemActorId: config.systemActorId
  });
  let attemptId: string;
  let existingReference: string | undefined;
  let beginKind: 'applied' | 'replay' = 'replay';
  if (preflightAttempt) {
    // Do not issue even an idempotent begin mutation for an existing attempt;
    // this keeps recovery of both attached and ambiguous-create attempts
    // independent of the local begin command.
    attemptId = preflightAttempt.id;
    existingReference = preflightReference;
  } else {
    let begin: PaymentsResult<PaymentsCollectionAttemptResult>;
    try {
      begin = await config.payments.beginCollection(
        {
          obligationId: request.obligationId,
          amountMinor: request.amountMinor,
          currency: request.currency,
          providerKey: STRIPE_PROVIDER_KEY,
          idempotencyKey: request.idempotencyKey,
          requestId: requestIdentity(request, 'begin'),
          correlationId: request.correlationId
        },
        actor
      );
    } catch {
      return collectionError(request.correlationId, 'unavailable');
    }
    if (!begin.ok) return mapPaymentsError(begin, request.correlationId);
    const attemptResult = begin.data;
    if (
      (attemptResult.kind !== 'applied' && attemptResult.kind !== 'replay') ||
      !validAttempt(attemptResult.attempt, request)
    ) {
      return collectionError(request.correlationId, 'unavailable');
    }
    const attempt = attemptResult.attempt;
    attemptId = attempt.id;
    existingReference = attempt.providerAttemptReference;
    beginKind = attemptResult.kind;
  }
  let dispatchAuthorized: boolean;
  try {
    const authorization = await config.payments.authorizeCollectionDispatch({
      attemptId,
      obligationId: request.obligationId,
      providerKey: STRIPE_PROVIDER_KEY,
      idempotencyKey: request.idempotencyKey
    });
    if (typeof authorization !== 'boolean') {
      return collectionError(request.correlationId, 'unavailable');
    }
    dispatchAuthorized = authorization;
  } catch {
    return collectionError(request.correlationId, 'unavailable');
  }
  if (!dispatchAuthorized) {
    return collectionError(request.correlationId, 'conflict', false);
  }
  const clientReference = opaqueClientReference(request, attemptId);
  const metadata = expectedMetadata(request, attemptId);
  let session: StripeSession;
  try {
    if (existingReference !== undefined) {
      session =
        await config.stripe.checkout.sessions.retrieve(existingReference);
    } else {
      session = await config.stripe.checkout.sessions.create(
        createSessionParams(
          request,
          sessionConfig,
          attemptId,
          expiration,
          clientReference,
          metadata
        ),
        { idempotencyKey: request.idempotencyKey }
      );
    }
  } catch {
    return collectionError(request.correlationId, 'unavailable');
  }
  const valid = validateSession(
    session,
    request,
    config,
    attemptId,
    expiration,
    clientReference,
    metadata,
    now,
    config.allowedCheckoutOrigins
  );
  if (!valid.ok)
    return collectionError(request.correlationId, 'conflict', false);
  if (
    existingReference !== undefined &&
    read(valid.session, 'id') !== existingReference
  ) {
    return collectionError(request.correlationId, 'conflict', false);
  }
  if (existingReference === undefined) {
    let attached: PaymentsResult<{
      readonly kind: 'applied' | 'replay';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }>;
    try {
      attached = await config.payments.attachProviderAttemptReference(
        {
          attemptId,
          providerKey: STRIPE_PROVIDER_KEY,
          providerAttemptReference: read(valid.session, 'id') as string,
          requestId: requestIdentity(request, 'attach', attemptId),
          correlationId: request.correlationId
        },
        actor
      );
    } catch {
      return collectionError(request.correlationId, 'unavailable');
    }
    if (!attached.ok) return mapPaymentsError(attached, request.correlationId);
    if (
      (attached.data.kind !== 'applied' && attached.data.kind !== 'replay') ||
      !validAttempt(attached.data.attempt, request) ||
      attached.data.attempt.providerAttemptReference !==
        read(valid.session, 'id')
    ) {
      return collectionError(request.correlationId, 'unavailable');
    }
  }
  return normalizePaymentCollectionResultV2({
    ok: true,
    outcome: beginKind === 'replay' ? 'replayed' : 'initiated',
    value: {
      attemptId,
      obligationId: request.obligationId,
      amountMinor: request.amountMinor,
      currency: request.currency,
      collectionDeadlineAt: request.collectionDeadlineAt,
      hostedAction: {
        kind: 'redirect',
        url: read(valid.session, 'url') as string
      },
      correlationId: request.correlationId
    }
  });
}

function stripeCheckoutProvider(
  options: StripeCheckoutTestProviderOptions,
  requireAdapterClient: boolean
): CapabilityProvider<PaymentCollectionContractV2> {
  const config = normalizeConfig(options, requireAdapterClient);
  const value: PaymentCollectionContractV2 = Object.freeze({
    initiateCollection: (request: PaymentCollectionRequestV2) =>
      initiateCollection(request, config)
  });
  return Object.freeze({ capability: paymentCollectionCapabilityV2, value });
}

/** Compose the production server-only provider for Core payments.collection@2. */
export function createStripeCheckoutProvider(
  options: StripeCheckoutProviderOptions
): CapabilityProvider<PaymentCollectionContractV2> {
  return stripeCheckoutProvider(options, true);
}

/**
 * Explicit test seam for a narrow injected fake. Installation composition
 * must use createStripeCheckoutProvider and its package-created SDK client.
 */
export function createStripeCheckoutTestProvider(
  options: StripeCheckoutTestProviderOptions
): CapabilityProvider<PaymentCollectionContractV2> {
  return stripeCheckoutProvider(options, false);
}

export type StripeCheckoutProductionProviderOptions =
  StripeCheckoutProviderOptions;

export function createStripeCheckoutProductionProvider(
  options: StripeCheckoutProductionProviderOptions
): CapabilityProvider<PaymentCollectionContractV2> {
  return createStripeCheckoutProvider(options);
}

/**
 * Explicitly named alias for installations that register providers by port.
 * @alias createStripeCheckoutProvider
 */
export const createStripeCheckoutPaymentCollectionProvider =
  createStripeCheckoutProvider;
/** @alias createStripeCheckoutProvider */
export const createStripeCheckoutAdapter = createStripeCheckoutProvider;

export interface StripeWebhookVerificationOptions {
  readonly stripe: Pick<StripeCheckoutClient, 'webhooks'>;
  readonly payload: string | Uint8Array;
  readonly signature: string;
  /** Normalized, mode-bound secret ring; raw secret strings are not accepted. */
  readonly secretRing: StripeWebhookSecretRing;
  readonly toleranceSeconds?: number;
  readonly maxBodyBytes?: number;
}

export type StripeWebhookVerificationResult =
  | {
      readonly ok: true;
      readonly event: Stripe.Event;
      readonly payloadHash: string;
      readonly secretVersion: 'current' | 'previous';
    }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: 'invalid-input' | 'oversized' | 'invalid-signature';
        readonly retryable: false;
      };
    };

/** The intentionally tiny provider-safe identity projection of verified data. */
export interface StripeVerifiedWebhookIdentity {
  readonly eventId: string;
  readonly eventType: StripeCheckoutEventType;
  /**
   * Domain-separated, bounded guard claim key; provider event IDs stay private.
   * It covers the API version: during a version switch two endpoints can send
   * one event ID with different bodies, and a claim fits one body only.
   */
  readonly idempotencyKey: string;
  readonly secretVersion: 'current' | 'previous';
}

/** Runtime-only guard for adapter-produced signature verification results. */
export function isVerifiedStripeWebhookResult(
  value: unknown
): value is Extract<StripeWebhookVerificationResult, { readonly ok: true }> {
  return (
    typeof value === 'object' &&
    value !== null &&
    verifiedStripeWebhookResults.has(value)
  );
}

/**
 * Exposes just the ingress identity needed by an installation route/audit
 * adapter. It never returns the SDK event, signature, raw bytes, or secrets.
 */
export function stripeVerifiedWebhookIdentity(
  value: unknown
): StripeVerifiedWebhookIdentity | null {
  if (!isVerifiedStripeWebhookResult(value)) return null;
  const fields = eventFields(value.event);
  if (!fields) return null;
  return Object.freeze({
    eventId: fields.id,
    eventType: fields.type,
    idempotencyKey: `stripe-event-${createHash('sha256')
      .update(JSON.stringify([fields.apiVersion, fields.id]), 'utf8')
      .digest('hex')}`,
    secretVersion: value.secretVersion
  });
}

function validSecret(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 'whsec_'.length + 1 &&
    value.length <= 256 &&
    /^whsec_[A-Za-z0-9_-]+$/u.test(value)
  );
}

function validBrandedSecretRing(
  value: unknown
): value is StripeWebhookSecretRing {
  if (!isPlainRecord(value) || !normalizedWebhookSecretRings.has(value))
    return false;
  try {
    const keys = Object.keys(value);
    if (
      keys.length < 2 ||
      keys.length > 3 ||
      !keys.includes('currentEndpointSecret') ||
      !keys.includes('mode') ||
      (keys.length === 3 && !keys.includes('previousEndpointSecret')) ||
      !keys.every((key) =>
        STRIPE_WEBHOOK_SECRET_RING_KEYS.includes(
          key as (typeof STRIPE_WEBHOOK_SECRET_RING_KEYS)[number]
        )
      )
    )
      return false;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor?.get !== undefined || descriptor?.set !== undefined)
        return false;
    }
    return (
      (read(value, 'mode') === 'test' || read(value, 'mode') === 'live') &&
      validSecret(read(value, 'currentEndpointSecret')) &&
      (read(value, 'previousEndpointSecret') === undefined ||
        validSecret(read(value, 'previousEndpointSecret'))) &&
      read(value, 'previousEndpointSecret') !==
        read(value, 'currentEndpointSecret')
    );
  } catch {
    return false;
  }
}

/** Normalize and mode-bind endpoint secrets before signature verification. */
export function normalizeStripeWebhookSecretRing(
  input: StripeWebhookSecretRingInput
): StripeWebhookSecretRing {
  if (
    !onlyKnownKeys(input, STRIPE_WEBHOOK_SECRET_RING_KEYS, [
      'currentEndpointSecret',
      'mode'
    ]) ||
    (input.mode !== 'test' && input.mode !== 'live') ||
    !validSecret(input.currentEndpointSecret) ||
    (input.previousEndpointSecret !== undefined &&
      !validSecret(input.previousEndpointSecret)) ||
    input.previousEndpointSecret === input.currentEndpointSecret
  ) {
    throw new Error('Stripe webhook secret configuration is invalid.');
  }
  const ring: StripeWebhookSecretRing = {
    currentEndpointSecret: input.currentEndpointSecret,
    mode: input.mode,
    ...(input.previousEndpointSecret === undefined
      ? {}
      : { previousEndpointSecret: input.previousEndpointSecret })
  };
  const frozen = Object.freeze(ring);
  normalizedWebhookSecretRings.add(frozen);
  return frozen;
}

/** @alias normalizeStripeWebhookSecretRing */
export const createStripeWebhookSecretRing = normalizeStripeWebhookSecretRing;
/** @alias normalizeStripeWebhookSecretRing */
export const normalizeStripeWebhookSecrets = normalizeStripeWebhookSecretRing;

function rawPayload(value: unknown): string | Buffer | null {
  if (typeof value === 'string') return value;
  if (!(value instanceof Uint8Array)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Uint8Array.prototype && prototype !== Buffer.prototype)
      return null;
    return Buffer.from(value);
  } catch {
    return null;
  }
}

function payloadByteLength(value: string | Buffer): number {
  return typeof value === 'string'
    ? Buffer.byteLength(value, 'utf8')
    : value.byteLength;
}

function hashPayload(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Verify exact raw bytes before any JSON parsing; no provider error is exposed. */
export function verifyStripeWebhookSignature(
  options: StripeWebhookVerificationOptions
): StripeWebhookVerificationResult {
  const payload = rawPayload(options?.payload);
  const maxBodyBytes = options?.maxBodyBytes ?? STRIPE_WEBHOOK_MAX_BODY_BYTES;
  const tolerance =
    options?.toleranceSeconds ?? STRIPE_WEBHOOK_TOLERANCE_SECONDS;
  if (
    !payload ||
    !validBrandedSecretRing(options?.secretRing) ||
    typeof options?.signature !== 'string' ||
    options.signature.length === 0 ||
    options.signature.length > 2048 ||
    // eslint-disable-next-line no-control-regex -- Intentional HTTP signature-header validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(options.signature) ||
    !Number.isSafeInteger(maxBodyBytes) ||
    maxBodyBytes < 1 ||
    maxBodyBytes > 1024 * 1024 ||
    !Number.isSafeInteger(tolerance) ||
    tolerance < 1 ||
    tolerance > STRIPE_WEBHOOK_TOLERANCE_SECONDS ||
    payloadByteLength(payload) > maxBodyBytes ||
    !options?.stripe?.webhooks ||
    !safeCallable(options.stripe.webhooks.constructEvent)
  ) {
    const code: 'oversized' | 'invalid-input' =
      payload &&
      typeof maxBodyBytes === 'number' &&
      Number.isSafeInteger(maxBodyBytes) &&
      payloadByteLength(payload) > maxBodyBytes
        ? 'oversized'
        : 'invalid-input';
    return Object.freeze({
      ok: false,
      error: { code, retryable: false as const }
    });
  }
  const secrets = [
    {
      value: options.secretRing.currentEndpointSecret,
      version: 'current' as const
    },
    ...(options.secretRing.previousEndpointSecret === undefined
      ? []
      : [
          {
            value: options.secretRing.previousEndpointSecret,
            version: 'previous' as const
          }
        ])
  ];
  for (const secret of secrets) {
    try {
      const event = options.stripe.webhooks.constructEvent(
        payload,
        options.signature,
        secret.value,
        tolerance
      );
      const verified = Object.freeze({
        ok: true as const,
        event,
        payloadHash: hashPayload(payload),
        secretVersion: secret.version
      });
      verifiedStripeWebhookResults.add(verified);
      return verified;
    } catch {
      // Signature rotation intentionally has one bounded current/previous pass.
    }
  }
  return Object.freeze({
    ok: false,
    error: { code: 'invalid-signature' as const, retryable: false as const }
  });
}

/** @alias verifyStripeWebhookSignature */
export const verifyStripeWebhook = verifyStripeWebhookSignature;

export interface StripeCheckoutEventNormalizationExpected {
  readonly amountMinor: number;
  readonly currency: string;
  readonly clientReferenceId?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface StripeCheckoutEventNormalizationOptions {
  readonly stripe: Pick<StripeCheckoutClient, 'checkout' | 'paymentIntents'>;
  readonly mode: StripeCheckoutMode;
  readonly payloadHash: string;
  readonly expected?: StripeCheckoutEventNormalizationExpected;
}

export interface StripeDeferredCheckoutEvent {
  readonly providerAttemptReference: string;
  readonly providerEventReference: string;
  readonly eventKind: StripeCheckoutEventType;
  readonly payloadHash: string;
  readonly occurredAt: string;
  readonly reason: 'processing';
}

export type StripeCheckoutEventNormalizationResult =
  | {
      readonly ok: true;
      readonly outcome: 'settled' | 'failed';
      readonly payload: PaymentsReconciliationDeliveryPayload;
    }
  | {
      readonly ok: true;
      readonly outcome: 'deferred';
      readonly value: StripeDeferredCheckoutEvent;
    }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: 'invalid-input' | 'conflict' | 'unavailable';
        readonly retryable: boolean;
      };
    };

function normalizedError(
  code: 'invalid-input' | 'conflict' | 'unavailable'
): StripeCheckoutEventNormalizationResult {
  return Object.freeze({
    ok: false,
    error: { code, retryable: code === 'unavailable' }
  });
}

function supportedEvent(value: unknown): value is StripeCheckoutEventType {
  return (
    typeof value === 'string' &&
    SUPPORTED_EVENT_TYPES.includes(value as StripeCheckoutEventType)
  );
}

function eventFields(value: unknown): {
  readonly id: string;
  readonly type: StripeCheckoutEventType;
  readonly apiVersion: typeof STRIPE_API_VERSION;
  readonly created: number;
  readonly livemode: boolean;
  readonly sessionId: string;
} | null {
  if (!isObject(value)) return null;
  const id = read(value, 'id');
  const type = read(value, 'type');
  const apiVersion = read(value, 'api_version');
  const created = read(value, 'created');
  const livemode = read(value, 'livemode');
  const data = read(value, 'data');
  const object = read(data, 'object');
  const sessionId = read(object, 'id');
  if (
    !token(id, 191) ||
    !supportedEvent(type) ||
    apiVersion !== STRIPE_API_VERSION ||
    !Number.isSafeInteger(created) ||
    (created as number) <= 0 ||
    typeof livemode !== 'boolean' ||
    !token(sessionId, 191)
  )
    return null;
  const occurredAt = new Date((created as number) * 1000);
  if (!Number.isFinite(occurredAt.getTime())) return null;
  return {
    id,
    type,
    apiVersion,
    created: created as number,
    livemode,
    sessionId
  };
}

function paymentIntentId(value: unknown): string | null {
  if (typeof value === 'string') return token(value, 191) ? value : null;
  if (!isObject(value)) return null;
  const id = read(value, 'id');
  return token(id, 191) ? id : null;
}

function validateEventSession(
  session: unknown,
  event: ReturnType<typeof eventFields> extends infer T
    ? Exclude<T, null>
    : never,
  mode: StripeCheckoutMode,
  expected?: StripeCheckoutEventNormalizationExpected
): {
  readonly amountMinor: number;
  readonly currency: string;
  readonly paymentIntentId: string | null;
  readonly status: string;
  readonly paymentStatus: string;
} | null {
  if (
    !isObject(session) ||
    read(session, 'id') !== event.sessionId ||
    read(session, 'mode') !== 'payment' ||
    read(session, 'livemode') !== modeIsLive(mode) ||
    !token(read(session, 'id'), 191) ||
    !Number.isSafeInteger(read(session, 'amount_total')) ||
    (read(session, 'amount_total') as number) <= 0 ||
    typeof read(session, 'currency') !== 'string' ||
    !/^[a-z]{3}$/u.test(read(session, 'currency') as string) ||
    (expected !== undefined &&
      (read(session, 'amount_total') !== expected.amountMinor ||
        read(session, 'currency') !== expected.currency.toLowerCase()))
  )
    return null;
  const metadata = expected?.metadata;
  if (
    metadata !== undefined &&
    !exactMetadata(read(session, 'metadata'), {
      carlinacms_attempt_id: metadata.carlinacms_attempt_id,
      carlinacms_correlation_id: metadata.carlinacms_correlation_id,
      carlinacms_obligation_id: metadata.carlinacms_obligation_id
    })
  )
    return null;
  if (
    expected?.clientReferenceId !== undefined &&
    read(session, 'client_reference_id') !== expected.clientReferenceId
  )
    return null;
  const paymentIntentReference = read(session, 'payment_intent');
  const validatedPaymentIntentId = paymentIntentId(paymentIntentReference);
  if (paymentIntentReference !== null && validatedPaymentIntentId === null)
    return null;
  return {
    amountMinor: read(session, 'amount_total') as number,
    currency: (read(session, 'currency') as string).toUpperCase(),
    paymentIntentId: validatedPaymentIntentId,
    status:
      typeof read(session, 'status') === 'string'
        ? (read(session, 'status') as string)
        : '',
    paymentStatus:
      typeof read(session, 'payment_status') === 'string'
        ? (read(session, 'payment_status') as string)
        : ''
  };
}

function validatePaymentIntent(
  paymentIntent: unknown,
  session: {
    readonly amountMinor: number;
    readonly currency: string;
    readonly paymentIntentId: string | null;
  },
  mode: StripeCheckoutMode
): {
  readonly id: string;
  readonly status: string;
  readonly amountReceived: number;
} | null {
  if (
    !isObject(paymentIntent) ||
    read(paymentIntent, 'id') !== session.paymentIntentId ||
    read(paymentIntent, 'livemode') !== modeIsLive(mode) ||
    read(paymentIntent, 'amount') !== session.amountMinor ||
    read(paymentIntent, 'currency') !== session.currency.toLowerCase() ||
    typeof read(paymentIntent, 'status') !== 'string' ||
    !Number.isSafeInteger(read(paymentIntent, 'amount_received')) ||
    (read(paymentIntent, 'amount_received') as number) < 0 ||
    (read(paymentIntent, 'amount_received') as number) > session.amountMinor
  )
    return null;
  return {
    id: read(paymentIntent, 'id') as string,
    status: read(paymentIntent, 'status') as string,
    amountReceived: read(paymentIntent, 'amount_received') as number
  };
}

/** Normalize one already-verified Stripe event into Payments evidence only. */
export async function normalizeStripeCheckoutEvent(
  event: unknown,
  options: StripeCheckoutEventNormalizationOptions
): Promise<StripeCheckoutEventNormalizationResult> {
  if (
    (options?.mode !== 'test' && options?.mode !== 'live') ||
    !HASH.test(options?.payloadHash ?? '') ||
    !options?.stripe?.checkout?.sessions ||
    !safeCallable(options.stripe.checkout.sessions.retrieve)
  )
    return normalizedError('invalid-input');
  const fields = eventFields(event);
  if (!fields || fields.livemode !== modeIsLive(options.mode))
    return normalizedError('conflict');
  let session: StripeSession;
  try {
    session = await options.stripe.checkout.sessions.retrieve(fields.sessionId);
  } catch {
    return normalizedError('unavailable');
  }
  const sessionEvidence = validateEventSession(
    session,
    fields,
    options.mode,
    options.expected
  );
  if (!sessionEvidence) return normalizedError('conflict');
  let paymentIntent: StripePaymentIntent | null = null;
  if (sessionEvidence.paymentIntentId !== null) {
    if (
      !options.stripe.paymentIntents ||
      !safeCallable(options.stripe.paymentIntents.retrieve)
    )
      return normalizedError('unavailable');
    try {
      paymentIntent = await options.stripe.paymentIntents.retrieve(
        sessionEvidence.paymentIntentId
      );
    } catch {
      return normalizedError('unavailable');
    }
  }
  const currentPayment =
    paymentIntent === null
      ? null
      : validatePaymentIntent(paymentIntent, sessionEvidence, options.mode);
  if (paymentIntent !== null && !currentPayment)
    return normalizedError('conflict');
  const occurredAt = new Date(fields.created * 1000).toISOString();
  const common = {
    contractVersion: PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
    providerKey: STRIPE_PROVIDER_KEY,
    providerAttemptReference: fields.sessionId,
    providerEventReference: fields.id,
    payloadHash: options.payloadHash,
    occurredAt,
    amountMinor: sessionEvidence.amountMinor,
    currency: sessionEvidence.currency
  } as const;
  if (fields.type === 'checkout.session.completed') {
    if (sessionEvidence.status !== 'complete')
      return normalizedError('conflict');
    if (currentPayment?.status === 'processing') {
      return Object.freeze({
        ok: true,
        outcome: 'deferred',
        value: Object.freeze({
          providerAttemptReference: fields.sessionId,
          providerEventReference: fields.id,
          eventKind: fields.type,
          payloadHash: options.payloadHash,
          occurredAt,
          reason: 'processing'
        })
      });
    }
    if (
      sessionEvidence.paymentStatus !== 'paid' ||
      !currentPayment ||
      currentPayment.status !== 'succeeded' ||
      currentPayment.amountReceived !== sessionEvidence.amountMinor
    )
      return normalizedError('conflict');
    return Object.freeze({
      ok: true,
      outcome: 'settled',
      payload: Object.freeze({
        ...common,
        eventKind: 'collection.settled' as const,
        outcome: 'settled',
        providerSettlementReference: currentPayment.id
      })
    });
  }
  if (fields.type === 'checkout.session.async_payment_succeeded') {
    if (
      (sessionEvidence.status !== 'complete' &&
        sessionEvidence.status !== 'open') ||
      sessionEvidence.paymentStatus !== 'paid' ||
      !currentPayment
    )
      return normalizedError('conflict');
    if (currentPayment.status === 'processing') {
      // async_payment_succeeded is the provider's terminal notification. A
      // still-processing read is retryable uncertainty, not a safe no-op:
      // there may be no later event after this one is acknowledged.
      return normalizedError('unavailable');
    }
    if (
      currentPayment.status !== 'succeeded' ||
      currentPayment.amountReceived !== sessionEvidence.amountMinor
    )
      return normalizedError('conflict');
    return Object.freeze({
      ok: true,
      outcome: 'settled',
      payload: Object.freeze({
        ...common,
        eventKind: 'collection.settled' as const,
        outcome: 'settled',
        providerSettlementReference: currentPayment.id
      })
    });
  }
  if (fields.type === 'checkout.session.async_payment_failed') {
    if (
      (sessionEvidence.status !== 'complete' &&
        sessionEvidence.status !== 'open') ||
      sessionEvidence.paymentStatus !== 'unpaid' ||
      !currentPayment ||
      !['requires_payment_method', 'canceled'].includes(
        currentPayment.status
      ) ||
      currentPayment.amountReceived !== 0
    )
      return normalizedError('conflict');
    if (sessionEvidence.status === 'open')
      return normalizedError('unavailable');
    return Object.freeze({
      ok: true,
      outcome: 'failed',
      payload: Object.freeze({
        ...common,
        eventKind: 'collection.failed' as const,
        outcome: 'failed'
      })
    });
  }
  if (
    sessionEvidence.status !== 'expired' ||
    sessionEvidence.paymentStatus !== 'unpaid'
  ) {
    return normalizedError('conflict');
  }
  if (currentPayment !== null) {
    if (
      [
        'processing',
        'requires_capture',
        'requires_action',
        'requires_confirmation',
        'requires_payment_method'
      ].includes(currentPayment.status)
    )
      return normalizedError('unavailable');
    if (
      currentPayment.status !== 'canceled' ||
      currentPayment.amountReceived !== 0
    )
      return normalizedError('conflict');
  }
  return Object.freeze({
    ok: true,
    outcome: 'failed',
    payload: Object.freeze({
      ...common,
      eventKind: 'collection.failed' as const,
      outcome: 'failed'
    })
  });
}

export interface StripeWebhookNormalizationInput extends StripeCheckoutEventNormalizationOptions {
  readonly event: unknown;
}

/** Object-form alias convenient for webhook ingress composition. */
export function normalizeStripeWebhookEvent(
  input: StripeWebhookNormalizationInput
): Promise<StripeCheckoutEventNormalizationResult> {
  return normalizeStripeCheckoutEvent(input.event, input);
}

/** @alias normalizeStripeWebhookEvent */
export const normalizeStripeCheckoutWebhookEvent = normalizeStripeWebhookEvent;

export type { PaymentsReconciliationDeliveryPayload };

export type {
  StripeSessionClosureRequest,
  StripeSessionClosureResult
} from './session-closure';

export interface StripeCheckoutSessionClosureOptions extends StripeSessionClosureOptions {
  readonly apiVersion: typeof STRIPE_API_VERSION;
}

function sessionClosureOptions(
  options: StripeCheckoutSessionClosureOptions,
  production: boolean
): StripeSessionClosureOptions {
  const keys = ['stripe', 'payments', 'mode', 'apiVersion'];
  if (
    !onlyKnownKeys(options, keys, keys) ||
    options.apiVersion !== STRIPE_API_VERSION ||
    !validateStripeClient(options.stripe) ||
    !safeCallable(
      read(read(read(options.stripe, 'checkout'), 'sessions'), 'expire')
    ) ||
    !safeCallable(read(read(options.stripe, 'paymentIntents'), 'retrieve')) ||
    !safeCallable(
      read(options.payments, 'findCollectionAttemptProviderEvidence')
    ) ||
    (production
      ? !isAdapterCreatedClient(options.stripe) ||
        read(options.stripe, 'mode') !== options.mode
      : options.mode !== 'test')
  ) {
    throw new Error('Stripe Checkout closure configuration is invalid.');
  }
  return {
    stripe: options.stripe,
    payments: options.payments,
    mode: options.mode
  };
}

/** Trusted installation-only adapter; observations do not authorize ledger changes. */
export function createStripeCheckoutSessionClosureProvider(
  options: StripeCheckoutSessionClosureOptions & {
    readonly stripe: StripeCheckoutSdkClient;
  }
) {
  return createStripeSessionClosureService(
    sessionClosureOptions(options, true)
  );
}

/** Deterministic fake-client seam; live-mode fake clients are deliberately refused. */
export function createStripeCheckoutSessionClosureTestProvider(
  options: StripeCheckoutSessionClosureOptions
) {
  return createStripeSessionClosureService(
    sessionClosureOptions(options, false)
  );
}

export interface StripeCheckoutRefundExecutionOptions {
  readonly stripe: StripeCheckoutClient;
  readonly mode: StripeCheckoutMode;
  readonly apiVersion: typeof STRIPE_API_VERSION;
  readonly repository: PaymentsRepository;
  readonly systemActorId: string;
}

function refundExecutionOptions(
  options: StripeCheckoutRefundExecutionOptions,
  production: boolean
) {
  const keys = ['stripe', 'mode', 'apiVersion', 'repository', 'systemActorId'];
  if (
    !onlyKnownKeys(options, keys, keys) ||
    options.apiVersion !== STRIPE_API_VERSION ||
    !validateStripeClient(options.stripe) ||
    !safeCallable(read(read(options.stripe, 'paymentIntents'), 'retrieve')) ||
    !['create', 'retrieve', 'list'].every((key) =>
      safeCallable(read(read(options.stripe, 'refunds'), key))
    ) ||
    ![
      'claimRefundDispatch',
      'completeRefund',
      'failRefund',
      'suspendRefund',
      'findCollectionAttemptProviderEvidence'
    ].every((key) => safeCallable(read(options.repository, key))) ||
    typeof options.systemActorId !== 'string' ||
    options.systemActorId.length > 120 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(options.systemActorId) ||
    (production
      ? !isAdapterCreatedClient(options.stripe) ||
        read(options.stripe, 'mode') !== options.mode
      : options.mode !== 'test')
  )
    throw new Error('Stripe Checkout refund configuration is invalid.');
  return {
    stripe: options.stripe,
    mode: options.mode,
    repository: options.repository,
    systemActorId: options.systemActorId
  };
}

/** Trusted server-only executor; persisted claims prevent repeat provider dispatch. */
export function createStripeCheckoutRefundExecutionProvider(
  options: StripeCheckoutRefundExecutionOptions & {
    readonly stripe: StripeCheckoutSdkClient;
  }
) {
  return createStripeRefundExecutionService(
    refundExecutionOptions(options, true)
  );
}

/** Deterministic fake-provider seam, available only in test mode. */
export function createStripeCheckoutRefundExecutionTestProvider(
  options: StripeCheckoutRefundExecutionOptions
) {
  return createStripeRefundExecutionService(
    refundExecutionOptions(options, false)
  );
}

export type { StripeRefundExecutionResult } from './refund-execution';

/** Trusted installation-only provider for terminal Stripe attempt evidence. */
export function createStripeCheckoutAttemptResolutionProvider(
  options: StripeCheckoutSessionClosureOptions & {
    readonly stripe: StripeCheckoutSdkClient;
  }
): PaymentAttemptResolutionContract {
  return createStripeAttemptResolutionService(
    createStripeCheckoutSessionClosureProvider(options)
  );
}

/** Deterministic fake-provider seam for attempt resolution, restricted to test mode. */
export function createStripeCheckoutAttemptResolutionTestProvider(
  options: StripeCheckoutSessionClosureOptions
): PaymentAttemptResolutionContract {
  return createStripeAttemptResolutionService(
    createStripeCheckoutSessionClosureTestProvider(options)
  );
}
