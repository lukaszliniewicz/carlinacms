import { describe, expect, it, vi } from 'vitest';

import type { PaymentRefundExecutionContract } from '@carlinacms/domain-contracts';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import { createPaymentsPriceAdjustmentProvider } from '../../packages/modules/payments/src/server/price-adjustment';

const obligationId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const adjustmentId = '33333333-3333-4333-8333-333333333333';
const binding = {
  obligationId,
  ownerReference: 'booking:deposit',
  amountMinor: 1000,
  currency: 'PLN'
};
const applyRequest = {
  adjustmentId,
  bindings: [binding],
  change: { obligationId, nextAmountMinor: 800 },
  refundMinor: 0,
  correlationId: 'booking:adjust-1'
};
const refundRequest = {
  adjustmentId,
  bindings: [binding],
  change: null,
  refundMinor: 200,
  correlationId: 'booking:adjust-refund-1'
};
const refundRequestId = `price-adjustment-refund:${adjustmentId}:${settlementId}`;
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'refund-1',
  settlementId,
  requestId: refundRequestId,
  amountMinor: 200,
  currency: 'PLN',
  state: 'requested',
  reopenedId: null as string | null,
  ...overrides
});
const reported = (
  state: 'paid' | 'pending' | 'failed',
  overrides: Record<string, unknown> = {}
) => ({
  refundId: 'refund-1',
  amountMinor: 200,
  state,
  attestedAbsentBefore: false,
  ...overrides
});

function applyFixture() {
  const transaction = vi.fn();
  const provider = createPaymentsPriceAdjustmentProvider({
    database: { transaction } as unknown as PaymentsDatabase,
    systemActorId: 'booking-price-adjustment'
  });
  return { provider, transaction };
}

function refundsFixture(
  rows: ReturnType<typeof row>[],
  executeRefund?: PaymentRefundExecutionContract['executeRefund']
) {
  const current = rows.map((item) => ({ ...item }));
  const query = {
    from: () => query,
    innerJoin: () => query,
    leftJoin: () => query,
    where: () => query,
    limit: async () => current
  };
  const select = vi.fn(() => query);
  const provider = createPaymentsPriceAdjustmentProvider({
    database: {
      transaction: vi.fn(),
      select
    } as unknown as PaymentsDatabase,
    systemActorId: 'booking-price-adjustment',
    ...(executeRefund ? { refundExecution: { executeRefund } } : {})
  });
  return { provider, select, current };
}

describe('Payments price adjustment port', () => {
  it('rejects malformed trusted configuration', () => {
    const database = { transaction: vi.fn() } as unknown as PaymentsDatabase;
    for (const options of [
      undefined,
      { database: null as never, systemActorId: 'actor' },
      { database, systemActorId: 'private@example.test' },
      { database, systemActorId: 'a'.repeat(121) },
      {
        database,
        systemActorId: 'actor',
        refundExecution: null as never
      },
      {
        database,
        systemActorId: 'actor',
        refundExecution: {} as never
      }
    ]) {
      expect(() =>
        createPaymentsPriceAdjustmentProvider(options as never)
      ).toThrow(TypeError);
    }
  });

  it('rejects malformed adjustment input before database work', async () => {
    const { provider, transaction } = applyFixture();
    const getter = vi.fn(() => applyRequest.refundMinor);
    const accessor = Object.defineProperty({ ...applyRequest }, 'refundMinor', {
      enumerable: true,
      get: getter
    });
    for (const invalid of [
      { ...applyRequest, adjustmentId: 'not-a-uuid' },
      { ...applyRequest, refundMinor: -1 },
      { ...applyRequest, change: null, refundMinor: 0 },
      accessor,
      null
    ]) {
      await expect(
        provider.applyPriceAdjustment(invalid as typeof applyRequest)
      ).resolves.toEqual({
        ok: false,
        code: 'invalid-input'
      });
    }
    expect(getter).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('maps database failure to a bounded unavailable result', async () => {
    const { provider, transaction } = applyFixture();
    transaction.mockRejectedValue(new Error('private database detail'));
    const result = await provider.applyPriceAdjustment(applyRequest);
    expect(result).toEqual({ ok: false, code: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain('private database detail');
  });

  it('rejects malformed refund requests before reading the ledger', async () => {
    const { provider, select } = refundsFixture([row()]);
    await expect(
      provider.advanceRefunds({
        ...refundRequest,
        refundMinor: -1
      })
    ).resolves.toEqual({
      ok: false,
      code: 'invalid-input'
    });
    expect(select).not.toHaveBeenCalled();
  });

  it('reports a zero refund plan as paid without database work', async () => {
    const { provider, select } = refundsFixture([row()]);
    await expect(provider.advanceRefunds(applyRequest)).resolves.toEqual({
      ok: true,
      state: 'paid',
      refundedMinor: 0,
      refunds: []
    });
    expect(select).not.toHaveBeenCalled();
  });

  it('requires the reserved refunds to sum to the requested amount', async () => {
    const executeRefund =
      vi.fn<PaymentRefundExecutionContract['executeRefund']>();
    const { provider } = refundsFixture(
      [row({ amountMinor: 199 })],
      executeRefund
    );
    await expect(provider.advanceRefunds(refundRequest)).resolves.toEqual({
      ok: false,
      code: 'unavailable'
    });
    expect(executeRefund).not.toHaveBeenCalled();
  });

  it('treats missing execution and no-provider as pending and ignores other adjustments', async () => {
    const missing = refundsFixture([
      row(),
      row({ id: 'refund-other', requestId: 'manual-refund' })
    ]);
    await expect(
      missing.provider.advanceRefunds(refundRequest)
    ).resolves.toEqual({
      ok: true,
      state: 'pending',
      refundedMinor: 0,
      refunds: [reported('pending')]
    });

    const executeRefund =
      vi.fn<PaymentRefundExecutionContract['executeRefund']>();
    executeRefund.mockResolvedValue({ ok: false, code: 'no-provider' });
    const noProvider = refundsFixture([row()], executeRefund);
    await expect(
      noProvider.provider.advanceRefunds(refundRequest)
    ).resolves.toEqual({
      ok: true,
      state: 'pending',
      refundedMinor: 0,
      refunds: [reported('pending')]
    });
    expect(executeRefund).toHaveBeenCalledExactlyOnceWith({
      refundId: 'refund-1',
      settlementId,
      correlationId: refundRequest.correlationId
    });
  });

  it('reports pending, paid and failed rows from the current ledger', async () => {
    const pending = refundsFixture([row()], async () => ({
      ok: false,
      code: 'pending'
    }));
    await expect(
      pending.provider.advanceRefunds(refundRequest)
    ).resolves.toEqual({
      ok: true,
      state: 'pending',
      refundedMinor: 0,
      refunds: [reported('pending')]
    });

    const paid = refundsFixture([row()], async () => {
      paid.current[0]!.state = 'succeeded';
      return { ok: true };
    });
    await expect(paid.provider.advanceRefunds(refundRequest)).resolves.toEqual({
      ok: true,
      state: 'paid',
      refundedMinor: 200,
      refunds: [reported('paid')]
    });

    const failed = refundsFixture(
      [
        row({ id: 'refund-1', amountMinor: 100 }),
        row({ id: 'refund-2', amountMinor: 100, state: 'succeeded' })
      ],
      async () => {
        failed.current[0]!.state = 'failed';
        return { ok: false, code: 'failed' };
      }
    );
    await expect(
      failed.provider.advanceRefunds(refundRequest)
    ).resolves.toEqual({
      ok: true,
      state: 'failed',
      refundedMinor: 100,
      refunds: [
        reported('failed', { amountMinor: 100 }),
        reported('paid', { refundId: 'refund-2', amountMinor: 100 })
      ]
    });
  });

  it('reports each refund on its own, also one that was found again', async () => {
    const attestedAt = new Date('2026-12-20T10:00:00.000Z');
    const { provider } = refundsFixture(
      [
        row({
          id: 'refund-1',
          amountMinor: 150,
          state: 'failed',
          providerRefundReference: null,
          updatedAt: attestedAt
        }),
        row({ id: 'refund-2', amountMinor: 50, reopenedId: 'receipt-1' })
      ],
      async ({ refundId }) => ({
        ok: false,
        code: refundId === 'refund-1' ? 'absent' : 'pending'
      })
    );
    await expect(provider.advanceRefunds(refundRequest)).resolves.toEqual({
      ok: true,
      state: 'pending',
      refundedMinor: 0,
      refunds: [
        reported('failed', { amountMinor: 150 }),
        reported('pending', {
          refundId: 'refund-2',
          amountMinor: 50,
          attestedAbsentBefore: true
        })
      ],
      attestedAbsentAt: attestedAt.toISOString()
    });
  });

  it('fails unavailable on an unavailable execution unless rows ended', async () => {
    const unavailable = refundsFixture([row()], async () => ({
      ok: false,
      code: 'unavailable'
    }));
    await expect(
      unavailable.provider.advanceRefunds(refundRequest)
    ).resolves.toEqual({
      ok: false,
      code: 'unavailable'
    });

    const ended = refundsFixture([row()], async () => {
      ended.current[0]!.state = 'succeeded';
      return { ok: false, code: 'unavailable' };
    });
    await expect(ended.provider.advanceRefunds(refundRequest)).resolves.toEqual(
      {
        ok: true,
        state: 'paid',
        refundedMinor: 200,
        refunds: [reported('paid')]
      }
    );
  });

  it('bounds execution and ledger exceptions', async () => {
    const thrown = refundsFixture([row()], async () => {
      throw new Error('private provider detail');
    });
    const result = await thrown.provider.advanceRefunds(refundRequest);
    expect(result).toEqual({ ok: false, code: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain('private provider detail');

    const broken = createPaymentsPriceAdjustmentProvider({
      database: {
        transaction: vi.fn(),
        select: vi.fn(() => {
          throw new Error('private database detail');
        })
      } as unknown as PaymentsDatabase,
      systemActorId: 'booking-price-adjustment'
    });
    await expect(broken.advanceRefunds(refundRequest)).resolves.toEqual({
      ok: false,
      code: 'unavailable'
    });
  });
});
