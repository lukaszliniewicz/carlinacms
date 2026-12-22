import { createHash } from 'node:crypto';

import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import {
  STRIPE_API_VERSION,
  STRIPE_CHECKOUT_MAX_EXPIRY_SECONDS,
  STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS,
  STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS,
  STRIPE_PROVIDER_KEY,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
  createStripeCheckoutClient,
  createStripeCheckoutProductionProvider,
  createStripeCheckoutTestProvider,
  normalizeStripeWebhookSecretRing,
  isVerifiedStripeWebhookResult,
  stripeVerifiedWebhookIdentity,
  normalizeStripeCheckoutEvent,
  verifyStripeWebhookSignature,
  type StripeCheckoutClient,
  type StripeCheckoutTestProviderOptions,
  type StripePaymentsCollectionService
} from '../../packages/integration-stripe-checkout/src/index';
import { planPaymentsReconciliationDelivery } from '../../packages/modules/payments/src/server/reconciliation-delivery';

const now = new Date('2026-08-29T10:00:00.000Z');
const request = {
  obligationId: 'obligation-1',
  amountMinor: 12_345,
  currency: 'PLN',
  idempotencyKey: 'collection-1',
  collectionDeadlineAt: '2026-08-29T11:00:00.000Z',
  correlationId: 'correlation-1'
} as const;

function attempt(providerAttemptReference?: string) {
  return {
    id: 'attempt-1',
    obligationId: request.obligationId,
    providerKey: STRIPE_PROVIDER_KEY,
    idempotencyKey: request.idempotencyKey,
    amountMinor: request.amountMinor,
    currency: request.currency,
    ...(providerAttemptReference === undefined
      ? {}
      : { providerAttemptReference }),
    state:
      providerAttemptReference === undefined
        ? ('created' as const)
        : ('processing' as const),
    lockVersion: 1
  };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cs_test_123',
    mode: 'payment',
    livemode: false,
    amount_total: request.amountMinor,
    currency: 'pln',
    client_reference_id: 'cc_expected',
    metadata: {
      carlinacms_attempt_id: 'attempt-1',
      carlinacms_correlation_id: request.correlationId,
      carlinacms_obligation_id: request.obligationId
    },
    status: 'open',
    payment_status: 'unpaid',
    expires_at: Math.floor(
      new Date(request.collectionDeadlineAt).getTime() / 1000
    ),
    url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    success_url: 'https://example.test/pay/success',
    cancel_url: 'https://example.test/pay/cancel',
    ...overrides
  };
}

function paymentsService(
  currentAttempt?: string,
  beginKind: 'applied' | 'replay' = 'applied'
): StripePaymentsCollectionService {
  return {
    findCollectionAttemptByIdempotency: vi.fn(async () =>
      currentAttempt === undefined ? null : attempt(currentAttempt)
    ),
    authorizeCollectionDispatch: vi.fn(async () => true),
    beginCollection: vi.fn(async () => ({
      ok: true as const,
      status: beginKind === 'applied' ? (201 as const) : (200 as const),
      replayed: beginKind === 'replay',
      data: { kind: beginKind, attempt: attempt(currentAttempt) }
    })),
    attachProviderAttemptReference: vi.fn(async (input) => ({
      ok: true as const,
      status: 200 as const,
      replayed: false,
      data: {
        kind: 'applied' as const,
        attempt: attempt(input.providerAttemptReference)
      }
    }))
  };
}

function stripeClient(
  create: (
    params: Stripe.Checkout.SessionCreateParams,
    options?: { idempotencyKey?: string }
  ) => Promise<unknown>,
  retrieve: (id: string) => Promise<unknown> = async () => session()
): StripeCheckoutClient {
  return {
    checkout: {
      sessions: {
        create:
          create as StripeCheckoutClient['checkout']['sessions']['create'],
        retrieve:
          retrieve as StripeCheckoutClient['checkout']['sessions']['retrieve']
      }
    }
  };
}

function providerOptions(
  stripe: StripeCheckoutClient,
  payments: StripePaymentsCollectionService = paymentsService()
): StripeCheckoutTestProviderOptions {
  return {
    stripe,
    payments,
    mode: 'test',
    apiVersion: STRIPE_API_VERSION,
    allowedCheckoutOrigins: ['https://checkout.stripe.com'],
    allowedReturnOrigins: ['https://example.test'],
    successUrl: 'https://example.test/pay/success',
    cancelUrl: 'https://example.test/pay/cancel',
    productLabel: 'Reservation payment',
    systemActorId: 'stripe-test',
    clock: { now: () => now }
  };
}

function event(
  type: string,
  object: Record<string, unknown>,
  overrides: Record<string, unknown> = {}
) {
  return {
    id: 'evt_test_123',
    object: 'event',
    api_version: STRIPE_API_VERSION,
    type,
    created: Math.floor(now.getTime() / 1000),
    livemode: false,
    data: { object },
    ...overrides
  };
}

describe('Stripe Checkout integration', () => {
  it('creates an exact-version, mode-bound SDK client and rejects mismatched keys before composition', () => {
    const client = createStripeCheckoutClient({
      apiVersion: STRIPE_API_VERSION,
      mode: 'test',
      secretKey: 'rk_test_fixture'
    });
    expect(client.apiVersion).toBe(STRIPE_API_VERSION);
    expect(client.mode).toBe('test');
    expect(() =>
      createStripeCheckoutClient({
        apiVersion: STRIPE_API_VERSION,
        mode: 'live',
        secretKey: 'rk_test_fixture'
      })
    ).toThrow('configuration is invalid');
    expect(() =>
      createStripeCheckoutClient({
        apiVersion: STRIPE_API_VERSION,
        mode: 'test',
        secretKey: 'sk_test_fixture'
      })
    ).toThrow('configuration is invalid');
    expect(() =>
      createStripeCheckoutClient({
        apiVersion: '2024-06-20' as typeof STRIPE_API_VERSION,
        mode: 'test',
        secretKey: 'rk_test_fixture'
      })
    ).toThrow('configuration is invalid');

    const payments = paymentsService();
    expect(() =>
      createStripeCheckoutProductionProvider({
        ...providerOptions(stripeClient(vi.fn()), payments),
        stripe: stripeClient(vi.fn()) as never
      })
    ).toThrow('configuration is invalid');
    expect(payments.beginCollection).not.toHaveBeenCalled();
    expect(() =>
      createStripeCheckoutProductionProvider({
        ...providerOptions(client, payments),
        stripe: client
      })
    ).not.toThrow();
  });

  it('rejects a Payments port without the required collection dispatch gate', () => {
    const client = createStripeCheckoutClient({
      apiVersion: STRIPE_API_VERSION,
      mode: 'test',
      secretKey: 'rk_test_fixture'
    });
    const payments = paymentsService();
    const legacyPayments = Object.fromEntries(
      Object.entries(payments).filter(
        ([key]) => key !== 'authorizeCollectionDispatch'
      )
    ) as unknown as StripePaymentsCollectionService;

    expect(() =>
      createStripeCheckoutProductionProvider({
        ...providerOptions(client, legacyPayments),
        stripe: client
      })
    ).toThrow('configuration is invalid');
    expect(payments.beginCollection).not.toHaveBeenCalled();
  });

  it.each([
    { description: 'an empty list', methods: [] },
    { description: 'a duplicate method', methods: ['card', 'card'] },
    { description: 'an unsupported method', methods: ['p24'] },
    { description: 'more than two methods', methods: ['card', 'blik', 'card'] }
  ])('rejects $description in paymentMethodTypes', ({ methods }) => {
    const options = {
      ...providerOptions(stripeClient(vi.fn())),
      paymentMethodTypes: methods
    } as unknown as StripeCheckoutTestProviderOptions;

    expect(() => createStripeCheckoutTestProvider(options)).toThrow(
      'configuration is invalid'
    );
  });

  it('rejects extra payment method keys and accessor-backed values without invoking getters', () => {
    const arrayGetter = vi.fn(() => 'card');
    const getterMethods: unknown[] = [];
    Object.defineProperty(getterMethods, '0', {
      configurable: true,
      enumerable: true,
      get: arrayGetter
    });
    Object.defineProperty(getterMethods, 'length', { value: 1 });
    const getterArrayOptions = {
      ...providerOptions(stripeClient(vi.fn())),
      paymentMethodTypes: getterMethods
    } as unknown as StripeCheckoutTestProviderOptions;
    expect(() => createStripeCheckoutTestProvider(getterArrayOptions)).toThrow(
      'configuration is invalid'
    );
    expect(arrayGetter).not.toHaveBeenCalled();

    const extraMethods = ['card'];
    Object.defineProperty(extraMethods, 'extra', {
      configurable: true,
      enumerable: true,
      value: 'ignored'
    });
    const extraArrayOptions = {
      ...providerOptions(stripeClient(vi.fn())),
      paymentMethodTypes: extraMethods
    } as unknown as StripeCheckoutTestProviderOptions;
    expect(() => createStripeCheckoutTestProvider(extraArrayOptions)).toThrow(
      'configuration is invalid'
    );

    const getterOptions = providerOptions(stripeClient(vi.fn()));
    const optionGetter = vi.fn(() => ['card']);
    Object.defineProperty(getterOptions, 'paymentMethodTypes', {
      configurable: true,
      enumerable: true,
      get: optionGetter
    });
    expect(() => createStripeCheckoutTestProvider(getterOptions)).toThrow(
      'configuration is invalid'
    );
    expect(optionGetter).not.toHaveBeenCalled();

    const extraOptionOptions = {
      ...providerOptions(stripeClient(vi.fn())),
      paymentMethodTypes: ['card'],
      unexpectedOption: true
    } as unknown as StripeCheckoutTestProviderOptions;
    expect(() => createStripeCheckoutTestProvider(extraOptionOptions)).toThrow(
      'configuration is invalid'
    );
  });

  it.each([
    { path: 'new', existingAttempt: null, beginCalls: 1 },
    { path: 'ambiguous existing', existingAttempt: attempt(), beginCalls: 0 },
    {
      path: 'attached existing',
      existingAttempt: attempt('cs_test_123'),
      beginCalls: 0
    }
  ])(
    'stops $path collection before any Stripe I/O when dispatch is denied',
    async ({ existingAttempt, beginCalls }) => {
      const create = vi.fn(async () => session());
      const retrieve = vi.fn(async () => session());
      const payments = paymentsService();
      vi.mocked(payments.findCollectionAttemptByIdempotency).mockResolvedValue(
        existingAttempt
      );
      vi.mocked(payments.authorizeCollectionDispatch).mockResolvedValue(false);
      const provider = createStripeCheckoutTestProvider(
        providerOptions(stripeClient(create, retrieve), payments)
      );

      expect(await provider.value.initiateCollection(request)).toEqual({
        ok: false,
        error: {
          code: 'conflict',
          retryable: false,
          correlationId: request.correlationId
        }
      });
      expect(payments.authorizeCollectionDispatch).toHaveBeenCalledWith({
        attemptId: 'attempt-1',
        obligationId: request.obligationId,
        providerKey: STRIPE_PROVIDER_KEY,
        idempotencyKey: request.idempotencyKey
      });
      expect(payments.beginCollection).toHaveBeenCalledTimes(beginCalls);
      expect(create).not.toHaveBeenCalled();
      expect(retrieve).not.toHaveBeenCalled();
      expect(payments.attachProviderAttemptReference).not.toHaveBeenCalled();
    }
  );

  it('returns bounded unavailable when collection dispatch authorization throws', async () => {
    const create = vi.fn(async () => session());
    const retrieve = vi.fn(async () => session());
    const payments = paymentsService();
    vi.mocked(payments.authorizeCollectionDispatch).mockRejectedValue(
      new Error('private repository detail')
    );
    const provider = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(create, retrieve), payments)
    );

    expect(await provider.value.initiateCollection(request)).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
    expect(create).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
    expect(payments.attachProviderAttemptReference).not.toHaveBeenCalled();
  });

  it('publishes the pinned provider and sends one idempotent, lowercase Checkout item', async () => {
    const configuredPaymentMethodTypes: ('card' | 'blik')[] = ['card', 'blik'];
    const create = vi.fn(
      async (params: Stripe.Checkout.SessionCreateParams) => {
        expect(params.mode).toBe('payment');
        expect(params.allowed_payment_method_types).toEqual(['card', 'blik']);
        expect(params.line_items).toHaveLength(1);
        expect(params.line_items?.[0]?.quantity).toBe(1);
        expect(params.line_items?.[0]?.price_data?.currency).toBe('pln');
        expect(params.line_items?.[0]?.price_data?.unit_amount).toBe(
          request.amountMinor
        );
        expect(params.metadata).toEqual(params.payment_intent_data?.metadata);
        return session({
          client_reference_id:
            'cc_' +
            createHash('sha256')
              .update(
                JSON.stringify([
                  'stripe-checkout-client-reference-v1',
                  request.idempotencyKey,
                  'attempt-1'
                ])
              )
              .digest('base64url')
              .slice(0, 93),
          expires_at: Math.floor(
            new Date(request.collectionDeadlineAt).getTime() / 1000
          )
        });
      }
    );
    const payments = paymentsService();
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      paymentMethodTypes: configuredPaymentMethodTypes
    });
    configuredPaymentMethodTypes.reverse();
    expect(provider.capability.id).toBe('payments.collection');
    expect(provider.capability.version).toBe(2);
    const result = await provider.value.initiateCollection(request);
    expect(result).toMatchObject({
      ok: true,
      outcome: 'initiated',
      value: { attemptId: 'attempt-1' }
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        success_url: 'https://example.test/pay/success',
        allowed_payment_method_types: ['card', 'blik']
      }),
      { idempotencyKey: request.idempotencyKey }
    );
    expect(create.mock.calls[0]?.[0].allowed_payment_method_types).toEqual([
      'card',
      'blik'
    ]);
    expect(payments.attachProviderAttemptReference).toHaveBeenCalledTimes(1);
  });

  it('omits allowed_payment_method_types when no method preference is configured', async () => {
    const create = vi.fn(async (params: Stripe.Checkout.SessionCreateParams) =>
      session({
        client_reference_id: params.client_reference_id,
        metadata: params.metadata,
        expires_at: params.expires_at
      })
    );
    const provider = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(create))
    );

    expect((await provider.value.initiateCollection(request)).ok).toBe(true);
    const params = create.mock.calls[0]?.[0];
    expect(
      Object.prototype.hasOwnProperty.call(
        params ?? {},
        'allowed_payment_method_types'
      )
    ).toBe(false);
  });

  it('removes BLIK for non-PLN requests while keeping card eligible', async () => {
    const create = vi.fn(async (params: Stripe.Checkout.SessionCreateParams) =>
      session({
        currency: 'eur',
        client_reference_id: params.client_reference_id,
        metadata: params.metadata,
        expires_at: params.expires_at
      })
    );
    const payments = paymentsService();
    vi.mocked(payments.beginCollection).mockImplementation(async (input) => ({
      ok: true as const,
      status: 201 as const,
      replayed: false,
      data: {
        kind: 'applied' as const,
        attempt: { ...attempt(), currency: input.currency }
      }
    }));
    vi.mocked(payments.attachProviderAttemptReference).mockImplementation(
      async (input) => {
        const providerAttemptReference = input.providerAttemptReference;
        if (typeof providerAttemptReference !== 'string')
          throw new Error(
            'Expected a provider attempt reference in this fixture.'
          );
        return {
          ok: true as const,
          status: 200 as const,
          replayed: false,
          data: {
            kind: 'applied' as const,
            attempt: { ...attempt(providerAttemptReference), currency: 'EUR' }
          }
        };
      }
    );
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      paymentMethodTypes: ['card', 'blik']
    });

    expect(
      (await provider.value.initiateCollection({ ...request, currency: 'EUR' }))
        .ok
    ).toBe(true);
    expect(create.mock.calls[0]?.[0].allowed_payment_method_types).toEqual([
      'card'
    ]);
  });

  it('rejects BLIK-only non-PLN requests before payment or provider I/O', async () => {
    const create = vi.fn(async () => session());
    const retrieve = vi.fn(async () => session());
    const payments = paymentsService();
    const clockNow = vi.fn(() => new Date('2026-08-29T10:00:00.000Z'));
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create, retrieve), payments),
      paymentMethodTypes: ['blik'],
      clock: { now: clockNow }
    });

    expect(
      await provider.value.initiateCollection({ ...request, currency: 'EUR' })
    ).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(clockNow).not.toHaveBeenCalled();
    expect(payments.findCollectionAttemptByIdempotency).not.toHaveBeenCalled();
    expect(payments.beginCollection).not.toHaveBeenCalled();
    expect(payments.authorizeCollectionDispatch).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('requires the exact millisecond deadline to clear the lower-bound safety margin before Payments mutation', async () => {
    const boundaryNow = new Date('2026-08-29T10:00:00.137Z');
    const create = vi.fn(async (params: Stripe.Checkout.SessionCreateParams) =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: params.expires_at
      })
    );
    const payments = paymentsService();
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      clock: { now: () => boundaryNow }
    });
    const deadline = (remainingMs: number) =>
      new Date(boundaryNow.getTime() + remainingMs).toISOString();
    const below = await provider.value.initiateCollection({
      ...request,
      collectionDeadlineAt: deadline(
        STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS - 1
      )
    });
    const at = await provider.value.initiateCollection({
      ...request,
      collectionDeadlineAt: deadline(
        STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS
      )
    });
    const above = await provider.value.initiateCollection({
      ...request,
      collectionDeadlineAt: deadline(
        STRIPE_CHECKOUT_MINIMUM_CREATION_REMAINING_MS + 1
      )
    });
    expect(below).toMatchObject({
      ok: false,
      error: { code: 'conflict', retryable: false }
    });
    expect(at).toMatchObject({
      ok: false,
      error: { code: 'conflict', retryable: false }
    });
    expect(above).toMatchObject({ ok: true, outcome: 'initiated' });
    expect(payments.findCollectionAttemptByIdempotency).toHaveBeenCalledTimes(
      3
    );
    expect(payments.beginCollection).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects new Sessions whose deadlines are outside Stripe bounds', async () => {
    const shortRequest = {
      ...request,
      collectionDeadlineAt: '2026-08-29T10:05:00.000Z'
    };
    const longRequest = {
      ...request,
      collectionDeadlineAt: '2026-09-05T10:00:00.000Z'
    };
    const created: Stripe.Checkout.SessionCreateParams[] = [];
    const create = vi.fn(
      async (params: Stripe.Checkout.SessionCreateParams) => {
        created.push(params);
        const expires = params.expires_at as number;
        return session({
          client_reference_id:
            'cc_' +
            createHash('sha256')
              .update(
                JSON.stringify([
                  'stripe-checkout-client-reference-v1',
                  request.idempotencyKey,
                  'attempt-1'
                ])
              )
              .digest('base64url')
              .slice(0, 93),
          expires_at: expires
        });
      }
    );
    const payments = paymentsService();
    const provider = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(create), payments)
    );
    const first = await provider.value.initiateCollection(shortRequest);
    const second = await provider.value.initiateCollection(longRequest);
    expect(first).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(second).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(created).toHaveLength(0);
    expect(payments.findCollectionAttemptByIdempotency).toHaveBeenCalledTimes(
      2
    );
    expect(payments.beginCollection).not.toHaveBeenCalled();
  });

  it('keeps configured whole-second holds inside the rounded provider maximum', async () => {
    const boundaryNow = new Date('2026-08-29T10:00:00.137Z');
    const create = vi.fn(async (params: Stripe.Checkout.SessionCreateParams) =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: params.expires_at
      })
    );
    const payments = paymentsService();
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      clock: { now: () => boundaryNow }
    });
    const deadline = (seconds: number) =>
      new Date(boundaryNow.getTime() + seconds * 1_000).toISOString();
    const safe = await provider.value.initiateCollection({
      ...request,
      collectionDeadlineAt: deadline(
        STRIPE_CHECKOUT_MAXIMUM_PAYMENT_HOLD_DURATION_SECONDS
      )
    });
    const roundedBeyondProviderMaximum =
      await provider.value.initiateCollection({
        ...request,
        idempotencyKey: 'collection-2',
        collectionDeadlineAt: deadline(STRIPE_CHECKOUT_MAX_EXPIRY_SECONDS)
      });
    expect(safe).toMatchObject({ ok: true, outcome: 'initiated' });
    expect(roundedBeyondProviderMaximum).toMatchObject({
      ok: false,
      error: { code: 'conflict', retryable: false }
    });
    expect(payments.beginCollection).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('recovers an attached attempt by retrieval and recovers the create/attach crash window by idempotency', async () => {
    const retrieve = vi.fn(async () =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: Math.floor(
          new Date(request.collectionDeadlineAt).getTime() / 1000
        )
      })
    );
    const attachedPayments = paymentsService('cs_test_123', 'replay');
    const attached = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(vi.fn(), retrieve), attachedPayments)
    );
    const attachedResult = await attached.value.initiateCollection(request);
    expect(attachedResult).toMatchObject({ ok: true, outcome: 'replayed' });
    expect(retrieve).toHaveBeenCalledWith('cs_test_123');
    expect(attachedPayments.beginCollection).not.toHaveBeenCalled();

    const create = vi.fn(
      async (
        _params: Stripe.Checkout.SessionCreateParams,
        _options?: { idempotencyKey?: string }
      ) =>
        session({
          client_reference_id:
            'cc_' +
            createHash('sha256')
              .update(
                JSON.stringify([
                  'stripe-checkout-client-reference-v1',
                  request.idempotencyKey,
                  'attempt-1'
                ])
              )
              .digest('base64url')
              .slice(0, 93),
          expires_at: Math.floor(
            new Date(request.collectionDeadlineAt).getTime() / 1000
          )
        })
    );
    const crashPayments = paymentsService();
    vi.mocked(
      crashPayments.attachProviderAttemptReference
    ).mockResolvedValueOnce({
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'safe'
    });
    const crashProvider = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(create), crashPayments)
    );
    expect((await crashProvider.value.initiateCollection(request)).ok).toBe(
      false
    );
    vi.mocked(crashPayments.beginCollection).mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: { kind: 'replay', attempt: attempt() }
    });
    expect((await crashProvider.value.initiateCollection(request)).ok).toBe(
      true
    );
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][1]).toEqual(create.mock.calls[1][1]);
  });

  it('retrieves an attached open Session inside its final 30 minutes using the exact deadline expiry', async () => {
    const retrieve = vi.fn(async () =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: Math.floor(
          new Date(request.collectionDeadlineAt).getTime() / 1000
        )
      })
    );
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(
        stripeClient(vi.fn(), retrieve),
        paymentsService('cs_test_123', 'replay')
      ),
      clock: { now: () => new Date('2026-08-29T10:40:00.000Z') }
    });
    const result = await provider.value.initiateCollection(request);
    expect(result).toMatchObject({ ok: true, outcome: 'replayed' });
    expect(retrieve).toHaveBeenCalledWith('cs_test_123');
  });

  it('retries the identical create request for an existing unattached attempt inside the final 30 minutes', async () => {
    const create = vi.fn(async () =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: Math.floor(
          new Date(request.collectionDeadlineAt).getTime() / 1000
        )
      })
    );
    const payments = paymentsService(undefined, 'replay');
    vi.mocked(payments.findCollectionAttemptByIdempotency).mockResolvedValue(
      attempt()
    );
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      clock: { now: () => new Date('2026-08-29T10:40:00.000Z') }
    });
    expect(await provider.value.initiateCollection(request)).toMatchObject({
      ok: true,
      outcome: 'replayed'
    });
    expect(payments.findCollectionAttemptByIdempotency).toHaveBeenCalledTimes(
      1
    );
    expect(payments.beginCollection).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        expires_at: Math.floor(
          new Date(request.collectionDeadlineAt).getTime() / 1000
        )
      }),
      { idempotencyKey: request.idempotencyKey }
    );
    expect(payments.attachProviderAttemptReference).toHaveBeenCalledTimes(1);
  });

  it('bounds a failed existing unattached retry without a Payments mutation', async () => {
    const create = vi.fn(async () => {
      throw new Error('Stripe rejected an expired create request');
    });
    const payments = paymentsService(undefined, 'replay');
    vi.mocked(payments.findCollectionAttemptByIdempotency).mockResolvedValue(
      attempt()
    );
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      clock: { now: () => new Date('2026-08-29T10:40:00.000Z') }
    });
    expect(await provider.value.initiateCollection(request)).toMatchObject({
      ok: false,
      error: { code: 'unavailable', retryable: true }
    });
    expect(payments.beginCollection).not.toHaveBeenCalled();
    expect(payments.attachProviderAttemptReference).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('recovers an existing unattached attempt while the exact deadline remains representable', async () => {
    const create = vi.fn(async () =>
      session({
        client_reference_id:
          'cc_' +
          createHash('sha256')
            .update(
              JSON.stringify([
                'stripe-checkout-client-reference-v1',
                request.idempotencyKey,
                'attempt-1'
              ])
            )
            .digest('base64url')
            .slice(0, 93),
        expires_at: Math.floor(
          new Date(request.collectionDeadlineAt).getTime() / 1000
        )
      })
    );
    const payments = paymentsService(undefined, 'replay');
    vi.mocked(payments.findCollectionAttemptByIdempotency).mockResolvedValue(
      attempt()
    );
    const provider = createStripeCheckoutTestProvider({
      ...providerOptions(stripeClient(create), payments),
      clock: { now: () => new Date('2026-08-29T10:00:00.000Z') }
    });
    expect(await provider.value.initiateCollection(request)).toMatchObject({
      ok: true,
      outcome: 'replayed'
    });
    expect(payments.findCollectionAttemptByIdempotency).toHaveBeenCalledTimes(
      1
    );
    expect(payments.beginCollection).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['https://checkout.stripe.com/c/pay/cs_test_123#fidkdWxOYHwnPyd1', true],
    ['https://evil.example.test/c/pay/cs_test_123#fidkdWxOYHwnPyd1', false],
    ['http://checkout.stripe.com/c/pay/cs_test_123#fidkdWxOYHwnPyd1', false],
    [
      'https://user:password@checkout.stripe.com/c/pay/cs_test_123#fidkdWxOYHwnPyd1',
      false
    ]
  ])(
    'validates hosted URL origin and preserves provider fragments: %s',
    async (url, allowed) => {
      const payments = paymentsService();
      const provider = createStripeCheckoutTestProvider(
        providerOptions(
          stripeClient(async (params) =>
            session({
              client_reference_id: params.client_reference_id,
              metadata: params.metadata,
              url
            })
          ),
          payments
        )
      );
      const result = await provider.value.initiateCollection(request);
      expect(result.ok).toBe(allowed);
      if (result.ok)
        expect(result.value.hostedAction).toEqual({ kind: 'redirect', url });
      expect(payments.attachProviderAttemptReference).toHaveBeenCalledTimes(
        allowed ? 1 : 0
      );
    }
  );

  it('fails closed for unsafe configuration and mismatched Checkout evidence', async () => {
    expect(() =>
      createStripeCheckoutTestProvider({
        ...providerOptions(stripeClient(vi.fn())),
        apiVersion: '2020-08-27' as typeof STRIPE_API_VERSION
      })
    ).toThrow();
    const bad = createStripeCheckoutTestProvider(
      providerOptions(stripeClient(async () => session({ amount_total: 999 })))
    );
    const result = await bad.value.initiateCollection(request);
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(JSON.stringify(result)).not.toContain('999');
    const openRedirect = createStripeCheckoutTestProvider(
      providerOptions(
        stripeClient(async () =>
          session({
            url: 'https://evil.example.test/checkout/cs_test_123'
          })
        )
      )
    );
    expect(await openRedirect.value.initiateCollection(request)).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
  });

  it('verifies exact raw webhook bytes with current/previous secret rotation and bounded tolerance', () => {
    const sdk = new Stripe('sk_test_fixture', {
      apiVersion: STRIPE_API_VERSION
    });
    const payload = JSON.stringify(
      event('checkout.session.expired', { id: 'cs_test_123' })
    );
    const signature = sdk.webhooks.generateTestHeaderString({
      payload,
      secret: 'whsec_previous',
      timestamp: Math.floor(Date.now() / 1000)
    });
    const result = verifyStripeWebhookSignature({
      stripe: sdk,
      payload: new TextEncoder().encode(payload),
      signature,
      secretRing: normalizeStripeWebhookSecretRing({
        mode: 'test',
        currentEndpointSecret: 'whsec_current',
        previousEndpointSecret: 'whsec_previous'
      })
    });
    expect(result).toMatchObject({ ok: true, secretVersion: 'previous' });
    if (result.ok) {
      expect(result.payloadHash).toMatch(/^[0-9a-f]{64}$/u);
      expect(isVerifiedStripeWebhookResult(result)).toBe(true);
      expect(stripeVerifiedWebhookIdentity(result)).toMatchObject({
        eventId: 'evt_test_123',
        eventType: 'checkout.session.expired',
        secretVersion: 'previous',
        idempotencyKey: expect.stringMatching(/^stripe-event-[0-9a-f]{64}$/u)
      });
      expect(stripeVerifiedWebhookIdentity(result)?.idempotencyKey).toBe(
        stripeVerifiedWebhookIdentity(result)?.idempotencyKey
      );
    }
    expect(
      isVerifiedStripeWebhookResult({
        ok: true,
        event: {},
        payloadHash: 'a'.repeat(64),
        secretVersion: 'current'
      })
    ).toBe(false);
    expect(
      verifyStripeWebhookSignature({
        stripe: sdk,
        payload,
        signature: 't=1,v1=bad',
        secretRing: normalizeStripeWebhookSecretRing({
          mode: 'test',
          currentEndpointSecret: 'whsec_current'
        })
      })
    ).toMatchObject({ ok: false, error: { code: 'invalid-signature' } });
    expect(STRIPE_WEBHOOK_TOLERANCE_SECONDS).toBe(300);
  });

  it('requires a mode-bound whsec ring and rejects unbranded or duplicate secrets before SDK verification', () => {
    const ring = normalizeStripeWebhookSecretRing({
      mode: 'live',
      currentEndpointSecret: 'whsec_live_current',
      previousEndpointSecret: 'whsec_live_previous'
    });
    expect(Object.isFrozen(ring)).toBe(true);
    expect(() =>
      normalizeStripeWebhookSecretRing({
        mode: 'live',
        currentEndpointSecret: 'endpoint-current',
        previousEndpointSecret: 'whsec_live_previous'
      })
    ).toThrow('secret configuration is invalid');
    expect(() =>
      normalizeStripeWebhookSecretRing({
        mode: 'live',
        currentEndpointSecret: 'whsec_live_current',
        previousEndpointSecret: 'whsec_live_current'
      })
    ).toThrow('secret configuration is invalid');

    const constructEvent = vi.fn(() => {
      throw new Error('should not be called');
    });
    const result = verifyStripeWebhookSignature({
      stripe: { webhooks: { constructEvent } },
      payload: '{}',
      signature: 't=1,v1=bad',
      secretRing: {
        mode: 'live',
        currentEndpointSecret: 'whsec_forged'
      } as never
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'invalid-input' }
    });
    expect(constructEvent).not.toHaveBeenCalled();
  });

  it('normalizes settled, failed, expired, and completed-processing events without provider data', async () => {
    const pi = {
      id: 'pi_test_123',
      livemode: false,
      amount: request.amountMinor,
      amount_received: request.amountMinor,
      currency: 'pln',
      status: 'succeeded'
    };
    const sessionBase = {
      id: 'cs_test_123',
      mode: 'payment',
      livemode: false,
      amount_total: request.amountMinor,
      currency: 'pln',
      status: 'complete',
      payment_status: 'paid',
      payment_intent: 'pi_test_123',
      metadata: {}
    };
    const stripe = {
      checkout: { sessions: { retrieve: vi.fn(async () => sessionBase) } },
      paymentIntents: { retrieve: vi.fn(async () => pi) }
    } as unknown as StripeCheckoutClient;
    const options = {
      stripe,
      mode: 'test' as const,
      payloadHash: 'a'.repeat(64)
    };
    const settled = await normalizeStripeCheckoutEvent(
      event('checkout.session.completed', { id: 'cs_test_123' }),
      options
    );
    expect(settled).toMatchObject({
      ok: true,
      outcome: 'settled',
      payload: {
        providerKey: 'stripe',
        providerAttemptReference: 'cs_test_123',
        providerSettlementReference: 'pi_test_123',
        eventKind: 'collection.settled',
        amountMinor: request.amountMinor,
        currency: 'PLN'
      }
    });
    if (settled.ok && settled.outcome !== 'deferred') {
      expect(Object.keys(settled.payload)).not.toContain('customer');
      expect(() =>
        planPaymentsReconciliationDelivery({
          payload: settled.payload,
          correlationId: request.correlationId,
          retentionExpiresAt: new Date('2030-01-01T00:00:00.000Z')
        })
      ).not.toThrow();
    }

    const failedStripe = {
      checkout: {
        sessions: {
          retrieve: vi.fn(async () => ({
            ...sessionBase,
            payment_status: 'unpaid'
          }))
        }
      },
      paymentIntents: {
        retrieve: vi.fn(async () => ({
          ...pi,
          amount_received: 0,
          status: 'requires_payment_method'
        }))
      }
    } as unknown as StripeCheckoutClient;
    const failed = await normalizeStripeCheckoutEvent(
      event('checkout.session.async_payment_failed', { id: 'cs_test_123' }),
      { ...options, stripe: failedStripe }
    );
    expect(failed).toMatchObject({
      ok: true,
      outcome: 'failed',
      payload: {
        outcome: 'failed',
        eventKind: 'collection.failed'
      }
    });
    if (failed.ok && failed.outcome !== 'deferred') {
      expect(() =>
        planPaymentsReconciliationDelivery({
          payload: failed.payload,
          correlationId: request.correlationId,
          retentionExpiresAt: new Date('2030-01-01T00:00:00.000Z')
        })
      ).not.toThrow();
    }

    const expiredStripe = {
      checkout: {
        sessions: {
          retrieve: vi.fn(async () => ({
            ...sessionBase,
            status: 'expired',
            payment_status: 'unpaid',
            payment_intent: null
          }))
        }
      }
    };
    const expired = await normalizeStripeCheckoutEvent(
      event('checkout.session.expired', { id: 'cs_test_123' }),
      { ...options, stripe: expiredStripe as unknown as StripeCheckoutClient }
    );
    expect(expired).toMatchObject({ ok: true, outcome: 'failed' });

    const processing = await normalizeStripeCheckoutEvent(
      event('checkout.session.completed', { id: 'cs_test_123' }),
      {
        ...options,
        stripe: {
          ...stripe,
          paymentIntents: {
            retrieve: vi.fn(async () => ({ ...pi, status: 'processing' }))
          }
        }
      } as unknown as typeof options
    );
    expect(processing).toMatchObject({
      ok: true,
      outcome: 'deferred',
      value: { reason: 'processing' }
    });
    expect(JSON.stringify(processing)).not.toContain('pi_test_123');
    const asyncProcessing = await normalizeStripeCheckoutEvent(
      event('checkout.session.async_payment_succeeded', { id: 'cs_test_123' }),
      {
        ...options,
        stripe: {
          ...stripe,
          paymentIntents: {
            retrieve: vi.fn(async () => ({ ...pi, status: 'processing' }))
          }
        }
      } as unknown as typeof options
    );
    expect(asyncProcessing).toEqual({
      ok: false,
      error: { code: 'unavailable', retryable: true }
    });
    const wrongVersion = await normalizeStripeCheckoutEvent(
      event(
        'checkout.session.completed',
        { id: 'cs_test_123' },
        { api_version: '2024-06-20' }
      ),
      options
    );
    expect(wrongVersion).toMatchObject({
      ok: false,
      error: { code: 'conflict', retryable: false }
    });
    const missingVersion = await normalizeStripeCheckoutEvent(
      event(
        'checkout.session.completed',
        { id: 'cs_test_123' },
        { api_version: undefined }
      ),
      options
    );
    expect(missingVersion).toMatchObject({
      ok: false,
      error: { code: 'conflict', retryable: false }
    });
  });
});
