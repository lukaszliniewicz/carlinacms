import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentAttemptResolutionContract,
  PaymentCollectionStopContract
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import { createPaymentsCollectionResolutionProvider } from '../../packages/modules/payments/src/server/collection-resolution';

const binding = {
  obligationId: '11111111-1111-4111-8111-111111111111',
  ownerReference: 'booking:deposit',
  amountMinor: 1000,
  currency: 'PLN'
};
const request = {
  cancellationId: '22222222-2222-4222-8222-222222222222',
  bindings: [binding],
  correlationId: 'booking:cancel-1'
};
function fixture() {
  const transaction = vi.fn();
  const stopCollection =
    vi.fn<PaymentCollectionStopContract['stopCollection']>();
  const resolveAttempt =
    vi.fn<PaymentAttemptResolutionContract['resolveAttempt']>();
  const provider = createPaymentsCollectionResolutionProvider({
    database: { transaction } as unknown as PaymentsDatabase,
    systemActorId: 'booking-collection-stop',
    collectionStop: { stopCollection },
    attemptResolution: { resolveAttempt }
  });
  return { provider, transaction, stopCollection, resolveAttempt };
}

describe('Payments collection resolution port', () => {
  it('rejects an ambiguous or accessor manifest before stop, database or provider work', async () => {
    const { provider, transaction, stopCollection, resolveAttempt } = fixture();
    const getter = vi.fn(() => request.correlationId);
    const accessor = Object.defineProperty({ ...request }, 'correlationId', {
      get: getter
    });
    for (const invalid of [
      { ...request, bindings: [binding, binding] },
      { ...request, bindings: [{ ...binding, amountMinor: 0 }] },
      { ...request, cancellationId: 'invalid' },
      accessor,
      null
    ]) {
      await expect(
        provider.resolveCollection(invalid as typeof request)
      ).resolves.toEqual({
        ok: false,
        code: 'invalid-input'
      });
    }
    expect(getter).not.toHaveBeenCalled();
    expect(stopCollection).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(resolveAttempt).not.toHaveBeenCalled();
  });

  it('requires an exact stop proof before any database or attempt call', async () => {
    const { provider, transaction, stopCollection, resolveAttempt } = fixture();
    stopCollection.mockResolvedValue({
      ok: true,
      proof: {
        ...request,
        proofVersion: 'payment-collection-stop-v1',
        stoppedAt: '2026-09-28T12:00:00.000Z',
        bindings: [{ ...binding, amountMinor: 2000 }]
      }
    });
    await expect(provider.resolveCollection(request)).resolves.toEqual({
      ok: false,
      code: 'unavailable'
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(resolveAttempt).not.toHaveBeenCalled();
  });

  it('rejects an explicit malformed settlement consumer configuration', () => {
    const database = { transaction: vi.fn() } as unknown as PaymentsDatabase;
    const collectionStop = {
      stopCollection: vi.fn()
    } as unknown as PaymentCollectionStopContract;
    const attemptResolution = {
      resolveAttempt: vi.fn()
    } as unknown as PaymentAttemptResolutionContract;
    expect(() =>
      createPaymentsCollectionResolutionProvider({
        database,
        systemActorId: 'booking-collection-stop',
        collectionStop,
        attemptResolution,
        settlementConsumer: null as never
      })
    ).toThrow(TypeError);
  });
});
