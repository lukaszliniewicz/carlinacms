import { describe, expect, it } from 'vitest';
import {
  PAYMENTS_PROVIDER_EVENT_REJECTION_CODES,
  type PaymentsCollectionAttemptRecord,
  type PaymentsProviderEventRecord,
  type PaymentsRepository
} from '../../packages/modules/payments/src/server/contracts';
import { createPaymentsService } from '../../packages/modules/payments/src/server/service';

const id = '11111111-1111-4111-8111-111111111111';
const actor = { surface: 'system' as const, systemActorId: 'worker' };
const at = new Date('2026-08-28T08:00:00.000Z');
const metadata = { requestId: 'request-1', correlationId: 'correlation-1' };

const attempt = (
  providerAttemptReference?: string
): PaymentsCollectionAttemptRecord => ({
  id,
  obligationId: id,
  providerKey: 'provider',
  idempotencyKey: 'attempt',
  amountMinor: 100,
  currency: 'PLN',
  ...(providerAttemptReference ? { providerAttemptReference } : {}),
  state: 'processing',
  lockVersion: 2
});

const rejectedEvent = (
  rejectionCode: (typeof PAYMENTS_PROVIDER_EVENT_REJECTION_CODES)[number]
): PaymentsProviderEventRecord => ({
  id,
  providerKey: 'provider',
  providerEventReference: 'event',
  eventKind: 'payment',
  payloadHash: 'a'.repeat(64),
  state: 'rejected',
  occurredAt: at,
  reconciledAt: at,
  rejectionCode,
  lockVersion: 2
});

describe('Payments v2 command contracts', () => {
  it('validates provider-attempt attachment before the repository boundary', async () => {
    let calls = 0;
    const repository = {
      async attachProviderAttemptReference() {
        calls += 1;
        return { kind: 'applied' as const, attempt: attempt('attempt-1') };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });

    const invalid = await service.attachProviderAttemptReference(
      {
        attemptId: 'not-an-id',
        providerKey: 'provider',
        providerAttemptReference: 'attempt-1',
        ...metadata
      },
      actor
    );
    expect(invalid).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    expect(calls).toBe(0);

    const valid = await service.attachProviderAttemptReference(
      {
        attemptId: id,
        providerKey: 'provider',
        providerAttemptReference: 'attempt-1',
        ...metadata
      },
      actor
    );
    expect(valid).toMatchObject({
      ok: true,
      status: 200,
      replayed: false,
      data: { kind: 'applied', attempt: { state: 'processing' } }
    });
    expect(calls).toBe(1);
  });

  it('hashes every normalized provider-attempt attachment field internally', async () => {
    const audits: Array<{
      requestHash: string;
      action: string;
      nextState: string;
      requestId: string;
      correlationId: string;
    }> = [];
    const repository = {
      async attachProviderAttemptReference(
        _input: unknown,
        audit: {
          requestHash: string;
          action: string;
          nextState: string;
          requestId: string;
          correlationId: string;
        }
      ) {
        audits.push(audit);
        return audits.length === 1
          ? { kind: 'applied' as const, attempt: attempt('attempt-1') }
          : { kind: 'changed-evidence' as const };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });

    const first = await service.attachProviderAttemptReference(
      {
        attemptId: id,
        providerKey: 'provider',
        providerAttemptReference: 'attempt-1',
        ...metadata
      },
      actor
    );
    const second = await service.attachProviderAttemptReference(
      {
        attemptId: id,
        providerKey: 'provider',
        providerAttemptReference: 'attempt-1',
        requestId: 'request-2',
        correlationId: 'correlation-2'
      },
      actor
    );
    const third = await service.attachProviderAttemptReference(
      {
        attemptId: id,
        providerKey: 'provider',
        providerAttemptReference: 'attempt-2',
        ...metadata
      },
      actor
    );
    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(third).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(audits).toHaveLength(3);
    expect(audits[0]).toMatchObject({
      action: 'payments.collection-attempt.attach-provider-reference',
      nextState: 'processing'
    });
    expect(audits[0].requestHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(audits[1].requestHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(audits[2].requestHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(audits[1].requestHash).toBe(audits[0].requestHash);
    expect(audits[1].requestId).not.toBe(audits[0].requestId);
    expect(audits[1].correlationId).not.toBe(audits[0].correlationId);
    expect(audits[2].requestHash).not.toBe(audits[0].requestHash);
  });

  it.each([
    ['replay', { kind: 'replay' as const, attempt: attempt('attempt-1') }, 200],
    ['not found', { kind: 'not-found' as const }, 404],
    ['provider mismatch', { kind: 'provider-mismatch' as const }, 409],
    ['state conflict', { kind: 'conflict' as const }, 409],
    ['changed evidence', { kind: 'changed-evidence' as const }, 409]
  ])(
    'maps provider-attempt attachment outcome: %s',
    async (_label, repositoryResult, status) => {
      const repository = {
        async attachProviderAttemptReference() {
          return repositoryResult;
        }
      } as unknown as PaymentsRepository;
      const service = createPaymentsService({
        repository,
        clock: { now: () => at },
        idFactory: { next: () => id }
      });
      const result = await service.attachProviderAttemptReference(
        {
          attemptId: id,
          providerKey: 'provider',
          providerAttemptReference: 'attempt-1',
          ...metadata
        },
        actor
      );
      expect(result).toMatchObject(
        status === 200
          ? { ok: true, status, replayed: true }
          : { ok: false, status }
      );
    }
  );

  it('exposes a closed provider-event rejection vocabulary and validates it', async () => {
    expect(PAYMENTS_PROVIDER_EVENT_REJECTION_CODES).toEqual([
      'unknown-attempt',
      'provider-mismatch',
      'amount-mismatch',
      'currency-mismatch',
      'expired-domain-condition',
      'unsupported-event-kind'
    ]);
    let calls = 0;
    const repository = {
      async rejectProviderEvent() {
        calls += 1;
        return {
          kind: 'applied' as const,
          event: rejectedEvent('unknown-attempt')
        };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });
    const invalid = await service.rejectProviderEvent(
      { providerEventId: id, rejectionCode: 'provider-exception', ...metadata },
      actor
    );
    expect(invalid).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    expect(calls).toBe(0);

    const valid = await service.rejectProviderEvent(
      { providerEventId: id, rejectionCode: 'unknown-attempt', ...metadata },
      actor
    );
    expect(valid).toMatchObject({
      ok: true,
      status: 200,
      replayed: false,
      data: {
        kind: 'applied',
        event: { state: 'rejected', rejectionCode: 'unknown-attempt' }
      }
    });
    expect(calls).toBe(1);
  });

  it('requires a terminal timestamp and bounded rejection code in repository evidence', async () => {
    const audits: Array<{
      requestHash: string;
      action: string;
      nextState: string;
      requestId: string;
      correlationId: string;
    }> = [];
    const repository = {
      async rejectProviderEvent(
        _input: unknown,
        audit: {
          requestHash: string;
          action: string;
          nextState: string;
          requestId: string;
          correlationId: string;
        }
      ) {
        audits.push(audit);
        const rejectionCode =
          audits.length === 3
            ? ('currency-mismatch' as const)
            : ('amount-mismatch' as const);
        return {
          kind: 'applied' as const,
          event: rejectedEvent(rejectionCode)
        };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });
    const result = await service.rejectProviderEvent(
      { providerEventId: id, rejectionCode: 'amount-mismatch', ...metadata },
      actor
    );
    expect(result).toMatchObject({ ok: true, status: 200, replayed: false });
    expect(audits[0]).toMatchObject({
      action: 'payments.provider-event.reject',
      nextState: 'rejected'
    });
    expect(audits[0].requestHash).toMatch(/^[0-9a-f]{64}$/u);

    const envelopeReplay = await service.rejectProviderEvent(
      {
        providerEventId: id,
        rejectionCode: 'amount-mismatch',
        requestId: 'request-2',
        correlationId: 'correlation-2'
      },
      actor
    );
    expect(envelopeReplay).toMatchObject({
      ok: true,
      status: 200,
      replayed: false
    });
    expect(audits[1].requestHash).toBe(audits[0].requestHash);
    expect(audits[1].requestId).not.toBe(audits[0].requestId);
    expect(audits[1].correlationId).not.toBe(audits[0].correlationId);

    const domainChange = await service.rejectProviderEvent(
      { providerEventId: id, rejectionCode: 'currency-mismatch', ...metadata },
      actor
    );
    expect(domainChange).toMatchObject({
      ok: true,
      status: 200,
      replayed: false
    });
    expect(audits[2].requestHash).not.toBe(audits[0].requestHash);

    const malformedRepository = {
      async rejectProviderEvent() {
        return {
          kind: 'applied' as const,
          event: {
            ...rejectedEvent('amount-mismatch'),
            reconciledAt: undefined
          }
        };
      }
    } as unknown as PaymentsRepository;
    const malformedService = createPaymentsService({
      repository: malformedRepository,
      clock: { now: () => at },
      idFactory: { next: () => id }
    });
    const malformed = await malformedService.rejectProviderEvent(
      { providerEventId: id, rejectionCode: 'amount-mismatch', ...metadata },
      actor
    );
    expect(malformed).toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });
  });
});
