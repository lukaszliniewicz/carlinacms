import { describe, expect, it, vi } from 'vitest';

import {
  normalizePaymentAttemptResolutionProof,
  normalizePaymentAttemptResolutionRequest,
  normalizePaymentCollectionResolutionProof,
  normalizePaymentCollectionStopRequest,
  type PaymentAttemptResolutionRequest,
  type PaymentCollectionStopRequest
} from '@carlinacms/core/private-domain-capabilities';

const attemptRequest: PaymentAttemptResolutionRequest = {
  attemptId: '541f448e-e096-4338-8b3f-7c05a183b902',
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  providerKey: 'stripe',
  providerAttemptReference: 'cs_test_resolution',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'attempt-resolution-key',
  correlationId: 'attempt-resolution-correlation'
};

const collectionRequest: PaymentCollectionStopRequest = {
  cancellationId: '30000000-0000-4000-8000-000000000001',
  bindings: [
    {
      obligationId: '10000000-0000-4000-8000-000000000001',
      ownerReference: 'booking:test:one',
      amountMinor: 1_000,
      currency: 'PLN'
    },
    {
      obligationId: '20000000-0000-4000-8000-000000000001',
      ownerReference: 'booking:test:two',
      amountMinor: 2_500,
      currency: 'PLN'
    }
  ],
  correlationId: 'collection-resolution-correlation'
};

function collectionProof(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    ...collectionRequest,
    proofVersion: 'payment-collection-resolution-v1',
    stoppedAt: '2026-09-27T12:00:00.000Z',
    resolvedAt: '2026-09-27T12:00:01.000Z',
    attemptsHash: 'a'.repeat(64),
    ...overrides
  };
}

describe('payment collection resolution capability', () => {
  it('normalizes strict attempt-resolution requests and freezes the result', () => {
    const normalized = normalizePaymentAttemptResolutionRequest(attemptRequest);
    expect(normalized).toEqual(attemptRequest);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(
      normalizePaymentAttemptResolutionRequest({
        ...attemptRequest,
        unexpected: true
      })
    ).toBeNull();

    const getter = vi.fn(() => attemptRequest.attemptId);
    const requestWithGetter = { ...attemptRequest };
    Object.defineProperty(requestWithGetter, 'attemptId', {
      enumerable: true,
      get: getter
    });
    expect(
      normalizePaymentAttemptResolutionRequest(requestWithGetter)
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it('normalizes exact settled and closed attempt proofs', () => {
    const expected = normalizePaymentAttemptResolutionRequest(attemptRequest)!;
    expect(
      normalizePaymentAttemptResolutionProof(
        {
          ...attemptRequest,
          outcome: 'settled',
          providerSettlementReference: 'pi_test_resolution'
        },
        expected
      )
    ).toEqual({
      ...attemptRequest,
      outcome: 'settled',
      providerSettlementReference: 'pi_test_resolution'
    });
    expect(
      normalizePaymentAttemptResolutionProof(
        {
          ...attemptRequest,
          outcome: 'closed',
          providerSettlementReference: null
        },
        expected
      )
    ).toMatchObject({ outcome: 'closed', providerSettlementReference: null });
  });

  it('rejects malformed, unknown, mismatched, or unreferenced settled proofs', () => {
    const expected = normalizePaymentAttemptResolutionRequest(attemptRequest)!;
    const proof = {
      ...attemptRequest,
      outcome: 'settled',
      providerSettlementReference: 'pi_test_resolution'
    };
    expect(
      normalizePaymentAttemptResolutionProof(
        { ...proof, unexpected: true },
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentAttemptResolutionProof(
        { ...proof, attemptId: '641f448e-e096-4338-8b3f-7c05a183b902' },
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentAttemptResolutionProof(
        { ...proof, providerSettlementReference: null },
        expected
      )
    ).toBeNull();

    const getter = vi.fn(() => 'pi_test_resolution');
    const proofWithGetter = { ...proof };
    Object.defineProperty(proofWithGetter, 'providerSettlementReference', {
      enumerable: true,
      get: getter
    });
    expect(
      normalizePaymentAttemptResolutionProof(proofWithGetter, expected)
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it('normalizes a matching collection-resolution proof with a lowercase SHA-256 hash', () => {
    const expected = normalizePaymentCollectionStopRequest(collectionRequest)!;
    const normalized = normalizePaymentCollectionResolutionProof(
      collectionProof(),
      expected
    );
    expect(normalized).toEqual({
      ...expected,
      proofVersion: 'payment-collection-resolution-v1',
      stoppedAt: '2026-09-27T12:00:00.000Z',
      resolvedAt: '2026-09-27T12:00:01.000Z',
      attemptsHash: 'a'.repeat(64)
    });
    expect(Object.isFrozen(normalized)).toBe(true);
  });

  it('rejects collection-resolution proof key, echo, hash, and timestamp errors', () => {
    const expected = normalizePaymentCollectionStopRequest(collectionRequest)!;
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ unexpected: true }),
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ correlationId: 'another-correlation' }),
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ attemptsHash: 'A'.repeat(64) }),
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ attemptsHash: 'a'.repeat(63) }),
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ resolvedAt: '2026-09-27T11:59:59.000Z' }),
        expected
      )
    ).toBeNull();
    expect(
      normalizePaymentCollectionResolutionProof(
        collectionProof({ stoppedAt: '2026-02-30T12:00:00.000Z' }),
        expected
      )
    ).toBeNull();

    const getter = vi.fn(() => 'a'.repeat(64));
    const proofWithGetter = collectionProof();
    Object.defineProperty(proofWithGetter, 'attemptsHash', {
      enumerable: true,
      get: getter
    });
    expect(
      normalizePaymentCollectionResolutionProof(proofWithGetter, expected)
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
});
