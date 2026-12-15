import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentsCancelObligationResult,
  PaymentsObligationRecord,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import { createPaymentsService } from '../../packages/modules/payments/src/server/service';

const obligationId = '11111111-1111-4111-8111-111111111111';
const ownerReference = 'booking:schedule-1:deposit';
const actor = {
  surface: 'system' as const,
  systemActorId: 'booking-payment-bridge'
};
const input = {
  obligationId,
  ownerReference,
  lockVersion: 2,
  requestId: 'cancel-request-1',
  correlationId: 'booking-correlation-1'
};
const cancelled: PaymentsObligationRecord = {
  id: obligationId,
  ownerReference,
  kind: 'deposit',
  amountMinor: 12_345,
  currency: 'PLN',
  settledMinor: 2_000,
  refundedMinor: 0,
  state: 'cancelled',
  lockVersion: 3
};

function fixture(
  result: PaymentsCancelObligationResult = {
    kind: 'applied',
    obligation: cancelled
  },
  withCancel = true
) {
  const cancel = vi
    .fn<NonNullable<PaymentsRepository['cancelObligation']>>()
    .mockResolvedValue(result);
  const repository: PaymentsRepository = {
    createObligation: vi.fn<PaymentsRepository['createObligation']>(),
    findObligation: vi.fn<PaymentsRepository['findObligation']>(),
    authorizeCollectionDispatch:
      vi.fn<PaymentsRepository['authorizeCollectionDispatch']>(),
    beginCollection: vi.fn<PaymentsRepository['beginCollection']>(),
    attachProviderAttemptReference:
      vi.fn<PaymentsRepository['attachProviderAttemptReference']>(),
    findCollectionAttemptByProviderReference:
      vi.fn<PaymentsRepository['findCollectionAttemptByProviderReference']>(),
    findCollectionAttemptProviderEvidence:
      vi.fn<PaymentsRepository['findCollectionAttemptProviderEvidence']>(),
    findCollectionAttemptByIdempotency:
      vi.fn<PaymentsRepository['findCollectionAttemptByIdempotency']>(),
    recordProviderEvent: vi.fn<PaymentsRepository['recordProviderEvent']>(),
    rejectProviderEvent: vi.fn<PaymentsRepository['rejectProviderEvent']>(),
    reconcileCollection: vi.fn<PaymentsRepository['reconcileCollection']>(),
    requestRefund: vi.fn<PaymentsRepository['requestRefund']>(),
    recordDispute: vi.fn<PaymentsRepository['recordDispute']>(),
    ...(withCancel ? { cancelObligation: cancel } : {})
  };
  const service = createPaymentsService({
    repository,
    clock: { now: () => new Date('2026-09-23T12:00:00.000Z') }
  });
  return { cancel, service };
}

describe('Payments obligation cancellation service', () => {
  it('validates actor, metadata, owner, id, and bounded optimistic version', async () => {
    const { cancel, service } = fixture();
    for (const bad of [
      { ...input, obligationId: 'bad-id' },
      { ...input, ownerReference: 'owner with spaces' },
      { ...input, requestId: '' },
      { ...input, correlationId: 'bad correlation' },
      { ...input, lockVersion: 0 },
      { ...input, lockVersion: 2.5 },
      { ...input, lockVersion: 2_147_483_647 }
    ]) {
      await expect(service.cancelObligation(bad, actor)).resolves.toMatchObject(
        { ok: false, status: 400, code: 'invalid-input' }
      );
    }
    await expect(
      service.cancelObligation(input, {
        surface: 'system',
        systemActorId: 'bad actor'
      })
    ).resolves.toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('passes only the exact owner/version tuple and binds the request hash and audit', async () => {
    const { cancel, service } = fixture();
    await expect(service.cancelObligation(input, actor)).resolves.toEqual({
      ok: true,
      status: 200,
      data: { kind: 'applied', obligation: cancelled },
      replayed: false
    });
    const expectedHash = createHash('sha256')
      .update(
        JSON.stringify([
          'payments.obligation.cancel',
          obligationId,
          ownerReference,
          2
        ]),
        'utf8'
      )
      .digest('hex');
    expect(cancel).toHaveBeenCalledExactlyOnceWith(
      { obligationId, ownerReference, lockVersion: 2 },
      {
        action: 'payments.obligation.cancel',
        entityType: 'payments_obligation',
        entityId: obligationId,
        nextState: 'cancelled',
        requestId: input.requestId,
        requestHash: expectedHash,
        correlationId: input.correlationId,
        actor,
        at: new Date('2026-09-23T12:00:00.000Z')
      }
    );
  });

  it('returns a replay with HTTP 200 and maps missing, conflict, and changed evidence', async () => {
    await expect(
      fixture({
        kind: 'replay',
        obligation: cancelled
      }).service.cancelObligation(input, actor)
    ).resolves.toEqual({
      ok: true,
      status: 200,
      data: { kind: 'replay', obligation: cancelled },
      replayed: true
    });
    await expect(
      fixture({ kind: 'not-found' }).service.cancelObligation(input, actor)
    ).resolves.toMatchObject({ ok: false, status: 404, code: 'not-found' });
    for (const kind of ['conflict', 'changed-evidence'] as const) {
      await expect(
        fixture({ kind }).service.cancelObligation(input, actor)
      ).resolves.toMatchObject({ ok: false, status: 409, code: 'conflict' });
    }
  });

  it('replays cancellation after later refund totals advance the ledger version', async () => {
    const current = { ...cancelled, refundedMinor: 100, lockVersion: 4 };
    await expect(
      fixture({ kind: 'replay', obligation: current }).service.cancelObligation(
        input,
        actor
      )
    ).resolves.toMatchObject({
      ok: true,
      replayed: true,
      data: { obligation: current }
    });
    await expect(
      fixture({
        kind: 'replay',
        obligation: { ...current, lockVersion: 2 }
      }).service.cancelObligation(input, actor)
    ).resolves.toMatchObject({
      ok: false,
      code: 'unavailable'
    });
  });

  it('returns unavailable for an older repository or invalid persisted cancellation', async () => {
    await expect(
      fixture(undefined, false).service.cancelObligation(input, actor)
    ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    for (const obligation of [
      { ...cancelled, id: '22222222-2222-4222-8222-222222222222' },
      { ...cancelled, ownerReference: 'other-owner' },
      { ...cancelled, state: 'open' as const },
      { ...cancelled, lockVersion: 4 },
      { ...cancelled, settledMinor: 99_999 }
    ]) {
      await expect(
        fixture({ kind: 'applied', obligation }).service.cancelObligation(
          input,
          actor
        )
      ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    }
  });
});
