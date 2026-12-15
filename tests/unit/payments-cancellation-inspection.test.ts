import { describe, expect, it, vi } from 'vitest';
import { createPaymentsCancellationInspectionProvider } from '../../packages/modules/payments/src/server/cancellation-inspection';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';

const binding = {
  obligationId: '11111111-1111-4111-8111-111111111111',
  ownerReference: 'booking:schedule-1:deposit',
  amountMinor: 1000,
  currency: 'PLN'
};
const request = { bindings: [binding], correlationId: 'booking:cancel-1' };

function providerWithTransaction(transaction: ReturnType<typeof vi.fn>) {
  return createPaymentsCancellationInspectionProvider({
    database: { transaction } as unknown as PaymentsDatabase
  });
}

describe('Payments cancellation inspection read port', () => {
  it('rejects malformed and ambiguous bindings before opening a transaction', async () => {
    const transaction = vi.fn();
    const provider = providerWithTransaction(transaction);
    await expect(
      provider.inspectCancellation({ ...request, bindings: [binding, binding] })
    ).resolves.toEqual({
      ok: false,
      correlationId: request.correlationId,
      code: 'invalid-input'
    });
    await expect(
      provider.inspectCancellation({
        ...request,
        correlationId: 'bad correlation'
      })
    ).resolves.toEqual({
      ok: false,
      correlationId: 'invalid-correlation',
      code: 'invalid-input'
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('maps database failure to a bounded result without exposing details', async () => {
    const unavailable = vi.fn(async () => {
      throw new Error('private database detail');
    });
    const result =
      await providerWithTransaction(unavailable).inspectCancellation(request);
    expect(result).toEqual({
      ok: false,
      correlationId: request.correlationId,
      code: 'unavailable'
    });
    expect(JSON.stringify(result)).not.toContain('private database detail');
  });
});
