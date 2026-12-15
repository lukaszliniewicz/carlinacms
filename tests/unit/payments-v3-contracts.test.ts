import { describe, expect, it } from 'vitest';
import {
  type PaymentsProviderEventRecord,
  type PaymentsRecordProviderEventInput,
  type PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import {
  createPaymentsReconciliationFingerprint,
  PAYMENTS_RECONCILIATION_FINGERPRINT_VERSION
} from '../../packages/modules/payments/src/server/reconciliation-evidence';
import { createPaymentsService } from '../../packages/modules/payments/src/server/service';

const id = '11111111-1111-4111-8111-111111111111';
const at = new Date('2026-08-28T08:00:00.000Z');
const actor = { surface: 'system' as const, systemActorId: 'worker' };
const metadata = { requestId: 'request-1', correlationId: 'correlation-1' };

const evidence = {
  providerKey: 'provider',
  providerAttemptReference: 'attempt-ref',
  outcome: 'settled' as const,
  amountMinor: 100,
  currency: 'PLN'
};

const event = (): PaymentsProviderEventRecord => ({
  id,
  providerKey: 'provider',
  providerEventReference: 'event-ref',
  eventKind: 'payment',
  payloadHash: 'a'.repeat(64),
  state: 'received',
  occurredAt: at,
  reconciliationFingerprint: createPaymentsReconciliationFingerprint(evidence),
  lockVersion: 1
});

describe('Payments v3 reconciliation evidence', () => {
  it('uses a versioned unambiguous tuple and changes for every evidence field', () => {
    const baseline = createPaymentsReconciliationFingerprint(evidence);
    expect(PAYMENTS_RECONCILIATION_FINGERPRINT_VERSION).toBe(
      'payments.reconciliation.v1'
    );
    expect(baseline).toBe(
      '2c8c31eff8be08229dc3e7be23ef5c2ea7e8d9969f7842da7cf37b6bcbbb0129'
    );
    expect(
      createPaymentsReconciliationFingerprint({
        ...evidence,
        providerKey: 'other'
      })
    ).not.toBe(baseline);
    expect(
      createPaymentsReconciliationFingerprint({
        ...evidence,
        providerAttemptReference: 'other-attempt'
      })
    ).not.toBe(baseline);
    expect(
      createPaymentsReconciliationFingerprint({
        ...evidence,
        outcome: 'failed'
      })
    ).not.toBe(baseline);
    expect(
      createPaymentsReconciliationFingerprint({ ...evidence, amountMinor: 101 })
    ).not.toBe(baseline);
    expect(
      createPaymentsReconciliationFingerprint({ ...evidence, currency: 'EUR' })
    ).not.toBe(baseline);
    expect(createPaymentsReconciliationFingerprint(evidence)).toBe(baseline);
  });

  it('computes and passes the fingerprint internally, never trusting caller material', async () => {
    const calls: Array<{ input: Record<string, unknown>; hash: string }> = [];
    const repository = {
      async recordProviderEvent(
        input: Record<string, unknown>,
        audit: { requestHash: string }
      ) {
        calls.push({ input, hash: audit.requestHash });
        return { kind: 'applied' as const, event: event() };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });
    const callerInput: PaymentsRecordProviderEventInput & {
      readonly reconciliationFingerprint: string;
    } = {
      ...evidence,
      providerEventReference: 'event-ref',
      eventKind: 'payment',
      payloadHash: 'a'.repeat(64),
      occurredAt: at,
      reconciliationFingerprint: 'f'.repeat(64),
      ...metadata
    };
    const result = await service.recordProviderEvent(callerInput, actor);
    expect(result).toMatchObject({ ok: true, status: 201, replayed: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].input.reconciliationFingerprint).toBe(
      createPaymentsReconciliationFingerprint(evidence)
    );
    expect(calls[0].input.reconciliationFingerprint).not.toBe('f'.repeat(64));
    expect(calls[0].hash).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('keeps envelope metadata outside the domain operation hash', async () => {
    const hashes: string[] = [];
    const repository = {
      async recordProviderEvent(
        _input: unknown,
        audit: { requestHash: string }
      ) {
        hashes.push(audit.requestHash);
        return { kind: 'replay' as const, event: event() };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });
    const base = {
      providerKey: evidence.providerKey,
      providerAttemptReference: evidence.providerAttemptReference,
      providerEventReference: 'event-ref',
      eventKind: 'payment',
      payloadHash: 'a'.repeat(64),
      occurredAt: at,
      outcome: evidence.outcome,
      amountMinor: evidence.amountMinor,
      currency: evidence.currency
    };
    await service.recordProviderEvent({ ...base, ...metadata }, actor);
    await service.recordProviderEvent(
      { ...base, requestId: 'request-2', correlationId: 'correlation-2' },
      actor
    );
    await service.recordProviderEvent(
      { ...base, amountMinor: 101, ...metadata },
      actor
    );
    expect(hashes[1]).toBe(hashes[0]);
    expect(hashes[2]).not.toBe(hashes[0]);
  });
});
