import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentsRefundCompletionResult,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import {
  createPaymentsRefundCompletionFingerprint,
  normalizePaymentsRefundCompletionInput
} from '../../packages/modules/payments/src/server/refund-completion-evidence';
import { createPaymentsRefundCompletionService } from '../../packages/modules/payments/src/server/refund-completion';

const refundId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const input = {
  refundId,
  settlementId,
  providerKey: 'stripe',
  providerRefundReference: 're_123',
  amountMinor: 500,
  currency: 'PLN',
  evidenceHash: 'a'.repeat(64),
  requestId: 'complete-refund-1',
  correlationId: 'booking-1'
};
const completedAt = new Date('2026-09-27T12:00:00.000Z');
const refund = {
  id: refundId,
  settlementId,
  providerKey: 'stripe',
  providerRefundReference: 're_123',
  amountMinor: 500,
  currency: 'PLN',
  state: 'succeeded' as const
};

function fixture(
  result: PaymentsRefundCompletionResult = {
    kind: 'applied',
    refund,
    completedAt
  },
  enabled = true
) {
  const completeRefund = vi
    .fn<NonNullable<PaymentsRepository['completeRefund']>>()
    .mockResolvedValue(result);
  const repository = {
    ...(enabled ? { completeRefund } : {})
  } as PaymentsRepository;
  const service = createPaymentsRefundCompletionService({
    repository,
    systemActorId: 'booking-payment-bridge',
    clock: { now: () => new Date('2026-09-27T11:00:00.000Z') }
  });
  return { completeRefund, service };
}

describe('refund completion evidence', () => {
  it('accepts only own enumerable data fields and strict bounded values', () => {
    expect(normalizePaymentsRefundCompletionInput(input)).toEqual(input);
    const accessor = { ...input };
    Object.defineProperty(accessor, 'evidenceHash', {
      enumerable: true,
      get: () => input.evidenceHash
    });
    const inherited = Object.assign(Object.create({ extra: 1 }), input);
    const hidden = { ...input };
    Object.defineProperty(hidden, 'requestId', { enumerable: false });
    for (const bad of [
      { ...input, extra: true },
      { ...input, refundId: 'bad' },
      { ...input, providerKey: 'bad provider' },
      { ...input, providerRefundReference: 'x'.repeat(192) },
      { ...input, amountMinor: 0 },
      { ...input, amountMinor: Number.MAX_SAFE_INTEGER + 1 },
      { ...input, currency: 'pln' },
      { ...input, evidenceHash: 'A'.repeat(64) },
      { ...input, requestId: 'x'.repeat(129) },
      { ...input, correlationId: 'bad correlation' },
      accessor,
      inherited,
      hidden,
      { ...input, [Symbol('surplus')]: 1 }
    ]) {
      expect(normalizePaymentsRefundCompletionInput(bad)).toBeNull();
    }
  });

  it('commits to the complete domain tuple, excluding transport metadata', () => {
    const fingerprint = createPaymentsRefundCompletionFingerprint(input);
    expect(fingerprint).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            'payments.refund.complete',
            refundId,
            settlementId,
            'stripe',
            're_123',
            500,
            'PLN',
            input.evidenceHash
          ]),
          'utf8'
        )
        .digest('hex')
    );
    expect(
      createPaymentsRefundCompletionFingerprint({
        ...input,
        evidenceHash: 'b'.repeat(64)
      })
    ).not.toBe(fingerprint);
    expect(
      createPaymentsRefundCompletionFingerprint({ ...input, amountMinor: 501 })
    ).not.toBe(fingerprint);
    const retryInput = { ...input, requestId: 'new-request' };
    expect(createPaymentsRefundCompletionFingerprint(retryInput)).toBe(
      fingerprint
    );
  });
});

describe('refund completion service', () => {
  it('fixes the actor and exact audit commitment for an applied completion', async () => {
    const { completeRefund, service } = fixture();
    await expect(service.completeRefund(input)).resolves.toEqual({
      ok: true,
      status: 200,
      data: { kind: 'applied', refund, completedAt },
      replayed: false
    });
    expect(completeRefund).toHaveBeenCalledExactlyOnceWith(
      {
        refundId,
        settlementId,
        providerKey: 'stripe',
        providerRefundReference: 're_123',
        amountMinor: 500,
        currency: 'PLN',
        evidenceHash: input.evidenceHash
      },
      {
        action: 'payments.refund.complete',
        entityType: 'payments_refund',
        entityId: refundId,
        nextState: 'succeeded',
        requestId: input.requestId,
        requestHash: createPaymentsRefundCompletionFingerprint(input),
        correlationId: input.correlationId,
        actor: { surface: 'system', systemActorId: 'booking-payment-bridge' },
        at: new Date('2026-09-27T11:00:00.000Z')
      }
    );
  });

  it('maps replay, missing, conflict and old repositories', async () => {
    await expect(
      fixture({ kind: 'replay', refund, completedAt }).service.completeRefund(
        input
      )
    ).resolves.toMatchObject({ ok: true, status: 200, replayed: true });
    await expect(
      fixture({ kind: 'not-found' }).service.completeRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 404, code: 'not-found' });
    for (const kind of ['conflict', 'changed-evidence'] as const) {
      await expect(
        fixture({ kind }).service.completeRefund(input)
      ).resolves.toMatchObject({ ok: false, status: 409, code: 'conflict' });
    }
    await expect(
      fixture(undefined, false).service.completeRefund(input)
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });
  });

  it('rejects invalid input before persistence and sanitizes failures', async () => {
    const { completeRefund, service } = fixture();
    await expect(
      service.completeRefund({ ...input, amountMinor: 0 })
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    expect(completeRefund).not.toHaveBeenCalled();
    completeRefund.mockRejectedValue(new Error('secret provider detail'));
    await expect(service.completeRefund(input)).resolves.toEqual({
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Payments are temporarily unavailable.'
    });
  });

  it('rejects forged repository results and invalid construction identity', async () => {
    for (const forged of [
      { ...refund, id: settlementId },
      { ...refund, providerRefundReference: 'other' },
      { ...refund, amountMinor: 1 },
      { ...refund, state: 'requested' as const }
    ]) {
      await expect(
        fixture({
          kind: 'applied',
          refund: forged,
          completedAt
        }).service.completeRefund(input)
      ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    }
    await expect(
      fixture({
        kind: 'applied',
        refund,
        completedAt: new Date(NaN)
      }).service.completeRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    expect(() =>
      createPaymentsRefundCompletionService({
        repository: {} as PaymentsRepository,
        systemActorId: 'bad actor'
      })
    ).toThrow(TypeError);
  });
});
