import { describe, expect, it, vi } from 'vitest';
import { createPaymentsService } from '../../packages/modules/payments/src/server/service';
import type {
  PaymentsRefundResult,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';

const id = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const input = {
  settlementId,
  amountMinor: 100,
  currency: 'PLN',
  requestId: 'request-refund',
  correlationId: 'refund-correlation'
};
const refund = {
  id,
  settlementId,
  amountMinor: 100,
  currency: 'PLN',
  providerKey: 'stripe',
  state: 'succeeded' as const,
  providerRefundReference: 're_verified'
};
const actor = { surface: 'system' as const, systemActorId: 'refund-worker' };
function fixture(result: PaymentsRefundResult) {
  const requestRefund = vi
    .fn<PaymentsRepository['requestRefund']>()
    .mockResolvedValue(result);
  const service = createPaymentsService({
    repository: { requestRefund } as unknown as PaymentsRepository,
    idFactory: { next: () => id }
  });
  return { service, requestRefund };
}
describe('refund request replay after completion', () => {
  it('accepts an exact audited request whose missing provider reference was assigned on completion', async () => {
    const { service, requestRefund } = fixture({ kind: 'replay', refund });
    await expect(service.requestRefund(input, actor)).resolves.toMatchObject({
      ok: true,
      replayed: true,
      data: { refund }
    });
    expect(requestRefund.mock.calls[0]?.[0]).not.toHaveProperty(
      'providerRefundReference'
    );
  });
  it('retains exact explicit references and refuses unexpected reference assignment before a terminal outcome', async () => {
    await expect(
      fixture({ kind: 'replay', refund }).service.requestRefund(
        { ...input, providerRefundReference: 're_verified' },
        actor
      )
    ).resolves.toMatchObject({ ok: true });
    await expect(
      fixture({ kind: 'replay', refund }).service.requestRefund(
        { ...input, providerRefundReference: 're_other' },
        actor
      )
    ).resolves.toMatchObject({ ok: false, code: 'unavailable' });
    await expect(
      fixture({
        kind: 'replay',
        refund: { ...refund, state: 'processing' }
      }).service.requestRefund(input, actor)
    ).resolves.toMatchObject({ ok: true, replayed: true });
    for (const state of ['requested'] as const) {
      await expect(
        fixture({
          kind: 'replay',
          refund: { ...refund, state }
        }).service.requestRefund(input, actor)
      ).resolves.toMatchObject({ ok: false, code: 'unavailable' });
    }
    for (const state of ['failed', 'cancelled'] as const) {
      await expect(
        fixture({
          kind: 'replay',
          refund: { ...refund, state }
        }).service.requestRefund(input, actor)
      ).resolves.toMatchObject({ ok: true, replayed: true });
    }
    await expect(
      fixture({ kind: 'applied', refund }).service.requestRefund(input, actor)
    ).resolves.toMatchObject({ ok: false, code: 'unavailable' });
  });
});
