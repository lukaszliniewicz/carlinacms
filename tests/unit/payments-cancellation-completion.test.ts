import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentCollectionResolutionContract,
  PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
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

  it('dates a missing refund from its own claim, never from the plan', async () => {
    const claimedAt = new Date('2026-12-01T10:00:00.000Z');
    const attempt = async (state: 'requested' | 'processing') => {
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
      transaction.mockResolvedValue({
        ownRefunds: [
          {
            id: 'refund-1',
            settlementId: 'settlement-1',
            amountMinor: 250,
            currency: 'PLN',
            state,
            providerRefundReference: null,
            updatedAt: claimedAt
          }
        ]
      });
      executeRefund.mockResolvedValue({ ok: false, code: 'absent' });
      return provider.completeCancellation(request);
    };
    await expect(attempt('processing')).resolves.toEqual({
      ok: false,
      code: 'refund-pending',
      absentRefunds: [
        {
          refundId: 'refund-1',
          amountMinor: 250,
          currency: 'PLN',
          sentAt: claimedAt.toISOString()
        }
      ]
    });
    // Another worker has claimed it since this one read the plan.
    await expect(attempt('requested')).resolves.toEqual({
      ok: false,
      code: 'refund-pending'
    });
  });

  describe('refund review', () => {
    const stop = {
      cancellationId: request.cancellationId,
      bindings: request.bindings,
      correlationId: request.correlationId
    };
    const settlementId = '33333333-3333-4333-8333-333333333333';
    const paidAt = new Date('2026-12-01T10:00:00.000Z');
    const refundRow = (
      id: string,
      overrides: Record<string, unknown> = {}
    ) => ({
      id,
      settlementId,
      requestId: `cancellation-refund:${request.cancellationId}:${settlementId}`,
      amountMinor: 250,
      currency: 'PLN',
      state: 'succeeded',
      providerRefundReference: 're_test' as string | null,
      updatedAt: paidAt,
      reopenedId: null as string | null,
      ...overrides
    });
    const amount = (refundId: string) => ({
      refundId,
      amountMinor: 250,
      currency: 'PLN'
    });
    const accepted = (refundId: string, attestedAbsentBefore = false) => ({
      ...amount(refundId),
      attestedAbsentBefore
    });
    function reviewing(rows: unknown[]) {
      const executeRefund =
        vi.fn<PaymentRefundExecutionContract['executeRefund']>();
      const query = {
        from: () => query,
        innerJoin: () => query,
        leftJoin: () => query,
        where: () => query,
        limit: async () => rows
      };
      const provider = createPaymentsCancellationCompletionProvider({
        database: {
          transaction: vi.fn(),
          select: () => query
        } as unknown as PaymentsDatabase,
        systemActorId: 'booking-cancellation-completion',
        collectionResolution: { resolveCollection: vi.fn() },
        refundExecution: { executeRefund }
      });
      return {
        review: (options?: { readonly leaveEnded?: boolean }) =>
          provider.reviewRefunds!(stop, options),
        executeRefund
      };
    }

    it('asks the provider only about refunds this cancellation created', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1'),
        refundRow('refund-2', { requestId: 'manual-refund' })
      ]);
      executeRefund.mockResolvedValue({ ok: true });
      await expect(review()).resolves.toEqual({
        ok: true,
        pending: false,
        paidAt: paidAt.toISOString(),
        unanswered: false,
        failedRefunds: [],
        acceptedRefunds: [accepted('refund-1')],
        attestedAbsentAt: null
      });
      expect(executeRefund).toHaveBeenCalledExactlyOnceWith({
        refundId: 'refund-1',
        settlementId,
        correlationId: request.correlationId
      });
    });

    it('reports refunds that failed now or earlier', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1'),
        refundRow('refund-2', { state: 'failed' })
      ]);
      executeRefund.mockResolvedValue({ ok: false, code: 'failed' });
      await expect(review()).resolves.toEqual({
        ok: true,
        pending: false,
        paidAt: null,
        unanswered: false,
        failedRefunds: [
          { refundId: 'refund-1', amountMinor: 250, currency: 'PLN' },
          { refundId: 'refund-2', amountMinor: 250, currency: 'PLN' }
        ],
        acceptedRefunds: [],
        attestedAbsentAt: null
      });
      expect(executeRefund).toHaveBeenCalledOnce();
    });

    it('counts the time from the refund that was paid last', async () => {
      const later = new Date('2026-12-20T10:00:00.000Z');
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', { updatedAt: later }),
        refundRow('refund-2')
      ]);
      executeRefund.mockResolvedValue({ ok: true });
      await expect(review()).resolves.toMatchObject({
        paidAt: later.toISOString()
      });
    });

    it('counts from now for a refund that is paid during the review', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', { state: 'processing' })
      ]);
      executeRefund.mockResolvedValue({ ok: true });
      const before = Date.now();
      const result = await review();
      expect(result).toMatchObject({ ok: true, pending: false });
      expect(
        Date.parse((result.ok && result.paidAt) || '')
      ).toBeGreaterThanOrEqual(before);
    });

    it.each(['unavailable', 'conflict'] as const)(
      'keeps the known facts with a %s answer',
      async (code) => {
        const { review, executeRefund } = reviewing([
          refundRow('refund-1'),
          refundRow('refund-2', { state: 'failed' })
        ]);
        executeRefund.mockResolvedValue({ ok: false, code });
        await expect(review()).resolves.toMatchObject({
          pending: false,
          paidAt: paidAt.toISOString(),
          unanswered: true,
          failedRefunds: [{ refundId: 'refund-2' }]
        });
      }
    );

    it('keeps a failure it found when the next provider call throws', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1'),
        refundRow('refund-2')
      ]);
      executeRefund
        .mockResolvedValueOnce({ ok: false, code: 'failed' })
        .mockRejectedValueOnce(new Error('private database detail'));
      await expect(review()).resolves.toEqual({
        ok: true,
        pending: false,
        paidAt: paidAt.toISOString(),
        unanswered: true,
        failedRefunds: [amount('refund-1')],
        acceptedRefunds: [accepted('refund-2')],
        attestedAbsentAt: null
      });
    });

    it('waits for an unfinished refund, also one that was paid before', async () => {
      for (const [state, code] of [
        ['processing', 'pending'],
        ['processing', 'unavailable'],
        ['succeeded', 'pending']
      ] as const) {
        const { review, executeRefund } = reviewing([
          refundRow('refund-1', { state })
        ]);
        executeRefund.mockResolvedValue({ ok: false, code });
        await expect(review()).resolves.toMatchObject({
          pending: true,
          paidAt: null,
          unanswered: code === 'unavailable'
        });
      }
    });

    it('leaves a refund that was paid by hand alone', async () => {
      const { review, executeRefund } = reviewing([refundRow('refund-1')]);
      executeRefund.mockResolvedValue({ ok: false, code: 'no-provider' });
      await expect(review()).resolves.toEqual({
        ok: true,
        pending: false,
        paidAt: null,
        unanswered: false,
        failedRefunds: [],
        acceptedRefunds: [],
        attestedAbsentAt: null
      });
    });

    it.each([
      // Still missing, or no answer: it stays failed and is watched.
      ['absent', { failed: true, watched: true, unanswered: false }],
      ['unavailable', { failed: true, watched: true, unanswered: true }],
      ['conflict', { failed: true, watched: true, unanswered: true }],
      // Found, and the bank refused it: nothing is left to watch.
      ['failed', { failed: true, watched: false, unanswered: false }],
      // Found and under way: the provider wins.
      ['pending', { failed: false, watched: false, unanswered: false }]
    ] as const)(
      'looks up a refund that staff gave up, answered %s',
      async (code, expected) => {
        const { review, executeRefund } = reviewing([
          refundRow('refund-1', {
            state: 'failed',
            providerRefundReference: null
          })
        ]);
        executeRefund.mockResolvedValue({ ok: false, code });
        await expect(review()).resolves.toMatchObject({
          pending: code === 'pending',
          unanswered: expected.unanswered,
          failedRefunds: expected.failed ? [amount('refund-1')] : [],
          acceptedRefunds: expected.failed ? [] : [accepted('refund-1', true)],
          attestedAbsentAt: expected.watched ? paidAt.toISOString() : null
        });
        expect(executeRefund).toHaveBeenCalledOnce();
      }
    );

    it('reports a refund that staff gave up as paid once the provider has paid it', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', {
          state: 'failed',
          providerRefundReference: null
        })
      ]);
      executeRefund.mockResolvedValue({ ok: true });
      const result = await review();
      expect(result).toMatchObject({
        failedRefunds: [],
        acceptedRefunds: [accepted('refund-1', true)],
        attestedAbsentAt: null
      });
      expect(result.ok && result.paidAt).toEqual(expect.any(String));
    });

    it('asks only about open refunds until the owner is done', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', {
          state: 'failed',
          providerRefundReference: null
        }),
        refundRow('refund-2', { state: 'processing' }),
        refundRow('refund-3'),
        refundRow('refund-4', { state: 'cancelled' })
      ]);
      executeRefund.mockResolvedValue({ ok: false, code: 'pending' });
      await expect(review({ leaveEnded: true })).resolves.toEqual({
        ok: true,
        pending: true,
        paidAt: paidAt.toISOString(),
        unanswered: false,
        failedRefunds: [amount('refund-1'), amount('refund-4')],
        acceptedRefunds: [accepted('refund-2'), accepted('refund-3')],
        attestedAbsentAt: paidAt.toISOString()
      });
      expect(executeRefund).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ refundId: 'refund-2' })
      );
    });

    it('waits for a refund that was not sent yet without sending it', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', {
          state: 'requested',
          providerRefundReference: null
        })
      ]);
      await expect(review()).resolves.toMatchObject({
        pending: true,
        unanswered: false,
        failedRefunds: [],
        acceptedRefunds: []
      });
      expect(executeRefund).not.toHaveBeenCalled();
    });

    it('remembers that a refund found earlier had been given up', async () => {
      const { review, executeRefund } = reviewing([
        refundRow('refund-1', { reopenedId: 'receipt' })
      ]);
      executeRefund.mockResolvedValue({ ok: true });
      await expect(review()).resolves.toMatchObject({
        acceptedRefunds: [accepted('refund-1', true)]
      });
    });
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
