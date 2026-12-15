import { describe, expect, it, vi } from 'vitest';

import {
  normalizePaymentCollectionStopProof as normalizeProof,
  normalizePaymentCollectionStopRequest as normalizeRequest
} from '@carlinacms/core/private-domain-capabilities';

const cancellationId = '30000000-0000-4000-8000-000000000001';
const firstBinding = {
  obligationId: '10000000-0000-4000-8000-000000000001',
  ownerReference: 'booking:test:one',
  amountMinor: 1_000,
  currency: 'PLN'
};
const secondBinding = {
  obligationId: '20000000-0000-4000-8000-000000000001',
  ownerReference: 'booking:test:two',
  amountMinor: 2_500,
  currency: 'PLN'
};

function requestInput() {
  return {
    cancellationId,
    bindings: [secondBinding, firstBinding],
    correlationId: 'cancellation-test'
  };
}

function proofInput() {
  return {
    ...requestInput(),
    proofVersion: 'payment-collection-stop-v1',
    stoppedAt: '2026-09-27T12:00:00.000Z'
  };
}

describe('payment collection stop capability', () => {
  it('normalizes bindings into canonical obligation order', () => {
    expect(normalizeRequest(requestInput())).toEqual({
      cancellationId,
      bindings: [firstBinding, secondBinding],
      correlationId: 'cancellation-test'
    });
  });

  it('rejects unknown request, binding, and proof keys', () => {
    expect(
      normalizeRequest({ ...requestInput(), unexpected: true })
    ).toBeNull();
    expect(
      normalizeRequest({
        ...requestInput(),
        bindings: [{ ...firstBinding, unexpected: true }]
      })
    ).toBeNull();
    expect(
      normalizeProof(
        { ...proofInput(), unexpected: true },
        normalizeRequest(requestInput())!
      )
    ).toBeNull();
  });

  it('does not execute request, binding, or binding-array getters', () => {
    const getter = vi.fn(() => firstBinding);
    const requestWithGetter = requestInput();
    Object.defineProperty(requestWithGetter, 'cancellationId', {
      enumerable: true,
      get: getter
    });
    expect(normalizeRequest(requestWithGetter)).toBeNull();

    const bindingWithGetter = { ...firstBinding };
    Object.defineProperty(bindingWithGetter, 'amountMinor', {
      enumerable: true,
      get: getter
    });
    expect(
      normalizeRequest({
        ...requestInput(),
        bindings: [bindingWithGetter]
      })
    ).toBeNull();

    const bindingsWithGetter = [firstBinding];
    Object.defineProperty(bindingsWithGetter, '0', {
      enumerable: true,
      get: getter
    });
    expect(
      normalizeRequest({ ...requestInput(), bindings: bindingsWithGetter })
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([
    ['cancellation ID', { ...requestInput(), cancellationId: 'not-a-uuid' }],
    [
      'obligation ID',
      {
        ...requestInput(),
        bindings: [{ ...firstBinding, obligationId: 'not-a-uuid' }]
      }
    ],
    [
      'zero amount',
      { ...requestInput(), bindings: [{ ...firstBinding, amountMinor: 0 }] }
    ],
    [
      'fractional amount',
      {
        ...requestInput(),
        bindings: [{ ...firstBinding, amountMinor: 1.5 }]
      }
    ],
    [
      'unsafe amount',
      {
        ...requestInput(),
        bindings: [
          { ...firstBinding, amountMinor: Number.MAX_SAFE_INTEGER + 1 }
        ]
      }
    ]
  ])('rejects invalid %s', (_description, input) => {
    expect(normalizeRequest(input)).toBeNull();
  });

  it('accepts an exact proof echo after canonical binding normalization', () => {
    const expected = normalizeRequest(requestInput())!;
    expect(normalizeProof(proofInput(), expected)).toEqual({
      ...expected,
      proofVersion: 'payment-collection-stop-v1',
      stoppedAt: '2026-09-27T12:00:00.000Z'
    });
  });

  it('rejects a proof whose cancellation, correlation, or binding echo differs', () => {
    const expected = normalizeRequest(requestInput())!;
    expect(
      normalizeProof(
        {
          ...proofInput(),
          cancellationId: '30000000-0000-4000-8000-000000000002'
        },
        expected
      )
    ).toBeNull();
    expect(
      normalizeProof(
        { ...proofInput(), correlationId: 'other-correlation' },
        expected
      )
    ).toBeNull();
    expect(
      normalizeProof(
        {
          ...proofInput(),
          bindings: [
            { ...firstBinding, amountMinor: firstBinding.amountMinor + 1 },
            secondBinding
          ]
        },
        expected
      )
    ).toBeNull();
  });

  it.each([
    '2026-09-27T12:00:00Z',
    '2026-09-27T12:00:00.000+00:00',
    '2026-02-30T12:00:00.000Z',
    '0999-09-27T12:00:00.000Z'
  ])('rejects noncanonical stop time %s', (stoppedAt) => {
    expect(
      normalizeProof(
        { ...proofInput(), stoppedAt },
        normalizeRequest(requestInput())!
      )
    ).toBeNull();
  });
});
