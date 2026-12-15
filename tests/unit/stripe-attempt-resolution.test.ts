import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  createStripeCheckoutAttemptResolutionTestProvider,
  STRIPE_API_VERSION,
  type StripeCheckoutClient
} from '../../packages/integration-stripe-checkout/src/index';
import { createStripeAttemptResolutionService } from '../../packages/integration-stripe-checkout/src/attempt-resolution';
import type { StripeSessionClosureResult } from '../../packages/integration-stripe-checkout/src/session-closure';

const request = Object.freeze({
  attemptId: '541f448e-e096-4338-8b3f-7c05a183b902',
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  providerKey: 'stripe',
  providerAttemptReference: 'cs_test_resolution',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'attempt-resolution-key',
  correlationId: 'attempt-resolution-correlation'
});

const paymentIntentId = 'pi_test_resolution';

function success(
  outcome: 'closed' | 'settled',
  overrides: Record<string, unknown> = {}
): StripeSessionClosureResult {
  return {
    ok: true,
    outcome,
    observation: {
      attemptId: request.attemptId,
      obligationId: request.obligationId,
      providerAttemptReference: request.providerAttemptReference,
      amountMinor: request.amountMinor,
      currency: request.currency,
      paymentIntentId: outcome === 'settled' ? paymentIntentId : null,
      sessionStatus: outcome === 'settled' ? 'complete' : 'expired',
      ...overrides
    }
  } as StripeSessionClosureResult;
}

function failure(
  code: 'invalid-input' | 'conflict' | 'unavailable'
): StripeSessionClosureResult {
  return {
    ok: false,
    error: { code, retryable: code === 'unavailable' }
  };
}

function serviceFor(result: () => Promise<StripeSessionClosureResult>) {
  const closeSession = vi.fn(async (_request: unknown) => result());
  return {
    service: createStripeAttemptResolutionService({ closeSession }),
    closeSession
  };
}

describe('Stripe attempt resolution adapter', () => {
  it('rejects invalid requests and leaves unsupported providers untouched', async () => {
    const harness = serviceFor(async () => success('closed'));
    const malformedRequest = { ...request, unexpected: true };
    expect(await harness.service.resolveAttempt(malformedRequest)).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    expect(
      await harness.service.resolveAttempt({ ...request, providerKey: 'adyen' })
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(harness.closeSession).not.toHaveBeenCalled();
  });

  it('passes only the five closure request fields and normalizes a settled proof', async () => {
    const harness = serviceFor(async () => success('settled'));
    expect(await harness.service.resolveAttempt(request)).toEqual({
      ok: true,
      proof: {
        ...request,
        outcome: 'settled',
        providerSettlementReference: paymentIntentId
      }
    });
    expect(harness.closeSession).toHaveBeenCalledExactlyOnceWith({
      attemptId: request.attemptId,
      obligationId: request.obligationId,
      providerAttemptReference: request.providerAttemptReference,
      idempotencyKey: request.idempotencyKey,
      correlationId: request.correlationId
    });
  });

  it('normalizes a closed proof without retaining a settlement reference', async () => {
    const harness = serviceFor(async () =>
      success('closed', { paymentIntentId })
    );
    expect(await harness.service.resolveAttempt(request)).toEqual({
      ok: true,
      proof: {
        ...request,
        outcome: 'closed',
        providerSettlementReference: null
      }
    });
  });

  it('maps only the closure service bounded failure codes', async () => {
    for (const code of ['invalid-input', 'conflict', 'unavailable'] as const) {
      const harness = serviceFor(async () => failure(code));
      expect(await harness.service.resolveAttempt(request)).toEqual({
        ok: false,
        code
      });
    }
    const malformedFailure = serviceFor(
      async () =>
        ({
          ok: false,
          error: { code: 'provider-secret', retryable: true }
        }) as unknown as StripeSessionClosureResult
    );
    expect(await malformedFailure.service.resolveAttempt(request)).toEqual({
      ok: false,
      code: 'unavailable'
    });
  });

  it('fails closed for thrown closures and malformed or mismatched observations', async () => {
    const thrown = serviceFor(async () => {
      throw new Error('provider response must not escape');
    });
    expect(await thrown.service.resolveAttempt(request)).toEqual({
      ok: false,
      code: 'unavailable'
    });

    const wrongIdentity = serviceFor(async () =>
      success('settled', {
        attemptId: '641f448e-e096-4338-8b3f-7c05a183b902'
      })
    );
    expect(await wrongIdentity.service.resolveAttempt(request)).toEqual({
      ok: false,
      code: 'unavailable'
    });

    const missingSettlementReference = serviceFor(async () =>
      success('settled', { paymentIntentId: null })
    );
    expect(
      await missingSettlementReference.service.resolveAttempt(request)
    ).toEqual({ ok: false, code: 'unavailable' });

    const unknownObservationField = serviceFor(async () =>
      success('closed', { extra: true })
    );
    expect(
      await unknownObservationField.service.resolveAttempt(request)
    ).toEqual({ ok: false, code: 'unavailable' });

    const getter = vi.fn(() => request.attemptId);
    const observationWithGetter = {
      attemptId: request.attemptId,
      obligationId: request.obligationId,
      providerAttemptReference: request.providerAttemptReference,
      amountMinor: request.amountMinor,
      currency: request.currency,
      paymentIntentId,
      sessionStatus: 'complete'
    };
    Object.defineProperty(observationWithGetter, 'attemptId', {
      enumerable: true,
      get: getter
    });
    const getterObservation = serviceFor(
      async () =>
        ({
          ok: true,
          outcome: 'settled',
          observation: observationWithGetter
        }) as StripeSessionClosureResult
    );
    expect(await getterObservation.service.resolveAttempt(request)).toEqual({
      ok: false,
      code: 'unavailable'
    });
    expect(getter).not.toHaveBeenCalled();
  });

  const mismatches: [string, 'closed' | 'settled', Record<string, unknown>][] =
    [
      [
        'obligation ID',
        'settled',
        { obligationId: '71bbc9c9-9ff6-4f9c-80e8-e56867c4fc31' }
      ],
      [
        'provider attempt reference',
        'settled',
        { providerAttemptReference: 'cs_test_other' }
      ],
      ['amount', 'settled', { amountMinor: 1_201 }],
      ['currency', 'settled', { currency: 'EUR' }],
      ['settled session status', 'settled', { sessionStatus: 'expired' }],
      ['closed session status', 'closed', { sessionStatus: 'complete' }]
    ];

  it.each(mismatches)(
    'refuses mismatched %s observations',
    async (_label, outcome, overrides) => {
      const harness = serviceFor(async () => success(outcome, overrides));
      expect(await harness.service.resolveAttempt(request)).toEqual({
        ok: false,
        code: 'unavailable'
      });
    }
  );

  it('exports a test provider composed through the existing closure service', async () => {
    const findCollectionAttemptProviderEvidence = vi.fn(async () => null);
    const stripe = {
      mode: 'test',
      apiVersion: STRIPE_API_VERSION,
      checkout: {
        sessions: {
          create: vi.fn(),
          retrieve: vi.fn(),
          expire: vi.fn()
        }
      },
      paymentIntents: { retrieve: vi.fn() }
    } as unknown as StripeCheckoutClient;
    const service = createStripeCheckoutAttemptResolutionTestProvider({
      apiVersion: STRIPE_API_VERSION,
      mode: 'test',
      stripe,
      payments: { findCollectionAttemptProviderEvidence } as never
    });
    expect(
      await service.resolveAttempt({ ...request, providerKey: 'adyen' })
    ).toEqual({ ok: false, code: 'unavailable' });
    expect(findCollectionAttemptProviderEvidence).not.toHaveBeenCalled();
  });

  it('resolves a terminal attempt through the composed closure provider without creating a session', async () => {
    const collectionIdempotencyKey = 'original-collection-key';
    const originalCorrelationId = 'original-correlation';
    const clientReference = `cc_${createHash('sha256')
      .update(
        JSON.stringify([
          'stripe-checkout-client-reference-v1',
          collectionIdempotencyKey,
          request.attemptId
        ]),
        'utf8'
      )
      .digest('base64url')}`.slice(0, 96);
    const metadata = {
      carlinacms_attempt_id: request.attemptId,
      carlinacms_correlation_id: originalCorrelationId,
      carlinacms_obligation_id: request.obligationId
    };
    const session = (status: 'open' | 'expired') => ({
      id: request.providerAttemptReference,
      mode: 'payment',
      livemode: false,
      amount_total: request.amountMinor,
      currency: request.currency.toLowerCase(),
      client_reference_id: clientReference,
      metadata,
      after_expiration: null,
      recovered_from: null,
      status,
      payment_status: 'unpaid',
      payment_intent: paymentIntentId
    });
    const intent = {
      id: paymentIntentId,
      livemode: false,
      amount: request.amountMinor,
      amount_received: 0,
      currency: request.currency.toLowerCase(),
      status: 'canceled',
      metadata
    };
    const sessions = {
      create: vi.fn(),
      retrieve: vi
        .fn()
        .mockResolvedValueOnce(session('open'))
        .mockResolvedValueOnce(session('expired')),
      expire: vi.fn(async () => session('expired'))
    };
    const retrieveIntent = vi.fn(async () => intent);
    const stripe = {
      mode: 'test',
      apiVersion: STRIPE_API_VERSION,
      checkout: { sessions },
      paymentIntents: { retrieve: retrieveIntent }
    } as unknown as StripeCheckoutClient;
    const localEvidence = {
      attempt: {
        id: request.attemptId,
        obligationId: request.obligationId,
        providerKey: 'stripe',
        providerAttemptReference: request.providerAttemptReference,
        idempotencyKey: collectionIdempotencyKey,
        amountMinor: request.amountMinor,
        currency: request.currency,
        state: 'processing',
        lockVersion: 1
      },
      correlationId: originalCorrelationId
    };
    const findCollectionAttemptProviderEvidence = vi.fn(
      async () => localEvidence
    );
    const service = createStripeCheckoutAttemptResolutionTestProvider({
      apiVersion: STRIPE_API_VERSION,
      mode: 'test',
      stripe,
      payments: { findCollectionAttemptProviderEvidence } as never
    });

    expect(await service.resolveAttempt(request)).toEqual({
      ok: true,
      proof: {
        ...request,
        outcome: 'closed',
        providerSettlementReference: null
      }
    });
    expect(
      findCollectionAttemptProviderEvidence
    ).toHaveBeenCalledExactlyOnceWith(
      'stripe',
      request.providerAttemptReference
    );
    expect(sessions.retrieve).toHaveBeenCalledTimes(2);
    expect(sessions.expire).toHaveBeenCalledExactlyOnceWith(
      request.providerAttemptReference,
      {},
      { idempotencyKey: expect.stringMatching(/^stripe-close-[0-9a-f]{64}$/u) }
    );
    expect(retrieveIntent).toHaveBeenCalledTimes(2);
    expect(sessions.create).not.toHaveBeenCalled();
  });
});
