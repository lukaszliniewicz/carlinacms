import { describe, expect, it, vi } from 'vitest';

import {
  STRIPE_API_VERSION,
  normalizeStripeCheckoutEvent,
  type StripeCheckoutClient
} from '../../packages/integration-stripe-checkout/src/index';

const amountMinor = 1_200;
const sessionId = 'cs_test_terminal';
const paymentIntentId = 'pi_test_terminal';

function event(type: string) {
  return {
    id: 'evt_test_terminal',
    api_version: STRIPE_API_VERSION,
    type,
    created: 1_800_000_000,
    livemode: false,
    data: { object: { id: sessionId } }
  };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: sessionId,
    mode: 'payment',
    livemode: false,
    amount_total: amountMinor,
    currency: 'pln',
    status: 'expired',
    payment_status: 'unpaid',
    payment_intent: paymentIntentId,
    ...overrides
  };
}

function paymentIntent(overrides: Record<string, unknown> = {}) {
  return {
    id: paymentIntentId,
    livemode: false,
    amount: amountMinor,
    amount_received: 0,
    currency: 'pln',
    status: 'canceled',
    ...overrides
  };
}

function client(
  currentSession: Record<string, unknown>,
  currentIntent: Record<string, unknown> = paymentIntent()
) {
  const retrieveSession = vi.fn(async () => currentSession);
  const retrieveIntent = vi.fn(async () => currentIntent);
  const stripe = {
    checkout: { sessions: { retrieve: retrieveSession } },
    paymentIntents: { retrieve: retrieveIntent }
  } as unknown as StripeCheckoutClient;
  return { stripe, retrieveSession, retrieveIntent };
}

async function normalize(
  type: string,
  currentSession: Record<string, unknown>,
  currentIntent?: Record<string, unknown>
) {
  const sdk = client(currentSession, currentIntent);
  const result = await normalizeStripeCheckoutEvent(event(type), {
    stripe: sdk.stripe,
    mode: 'test',
    payloadHash: 'a'.repeat(64)
  });
  return { result, ...sdk };
}

function expectRefusal(
  result: Awaited<ReturnType<typeof normalize>>['result'],
  code: 'conflict' | 'unavailable'
) {
  expect(result).toEqual({
    ok: false,
    error: { code, retryable: code === 'unavailable' }
  });
  expect(result).not.toHaveProperty('payload');
}

describe('Stripe Checkout terminal evidence', () => {
  it('accepts an expired unpaid session with a canceled matching intent and zero receipts', async () => {
    const { result, retrieveIntent } = await normalize(
      'checkout.session.expired',
      session()
    );
    expect(retrieveIntent).toHaveBeenCalledExactlyOnceWith(paymentIntentId);
    expect(result).toMatchObject({
      ok: true,
      outcome: 'failed',
      payload: { eventKind: 'collection.failed', amountMinor }
    });
  });

  it('accepts a literal null intent on an expired unpaid session', async () => {
    const { result, retrieveIntent } = await normalize(
      'checkout.session.expired',
      session({ payment_intent: null })
    );
    expect(retrieveIntent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, outcome: 'failed' });
  });

  it('accepts a matched, fully received successful completion', async () => {
    const { result } = await normalize(
      'checkout.session.completed',
      session({ status: 'complete', payment_status: 'paid' }),
      paymentIntent({ status: 'succeeded', amount_received: amountMinor })
    );
    expect(result).toMatchObject({
      ok: true,
      outcome: 'settled',
      payload: {
        eventKind: 'collection.settled',
        providerSettlementReference: paymentIntentId
      }
    });
  });

  it('accepts a completed unpaid async failure with no receipts', async () => {
    const { result } = await normalize(
      'checkout.session.async_payment_failed',
      session({ status: 'complete' }),
      paymentIntent({ status: 'requires_payment_method' })
    );
    expect(result).toMatchObject({ ok: true, outcome: 'failed' });
  });

  it.each([
    ['undefined', undefined],
    ['empty', ''],
    ['bad expanded object', { id: '' }],
    ['wrong type', 42]
  ])(
    'rejects a %s intent reference without a reconciliation payload',
    async (_, reference) => {
      const { result, retrieveIntent } = await normalize(
        'checkout.session.expired',
        session({ payment_intent: reference })
      );
      expectRefusal(result, 'conflict');
      expect(retrieveIntent).not.toHaveBeenCalled();
    }
  );

  it('rejects an absent intent property instead of treating it as null', async () => {
    const currentSession: Record<string, unknown> = session();
    delete currentSession.payment_intent;
    const { result, retrieveIntent } = await normalize(
      'checkout.session.expired',
      currentSession
    );
    expectRefusal(result, 'conflict');
    expect(retrieveIntent).not.toHaveBeenCalled();
  });

  it('accepts a valid expanded intent reference', async () => {
    const { result, retrieveIntent } = await normalize(
      'checkout.session.expired',
      session({ payment_intent: { id: paymentIntentId } })
    );
    expect(retrieveIntent).toHaveBeenCalledExactlyOnceWith(paymentIntentId);
    expect(result).toMatchObject({ ok: true, outcome: 'failed' });
  });

  it.each([
    ['checkout.session.completed', 'complete', 'paid'],
    ['checkout.session.expired', 'expired', 'unpaid']
  ])(
    'rejects a mismatched retrieved intent for %s',
    async (type, status, paymentStatus) => {
      const { result } = await normalize(
        type,
        session({ status, payment_status: paymentStatus }),
        paymentIntent({
          id: 'pi_test_unrelated',
          status:
            type === 'checkout.session.completed' ? 'succeeded' : 'canceled',
          amount_received:
            type === 'checkout.session.completed' ? amountMinor : 0
        })
      );
      expectRefusal(result, 'conflict');
    }
  );

  it.each([
    'processing',
    'requires_capture',
    'requires_action',
    'requires_confirmation',
    'requires_payment_method'
  ])('retries an expired session whose intent is %s', async (status) => {
    const { result } = await normalize(
      'checkout.session.expired',
      session(),
      paymentIntent({ status })
    );
    expectRefusal(result, 'unavailable');
  });

  it.each([
    ['succeeded', 0],
    ['unexpected', 0],
    ['canceled', 1]
  ])(
    'rejects expired intent status %s with %i received',
    async (status, received) => {
      const { result } = await normalize(
        'checkout.session.expired',
        session(),
        paymentIntent({ status, amount_received: received })
      );
      expectRefusal(result, 'conflict');
    }
  );

  it.each(['paid', 'no_payment_required'])(
    'rejects expired payment status %s',
    async (paymentStatus) => {
      const { result } = await normalize(
        'checkout.session.expired',
        session({ payment_status: paymentStatus, payment_intent: null })
      );
      expectRefusal(result, 'conflict');
    }
  );

  it('retries an open async failure while collection is still possible', async () => {
    const { result } = await normalize(
      'checkout.session.async_payment_failed',
      session({ status: 'open' }),
      paymentIntent({ status: 'requires_payment_method' })
    );
    expectRefusal(result, 'unavailable');
  });

  it.each([
    ['positive receipts', { amount_received: 1 }],
    ['non-unpaid status', { amount_received: 0 }]
  ])('rejects async failure with %s', async (reason, intentOverrides) => {
    const { result } = await normalize(
      'checkout.session.async_payment_failed',
      session({
        status: 'complete',
        payment_status:
          reason === 'non-unpaid status' ? 'no_payment_required' : 'unpaid'
      }),
      paymentIntent({ status: 'requires_payment_method', ...intentOverrides })
    );
    expectRefusal(result, 'conflict');
  });

  it('rejects an intent that reports receipts exceeding the total', async () => {
    const { result } = await normalize(
      'checkout.session.completed',
      session({ status: 'complete', payment_status: 'paid' }),
      paymentIntent({ status: 'succeeded', amount_received: amountMinor + 1 })
    );
    expectRefusal(result, 'conflict');
  });
});
