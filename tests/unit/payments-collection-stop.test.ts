import { describe, expect, it, vi } from 'vitest';

import {
  createPaymentsCollectionStopProvider,
  hasPaymentsCollectionStop
} from '../../packages/modules/payments/src/server/collection-stop';
import { createPaymentsRepository } from '../../packages/modules/payments/src/server/repository';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';

const binding = {
  obligationId: '11111111-1111-4111-8111-111111111111',
  ownerReference: 'booking:schedule-1:deposit',
  amountMinor: 1000,
  currency: 'PLN'
};
const request = {
  cancellationId: '22222222-2222-4222-8222-222222222222',
  bindings: [binding],
  correlationId: 'booking:cancel-1'
};
const systemActorId = 'booking-collection-stop';

function providerWithTransaction(transaction: ReturnType<typeof vi.fn>) {
  return createPaymentsCollectionStopProvider({
    database: { transaction } as unknown as PaymentsDatabase,
    systemActorId
  });
}

describe('Payments collection stop port', () => {
  it('rejects malformed and ambiguous manifests before a transaction', async () => {
    const transaction = vi.fn();
    const provider = providerWithTransaction(transaction);
    const getter = vi.fn(() => request.correlationId);
    const accessor = Object.defineProperty({ ...request }, 'correlationId', {
      get: getter
    });
    for (const invalid of [
      { ...request, bindings: [binding, binding] },
      { ...request, bindings: [{ ...binding, amountMinor: 0 }] },
      { ...request, cancellationId: 'not-a-uuid' },
      { ...request, actorId: 'spoofed' },
      accessor,
      null
    ]) {
      await expect(
        provider.stopCollection(invalid as typeof request)
      ).resolves.toEqual({ ok: false, code: 'invalid-input' });
    }
    expect(transaction).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
    expect(Object.isFrozen(provider)).toBe(true);
  });

  it('preserves transient dispatch failures for the adapter unavailable response', async () => {
    const database = {
      transaction: async () => {
        throw new Error('database unavailable');
      }
    } as unknown as PaymentsDatabase;
    await expect(
      createPaymentsRepository({ database }).authorizeCollectionDispatch({
        attemptId: request.cancellationId,
        obligationId: binding.obligationId,
        providerKey: 'stripe',
        idempotencyKey: 'attempt-1'
      })
    ).rejects.toThrow('database unavailable');
  });

  it('keeps database errors bounded', async () => {
    const transaction = vi.fn(async () => {
      throw new Error('private database detail');
    });
    const result =
      await providerWithTransaction(transaction).stopCollection(request);
    expect(result).toEqual({ ok: false, code: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain('private database detail');
    expect(transaction).toHaveBeenCalledOnce();
  });

  it('treats any matching fence row as a stop even if its receipt is malformed', async () => {
    const forUpdate = vi.fn().mockResolvedValue([{ id: 'malformed-receipt' }]);
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => ({ for: forUpdate }) })
        })
      })
    };
    await expect(
      hasPaymentsCollectionStop(tx as never, binding.obligationId)
    ).resolves.toBe(true);
    expect(forUpdate).toHaveBeenCalledWith('update');
  });

  it('rejects invalid trusted configuration', () => {
    const database = { transaction: vi.fn() } as unknown as PaymentsDatabase;
    for (const actor of [
      '',
      'private@example.test',
      'a'.repeat(121),
      ' actor'
    ]) {
      expect(() =>
        createPaymentsCollectionStopProvider({
          database,
          systemActorId: actor
        })
      ).toThrow(TypeError);
    }
    expect(() =>
      createPaymentsCollectionStopProvider({
        database: {} as PaymentsDatabase,
        systemActorId
      })
    ).toThrow(TypeError);
  });
});
