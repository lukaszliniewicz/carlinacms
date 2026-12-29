import { describe, expect, it, vi } from 'vitest';
import {
  normalizePaymentCancellationCompletionProof as normalizeProof,
  normalizePaymentCancellationCompletionRequest as normalizeRequest
} from '@carlinacms/domain-contracts';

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
    cancellationId: '30000000-0000-4000-8000-000000000001',
    bindings: [{ ...secondBinding }, { ...firstBinding }],
    correlationId: 'cancellation-test',
    refundBasisPoints: 5_000,
    policyHash: 'a'.repeat(64),
    evaluatedAt: '2026-09-27T12:00:00.000Z'
  };
}

function proofInput() {
  return {
    ...requestInput(),
    proofVersion: 'payment-cancellation-completion-v1',
    collectionResolvedAt: '2026-09-27T12:01:00.000Z',
    completedAt: '2026-09-27T12:02:00.000Z',
    settledMinor: 3_500,
    refundedMinor: 2_000,
    policyRefundMinor: 1_750,
    refundsHash: 'b'.repeat(64)
  };
}

describe('payment cancellation completion contract', () => {
  it('normalizes bindings into canonical order and freezes the request', () => {
    const original = requestInput();
    const normalized = normalizeRequest(original)!;
    original.bindings[0]!.amountMinor = 42;

    expect(normalized.bindings).toEqual([firstBinding, secondBinding]);
    expect(normalized.bindings[1]!.amountMinor).toBe(2_500);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(Object.isFrozen(normalized.bindings)).toBe(true);
    expect(Object.isFrozen(normalized.bindings[0])).toBe(true);
  });

  it('accepts a proof with the exact normalized request echo', () => {
    const expected = normalizeRequest(requestInput())!;
    const normalized = normalizeProof(proofInput(), expected);

    expect(normalized).toEqual({
      ...expected,
      proofVersion: 'payment-cancellation-completion-v1',
      collectionResolvedAt: '2026-09-27T12:01:00.000Z',
      completedAt: '2026-09-27T12:02:00.000Z',
      settledMinor: 3_500,
      refundedMinor: 2_000,
      policyRefundMinor: 1_750,
      refundsHash: 'b'.repeat(64)
    });
    expect(Object.isFrozen(normalized)).toBe(true);
  });

  it('uses integer half-up policy rounding for the required refund', () => {
    const expected = normalizeRequest({
      ...requestInput(),
      bindings: [{ ...firstBinding, amountMinor: 2_000 }],
      refundBasisPoints: 5_000
    })!;
    const halfUpProof = {
      ...proofInput(),
      ...expected,
      collectionResolvedAt: expected.evaluatedAt,
      completedAt: expected.evaluatedAt,
      settledMinor: 1_001,
      refundedMinor: 501,
      policyRefundMinor: 501
    };

    expect(normalizeProof(halfUpProof, expected)?.policyRefundMinor).toBe(501);
    expect(
      normalizeProof(
        { ...halfUpProof, refundedMinor: 500, policyRefundMinor: 500 },
        expected
      )
    ).toBeNull();
  });

  it('accounts for money that did not reach the guest', () => {
    const expected = normalizeRequest(requestInput())!;
    const unpaid = (fields: object) =>
      normalizeProof(
        { ...proofInput(), refundedMinor: 1_000, ...fields },
        expected
      );
    expect(unpaid({ attestedAbsentMinor: 750 })).toMatchObject({
      refundedMinor: 1_000,
      attestedAbsentMinor: 750
    });
    expect(unpaid({ failedRefundMinor: 750 })).not.toHaveProperty(
      'attestedAbsentMinor'
    );
    const both = unpaid({ failedRefundMinor: 250, attestedAbsentMinor: 500 });
    expect(both).toMatchObject({
      attestedAbsentMinor: 500,
      failedRefundMinor: 250
    });
    // The hash that Booking keeps must not depend on the order it is given.
    expect(JSON.stringify(both)).toBe(
      JSON.stringify(
        unpaid({ attestedAbsentMinor: 500, failedRefundMinor: 250 })
      )
    );
    for (const fields of [
      {},
      { failedRefundMinor: 749 },
      { failedRefundMinor: 0, attestedAbsentMinor: 750 },
      { failedRefundMinor: -1, attestedAbsentMinor: 751 },
      { failedRefundMinor: 750.5 },
      { failedRefundMinor: '750' },
      { failedRefundMinor: undefined, attestedAbsentMinor: 750 },
      // More than the policy returns: part of it is counted twice.
      { failedRefundMinor: 751 },
      { refundedMinor: 1_750, failedRefundMinor: 750 }
    ])
      expect(unpaid(fields)).toBeNull();
  });

  it.each([
    ['negative refund basis', { refundBasisPoints: -1 }],
    ['fractional refund basis', { refundBasisPoints: 1.5 }],
    ['excess refund basis', { refundBasisPoints: 10_001 }],
    ['uppercase policy hash', { policyHash: 'A'.repeat(64) }],
    ['short policy hash', { policyHash: 'a'.repeat(63) }],
    ['noncanonical evaluated time', { evaluatedAt: '2026-09-27T12:00:00Z' }],
    ['extra request field', { extra: true }]
  ])('rejects invalid request: %s', (_description, patch) => {
    expect(normalizeRequest({ ...requestInput(), ...patch })).toBeNull();
  });

  it('rejects an aggregate binding amount above the safe-integer range', () => {
    expect(
      normalizeRequest({
        ...requestInput(),
        bindings: [
          { ...firstBinding, amountMinor: Number.MAX_SAFE_INTEGER },
          secondBinding
        ]
      })
    ).toBeNull();
  });

  it('rejects symbols and never invokes input or nested getters', () => {
    const getter = vi.fn(() => firstBinding);
    const requestWithGetter = requestInput();
    Object.defineProperty(requestWithGetter, 'correlationId', {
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

    expect(
      normalizeRequest(Object.assign(requestInput(), { [Symbol()]: 1 }))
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

  it('rejects non-enumerable request and proof fields', () => {
    const requestWithHiddenField = requestInput();
    Object.defineProperty(requestWithHiddenField, 'policyHash', {
      value: 'a'.repeat(64),
      enumerable: false
    });
    expect(normalizeRequest(requestWithHiddenField)).toBeNull();

    const proofWithHiddenField = proofInput();
    Object.defineProperty(proofWithHiddenField, 'completedAt', {
      value: '2026-09-27T12:02:00.000Z',
      enumerable: false
    });
    expect(
      normalizeProof(proofWithHiddenField, normalizeRequest(requestInput())!)
    ).toBeNull();
  });

  it.each([
    ['request echo', { correlationId: 'other-correlation' }],
    ['wrong proof version', { proofVersion: 'payment-cancellation-v0' }],
    ['unbound settlement', { settledMinor: 3_501 }],
    ['refund exceeds settlement', { refundedMinor: 3_501 }],
    ['refund below policy amount', { refundedMinor: 1_749 }],
    ['wrong policy amount', { policyRefundMinor: 1_751 }],
    ['unsafe settlement', { settledMinor: Number.MAX_SAFE_INTEGER + 1 }],
    ['negative refund', { refundedMinor: -1 }],
    ['uppercase refund hash', { refundsHash: 'B'.repeat(64) }],
    ['extra proof field', { extra: true }]
  ])('rejects invalid proof: %s', (_description, patch) => {
    expect(
      normalizeProof(
        { ...proofInput(), ...patch },
        normalizeRequest(requestInput())!
      )
    ).toBeNull();
  });

  it('rejects a proof when collection resolution or completion predates evaluation', () => {
    const expected = normalizeRequest(requestInput())!;
    expect(
      normalizeProof(
        {
          ...proofInput(),
          collectionResolvedAt: '2026-09-27T11:59:59.999Z'
        },
        expected
      )
    ).toBeNull();
    expect(
      normalizeProof(
        {
          ...proofInput(),
          completedAt: '2026-09-27T12:00:59.999Z'
        },
        expected
      )
    ).toBeNull();
  });

  it('rejects getters and symbol properties on proofs without invoking them', () => {
    const getter = vi.fn(() => '2026-09-27T12:01:00.000Z');
    const proofWithGetter = proofInput();
    Object.defineProperty(proofWithGetter, 'completedAt', {
      enumerable: true,
      get: getter
    });
    const expected = normalizeRequest(requestInput())!;

    expect(normalizeProof(proofWithGetter, expected)).toBeNull();
    expect(
      normalizeProof(Object.assign(proofInput(), { [Symbol()]: 1 }), expected)
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
});

describe('payment retained amount completion v2', () => {
  function retainedRequest(amountMinor = 2000) {
    const { refundBasisPoints: _refundBasisPoints, ...base } = requestInput();
    return { ...base, refundRule: { mode: 'retain-fixed-minor', amountMinor } };
  }
  function retainedProof() {
    const { refundBasisPoints: _refundBasisPoints, ...base } = proofInput();
    return {
      ...base,
      ...retainedRequest(),
      proofVersion: 'payment-cancellation-completion-v2',
      refundedMinor: 1500,
      policyRefundMinor: 1500
    };
  }
  it.each([
    [0, 0],
    [1000, 0],
    [2000, 0],
    [3500, 1500]
  ])('validates target for settled %i', (settledMinor, target) => {
    const expected = normalizeRequest(retainedRequest())!;
    const proof = {
      ...retainedProof(),
      settledMinor,
      refundedMinor: target,
      policyRefundMinor: target
    };
    expect(normalizeProof(proof, expected)?.proofVersion).toBe(
      'payment-cancellation-completion-v2'
    );
    expect(
      normalizeProof({ ...proof, policyRefundMinor: target + 1 }, expected)
    ).toBeNull();
    expect(
      normalizeProof(
        JSON.parse(JSON.stringify(normalizeProof(proof, expected))),
        expected
      )
    ).toEqual(normalizeProof(proof, expected));
  });
  it('accepts zero retained amount only as the explicit v2 financial rule', () => {
    const expected = normalizeRequest(retainedRequest(0))!;
    const proof = {
      ...retainedProof(),
      ...expected,
      refundedMinor: 3500,
      policyRefundMinor: 3500
    };
    expect(normalizeProof(proof, expected)?.policyRefundMinor).toBe(3500);
  });
  it('rejects hybrid, false percentage, wrong retention, target, versions and ceilings', () => {
    const expected = normalizeRequest(retainedRequest())!;
    for (const patch of [
      { refundBasisPoints: 5000 },
      { refundRule: { mode: 'retain-fixed-minor', amountMinor: 1999 } },
      { proofVersion: 'payment-cancellation-completion-v1' },
      { policyRefundMinor: 1750 },
      { refundedMinor: 3501 },
      { extra: true },
      { [Symbol('extra')]: true }
    ])
      expect(
        normalizeProof({ ...retainedProof(), ...patch }, expected)
      ).toBeNull();
    expect(
      normalizeRequest({ ...retainedRequest(), refundBasisPoints: 5000 })
    ).toBeNull();
    for (const amount of [-1, 3501, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(normalizeRequest(retainedRequest(amount))).toBeNull();
  });
  it('rejects getters, symbols and extra fields inside the rule without invocation', () => {
    const getter = vi.fn(() => 2000);
    const rule = Object.defineProperty(
      { mode: 'retain-fixed-minor' },
      'amountMinor',
      { enumerable: true, get: getter }
    );
    expect(
      normalizeRequest({ ...retainedRequest(), refundRule: rule })
    ).toBeNull();
    const expected = normalizeRequest(retainedRequest())!;
    expect(
      normalizeProof({ ...retainedProof(), refundRule: rule }, expected)
    ).toBeNull();
    for (const extra of [{ extra: 1 }, { [Symbol('extra')]: 1 }])
      expect(
        normalizeRequest({
          ...retainedRequest(),
          refundRule: { ...retainedRequest().refundRule, ...extra }
        })
      ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
  it('keeps legacy normalized request and proof property order and bytes', () => {
    const request = normalizeRequest(requestInput())!;
    const proof = normalizeProof(proofInput(), request)!;
    expect(Object.keys(request)).toEqual([
      'cancellationId',
      'bindings',
      'correlationId',
      'refundBasisPoints',
      'policyHash',
      'evaluatedAt'
    ]);
    expect(Object.keys(proof)).toEqual([
      ...Object.keys(request),
      'proofVersion',
      'collectionResolvedAt',
      'completedAt',
      'settledMinor',
      'refundedMinor',
      'policyRefundMinor',
      'refundsHash'
    ]);
    expect(
      JSON.stringify(normalizeProof(JSON.parse(JSON.stringify(proof)), request))
    ).toBe(JSON.stringify(proof));
  });
});
