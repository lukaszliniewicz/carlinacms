import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentCollectionResolutionContract,
  PaymentRefundExecutionContract
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import { createPaymentsCancellationCompletionProvider } from '../../packages/modules/payments/src/server/cancellation-completion';

const binding = {
  obligationId: '11111111-1111-4111-8111-111111111111',
  ownerReference: 'booking:deposit',
  amountMinor: 1000,
  currency: 'PLN'
};
const request = {
  cancellationId: '22222222-2222-4222-8222-222222222222',
  bindings: [binding],
  correlationId: 'booking:cancel-1',
  refundBasisPoints: 2500,
  policyHash: 'a'.repeat(64),
  evaluatedAt: '2026-09-28T12:00:00.000Z'
};
function fixture() {
  const transaction = vi.fn();
  const resolveCollection =
    vi.fn<PaymentCollectionResolutionContract['resolveCollection']>();
  const executeRefund =
    vi.fn<PaymentRefundExecutionContract['executeRefund']>();
  const provider = createPaymentsCancellationCompletionProvider({
    database: { transaction } as unknown as PaymentsDatabase,
    systemActorId: 'booking-cancellation-completion',
    collectionResolution: { resolveCollection },
    refundExecution: { executeRefund }
  });
  return { provider, transaction, resolveCollection, executeRefund };
}

describe('Payments cancellation completion port', () => {
  it('rejects malformed policy input before resolution, database or refund execution', async () => {
    const { provider, transaction, resolveCollection, executeRefund } =
      fixture();
    const getter = vi.fn(() => request.policyHash);
    const accessor = Object.defineProperty({ ...request }, 'policyHash', {
      get: getter
    });
    for (const invalid of [
      { ...request, refundBasisPoints: -1 },
      { ...request, refundBasisPoints: 10001 },
      { ...request, policyHash: 'not-a-hash' },
      { ...request, bindings: [binding, binding] },
      accessor,
      null
    ]) {
      await expect(
        provider.completeCancellation(invalid as typeof request)
      ).resolves.toEqual({
        ok: false,
        code: 'invalid-input'
      });
    }
    expect(getter).not.toHaveBeenCalled();
    expect(resolveCollection).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(executeRefund).not.toHaveBeenCalled();
  });

  it('requires an exact collection resolution proof before database work', async () => {
    const { provider, transaction, resolveCollection, executeRefund } =
      fixture();
    resolveCollection.mockResolvedValue({
      ok: true,
      proof: {
        cancellationId: request.cancellationId,
        bindings: [{ ...binding, amountMinor: 2000 }],
        correlationId: request.correlationId,
        proofVersion: 'payment-collection-resolution-v1',
        stoppedAt: '2026-09-28T12:00:01.000Z',
        resolvedAt: '2026-09-28T12:00:02.000Z',
        attemptsHash: 'b'.repeat(64)
      }
    });
    await expect(provider.completeCancellation(request)).resolves.toEqual({
      ok: false,
      code: 'conflict'
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(executeRefund).not.toHaveBeenCalled();
  });

  it('bounds database exceptions after a valid resolution proof', async () => {
    const { provider, transaction, resolveCollection, executeRefund } =
      fixture();
    resolveCollection.mockResolvedValue({
      ok: true,
      proof: {
        cancellationId: request.cancellationId,
        bindings: [binding],
        correlationId: request.correlationId,
        proofVersion: 'payment-collection-resolution-v1',
        stoppedAt: '2026-09-28T12:00:01.000Z',
        resolvedAt: '2026-09-28T12:00:02.000Z',
        attemptsHash: 'b'.repeat(64)
      }
    });
    transaction.mockRejectedValue(new Error('private database detail'));
    const result = await provider.completeCancellation(request);
    expect(result).toEqual({ ok: false, code: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain('private database detail');
    expect(executeRefund).not.toHaveBeenCalled();
  });

  it('rejects malformed trusted configuration', () => {
    const database = { transaction: vi.fn() } as unknown as PaymentsDatabase;
    const collectionResolution = {
      resolveCollection: vi.fn()
    } as unknown as PaymentCollectionResolutionContract;
    expect(() =>
      createPaymentsCancellationCompletionProvider({
        database,
        systemActorId: 'actor',
        collectionResolution,
        refundExecution: null as never
      })
    ).toThrow(TypeError);
    expect(() =>
      createPaymentsCancellationCompletionProvider({
        database,
        systemActorId: 'private@example.test',
        collectionResolution
      })
    ).toThrow(TypeError);
  });
});
