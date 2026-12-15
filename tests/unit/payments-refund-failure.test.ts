import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type {
  PaymentsRefundFailureResult,
  PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import {
  createPaymentsRefundFailureFingerprint,
  normalizePaymentsRefundFailureInput
} from '../../packages/modules/payments/src/server/refund-failure-evidence';
import { createPaymentsRefundFailureService } from '../../packages/modules/payments/src/server/refund-failure';

const refundId = '11111111-1111-4111-8111-111111111111';
const settlementId = '22222222-2222-4222-8222-222222222222';
const input = {
  refundId,
  settlementId,
  providerKey: 'stripe',
  providerRefundReference: 're_123',
  amountMinor: 500,
  currency: 'PLN',
  outcome: 'failed' as const,
  evidenceHash: 'a'.repeat(64),
  completionRequestId: 'complete-refund-1',
  completionEvidenceHash: 'b'.repeat(64),
  requestId: 'fail-refund-1',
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
  state: 'failed' as const
};

function fixture(
  result: PaymentsRefundFailureResult = {
    kind: 'applied',
    refund,
    resolvedAt,
    reversedMinor: 500
  },
  enabled = true
) {
  const failRefund = vi
    .fn<NonNullable<PaymentsRepository['failRefund']>>()
    .mockResolvedValue(result);
  const repository = {
    ...(enabled ? { failRefund } : {})
  } as unknown as PaymentsRepository;
  const service = createPaymentsRefundFailureService({
    repository,
    systemActorId: 'booking-payment-bridge',
    clock: { now: () => new Date('2026-09-27T11:00:00.000Z') }
  });
  return { failRefund, service };
}

describe('refund failure evidence', () => {
  it('normalizes only own enumerable data fields into a detached frozen DTO', () => {
    const normalized = normalizePaymentsRefundFailureInput(input);
    expect(normalized).toEqual(input);
    expect(normalized).not.toBe(input);
    expect(Object.isFrozen(normalized)).toBe(true);
    const accessor = { ...input };
    Object.defineProperty(accessor, 'evidenceHash', {
      enumerable: true,
      get: () => input.evidenceHash
    });
    const hidden = { ...input };
    Object.defineProperty(hidden, 'requestId', { enumerable: false });
    const inherited = Object.assign(Object.create({ extra: true }), input);
    const proxy = new Proxy(input, {
      ownKeys: () => {
        throw new Error('trap');
      }
    });
    for (const bad of [
      { ...input, extra: true },
      { ...input, refundId: 'bad' },
      { ...input, providerKey: 'bad provider' },
      { ...input, providerRefundReference: 'x'.repeat(192) },
      { ...input, amountMinor: 0 },
      { ...input, amountMinor: Number.MAX_SAFE_INTEGER + 1 },
      { ...input, currency: 'pln' },
      { ...input, outcome: 'succeeded' },
      { ...input, evidenceHash: 'A'.repeat(64) },
      { ...input, completionRequestId: 'x'.repeat(129) },
      { ...input, completionRequestId: input.requestId },
      { ...input, completionEvidenceHash: 'B'.repeat(64) },
      { ...input, requestId: 'bad request' },
      { ...input, correlationId: 'x'.repeat(129) },
      accessor,
      hidden,
      inherited,
      proxy,
      { ...input, [Symbol('extra')]: true }
    ]) {
      expect(normalizePaymentsRefundFailureInput(bad)).toBeNull();
    }
    const { evidenceHash: _omitted, ...missing } = input;
    expect(normalizePaymentsRefundFailureInput(missing)).toBeNull();
  });

  it('binds the terminal outcome and completion proof but not transport metadata', () => {
    const fingerprint = createPaymentsRefundFailureFingerprint(input);
    expect(fingerprint).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            'payments.refund.fail',
            refundId,
            settlementId,
            'stripe',
            're_123',
            500,
            'PLN',
            'failed',
            input.evidenceHash,
            input.completionRequestId,
            input.completionEvidenceHash
          ]),
          'utf8'
        )
        .digest('hex')
    );
    for (const changed of [
      { ...input, outcome: 'cancelled' as const },
      { ...input, completionRequestId: 'other-completion' },
      { ...input, completionEvidenceHash: 'c'.repeat(64) },
      { ...input, evidenceHash: 'd'.repeat(64) }
    ]) {
      expect(createPaymentsRefundFailureFingerprint(changed)).not.toBe(
        fingerprint
      );
    }
    const changedTransport = {
      ...input,
      requestId: 'different',
      correlationId: 'different'
    };
    expect(createPaymentsRefundFailureFingerprint(changedTransport)).toBe(
      fingerprint
    );
  });
});

describe('refund failure service', () => {
  it('fixes the system actor and audit commitment', async () => {
    const { failRefund, service } = fixture();
    await expect(service.failRefund(input)).resolves.toEqual({
      ok: true,
      status: 200,
      data: { kind: 'applied', refund, resolvedAt, reversedMinor: 500 },
      replayed: false
    });
    expect(failRefund).toHaveBeenCalledExactlyOnceWith(
      {
        refundId,
        settlementId,
        providerKey: 'stripe',
        providerRefundReference: 're_123',
        amountMinor: 500,
        currency: 'PLN',
        outcome: 'failed',
        evidenceHash: input.evidenceHash,
        completionRequestId: input.completionRequestId,
        completionEvidenceHash: input.completionEvidenceHash
      },
      {
        action: 'payments.refund.fail',
        entityType: 'payments_refund',
        entityId: refundId,
        nextState: 'failed',
        requestId: input.requestId,
        requestHash: createPaymentsRefundFailureFingerprint(input),
        correlationId: input.correlationId,
        actor: { surface: 'system', systemActorId: 'booking-payment-bridge' },
        at: new Date('2026-09-27T11:00:00.000Z')
      }
    );
  });

  it('accepts zero or proven reversal for cancelled replay and maps repository outcomes', async () => {
    const cancelled = { ...refund, state: 'cancelled' as const };
    await expect(
      fixture({
        kind: 'replay',
        refund: cancelled,
        resolvedAt,
        reversedMinor: 0
      }).service.failRefund({ ...input, outcome: 'cancelled' })
    ).resolves.toMatchObject({ ok: true, replayed: true });
    await expect(
      fixture({
        kind: 'replay',
        refund: cancelled,
        resolvedAt,
        reversedMinor: 500
      }).service.failRefund({ ...input, outcome: 'cancelled' })
    ).resolves.toMatchObject({ ok: true, replayed: true });
    await expect(
      fixture({ kind: 'not-found' }).service.failRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 404 });
    for (const kind of ['conflict', 'changed-evidence'] as const) {
      await expect(
        fixture({ kind }).service.failRefund(input)
      ).resolves.toMatchObject({ ok: false, status: 409 });
    }
    await expect(
      fixture(undefined, false).service.failRefund(input)
    ).resolves.toMatchObject({ ok: false, status: 503 });
  });

  it('rejects malformed output', async () => {
    for (const result of [
      {
        kind: 'applied',
        refund: { ...refund, state: 'processing' },
        resolvedAt,
        reversedMinor: 0
      },
      {
        kind: 'applied',
        refund,
        resolvedAt: new Date('invalid'),
        reversedMinor: 0
      },
      { kind: 'applied', refund, resolvedAt, reversedMinor: 1 },
      {
        kind: 'applied',
        refund: { ...refund, providerRefundReference: 'other' },
        resolvedAt,
        reversedMinor: 0
      }
    ] as unknown as PaymentsRefundFailureResult[]) {
      await expect(
        fixture(result).service.failRefund(input)
      ).resolves.toMatchObject({
        ok: false,
        status: 503
      });
    }
  });

  it('maps adapter errors and invalid clock values to unavailable', async () => {
    const rejected = fixture();
    rejected.failRefund.mockRejectedValueOnce(new Error('provider details'));
    await expect(rejected.service.failRefund(input)).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });
    const service = createPaymentsRefundFailureService({
      repository: {
        failRefund: rejected.failRefund
      } as unknown as PaymentsRepository,
      systemActorId: 'refund-worker',
      clock: { now: () => new Date('invalid') }
    });
    await expect(service.failRefund(input)).resolves.toMatchObject({
      ok: false,
      status: 503
    });
    expect(rejected.failRefund).toHaveBeenCalledTimes(1);
  });
});
