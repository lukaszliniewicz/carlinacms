import { describe, expect, it, vi } from 'vitest';
import {
  normalizePaymentCancellationInspectionRequest as request,
  normalizePaymentCancellationInspectionSnapshot as snapshot
} from '@carlinacms/core/private-domain-capabilities';
const binding = {
  obligationId: '10000000-0000-4000-8000-000000000001',
  ownerReference: 'booking:test:0',
  amountMinor: 1000,
  currency: 'PLN'
};
const input = () => ({
  bindings: [{ ...binding }],
  correlationId: 'inspection-test'
});
const observation = () => ({
  ...binding,
  lockVersion: 1,
  state: 'settled',
  settledMinor: 1000,
  refundedMinor: 100,
  unresolvedAttemptCount: 0,
  unresolvedRefundCount: 1,
  suspendedRefundCount: 1,
  openDisputeCount: 0
});
const value = () => ({
  observedAt: '2026-09-27T12:00:00.000Z',
  obligations: [observation()]
});
describe('cancellation inspection contract', () => {
  it('detaches and freezes input and observations', () => {
    const original = input();
    const normalized = request(original)!;
    original.bindings[0]!.amountMinor = 2000;
    expect(normalized.bindings[0]!.amountMinor).toBe(1000);
    const raw = value();
    const normalizedSnapshot = snapshot(raw, normalized)!;
    raw.obligations[0]!.refundedMinor = 500;
    expect(normalizedSnapshot.obligations[0]!.refundedMinor).toBe(100);
    expect(Object.isFrozen(normalized.bindings[0])).toBe(true);
    expect(Object.isFrozen(normalizedSnapshot.obligations)).toBe(true);
  });
  it('rejects duplicate owners, mixed currency and more than 16 bindings', () => {
    const other = {
      ...binding,
      obligationId: '20000000-0000-4000-8000-000000000001'
    };
    expect(request({ ...input(), bindings: [binding, other] })).toBeNull();
    expect(
      request({
        ...input(),
        bindings: [
          binding,
          { ...other, ownerReference: 'other', currency: 'EUR' }
        ]
      })
    ).toBeNull();
    expect(
      request({
        ...input(),
        bindings: Array.from({ length: 17 }, () => binding)
      })
    ).toBeNull();
  });
  it('never invokes field or array getters', () => {
    const getter = vi.fn(() => binding);
    const array = [binding];
    Object.defineProperty(array, '0', { enumerable: true, get: getter });
    expect(request({ ...input(), bindings: array })).toBeNull();
    expect(
      request(Object.defineProperty(input(), 'correlationId', { get: getter }))
    ).toBeNull();
    expect(getter).not.toHaveBeenCalled();
    expect(
      request({
        ...input(),
        bindings: Object.assign([binding], { extra: true })
      })
    ).toBeNull();
  });
  it.each([
    { settledMinor: 1001 },
    { refundedMinor: 1001 },
    { lockVersion: 0 },
    { state: 'open' },
    { state: 'partially-settled' },
    { unresolvedRefundCount: 0 },
    { unresolvedAttemptCount: 257 },
    { ownerReference: 'wrong' },
    { extra: true }
  ])('rejects inconsistent or mismatched observation %j', (patch) => {
    expect(
      snapshot(
        { ...value(), obligations: [{ ...observation(), ...patch }] },
        request(input())!
      )
    ).toBeNull();
  });
  it('rejects noncanonical time and missing bound obligation', () => {
    expect(
      snapshot(
        { ...value(), observedAt: '2026-09-27T12:00:00Z' },
        request(input())!
      )
    ).toBeNull();
    expect(
      snapshot({ ...value(), obligations: [] }, request(input())!)
    ).toBeNull();
  });
});
