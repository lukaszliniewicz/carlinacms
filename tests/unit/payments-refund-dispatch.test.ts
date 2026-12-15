import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentsRefundDispatchResult,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import {
  createPaymentsRefundDispatchFingerprint,
  normalizePaymentsRefundDispatchInput
} from '../../packages/modules/payments/src/server/refund-dispatch-evidence';
import { createPaymentsRefundDispatchService } from '../../packages/modules/payments/src/server/refund-dispatch';

const refundId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const obligationId = '33333333-3333-4333-8333-333333333333';
const attemptId = '44444444-4444-4444-8444-444444444444';
const providerEventId = '55555555-5555-4555-8555-555555555555';
const input = {
  refundId,
  settlementId,
  providerKey: 'stripe',
  executionScope: 'stripe-test-v1',
  requestId: 'dispatch-refund-1',
  correlationId: 'booking-1'
};
const settledAt = new Date('2026-09-27T10:00:00.000Z');
const claimedAt = new Date('2026-09-27T12:00:00.000Z');
const refund = {
  id: refundId,
  settlementId,
  providerKey: 'stripe',
  amountMinor: 500,
  currency: 'PLN',
  state: 'processing' as const
};
const settlement = {
  id: settlementId,
  obligationId,
  attemptId,
  providerEventId,
  providerKey: 'stripe',
  amountMinor: 500,
  currency: 'PLN',
  state: 'settled' as const,
  providerSettlementReference: 'pi_123',
  settledAt
};
const attempt = {
  id: attemptId,
  obligationId,
  providerKey: 'stripe',
  idempotencyKey: 'collect-1',
  amountMinor: 500,
  currency: 'PLN',
  state: 'settled' as const,
  lockVersion: 2
};

function fixture(
  result: PaymentsRefundDispatchResult = {
    kind: 'claimed',
    refund,
    settlement,
    attempt,
    claimedAt
  },
  enabled = true
) {
  const claimRefundDispatch = vi
    .fn<NonNullable<PaymentsRepository['claimRefundDispatch']>>()
    .mockResolvedValue(result);
  const repository = {
    ...(enabled ? { claimRefundDispatch } : {})
  } as PaymentsRepository;
  const service = createPaymentsRefundDispatchService({
    repository,
    systemActorId: 'booking-payment-bridge',
    clock: { now: () => new Date('2026-09-27T11:00:00.000Z') }
  });
  return { claimRefundDispatch, service };
}

describe('refund dispatch evidence', () => {
  it('accepts exactly plain own enumerable data fields with bounded tokens', () => {
    expect(normalizePaymentsRefundDispatchInput(input)).toEqual(input);
    const accessor = { ...input };
    Object.defineProperty(accessor, 'executionScope', {
      enumerable: true,
      get: () => input.executionScope
    });
    const inherited = Object.assign(Object.create({ extra: 1 }), input);
    const hidden = { ...input };
    Object.defineProperty(hidden, 'requestId', { enumerable: false });
    for (const bad of [
      { ...input, extra: true },
      { ...input, refundId: 'bad' },
      { ...input, settlementId: 'bad' },
      { ...input, providerKey: 'bad provider' },
      { ...input, providerKey: 'x'.repeat(65) },
      { ...input, executionScope: '' },
      { ...input, executionScope: 'x'.repeat(65) },
      { ...input, executionScope: 'test/scope' },
      { ...input, requestId: 'x'.repeat(129) },
      { ...input, correlationId: 'bad correlation' },
      accessor,
      inherited,
      hidden,
      { ...input, [Symbol('surplus')]: 1 }
    ]) {
      expect(normalizePaymentsRefundDispatchInput(bad)).toBeNull();
    }
  });

  it('binds refund, settlement, provider, and execution scope only', () => {
    const fingerprint = createPaymentsRefundDispatchFingerprint(input);
    expect(fingerprint).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            'payments.refund.dispatch',
            refundId,
            settlementId,
            'stripe',
            'stripe-test-v1'
          ]),
          'utf8'
        )
        .digest('hex')
    );
    for (const changed of [
      { refundId: obligationId },
      { settlementId: obligationId },
      { providerKey: 'other' },
      { executionScope: 'stripe-live-v1' }
    ]) {
      expect(
        createPaymentsRefundDispatchFingerprint({ ...input, ...changed })
      ).not.toBe(fingerprint);
    }
    const changedTransport = {
      ...input,
      requestId: 'another-request',
      correlationId: 'another-correlation'
    };
    expect(createPaymentsRefundDispatchFingerprint(changedTransport)).toBe(
      fingerprint
    );
  });
});

describe('refund dispatch service', () => {
  it('fixes the system actor and exact audit commitment', async () => {
    const { claimRefundDispatch, service } = fixture();
    await expect(service.claimRefundDispatch(input)).resolves.toMatchObject({
      ok: true,
      status: 200,
      replayed: false,
      data: { kind: 'claimed', refund, settlement, attempt, claimedAt }
    });
    expect(claimRefundDispatch).toHaveBeenCalledExactlyOnceWith(
      {
        refundId,
        settlementId,
        providerKey: 'stripe',
        executionScope: 'stripe-test-v1'
      },
      {
        action: 'payments.refund.dispatch',
        entityType: 'payments_refund',
        entityId: refundId,
        nextState: 'processing',
        requestId: input.requestId,
        requestHash: createPaymentsRefundDispatchFingerprint(input),
        correlationId: input.correlationId,
        actor: { surface: 'system', systemActorId: 'booking-payment-bridge' },
        at: new Date('2026-09-27T11:00:00.000Z')
      }
    );
  });

  it('accepts a processing or succeeded replay and detaches dates', async () => {
    for (const state of ['processing', 'succeeded'] as const) {
      const { service } = fixture({
        kind: 'replay',
        refund: { ...refund, state },
        settlement,
        attempt,
        claimedAt
      });
      const result = await service.claimRefundDispatch(input);
      expect(result).toMatchObject({
        ok: true,
        status: 200,
        replayed: true,
        data: { kind: 'replay', refund: { state } }
      });
      if (result.ok) {
        expect(result.data.claimedAt).not.toBe(claimedAt);
        expect(result.data.settlement.settledAt).not.toBe(settledAt);
      }
    }
  });

  it('projects only the declared ledger fields from repository output', async () => {
    const result = await fixture({
      kind: 'claimed',
      refund: { ...refund, extra: 'private' } as typeof refund,
      settlement: { ...settlement, extra: 'private' } as typeof settlement,
      attempt: { ...attempt, extra: 'private' } as typeof attempt,
      claimedAt
    }).service.claimRefundDispatch(input);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.refund).not.toHaveProperty('extra');
      expect(result.data.settlement).not.toHaveProperty('extra');
      expect(result.data.attempt).not.toHaveProperty('extra');
    }
  });

  it('maps missing, conflicts, disabled repositories and thrown details', async () => {
    await expect(
      fixture({ kind: 'not-found' }).service.claimRefundDispatch(input)
    ).resolves.toMatchObject({ ok: false, status: 404, code: 'not-found' });
    for (const kind of ['conflict', 'changed-evidence'] as const) {
      await expect(
        fixture({ kind }).service.claimRefundDispatch(input)
      ).resolves.toMatchObject({ ok: false, status: 409, code: 'conflict' });
    }
    await expect(
      fixture(undefined, false).service.claimRefundDispatch(input)
    ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    const { claimRefundDispatch, service } = fixture();
    claimRefundDispatch.mockRejectedValue(new Error('secret provider detail'));
    await expect(service.claimRefundDispatch(input)).resolves.toEqual({
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Payments are temporarily unavailable.'
    });
  });

  it('rejects invalid ingress before persistence and malformed repository output', async () => {
    const { claimRefundDispatch, service } = fixture();
    await expect(
      service.claimRefundDispatch({ ...input, executionScope: 'bad scope' })
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    expect(claimRefundDispatch).not.toHaveBeenCalled();
    for (const malformed of [
      { refund: { ...refund, id: attemptId } },
      { refund: { ...refund, state: 'succeeded' as const } },
      { settlement: { ...settlement, state: 'reversed' as const } },
      { settlement: { ...settlement, attemptId: refundId } },
      { attempt: { ...attempt, state: 'processing' as const } },
      { attempt: { ...attempt, providerKey: 'other' } },
      { claimedAt: new Date(NaN) },
      { claimedAt: new Date('2026-09-27T09:00:00.000Z') }
    ]) {
      await expect(
        fixture({
          kind: 'claimed',
          refund,
          settlement,
          attempt,
          claimedAt,
          ...malformed
        }).service.claimRefundDispatch(input)
      ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    }
    expect(() =>
      createPaymentsRefundDispatchService({
        repository: {} as PaymentsRepository,
        systemActorId: 'bad actor'
      })
    ).toThrow(TypeError);
  });
});
