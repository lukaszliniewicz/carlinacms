import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentsRefundSuspensionResult,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import {
  createPaymentsRefundSuspensionFingerprint,
  normalizePaymentsRefundSuspensionInput
} from '../../packages/modules/payments/src/server/refund-suspension-evidence';
import { createPaymentsRefundSuspensionService } from '../../packages/modules/payments/src/server/refund-suspension';

const refundId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const input = {
  refundId,
  settlementId,
  providerKey: 'stripe',
  providerRefundReference: 're_123',
  amountMinor: 500,
  currency: 'PLN',
  observedState: 'pending' as const,
  evidenceHash: 'a'.repeat(64),
  completionRequestId: 'complete-refund-1',
  completionEvidenceHash: 'b'.repeat(64),
  requestId: 'suspend-refund-1',
  correlationId: 'booking-1'
};
const resolvedAt = new Date('2026-09-27T12:00:00.000Z');
const refund = {
  id: refundId,
  settlementId,
  providerKey: 'stripe',
  providerRefundReference: 're_123',
  amountMinor: 500,
  currency: 'PLN',
  state: 'processing' as const
};

function fixture(
  result: PaymentsRefundSuspensionResult = {
    kind: 'applied',
    refund,
    resolvedAt,
    reversedMinor: 500
  },
  enabled = true
) {
  const suspendRefund = vi
    .fn<NonNullable<PaymentsRepository['suspendRefund']>>()
    .mockResolvedValue(result);
  const repository = {
    ...(enabled ? { suspendRefund } : {})
  } as PaymentsRepository;
  const service = createPaymentsRefundSuspensionService({
    repository,
    systemActorId: 'booking-payment-bridge',
    clock: { now: () => new Date('2026-09-27T11:00:00.000Z') }
  });
  return { suspendRefund, service };
}

describe('refund suspension evidence', () => {
  it('requires exact plain fields and bounded original completion proof', () => {
    expect(normalizePaymentsRefundSuspensionInput(input)).toEqual(input);
    const accessor = { ...input };
    Object.defineProperty(accessor, 'evidenceHash', {
      enumerable: true,
      get: () => input.evidenceHash
    });
    const hidden = { ...input };
    Object.defineProperty(hidden, 'requestId', { enumerable: false });
    const inherited = Object.assign(Object.create({ extra: true }), input);
    for (const bad of [
      { ...input, extra: true },
      { ...input, refundId: 'bad' },
      { ...input, amountMinor: 0 },
      { ...input, currency: 'pln' },
      { ...input, observedState: 'succeeded' },
      { ...input, evidenceHash: 'A'.repeat(64) },
      { ...input, completionEvidenceHash: 'B'.repeat(64) },
      { ...input, completionRequestId: input.requestId },
      { ...input, requestId: 'bad request' },
      accessor,
      hidden,
      inherited,
      { ...input, [Symbol('extra')]: 1 }
    ]) {
      expect(normalizePaymentsRefundSuspensionInput(bad)).toBeNull();
    }
  });

  it('commits to observed state and original completion receipt', () => {
    const fingerprint = createPaymentsRefundSuspensionFingerprint(input);
    expect(fingerprint).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            'payments.refund.suspend',
            refundId,
            settlementId,
            'stripe',
            're_123',
            500,
            'PLN',
            'pending',
            input.evidenceHash,
            input.completionRequestId,
            input.completionEvidenceHash
          ]),
          'utf8'
        )
        .digest('hex')
    );
    expect(
      createPaymentsRefundSuspensionFingerprint({
        ...input,
        observedState: 'action-required'
      })
    ).not.toBe(fingerprint);
    expect(
      createPaymentsRefundSuspensionFingerprint({
        ...input,
        completionEvidenceHash: 'c'.repeat(64)
      })
    ).not.toBe(fingerprint);
    const changedTransport = { ...input, requestId: 'different' };
    expect(createPaymentsRefundSuspensionFingerprint(changedTransport)).toBe(
      fingerprint
    );
  });
});

describe('refund suspension service', () => {
  it('fixes actor and audit commitment on apply', async () => {
    const { service, suspendRefund } = fixture();
    await expect(service.suspendRefund(input)).resolves.toEqual({
      ok: true,
      status: 200,
      data: { kind: 'applied', refund, resolvedAt, reversedMinor: 500 },
      replayed: false
    });
    expect(suspendRefund).toHaveBeenCalledExactlyOnceWith(
      {
        refundId,
        settlementId,
        providerKey: 'stripe',
        providerRefundReference: 're_123',
        amountMinor: 500,
        currency: 'PLN',
        observedState: 'pending',
        evidenceHash: input.evidenceHash,
        completionRequestId: input.completionRequestId,
        completionEvidenceHash: input.completionEvidenceHash
      },
      {
        action: 'payments.refund.suspend',
        entityType: 'payments_refund',
        entityId: refundId,
        nextState: 'processing',
        requestId: input.requestId,
        requestHash: createPaymentsRefundSuspensionFingerprint(input),
        correlationId: input.correlationId,
        actor: { surface: 'system', systemActorId: 'booking-payment-bridge' },
        at: new Date('2026-09-27T11:00:00.000Z')
      }
    );
  });

  it('maps replay, unchanged, missing and conflicts', async () => {
    await expect(
      fixture({
        kind: 'replay',
        refund,
        resolvedAt,
        reversedMinor: 500
      }).service.suspendRefund(input)
    ).resolves.toMatchObject({ ok: true, replayed: true });
    await expect(
      fixture({
        kind: 'unchanged',
        refund: {
          ...refund,
          state: 'requested',
          providerRefundReference: undefined
        },
        reversedMinor: 0
      }).service.suspendRefund(input)
    ).resolves.toMatchObject({ ok: true, replayed: false });
    await expect(
      fixture({ kind: 'not-found' }).service.suspendRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 404 });
    for (const kind of ['conflict', 'changed-evidence'] as const) {
      await expect(
        fixture({ kind }).service.suspendRefund(input)
      ).resolves.toMatchObject({ ok: false, status: 409 });
    }
    await expect(
      fixture(undefined, false).service.suspendRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 503 });
  });

  it('rejects malformed repository output and invalid clocks', async () => {
    for (const result of [
      { kind: 'applied', refund, resolvedAt, reversedMinor: 0 },
      { kind: 'replay', refund, resolvedAt: new Date(NaN), reversedMinor: 500 },
      {
        kind: 'unchanged',
        refund: { ...refund, state: 'succeeded' },
        reversedMinor: 0
      },
      { kind: 'unchanged', refund, reversedMinor: 500 },
      {
        kind: 'applied',
        refund: { ...refund, amountMinor: 1 },
        resolvedAt,
        reversedMinor: 500
      }
    ] as unknown as PaymentsRefundSuspensionResult[]) {
      await expect(
        fixture(result).service.suspendRefund(input)
      ).resolves.toMatchObject({ ok: false, status: 503 });
    }
    const invalidClock = createPaymentsRefundSuspensionService({
      repository: {
        suspendRefund: fixture().suspendRefund
      } as unknown as PaymentsRepository,
      systemActorId: 'refund-worker',
      clock: { now: () => new Date(NaN) }
    });
    await expect(invalidClock.suspendRefund(input)).resolves.toMatchObject({
      ok: false,
      status: 503
    });
  });
});
