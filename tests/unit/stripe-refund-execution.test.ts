import { createHash } from 'node:crypto';

import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import type { StripeCheckoutClient } from '../../packages/integration-stripe-checkout/src/adapter';
import { createStripeRefundExecutionService } from '../../packages/integration-stripe-checkout/src/refund-execution';
import type { PaymentsRepository } from '../../packages/modules/payments/src/server/contracts';

const refundId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const attemptId = '33333333-3333-4333-8333-333333333333';
const obligationId = '44444444-4444-4444-8444-444444444444';
const paymentIntentId = 'pi_refund_test';
const refundReference = 're_refund_test';
const correlationId = 'refund-request-correlation';
const originalCorrelationId = 'collection-original-correlation';
const request = { refundId, settlementId, correlationId };
const key = `stripe-refund-${createHash('sha256')
  .update(
    JSON.stringify([
      'stripe-refund-execute-v1',
      'test',
      refundId,
      settlementId,
      paymentIntentId,
      500,
      'PLN'
    ]),
    'utf8'
  )
  .digest('hex')}`;
const metadata = {
  carlinacms_refund_id: refundId,
  carlinacms_settlement_id: settlementId,
  carlinacms_correlation_id: correlationId,
  carlinacms_execution_key: key
};
const intentMetadata = {
  carlinacms_attempt_id: attemptId,
  carlinacms_obligation_id: obligationId,
  carlinacms_correlation_id: originalCorrelationId
};

function local(
  kind: 'claimed' | 'replay' = 'claimed',
  override: Record<string, unknown> = {}
) {
  return {
    kind,
    refund: {
      id: refundId,
      settlementId,
      providerKey: 'stripe',
      state: 'processing',
      amountMinor: 500,
      currency: 'PLN',
      ...override
    },
    settlement: {
      id: settlementId,
      obligationId,
      attemptId,
      providerEventId: '55555555-5555-4555-8555-555555555555',
      providerKey: 'stripe',
      state: 'settled',
      providerSettlementReference: paymentIntentId,
      amountMinor: 1_200,
      currency: 'PLN',
      settledAt: new Date('2026-09-26T00:00:00Z')
    },
    attempt: {
      id: attemptId,
      obligationId,
      providerKey: 'stripe',
      idempotencyKey: 'collection-key',
      providerAttemptReference: 'cs_collection_test',
      state: 'settled',
      amountMinor: 1_200,
      currency: 'PLN',
      lockVersion: 2
    },
    claimedAt: new Date('2026-09-27T00:00:00Z')
  };
}

function intent(override: Record<string, unknown> = {}) {
  return {
    object: 'payment_intent',
    id: paymentIntentId,
    livemode: false,
    amount: 1_200,
    amount_received: 1_200,
    currency: 'pln',
    status: 'succeeded',
    metadata: intentMetadata,
    ...override
  };
}

function remoteRefund(override: Record<string, unknown> = {}) {
  return {
    object: 'refund',
    id: refundReference,
    payment_intent: paymentIntentId,
    amount: 500,
    currency: 'pln',
    metadata,
    status: 'succeeded',
    ...override
  };
}

function refusal(
  code: 'invalid-input' | 'conflict' | 'unavailable' | 'not-found'
) {
  return { ok: false, error: { code, retryable: code === 'unavailable' } };
}

function fixture(
  opts: {
    claims?: (ReturnType<typeof local> & { absenceAttested?: boolean })[];
    pages?: unknown[];
    intent?: unknown;
    observed?: unknown;
    createError?: boolean;
    completionError?: boolean;
    failureError?: boolean;
    suspensionKind?: 'applied' | 'replay' | 'unchanged' | 'conflict';
    reopeningKind?: 'applied' | 'replay' | 'not-found' | 'conflict';
    evidence?: unknown;
  } = {}
) {
  const claims = opts.claims ?? [local()];
  const pages = opts.pages ?? [{ object: 'list', data: [], has_more: false }];
  const claimRefundDispatch = vi.fn(async () => ({
    kind: 'claimed',
    ...claims.shift()
  }));
  const completeRefund = vi.fn(
    async (input: Record<string, unknown>, _audit?: Record<string, unknown>) =>
      opts.completionError
        ? { kind: 'conflict' }
        : {
            kind: 'applied',
            refund: {
              id: input.refundId,
              settlementId: input.settlementId,
              providerKey: input.providerKey,
              providerRefundReference: input.providerRefundReference,
              amountMinor: input.amountMinor,
              currency: input.currency,
              state: 'succeeded'
            },
            completedAt: new Date('2026-09-27T01:00:00Z')
          }
  );
  const failRefund = vi.fn(async (input: Record<string, unknown>) =>
    opts.failureError
      ? { kind: 'conflict' }
      : {
          kind: 'applied',
          refund: {
            id: input.refundId,
            settlementId: input.settlementId,
            providerKey: input.providerKey,
            providerRefundReference: input.providerRefundReference,
            amountMinor: input.amountMinor,
            currency: input.currency,
            state: input.outcome
          },
          resolvedAt: new Date('2026-09-27T02:00:00Z'),
          reversedMinor: 0
        }
  );
  const suspendRefund = vi.fn(async (input: Record<string, unknown>) =>
    opts.suspensionKind === 'conflict'
      ? { kind: 'conflict' }
      : {
          kind: opts.suspensionKind ?? 'unchanged',
          refund: {
            id: input.refundId,
            settlementId: input.settlementId,
            providerKey: input.providerKey,
            providerRefundReference: input.providerRefundReference,
            amountMinor: input.amountMinor,
            currency: input.currency,
            state: 'processing'
          },
          ...(opts.suspensionKind === 'applied' ||
          opts.suspensionKind === 'replay'
            ? {
                resolvedAt: new Date('2026-09-27T03:00:00Z'),
                reversedMinor: input.amountMinor
              }
            : { reversedMinor: 0 })
        }
  );
  const reopenRefund = vi.fn(async (_input: Record<string, unknown>) => ({
    kind: opts.reopeningKind ?? 'applied'
  }));
  const findCollectionAttemptProviderEvidence = vi.fn(async () =>
    opts.evidence === undefined
      ? { attempt: local().attempt, correlationId: originalCorrelationId }
      : opts.evidence
  );
  const repository = {
    claimRefundDispatch,
    completeRefund,
    failRefund,
    suspendRefund,
    reopenRefund,
    findCollectionAttemptProviderEvidence
  } as unknown as PaymentsRepository;
  const retrieveIntent = vi.fn(async () => opts.intent ?? intent());
  const list = vi.fn(
    async () =>
      (pages.shift() ?? { object: 'list', data: [], has_more: false }) as {
        object: 'list';
        data: Stripe.Refund[];
        has_more: boolean;
      }
  );
  const create = vi.fn(async () => {
    if (opts.createError) throw new Error('ambiguous Stripe response');
    return remoteRefund({ status: 'pending' }) as unknown as Stripe.Refund;
  });
  const retrieve = vi.fn(
    async () => (opts.observed ?? remoteRefund()) as unknown as Stripe.Refund
  );
  const refunds = { list, create, retrieve };
  const stripe = {
    paymentIntents: { retrieve: retrieveIntent },
    refunds
  } as unknown as StripeCheckoutClient;
  const service = createStripeRefundExecutionService({
    stripe,
    mode: 'test',
    repository,
    systemActorId: 'refund-execution-test'
  });
  return {
    service,
    stripe,
    repository,
    claimRefundDispatch,
    completeRefund,
    failRefund,
    suspendRefund,
    reopenRefund,
    findCollectionAttemptProviderEvidence,
    retrieveIntent,
    list,
    create,
    retrieve,
    refunds
  };
}

describe('Stripe refund execution', () => {
  it('claims, verifies immutable collection evidence, lists, creates once, retrieves and completes', async () => {
    const h = fixture();
    const result = await h.service.executeRefund(request);
    expect(result).toEqual({
      ok: true,
      outcome: 'succeeded',
      refundId,
      providerRefundReference: refundReference,
      replayed: false
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(
      h.findCollectionAttemptProviderEvidence
    ).toHaveBeenCalledExactlyOnceWith('stripe', 'cs_collection_test');
    expect(h.retrieveIntent).toHaveBeenCalledExactlyOnceWith(paymentIntentId);
    expect(h.list).toHaveBeenCalledExactlyOnceWith({
      payment_intent: paymentIntentId,
      limit: 100
    });
    expect(h.create).toHaveBeenCalledExactlyOnceWith(
      { payment_intent: paymentIntentId, amount: 500, metadata },
      { idempotencyKey: key, maxNetworkRetries: 0 }
    );
    expect(h.retrieve).toHaveBeenCalledExactlyOnceWith(refundReference);
    const completion = h.completeRefund.mock.calls[0]![0];
    expect(completion).toMatchObject({
      refundId,
      settlementId,
      providerKey: 'stripe',
      providerRefundReference: refundReference,
      amountMinor: 500,
      currency: 'PLN'
    });
    expect(h.completeRefund.mock.calls[0]![1]).toMatchObject({
      requestId: `stripe-refund-complete:${refundId}`,
      correlationId
    });
    expect(completion.evidenceHash).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            'stripe-refund-success-v1',
            'test',
            refundId,
            settlementId,
            paymentIntentId,
            refundReference,
            500,
            'PLN',
            key,
            'succeeded'
          ]),
          'utf8'
        )
        .digest('hex')
    );
  });

  it('recovers an ambiguous create response by listing again, without another create', async () => {
    const h = fixture({
      createError: true,
      pages: [
        { object: 'list', data: [], has_more: false },
        { object: 'list', data: [remoteRefund()], has_more: false }
      ]
    });
    await expect(h.service.executeRefund(request)).resolves.toMatchObject({
      ok: true,
      outcome: 'succeeded'
    });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.list).toHaveBeenCalledTimes(2);
    expect(h.retrieve).toHaveBeenCalledExactlyOnceWith(refundReference);
  });

  it('recovers after restart through replay and never creates again', async () => {
    const h = fixture({
      claims: [local('replay')],
      pages: [{ object: 'list', data: [remoteRefund()], has_more: false }]
    });
    const restarted = createStripeRefundExecutionService({
      stripe: h.stripe,
      mode: 'test',
      repository: h.repository,
      systemActorId: 'refund-execution-test'
    });
    await expect(restarted.executeRefund(request)).resolves.toMatchObject({
      ok: true,
      replayed: true
    });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.completeRefund).toHaveBeenCalledTimes(1);
  });

  it('does not create on an empty replay, regardless of claim age', async () => {
    const replay = {
      ...local('replay'),
      claimedAt: new Date('2010-01-01T00:00:00Z')
    };
    replay.settlement.settledAt = new Date('2009-01-01T00:00:00Z');
    const h = fixture({ claims: [replay] });
    await expect(h.service.executeRefund(request)).resolves.toEqual(
      refusal('not-found')
    );
    expect(h.create).not.toHaveBeenCalled();
    expect(h.completeRefund).not.toHaveBeenCalled();
  });

  describe('a refund that a person attested absent', () => {
    const attested = () => ({
      ...local('replay', { state: 'failed' }),
      absenceAttested: true
    });
    const listed = (override: Record<string, unknown> = {}) => [
      { object: 'list', data: [remoteRefund(override)], has_more: false }
    ];

    it('stays absent, and is not sent, while Stripe does not have it', async () => {
      const h = fixture({ claims: [attested()] });
      await expect(h.service.executeRefund(request)).resolves.toEqual(
        refusal('not-found')
      );
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reopenRefund).not.toHaveBeenCalled();
    });

    it('is reopened before its state at Stripe is recorded', async () => {
      const h = fixture({ claims: [attested()], pages: listed() });
      await expect(h.service.executeRefund(request)).resolves.toMatchObject({
        ok: true,
        outcome: 'succeeded',
        replayed: true
      });
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reopenRefund).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          refundId,
          settlementId,
          providerKey: 'stripe',
          providerRefundReference: refundReference,
          amountMinor: 500,
          currency: 'PLN',
          evidenceHash: expect.stringMatching(/^[a-f0-9]{64}$/u),
          correlationId
        })
      );
      expect(h.reopenRefund.mock.invocationCallOrder[0]).toBeLessThan(
        h.completeRefund.mock.invocationCallOrder[0]!
      );
    });

    it('is not reopened by a refund that does not match', async () => {
      const h = fixture({
        claims: [attested()],
        pages: listed(),
        observed: remoteRefund({ amount: 499 })
      });
      await expect(h.service.executeRefund(request)).resolves.toEqual(
        refusal('conflict')
      );
      expect(h.reopenRefund).not.toHaveBeenCalled();
    });

    it('records nothing when the ledger refuses to reopen it', async () => {
      const h = fixture({
        claims: [attested()],
        pages: listed(),
        reopeningKind: 'conflict'
      });
      await expect(h.service.executeRefund(request)).resolves.toEqual(
        refusal('conflict')
      );
      expect(h.completeRefund).not.toHaveBeenCalled();
    });

    it('counts only on a replayed refund that failed', async () => {
      const processing = fixture({
        claims: [{ ...local('replay'), absenceAttested: true }],
        pages: listed()
      });
      await expect(
        processing.service.executeRefund(request)
      ).resolves.toMatchObject({ ok: true });
      expect(processing.reopenRefund).not.toHaveBeenCalled();

      const claimed = fixture({
        claims: [
          { ...local('claimed', { state: 'failed' }), absenceAttested: true }
        ]
      });
      await expect(
        claimed.service.executeRefund(request)
      ).resolves.toMatchObject({ ok: false });
      expect(claimed.create).not.toHaveBeenCalled();
      expect(claimed.reopenRefund).not.toHaveBeenCalled();
    });
  });

  it('requires a persisted provider reference to match the fully scanned refund', async () => {
    const h = fixture({
      claims: [local('replay', { providerRefundReference: refundReference })],
      pages: [
        {
          object: 'list',
          data: [remoteRefund({ id: 're_different' })],
          has_more: false
        }
      ]
    });
    await expect(h.service.executeRefund(request)).resolves.toEqual(
      refusal('conflict')
    );
    expect(h.create).not.toHaveBeenCalled();
    expect(h.retrieve).not.toHaveBeenCalled();
    const missing = fixture({
      claims: [local('replay', { providerRefundReference: refundReference })]
    });
    await expect(missing.service.executeRefund(request)).resolves.toEqual(
      refusal('unavailable')
    );
    expect(missing.create).not.toHaveBeenCalled();
  });

  it.each(['pending', 'requires_action'])(
    'reports a %s refund as pending without completing it',
    async (status) => {
      const h = fixture({ observed: remoteRefund({ status }) });
      await expect(h.service.executeRefund(request)).resolves.toMatchObject({
        ok: true,
        outcome: 'pending'
      });
      expect(h.completeRefund).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['failed', 'failed'],
    ['canceled', 'cancelled']
  ])(
    'records verified %s without successful completion',
    async (status, outcome) => {
      const h = fixture({ observed: remoteRefund({ status }) });
      await expect(h.service.executeRefund(request)).resolves.toMatchObject({
        ok: true,
        outcome,
        refundId,
        providerRefundReference: refundReference
      });
      expect(h.completeRefund).not.toHaveBeenCalled();
      expect(h.failRefund).toHaveBeenCalledOnce();
      expect(h.failRefund.mock.calls[0]?.[0]).toMatchObject({
        outcome,
        completionRequestId: `stripe-refund-complete:${refundId}`
      });
    }
  );

  it('binds failure reversal to the same stable successful completion evidence', async () => {
    const success = fixture();
    expect((await success.service.executeRefund(request)).ok).toBe(true);
    const failed = fixture({ observed: remoteRefund({ status: 'failed' }) });
    expect((await failed.service.executeRefund(request)).ok).toBe(true);
    expect(failed.failRefund.mock.calls[0]?.[0].completionEvidenceHash).toBe(
      success.completeRefund.mock.calls[0]?.[0].evidenceHash
    );
    expect(failed.failRefund.mock.calls[0]?.[0].evidenceHash).not.toBe(
      success.completeRefund.mock.calls[0]?.[0].evidenceHash
    );
  });

  it('reconciles a terminal dispatch replay without creating and propagates refused accounting', async () => {
    const h = fixture({
      claims: [
        local('replay', {
          state: 'failed',
          providerRefundReference: refundReference
        })
      ],
      pages: [
        {
          object: 'list',
          data: [remoteRefund({ status: 'failed' })],
          has_more: false
        }
      ],
      observed: remoteRefund({ status: 'failed' })
    });
    expect((await h.service.executeRefund(request)).ok).toBe(true);
    expect(h.create).not.toHaveBeenCalled();
    const bad = fixture({
      observed: remoteRefund({ status: 'failed' }),
      failureError: true
    });
    expect(await bad.service.executeRefund(request)).toEqual(
      refusal('conflict')
    );
  });

  it('refuses mismatched fresh refund and payment intent evidence before completion or create', async () => {
    const badRefund = fixture({ observed: remoteRefund({ amount: 501 }) });
    await expect(badRefund.service.executeRefund(request)).resolves.toEqual(
      refusal('conflict')
    );
    expect(badRefund.completeRefund).not.toHaveBeenCalled();
    const badIntent = fixture({ intent: intent({ amount_received: 500 }) });
    await expect(badIntent.service.executeRefund(request)).resolves.toEqual(
      refusal('conflict')
    );
    expect(badIntent.list).not.toHaveBeenCalled();
    expect(badIntent.create).not.toHaveBeenCalled();
    const badEvidence = fixture({
      evidence: {
        attempt: { ...local().attempt, id: refundId },
        correlationId: originalCorrelationId
      }
    });
    await expect(badEvidence.service.executeRefund(request)).resolves.toEqual(
      refusal('conflict')
    );
    expect(badEvidence.retrieveIntent).not.toHaveBeenCalled();
    const changedCollectionKey = fixture({
      evidence: {
        attempt: { ...local().attempt, idempotencyKey: 'different-key' },
        correlationId: originalCorrelationId
      }
    });
    await expect(
      changedCollectionKey.service.executeRefund(request)
    ).resolves.toEqual(refusal('conflict'));
    expect(changedCollectionKey.retrieveIntent).not.toHaveBeenCalled();
  });

  it('scans all pages and rejects duplicate matches before creating or completing', async () => {
    const h = fixture({
      pages: [
        { object: 'list', data: [remoteRefund()], has_more: true },
        {
          object: 'list',
          data: [remoteRefund({ id: 're_another' })],
          has_more: false
        }
      ]
    });
    await expect(h.service.executeRefund(request)).resolves.toEqual(
      refusal('conflict')
    );
    expect(h.list).toHaveBeenNthCalledWith(2, {
      payment_intent: paymentIntentId,
      limit: 100,
      starting_after: refundReference
    });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.completeRefund).not.toHaveBeenCalled();
  });

  it('rejects malformed pagination and bounds, and treats the page limit as unavailable', async () => {
    for (const page of [
      { object: 'not-a-list', data: [], has_more: false },
      {
        object: 'list',
        data: [remoteRefund(), remoteRefund()],
        has_more: false
      },
      { object: 'list', data: [], has_more: true },
      {
        object: 'list',
        data: Array.from({ length: 101 }, (_, index) =>
          remoteRefund({ id: `re_${index}` })
        ),
        has_more: false
      }
    ]) {
      const h = fixture({ pages: [page] });
      await expect(h.service.executeRefund(request)).resolves.toEqual(
        refusal('conflict')
      );
      expect(h.create).not.toHaveBeenCalled();
    }
    const pages = Array.from({ length: 20 }, (_, index) => ({
      object: 'list',
      data: [remoteRefund({ id: `re_page_${index}`, metadata: {} })],
      has_more: true
    }));
    const h = fixture({ pages });
    await expect(h.service.executeRefund(request)).resolves.toEqual(
      refusal('unavailable')
    );
    expect(h.list).toHaveBeenCalledTimes(20);
    expect(h.create).not.toHaveBeenCalled();
  });

  it('treats a provider list read failure as unavailable without creating', async () => {
    const h = fixture();
    h.list.mockRejectedValueOnce(new Error('provider unavailable'));
    await expect(h.service.executeRefund(request)).resolves.toEqual(
      refusal('unavailable')
    );
    expect(h.create).not.toHaveBeenCalled();
    expect(h.completeRefund).not.toHaveBeenCalled();
  });

  it('rejects strict input violations and sanitizes claim and completion failures', async () => {
    const h = fixture();
    const accessor = { ...request };
    Object.defineProperty(accessor, 'refundId', {
      enumerable: true,
      get: () => refundId
    });
    const proxy = new Proxy(request, {
      ownKeys: () => {
        throw new Error('trap');
      }
    });
    for (const bad of [
      { ...request, extra: true },
      { ...request, refundId: 'bad' },
      { ...request, correlationId: 'bad space' },
      accessor,
      proxy,
      Object.assign(Object.create({ inherited: true }), request),
      { ...request, [Symbol('extra')]: true }
    ])
      await expect(h.service.executeRefund(bad)).resolves.toEqual(
        refusal('invalid-input')
      );
    expect(h.claimRefundDispatch).not.toHaveBeenCalled();
    const claimFailure = fixture();
    claimFailure.claimRefundDispatch.mockRejectedValueOnce(
      new Error('secret diagnostic')
    );
    await expect(claimFailure.service.executeRefund(request)).resolves.toEqual(
      refusal('unavailable')
    );
    const completionFailure = fixture({ completionError: true });
    await expect(
      completionFailure.service.executeRefund(request)
    ).resolves.toEqual(refusal('conflict'));
  });

  it('preserves the provider method receiver and evidence hash across calls', async () => {
    const h = fixture({
      claims: [local(), local('replay')],
      pages: [
        { object: 'list', data: [], has_more: false },
        { object: 'list', data: [remoteRefund()], has_more: false }
      ]
    });
    const originalCreate = h.refunds.create;
    const originalList = h.refunds.list;
    const originalRetrieve = h.refunds.retrieve;
    h.refunds.create = vi.fn(function (
      this: typeof h.refunds,
      ...args: Parameters<typeof originalCreate>
    ) {
      expect(this).toBe(h.refunds);
      return originalCreate(...args);
    });
    h.refunds.list = vi.fn(function (
      this: typeof h.refunds,
      ...args: Parameters<typeof originalList>
    ) {
      expect(this).toBe(h.refunds);
      return originalList(...args);
    });
    h.refunds.retrieve = vi.fn(function (
      this: typeof h.refunds,
      ...args: Parameters<typeof originalRetrieve>
    ) {
      expect(this).toBe(h.refunds);
      return originalRetrieve(...args);
    });
    await expect(h.service.executeRefund(request)).resolves.toMatchObject({
      ok: true
    });
    await expect(h.service.executeRefund(request)).resolves.toMatchObject({
      ok: true,
      replayed: true
    });
    expect(h.refunds.create).toHaveBeenCalledTimes(1);
    expect(h.completeRefund.mock.calls[0]![0].evidenceHash).toBe(
      h.completeRefund.mock.calls[1]![0].evidenceHash
    );
  });
});

describe('Stripe refund suspension', () => {
  it.each(['pending', 'requires_action'])(
    'records %s regression against the original completion evidence',
    async (status) => {
      const succeeded = fixture();
      await succeeded.service.executeRefund(request);
      const h = fixture({
        claims: [
          local('replay', {
            state: 'succeeded',
            providerRefundReference: refundReference
          })
        ],
        pages: [{ object: 'list', data: [remoteRefund()], has_more: false }],
        observed: remoteRefund({ status }),
        suspensionKind: 'applied'
      });
      await expect(h.service.executeRefund(request)).resolves.toEqual({
        ok: true,
        outcome: 'suspended',
        refundId,
        providerRefundReference: refundReference,
        replayed: false
      });
      expect(h.suspendRefund.mock.calls[0]?.[0]).toMatchObject({
        observedState: status === 'pending' ? 'pending' : 'action-required',
        completionRequestId: `stripe-refund-complete:${refundId}`,
        completionEvidenceHash:
          succeeded.completeRefund.mock.calls[0]?.[0].evidenceHash
      });
      expect(h.create).not.toHaveBeenCalled();
      expect(h.completeRefund).not.toHaveBeenCalled();
      expect(h.failRefund).not.toHaveBeenCalled();
    }
  );

  it('reports durable suspension replay and refuses contradictory ledger evidence', async () => {
    for (const suspensionKind of ['replay', 'conflict'] as const) {
      const h = fixture({
        claims: [local('replay', { providerRefundReference: refundReference })],
        pages: [{ object: 'list', data: [remoteRefund()], has_more: false }],
        observed: remoteRefund({ status: 'requires_action' }),
        suspensionKind
      });
      await expect(h.service.executeRefund(request)).resolves.toMatchObject(
        suspensionKind === 'replay'
          ? { ok: true, outcome: 'suspended', replayed: true }
          : refusal('conflict')
      );
      expect(h.create).not.toHaveBeenCalled();
    }
  });
});
