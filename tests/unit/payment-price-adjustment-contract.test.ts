import { describe, expect, it, vi } from 'vitest';
import {
  normalizePaymentPriceAdjustmentProof,
  normalizePaymentPriceAdjustmentRequest,
  paymentPriceAdjustmentCapability
} from '@carlinacms/domain-contracts';

const binding = {
  obligationId: '10000000-0000-4000-8000-000000000001',
  ownerReference: 'booking:test:0',
  amountMinor: 1000,
  currency: 'PLN'
};
const otherBinding = {
  obligationId: '20000000-0000-4000-8000-000000000002',
  ownerReference: 'booking:test:1',
  amountMinor: 500,
  currency: 'PLN'
};
const adjustmentId = '30000000-0000-4000-8000-000000000003';
const input = () => ({
  adjustmentId,
  bindings: [{ ...binding }],
  change: { obligationId: binding.obligationId, nextAmountMinor: 800 },
  refundMinor: 0,
  correlationId: 'price-adjustment-test'
});
const proof = (
  request: ReturnType<typeof input>,
  overrides: Record<string, unknown> = {}
) => ({
  ...request,
  proofVersion: 'payment-price-adjustment-v1',
  appliedAt: '2026-09-27T12:00:00.000Z',
  ...overrides
});

describe('price adjustment contract', () => {
  it('detaches and freezes requests and proofs', () => {
    const original = {
      ...input(),
      bindings: [{ ...binding }, { ...otherBinding }],
      change: { obligationId: binding.obligationId, nextAmountMinor: 800 }
    };
    const normalized = normalizePaymentPriceAdjustmentRequest(original)!;
    expect(normalized).not.toBeNull();
    original.bindings[0]!.amountMinor = 2000;
    original.change.nextAmountMinor = 700;
    expect(normalized.bindings[0]!.amountMinor).toBe(1000);
    expect(normalized.change?.nextAmountMinor).toBe(800);
    expect(normalized.bindings.map((value) => value.obligationId)).toEqual([
      binding.obligationId,
      otherBinding.obligationId
    ]);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(Object.isFrozen(normalized.bindings)).toBe(true);
    expect(Object.isFrozen(normalized.bindings[0])).toBe(true);
    expect(Object.isFrozen(normalized.change)).toBe(true);

    const rawProof = proof(input());
    const normalizedProof = normalizePaymentPriceAdjustmentProof(
      rawProof,
      input()
    )!;
    expect(normalizedProof).toEqual(rawProof);
    expect(Object.isFrozen(normalizedProof)).toBe(true);
    expect(Object.isFrozen(normalizedProof.bindings)).toBe(true);
    expect(Object.isFrozen(normalizedProof.change)).toBe(true);
  });

  it('accepts refund plans only with a release or lower amount', () => {
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        refundMinor: 500
      })
    ).not.toBeNull();
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        change: { obligationId: binding.obligationId, nextAmountMinor: null },
        refundMinor: 500
      })
    ).not.toBeNull();
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        change: {
          obligationId: otherBinding.obligationId,
          nextAmountMinor: 400
        },
        bindings: [{ ...binding }, { ...otherBinding }],
        refundMinor: 500
      })
    ).toEqual(
      expect.objectContaining({
        change: {
          obligationId: otherBinding.obligationId,
          nextAmountMinor: 400
        }
      })
    );
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        change: { obligationId: binding.obligationId, nextAmountMinor: 1200 },
        refundMinor: 500
      })
    ).toBeNull();
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        change: { obligationId: binding.obligationId, nextAmountMinor: 1000 }
      })
    ).toBeNull();
  });

  it('rejects malformed requests before touching getters', () => {
    for (const invalid of [
      {
        ...input(),
        adjustmentId: '30000000-0000-4000-8000-00000000000a'.toUpperCase()
      },
      { ...input(), adjustmentId: 'not-a-uuid' },
      { ...input(), change: null, refundMinor: 0 },
      { ...input(), refundMinor: -1 },
      { ...input(), refundMinor: 1.5 },
      {
        ...input(),
        change: {
          obligationId: '40000000-0000-4000-8000-000000000004',
          nextAmountMinor: 800
        }
      },
      {
        ...input(),
        change: { obligationId: binding.obligationId, nextAmountMinor: 0 }
      },
      {
        ...input(),
        change: { obligationId: binding.obligationId, nextAmountMinor: 800.5 }
      },
      { ...input(), correlationId: 'bad correlation' },
      { ...input(), extra: true },
      null
    ]) {
      expect(normalizePaymentPriceAdjustmentRequest(invalid)).toBeNull();
    }
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        bindings: [
          { ...binding },
          { ...otherBinding, ownerReference: binding.ownerReference }
        ]
      })
    ).toBeNull();
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        bindings: [binding, { ...otherBinding, currency: 'EUR' }]
      })
    ).toBeNull();
    expect(
      normalizePaymentPriceAdjustmentRequest({
        ...input(),
        bindings: Array.from({ length: 17 }, () => binding)
      })
    ).toBeNull();

    const getter = vi.fn(() => binding.amountMinor);
    const accessor = Object.defineProperty({ ...input() }, 'refundMinor', {
      enumerable: true,
      get: getter
    });
    expect(normalizePaymentPriceAdjustmentRequest(accessor)).toBeNull();
    const changesGetter = vi.fn(() => 800);
    const changeAccessor = Object.defineProperty({ ...input() }, 'change', {
      enumerable: true,
      get: () => ({
        obligationId: binding.obligationId,
        get nextAmountMinor() {
          return changesGetter();
        }
      })
    });
    expect(normalizePaymentPriceAdjustmentRequest(changeAccessor)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    expect(changesGetter).not.toHaveBeenCalled();
  });

  it('requires an exact proof echo and canonical applied instant', () => {
    const request = normalizePaymentPriceAdjustmentRequest(input())!;
    expect(
      normalizePaymentPriceAdjustmentProof(proof(input()), request)
    ).toEqual(proof(input()));
    for (const patch of [
      { proofVersion: 'payment-price-adjustment-v2' },
      { appliedAt: '2026-09-27T12:00:00Z' },
      { appliedAt: '2026-09-27T12:00:00.000+00:00' },
      { appliedAt: 'not-a-date' },
      { refundMinor: 1 },
      { correlationId: 'other' },
      {
        change: { obligationId: binding.obligationId, nextAmountMinor: 799 }
      },
      {
        bindings: [{ ...binding, amountMinor: 999 }]
      },
      { extra: true }
    ]) {
      expect(
        normalizePaymentPriceAdjustmentProof(proof(input(), patch), request)
      ).toBeNull();
    }
    expect(
      normalizePaymentPriceAdjustmentProof(
        { ...proof(input()), bindings: [{ ...binding, amountMinor: 999 }] },
        request
      )
    ).toBeNull();
    const getter = vi.fn(() => '2026-09-27T12:00:00.000Z');
    const accessor = Object.defineProperty(proof(input()), 'appliedAt', {
      enumerable: true,
      get: getter
    });
    expect(normalizePaymentPriceAdjustmentProof(accessor, request)).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });

  it('publishes the frozen price adjustment capability', () => {
    expect(paymentPriceAdjustmentCapability).toMatchObject({
      id: 'payments.price-adjustment',
      version: 1
    });
    expect(Object.isFrozen(paymentPriceAdjustmentCapability)).toBe(true);
  });
});
