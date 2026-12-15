import { createHash } from 'node:crypto';

import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import type { StripeCheckoutClient } from '../../packages/integration-stripe-checkout/src/adapter';
import {
  createStripeSessionClosureService,
  type StripeSessionClosureRequest
} from '../../packages/integration-stripe-checkout/src/session-closure';

const attemptId = '541f448e-e096-4338-8b3f-7c05a183b902';
const obligationId = '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31';
const reference = 'cs_test_closure';
const intentReference = 'pi_test_closure';
const correlation = 'original-correlation';
const collectionKey = 'original-collection-key';
const request: StripeSessionClosureRequest = Object.freeze({
  attemptId,
  obligationId,
  providerAttemptReference: reference,
  idempotencyKey: 'closure-operation-key',
  correlationId: 'closure-correlation'
});
const metadata = Object.freeze({
  carlinacms_attempt_id: attemptId,
  carlinacms_correlation_id: correlation,
  carlinacms_obligation_id: obligationId
});
const clientReference = `cc_${createHash('sha256')
  .update(
    JSON.stringify([
      'stripe-checkout-client-reference-v1',
      collectionKey,
      attemptId
    ]),
    'utf8'
  )
  .digest('base64url')}`.slice(0, 96);

function evidence(
  attemptOverrides: Record<string, unknown> = {},
  correlationId = correlation
) {
  return {
    attempt: {
      id: attemptId,
      obligationId,
      providerKey: 'stripe',
      providerAttemptReference: reference,
      idempotencyKey: collectionKey,
      amountMinor: 1_200,
      currency: 'PLN',
      state: 'processing',
      lockVersion: 1,
      ...attemptOverrides
    },
    correlationId
  };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: reference,
    mode: 'payment',
    livemode: false,
    amount_total: 1_200,
    currency: 'pln',
    client_reference_id: clientReference,
    metadata,
    after_expiration: null,
    recovered_from: null,
    status: 'open',
    payment_status: 'unpaid',
    payment_intent: null,
    ...overrides
  };
}

function intent(overrides: Record<string, unknown> = {}) {
  return {
    id: intentReference,
    livemode: false,
    amount: 1_200,
    currency: 'pln',
    amount_received: 0,
    status: 'canceled',
    metadata,
    ...overrides
  };
}

function setup(
  sessions: Record<string, unknown>[] = [session({ status: 'expired' })],
  intents: Record<string, unknown>[] = [intent()],
  local: unknown = evidence()
) {
  const retrieve = vi.fn(
    async () => sessions.shift() ?? session({ status: 'expired' })
  );
  const retrieveIntent = vi.fn(async () => intents.shift() ?? intent());
  const expire = vi.fn(
    async (
      _id: string,
      _params: Stripe.Checkout.SessionExpireParams,
      _options: { readonly idempotencyKey: string }
    ) => session({ status: 'expired' })
  );
  const findCollectionAttemptProviderEvidence = vi.fn(async () => local);
  const stripe = {
    checkout: { sessions: { retrieve, expire } },
    paymentIntents: { retrieve: retrieveIntent }
  } as unknown as StripeCheckoutClient;
  const service = createStripeSessionClosureService({
    stripe,
    mode: 'test',
    payments: { findCollectionAttemptProviderEvidence } as never
  });
  return {
    service,
    retrieve,
    retrieveIntent,
    expire,
    findCollectionAttemptProviderEvidence
  };
}

function refused(code: 'invalid-input' | 'conflict' | 'unavailable') {
  return { ok: false, error: { code, retryable: code === 'unavailable' } };
}

describe('Stripe session closure observation', () => {
  it('expires an open session once, then reports only fresh closed evidence', async () => {
    const harness = setup(
      [
        session(),
        session({ status: 'expired', payment_intent: intentReference })
      ],
      [intent()]
    );
    const result = await harness.service.closeSession(request);
    expect(result).toEqual({
      ok: true,
      outcome: 'closed',
      observation: {
        attemptId,
        obligationId,
        providerAttemptReference: reference,
        amountMinor: 1_200,
        currency: 'PLN',
        paymentIntentId: intentReference,
        sessionStatus: 'expired'
      }
    });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) expect(Object.isFrozen(result.observation)).toBe(true);
    expect(harness.retrieve).toHaveBeenCalledTimes(2);
    expect(harness.expire).toHaveBeenCalledExactlyOnceWith(
      reference,
      {},
      { idempotencyKey: expect.stringMatching(/^stripe-close-[0-9a-f]{64}$/u) }
    );
  });

  it('recovers a lost expire response by fresh retrieval', async () => {
    const harness = setup([session(), session({ status: 'expired' })]);
    harness.expire.mockRejectedValueOnce(new Error('provider secret response'));
    expect(await harness.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
    expect(harness.expire).toHaveBeenCalledTimes(1);
  });

  it('keeps the SDK session resource receiver for expiration', async () => {
    const observedReceivers: unknown[] = [];
    const sessions = {
      retrieve: vi
        .fn()
        .mockResolvedValueOnce(session())
        .mockResolvedValueOnce(session({ status: 'expired' })),
      expire: vi.fn(function (this: unknown) {
        observedReceivers.push(this);
        return Promise.resolve(session({ status: 'expired' }));
      })
    };
    const service = createStripeSessionClosureService({
      stripe: { checkout: { sessions } } as unknown as StripeCheckoutClient,
      mode: 'test',
      payments: {
        findCollectionAttemptProviderEvidence: vi.fn(async () => evidence())
      } as never
    });
    expect(await service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
    expect(sessions.expire).toHaveBeenCalledTimes(1);
    expect(observedReceivers).toHaveLength(1);
    expect(observedReceivers[0]).toBe(sessions);
  });

  it('reuses one deterministic key across calls and skips expiration when already closed', async () => {
    const first = setup([session(), session({ status: 'open' })]);
    expect(await first.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
    expect(await first.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
    expect(first.expire).toHaveBeenCalledTimes(1);
    const second = setup([session(), session({ status: 'expired' })]);
    expect(await second.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
    expect(second.expire).toHaveBeenCalledTimes(1);
    expect(first.expire.mock.calls[0]?.[2]).toEqual(
      second.expire.mock.calls[0]?.[2]
    );
    const alreadyClosed = setup([session({ status: 'expired' })]);
    expect(await alreadyClosed.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
    expect(alreadyClosed.expire).not.toHaveBeenCalled();
  });

  it('ignores a mutated expiration response', async () => {
    const harness = setup([session(), session({ status: 'expired' })]);
    harness.expire.mockResolvedValueOnce(
      session({ status: 'complete', payment_status: 'paid' })
    );
    expect(await harness.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'closed'
    });
  });

  it.each([
    ['cleared', null],
    ['changed', 'pi_test_other']
  ])(
    'rejects a %s intent reference after expiration',
    async (_, laterReference) => {
      const harness = setup(
        [
          session({ payment_intent: intentReference }),
          session({ status: 'expired', payment_intent: laterReference })
        ],
        [intent(), intent({ id: 'pi_test_other' })]
      );
      expect(await harness.service.closeSession(request)).toEqual(
        refused('conflict')
      );
      expect(harness.expire).toHaveBeenCalledTimes(1);
    }
  );

  it('treats still-open and pending intent evidence as retryable', async () => {
    const stillOpen = setup([session(), session()]);
    expect(await stillOpen.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
    const pending = setup(
      [session({ status: 'expired', payment_intent: intentReference })],
      [intent({ status: 'processing' })]
    );
    expect(await pending.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
    expect(pending.expire).not.toHaveBeenCalled();
  });

  it('reports complete paid and fully received evidence as settled without expiration', async () => {
    const harness = setup(
      [
        session({
          status: 'complete',
          payment_status: 'paid',
          payment_intent: intentReference
        })
      ],
      [intent({ status: 'succeeded', amount_received: 1_200 })]
    );
    expect(await harness.service.closeSession(request)).toMatchObject({
      ok: true,
      outcome: 'settled',
      observation: {
        sessionStatus: 'complete',
        paymentIntentId: intentReference
      }
    });
    expect(harness.expire).not.toHaveBeenCalled();
  });

  it.each(['requires_capture', 'processing'])(
    'does not mistake complete %s for closure',
    async (status) => {
      const harness = setup(
        [session({ status: 'complete', payment_intent: intentReference })],
        [intent({ status })]
      );
      expect(await harness.service.closeSession(request)).toEqual(
        refused('unavailable')
      );
      expect(harness.expire).not.toHaveBeenCalled();
    }
  );

  it('retries an incomplete completed session without an intent', async () => {
    const harness = setup([session({ status: 'complete' })]);
    expect(await harness.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
    expect(harness.expire).not.toHaveBeenCalled();
  });

  it.each([
    ['attempt', evidence({ id: obligationId })],
    ['obligation', evidence({ obligationId: attemptId })],
    ['provider', evidence({ providerKey: 'other' })],
    ['reference', evidence({ providerAttemptReference: 'cs_other' })],
    ['amount', evidence({ amountMinor: 0 })],
    ['currency', evidence({ currency: 'pln' })],
    ['lock version', evidence({ lockVersion: 0 })],
    ['correlation', evidence({}, 'bad space')]
  ])('rejects wrong local %s before Stripe', async (_, local) => {
    const harness = setup([], [], local);
    expect(await harness.service.closeSession(request)).toEqual(
      refused('conflict')
    );
    expect(harness.retrieve).not.toHaveBeenCalled();
    expect(harness.expire).not.toHaveBeenCalled();
  });

  it.each([
    ['session ID', { id: 'cs_other' }],
    ['mode', { mode: 'setup' }],
    ['live mode', { livemode: true }],
    ['amount', { amount_total: 900 }],
    ['currency', { currency: 'usd' }],
    ['client reference', { client_reference_id: 'cc_wrong' }],
    [
      'metadata',
      {
        metadata: {
          ...metadata,
          carlinacms_correlation_id: request.correlationId
        }
      }
    ],
    ['recovery configuration', { after_expiration: {} }],
    ['clone', { recovered_from: reference }],
    ['malformed intent', { payment_intent: { id: '' } }]
  ])('rejects wrong %s before expiration', async (_, overrides) => {
    const harness = setup([session(overrides)]);
    expect(await harness.service.closeSession(request)).toEqual(
      refused('conflict')
    );
    expect(harness.expire).not.toHaveBeenCalled();
  });

  it.each([
    ['identity', { id: 'pi_other' }],
    ['amount', { amount: 1_201 }],
    ['received amount', { amount_received: 1_201 }],
    ['currency', { currency: 'usd' }],
    ['mode', { livemode: true }],
    [
      'metadata',
      { metadata: { ...metadata, carlinacms_attempt_id: obligationId } }
    ]
  ])('rejects wrong PI %s before expiration', async (_, overrides) => {
    const harness = setup(
      [session({ payment_intent: intentReference })],
      [intent(overrides)]
    );
    expect(await harness.service.closeSession(request)).toEqual(
      refused('conflict')
    );
    expect(harness.expire).not.toHaveBeenCalled();
  });

  it('refuses settled local state against expired provider evidence', async () => {
    const harness = setup(
      [session({ status: 'expired' })],
      [],
      evidence({ state: 'settled' })
    );
    expect(await harness.service.closeSession(request)).toEqual(
      refused('conflict')
    );
  });

  it('sanitizes repository and SDK errors', async () => {
    const repository = setup();
    repository.findCollectionAttemptProviderEvidence.mockRejectedValueOnce(
      new Error('secret')
    );
    expect(await repository.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
    const sdk = setup();
    sdk.retrieve.mockRejectedValueOnce(new Error('secret'));
    expect(await sdk.service.closeSession(request)).toEqual(
      refused('unavailable')
    );
  });

  it('rejects extra fields, getters and throwing proxies without invoking accessors', async () => {
    const harness = setup();
    const getter = vi.fn(() => attemptId);
    const accessor = { ...request } as Record<string, unknown>;
    Object.defineProperty(accessor, 'attemptId', {
      enumerable: true,
      get: getter
    });
    const proxy = new Proxy(request, {
      ownKeys: () => {
        throw new Error('private');
      }
    });
    for (const value of [{ ...request, extra: true }, accessor, proxy]) {
      expect(await harness.service.closeSession(value)).toEqual(
        refused('invalid-input')
      );
    }
    expect(getter).not.toHaveBeenCalled();
    expect(
      harness.findCollectionAttemptProviderEvidence
    ).not.toHaveBeenCalled();
  });
});
