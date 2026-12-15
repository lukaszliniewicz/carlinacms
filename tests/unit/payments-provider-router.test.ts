import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentAttemptResolutionContract,
  PaymentProviderAdapter,
  PaymentRefundExecutionContract
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import { createPaymentProviderRouter } from '../../packages/modules/payments/src/server/provider-router';

const request = Object.freeze({
  attemptId: '541f448e-e096-4338-8b3f-7c05a183b902',
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  providerKey: 'stripe',
  providerAttemptReference: 'cs_test_router',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'router-idempotency-key',
  correlationId: 'router-correlation'
});

const refund = Object.freeze({
  refundId: '8d5b4a0e-2f6c-4f5b-9a41-6f5e2c7b1d33',
  settlementId: 'b1f0c9f3-6a2d-4a94-8a53-6d1f2e3c4b55',
  correlationId: 'router-refund-correlation'
});

/** The refund lookup chain, reduced to the four calls the router makes. */
function refundDatabase(rows: readonly unknown[]) {
  const limit = vi.fn(async () => rows);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return {
    database: { select } as unknown as PaymentsDatabase,
    select,
    from,
    where,
    limit
  };
}

function stripeAdapter(overrides: Partial<PaymentProviderAdapter> = {}) {
  const resolveAttempt = vi.fn<
    PaymentAttemptResolutionContract['resolveAttempt']
  >(async () => ({ ok: false, code: 'conflict' }));
  const executeRefund = vi.fn<PaymentRefundExecutionContract['executeRefund']>(
    async () => ({ ok: true })
  );
  const adapter: PaymentProviderAdapter = {
    providerKey: 'stripe',
    attemptResolution: { resolveAttempt },
    refundExecution: { executeRefund },
    ...overrides
  };
  return { adapter, resolveAttempt, executeRefund };
}

describe('Payments provider router', () => {
  it('rejects an adapter whose provider key is missing, empty, or too long', () => {
    for (const providerKey of ['', 'x'.repeat(65)]) {
      expect(() =>
        createPaymentProviderRouter({
          database: refundDatabase([]).database,
          adapters: [{ providerKey }]
        })
      ).toThrow(`Payment provider "${providerKey}" has an invalid adapter.`);
    }
    expect(() =>
      createPaymentProviderRouter({
        database: refundDatabase([]).database,
        // A contribution registers its adapter at runtime; this one is not a key.
        adapters: [{ providerKey: 7 } as unknown as PaymentProviderAdapter]
      })
    ).toThrow('Payment provider "7" has an invalid adapter.');
  });

  it('rejects one provider key registered twice', () => {
    expect(() =>
      createPaymentProviderRouter({
        database: refundDatabase([]).database,
        adapters: [{ providerKey: 'stripe' }, { providerKey: 'stripe' }]
      })
    ).toThrow('Payment provider "stripe" is registered twice.');
  });

  it('rejects a present contract without its method', () => {
    expect(() =>
      createPaymentProviderRouter({
        database: refundDatabase([]).database,
        adapters: [
          {
            providerKey: 'stripe',
            attemptResolution: {} as PaymentAttemptResolutionContract
          }
        ]
      })
    ).toThrow('Payment provider "stripe" has an invalid adapter.');
    expect(() =>
      createPaymentProviderRouter({
        database: refundDatabase([]).database,
        adapters: [
          {
            providerKey: 'stripe',
            refundExecution: {
              executeRefund: 'no'
            } as unknown as PaymentRefundExecutionContract
          }
        ]
      })
    ).toThrow('Payment provider "stripe" has an invalid adapter.');
  });

  it('answers invalid-input for a malformed attempt request without routing it', async () => {
    const { adapter, resolveAttempt } = stripeAdapter();
    const router = createPaymentProviderRouter({
      database: refundDatabase([]).database,
      adapters: [adapter]
    });
    await expect(
      router.attemptResolution.resolveAttempt({
        ...request,
        attemptId: 'not-a-uuid'
      })
    ).resolves.toEqual({ ok: false, code: 'invalid-input' });
    expect(resolveAttempt).not.toHaveBeenCalled();
  });

  it('answers unavailable for an unregistered provider key', async () => {
    const { adapter, resolveAttempt } = stripeAdapter();
    const router = createPaymentProviderRouter({
      database: refundDatabase([]).database,
      adapters: [adapter]
    });
    await expect(
      router.attemptResolution.resolveAttempt({
        ...request,
        providerKey: 'bank-transfer'
      })
    ).resolves.toEqual({ ok: false, code: 'unavailable' });
    expect(resolveAttempt).not.toHaveBeenCalled();
  });

  it('answers unavailable for a provider without attempt resolution', async () => {
    const router = createPaymentProviderRouter({
      database: refundDatabase([]).database,
      adapters: [{ providerKey: 'stripe' }]
    });
    await expect(
      router.attemptResolution.resolveAttempt(request)
    ).resolves.toEqual({ ok: false, code: 'unavailable' });
  });

  it('sends a normalized attempt request to its provider adapter', async () => {
    const { adapter, resolveAttempt } = stripeAdapter();
    const router = createPaymentProviderRouter({
      database: refundDatabase([]).database,
      adapters: [adapter]
    });
    await expect(
      router.attemptResolution.resolveAttempt(request)
    ).resolves.toEqual({ ok: false, code: 'conflict' });
    expect(resolveAttempt).toHaveBeenCalledTimes(1);
    expect(resolveAttempt).toHaveBeenCalledWith(request);
  });

  it('answers conflict when the refund row is missing or belongs elsewhere', async () => {
    const { adapter, executeRefund } = stripeAdapter();
    const missing = createPaymentProviderRouter({
      database: refundDatabase([]).database,
      adapters: [adapter]
    });
    await expect(
      missing.refundExecution.executeRefund(refund)
    ).resolves.toEqual({
      ok: false,
      code: 'conflict'
    });
    const mismatched = createPaymentProviderRouter({
      database: refundDatabase([
        { settlementId: 'another-settlement', providerKey: 'stripe' }
      ]).database,
      adapters: [adapter]
    });
    await expect(
      mismatched.refundExecution.executeRefund(refund)
    ).resolves.toEqual({ ok: false, code: 'conflict' });
    expect(executeRefund).not.toHaveBeenCalled();
  });

  it('answers conflict when the refund provider has no adapter', async () => {
    const router = createPaymentProviderRouter({
      database: refundDatabase([
        { settlementId: refund.settlementId, providerKey: 'bank-transfer' }
      ]).database,
      adapters: [stripeAdapter().adapter]
    });
    await expect(router.refundExecution.executeRefund(refund)).resolves.toEqual(
      {
        ok: false,
        code: 'conflict'
      }
    );
  });

  it('answers unavailable when the refund adapter cannot execute refunds', async () => {
    const router = createPaymentProviderRouter({
      database: refundDatabase([
        { settlementId: refund.settlementId, providerKey: 'stripe' }
      ]).database,
      adapters: [{ providerKey: 'stripe' }]
    });
    await expect(router.refundExecution.executeRefund(refund)).resolves.toEqual(
      {
        ok: false,
        code: 'unavailable'
      }
    );
  });

  it('returns the refund adapter result for the row provider key', async () => {
    const { adapter, executeRefund } = stripeAdapter();
    const chain = refundDatabase([
      { settlementId: refund.settlementId, providerKey: 'stripe' }
    ]);
    const router = createPaymentProviderRouter({
      database: chain.database,
      adapters: [adapter]
    });
    await expect(router.refundExecution.executeRefund(refund)).resolves.toEqual(
      {
        ok: true
      }
    );
    expect(executeRefund).toHaveBeenCalledTimes(1);
    expect(executeRefund).toHaveBeenCalledWith(refund);
    expect(chain.limit).toHaveBeenCalledWith(1);
  });

  it('lets a database failure escape to the completion provider', async () => {
    const limit = vi.fn(async () => {
      throw new Error('database unavailable');
    });
    const database = {
      select: () => ({ from: () => ({ where: () => ({ limit }) }) })
    } as unknown as PaymentsDatabase;
    const router = createPaymentProviderRouter({
      database,
      adapters: [stripeAdapter().adapter]
    });
    await expect(router.refundExecution.executeRefund(refund)).rejects.toThrow(
      'database unavailable'
    );
  });
});
