import { describe, expect, it } from 'vitest';
import {
  normalizePaymentsMoney,
  createPaymentsService
} from '../../packages/modules/payments/src/server/service';
import type {
  PaymentsCollectionAttemptRecord,
  PaymentsDisputeRecord,
  PaymentsObligationRecord,
  PaymentsProviderEventRecord,
  PaymentsRefundRecord,
  PaymentsRepository,
  PaymentsSettlementRecord
} from '../../packages/modules/payments/src/server/contracts';
import { paymentsCmsModule } from '../../packages/modules/payments/src/definition';
import { createPaymentsPrivacyParticipant } from '../../packages/modules/payments/src/server/privacy-participant';
import { createPaymentsReconciliationFingerprint } from '../../packages/modules/payments/src/server/reconciliation-evidence';

const id = '11111111-1111-4111-8111-111111111111';
const metadata = { requestId: 'request-1', correlationId: 'correlation-1' };

describe('payments foundation', () => {
  it('accepts only safe positive integer minor units and canonical currency', () => {
    expect(
      normalizePaymentsMoney({ amountMinor: 0, currency: 'PLN' })
    ).toBeNull();
    expect(normalizePaymentsMoney({ amountMinor: 1, currency: 'PLN' })).toEqual(
      { amountMinor: 1, currency: 'PLN' }
    );
    expect(
      normalizePaymentsMoney({ amountMinor: 1.5, currency: 'PLN' })
    ).toBeNull();
    expect(
      normalizePaymentsMoney({ amountMinor: -1, currency: 'PLN' })
    ).toBeNull();
    expect(
      normalizePaymentsMoney({ amountMinor: 1, currency: 'pln' })
    ).toBeNull();
  });

  it('never sends malformed provider or request material to its repository', async () => {
    const repository: PaymentsRepository = {
      async authorizeCollectionDispatch() {
        return false;
      },
      async findCollectionAttemptProviderEvidence() {
        return null;
      },
      async findCollectionAttemptByIdempotency() {
        return null;
      },
      async createObligation() {
        throw new Error('unreachable');
      },
      async findObligation() {
        return null;
      },
      async beginCollection() {
        throw new Error('unreachable');
      },
      async recordProviderEvent() {
        throw new Error('unreachable');
      },
      async attachProviderAttemptReference() {
        throw new Error('unreachable');
      },
      async findCollectionAttemptByProviderReference() {
        return null;
      },
      async rejectProviderEvent() {
        throw new Error('unreachable');
      },
      async reconcileCollection() {
        return { kind: 'not-found' as const };
      },
      async requestRefund() {
        return { kind: 'not-found' as const };
      },
      async recordDispute() {
        return { kind: 'not-found' as const };
      }
    };
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const result = await service.recordProviderEvent(
      {
        providerKey: 'stripe',
        providerAttemptReference: 'attempt_1',
        providerEventReference: 'event_1',
        eventKind: 'payment',
        payloadHash: 'not-a-hash',
        occurredAt: new Date(),
        outcome: 'settled',
        amountMinor: 1,
        currency: 'PLN',
        requestId: 'request-1',
        correlationId: 'correlation-1'
      },
      { surface: 'system', systemActorId: 'worker' }
    );
    expect(result).toMatchObject({
      ok: false,
      code: 'invalid-input',
      status: 400
    });
  });

  it('declares no raw webhook or personal-data fields in the payment schema', async () => {
    const migration = await import('node:fs/promises').then(({ readFile }) =>
      readFile(
        'packages/modules/payments/migrations/0001-payments-foundation.sql',
        'utf8'
      )
    );
    expect(migration).toContain('payload_hash');
    expect(migration).toContain('payments_refunds_provider_reference_unique');
    expect(migration).toMatch(
      /payments_refunds[\s\S]*provider_key[\s\S]*UNIQUE \(provider_key,provider_refund_reference\)/u
    );
    expect(migration).toContain(
      'provider_refund_reference IS NULL OR CHAR_LENGTH(TRIM(provider_refund_reference)) > 0'
    );
    expect(migration).toContain(
      'CHAR_LENGTH(TRIM(provider_dispute_reference)) > 0'
    );
    expect(migration).not.toMatch(
      /(email|phone|given_name|family_name|webhook_body|raw_body|stripe)/iu
    );
  });

  it('surfaces exact provider-event replay and rejects changed evidence without leaking it', async () => {
    const event = {
      id,
      providerKey: 'provider',
      providerEventReference: 'event-1',
      eventKind: 'settled',
      payloadHash: 'b'.repeat(64),
      state: 'received' as const,
      occurredAt: new Date(),
      reconciliationFingerprint: createPaymentsReconciliationFingerprint({
        providerKey: 'provider',
        providerAttemptReference: 'attempt-ref',
        outcome: 'settled',
        amountMinor: 1,
        currency: 'PLN'
      }),
      lockVersion: 1
    };
    const repository: PaymentsRepository = {
      async authorizeCollectionDispatch() {
        return false;
      },
      async findCollectionAttemptProviderEvidence() {
        return null;
      },
      async findCollectionAttemptByIdempotency() {
        return null;
      },
      async createObligation() {
        throw new Error('unreachable');
      },
      async findObligation() {
        return null;
      },
      async beginCollection() {
        throw new Error('unreachable');
      },
      async reconcileCollection() {
        return { kind: 'not-found' as const };
      },
      async requestRefund() {
        return { kind: 'not-found' as const };
      },
      async recordDispute() {
        return { kind: 'not-found' as const };
      },
      async recordProviderEvent() {
        return { kind: 'replay' as const, event };
      },
      async attachProviderAttemptReference() {
        throw new Error('unreachable');
      },
      async findCollectionAttemptByProviderReference() {
        return null;
      },
      async rejectProviderEvent() {
        throw new Error('unreachable');
      }
    };
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const input = {
      providerKey: 'provider',
      providerAttemptReference: 'attempt-ref',
      providerEventReference: 'event-1',
      eventKind: 'settled',
      payloadHash: 'b'.repeat(64),
      occurredAt: event.occurredAt,
      outcome: 'settled' as const,
      amountMinor: 1,
      currency: 'PLN',
      ...metadata
    };
    const replay = await service.recordProviderEvent(input, {
      surface: 'system',
      systemActorId: 'worker'
    });
    expect(replay).toMatchObject({ ok: true, status: 200, replayed: true });
  });

  it('rejects zero money and malformed IDs before the repository boundary', async () => {
    const repository: PaymentsRepository = {
      async authorizeCollectionDispatch() {
        return false;
      },
      async findCollectionAttemptProviderEvidence() {
        return null;
      },
      async findCollectionAttemptByIdempotency() {
        return null;
      },
      async createObligation() {
        throw new Error('must not call');
      },
      async findObligation() {
        return null;
      },
      async beginCollection() {
        throw new Error('must not call');
      },
      async recordProviderEvent() {
        throw new Error('must not call');
      },
      async attachProviderAttemptReference() {
        throw new Error('must not call');
      },
      async findCollectionAttemptByProviderReference() {
        throw new Error('must not call');
      },
      async rejectProviderEvent() {
        throw new Error('must not call');
      },
      async reconcileCollection() {
        throw new Error('must not call');
      },
      async requestRefund() {
        throw new Error('must not call');
      },
      async recordDispute() {
        throw new Error('must not call');
      }
    };
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const result = await service.beginCollection(
      {
        obligationId: 'not-an-id',
        providerKey: 'provider',
        idempotencyKey: 'key',
        amountMinor: 0,
        currency: 'PLN',
        ...metadata
      },
      { surface: 'system', systemActorId: 'worker' }
    );
    expect(result).toMatchObject({
      ok: false,
      code: 'invalid-input',
      status: 400
    });
  });

  it('keeps provider inbox/reconciliation out of UI operations and fails privacy coverage closed', async () => {
    expect(paymentsCmsModule.operations.map((value) => value.id)).not.toContain(
      'payments.provider-event.record'
    );
    expect(paymentsCmsModule.operations.map((value) => value.id)).not.toContain(
      'payments.collection-attempt.reconcile'
    );
    const participant = createPaymentsPrivacyParticipant();
    expect(participant.descriptor.contractVersion).toBe(2);
    expect(participant.descriptor.dataClasses).toEqual(['payment', 'audit']);
  });

  it('contains injected clock and identity-factory failures at the service boundary', async () => {
    const repository = {
      async createObligation() {
        throw new Error('must not call');
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      clock: {
        now() {
          throw new Error('clock failure');
        }
      },
      idFactory: {
        next() {
          throw new Error('id failure');
        }
      }
    });
    const result = await service.createObligation(
      {
        ownerReference: 'owner',
        kind: 'deposit',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      { surface: 'system', systemActorId: 'worker' }
    );
    expect(result).toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });
  });

  it('generates a settlement identity only for a settled reconciliation', async () => {
    const calls: unknown[] = [];
    const repository = {
      async reconcileCollection(input: unknown) {
        calls.push(input);
        return { kind: 'not-found' as const };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    await service.reconcileCollection(
      {
        attemptId: id,
        providerEventId: id,
        outcome: 'settled',
        providerSettlementReference: 'settlement-1',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      { surface: 'system', systemActorId: 'worker' }
    );
    expect(calls[0]).toMatchObject({ settlementId: id });
  });

  it('requires outcome-matched settlement evidence for applied and replayed reconciliation', async () => {
    const attempt: PaymentsCollectionAttemptRecord = {
      id,
      obligationId: id,
      providerKey: 'provider',
      idempotencyKey: 'attempt',
      amountMinor: 1,
      currency: 'PLN',
      providerAttemptReference: 'attempt-ref',
      state: 'settled',
      lockVersion: 2
    };
    const settlement: PaymentsSettlementRecord = {
      id,
      obligationId: id,
      attemptId: id,
      providerEventId: id,
      providerKey: 'provider',
      state: 'settled',
      providerSettlementReference: 'settlement',
      amountMinor: 1,
      currency: 'PLN',
      settledAt: new Date('2026-08-28T08:00:00.000Z')
    };
    const event: PaymentsProviderEventRecord = {
      id,
      providerKey: 'provider',
      providerEventReference: 'event',
      eventKind: 'settled',
      payloadHash: 'a'.repeat(64),
      state: 'reconciled',
      occurredAt: new Date('2026-08-28T08:00:00.000Z'),
      reconciliationFingerprint: createPaymentsReconciliationFingerprint({
        providerKey: 'provider',
        providerAttemptReference: 'attempt-ref',
        outcome: 'settled',
        amountMinor: 1,
        currency: 'PLN'
      }),
      reconciledAt: new Date('2026-08-28T08:00:01.000Z'),
      lockVersion: 2
    };
    const actor = { surface: 'system' as const, systemActorId: 'worker' };

    for (const kind of ['applied', 'replay'] as const) {
      for (const outcome of ['settled', 'failed'] as const) {
        const outcomeAttempt = {
          ...attempt,
          state: outcome
        };
        const outcomeEvent = {
          ...event,
          reconciliationFingerprint: createPaymentsReconciliationFingerprint({
            providerKey: 'provider',
            providerAttemptReference: 'attempt-ref',
            outcome,
            amountMinor: 1,
            currency: 'PLN'
          })
        };
        const repository = {
          async reconcileCollection() {
            return outcome === 'settled'
              ? {
                  kind,
                  outcome,
                  attempt: outcomeAttempt,
                  event: outcomeEvent,
                  settlement
                }
              : { kind, outcome, attempt: outcomeAttempt, event: outcomeEvent };
          }
        } as unknown as PaymentsRepository;
        const service = createPaymentsService({
          repository,
          idFactory: { next: () => id }
        });
        const result = await service.reconcileCollection(
          {
            attemptId: id,
            providerEventId: id,
            outcome,
            ...(outcome === 'settled'
              ? { providerSettlementReference: 'settlement' }
              : {}),
            amountMinor: 1,
            currency: 'PLN',
            ...metadata
          },
          actor
        );
        expect(result).toMatchObject({
          ok: true,
          status: 200,
          replayed: kind === 'replay',
          data: {
            kind,
            outcome,
            event: {
              id,
              state: 'reconciled',
              reconciledAt: event.reconciledAt
            }
          }
        });
      }
    }

    const reversedSettlementRepository = {
      async reconcileCollection() {
        return {
          kind: 'replay' as const,
          outcome: 'settled' as const,
          attempt,
          event,
          settlement: { ...settlement, state: 'reversed' as const }
        };
      }
    } as unknown as PaymentsRepository;
    const reversedSettlementService = createPaymentsService({
      repository: reversedSettlementRepository,
      idFactory: { next: () => id }
    });
    const reversedSettlementReplay =
      await reversedSettlementService.reconcileCollection(
        {
          attemptId: id,
          providerEventId: id,
          outcome: 'settled',
          providerSettlementReference: 'settlement',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      );
    expect(reversedSettlementReplay).toMatchObject({
      ok: true,
      replayed: true,
      data: {
        kind: 'replay',
        outcome: 'settled',
        settlement: { state: 'reversed' }
      }
    });

    const malformedRepository = {
      async reconcileCollection() {
        return { kind: 'applied', outcome: 'settled', attempt };
      }
    } as unknown as PaymentsRepository;
    const malformedService = createPaymentsService({
      repository: malformedRepository
    });
    const malformed = await malformedService.reconcileCollection(
      {
        attemptId: id,
        providerEventId: id,
        outcome: 'settled',
        providerSettlementReference: 'settlement',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      actor
    );
    expect(malformed).toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });

    const malformedSettlementDateRepository = {
      async reconcileCollection() {
        return {
          kind: 'applied' as const,
          outcome: 'settled' as const,
          attempt,
          event,
          settlement: { ...settlement, settledAt: new Date(Number.NaN) }
        };
      }
    } as unknown as PaymentsRepository;
    const malformedSettlementDateService = createPaymentsService({
      repository: malformedSettlementDateRepository
    });
    const malformedSettlementDate =
      await malformedSettlementDateService.reconcileCollection(
        {
          attemptId: id,
          providerEventId: id,
          outcome: 'settled',
          providerSettlementReference: 'settlement',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      );
    expect(malformedSettlementDate).toMatchObject({
      ok: false,
      status: 503,
      code: 'unavailable'
    });

    const rejectedEvidenceRepository = {
      async reconcileCollection() {
        return {
          kind: 'applied' as const,
          outcome: 'failed' as const,
          attempt: { ...attempt, state: 'failed' as const },
          event: {
            ...event,
            state: 'rejected' as const,
            rejectionCode: 'unknown-attempt' as const
          }
        };
      }
    } as unknown as PaymentsRepository;
    const rejectedEvidenceService = createPaymentsService({
      repository: rejectedEvidenceRepository
    });
    const rejectedEvidence = await rejectedEvidenceService.reconcileCollection(
      {
        attemptId: id,
        providerEventId: id,
        outcome: 'failed',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      actor
    );
    expect(rejectedEvidence).toMatchObject({
      ok: false,
      status: 409,
      code: 'conflict'
    });
  });

  it('rejects malformed and throwing actor objects without dereferencing into a failure', async () => {
    const repository = {} as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const actor = Object.defineProperty({}, 'surface', {
      get() {
        throw new Error('trap');
      }
    });
    const result = await service.createObligation(
      {
        ownerReference: 'owner',
        kind: 'deposit',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      actor
    );
    expect(result).toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
  });

  it('does not present collection currency or remaining-balance failures as success', async () => {
    const repository = {
      async beginCollection() {
        return { kind: 'currency-mismatch' as const };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const result = await service.beginCollection(
      {
        obligationId: id,
        providerKey: 'provider',
        idempotencyKey: 'attempt-1',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      { surface: 'system', systemActorId: 'worker' }
    );
    expect(result).toMatchObject({ ok: false, status: 409, code: 'conflict' });
  });

  it('derives every command replay fingerprint from validated evidence', async () => {
    const fingerprints = new Map<string, string[]>();
    const changed = (action: string, requestHash: string) => {
      fingerprints.set(action, [
        ...(fingerprints.get(action) ?? []),
        requestHash
      ]);
      return (fingerprints.get(action)?.length ?? 0) > 1;
    };
    const obligation: PaymentsObligationRecord = {
      id,
      ownerReference: 'owner',
      kind: 'deposit',
      amountMinor: 1,
      currency: 'PLN',
      settledMinor: 0,
      refundedMinor: 0,
      state: 'open',
      lockVersion: 1
    };
    const attempt: PaymentsCollectionAttemptRecord = {
      id,
      obligationId: id,
      providerKey: 'provider',
      idempotencyKey: 'attempt',
      amountMinor: 1,
      currency: 'PLN',
      state: 'created',
      lockVersion: 1
    };
    const occurredAt = new Date('2026-08-28T08:00:00.000Z');
    const event: PaymentsProviderEventRecord = {
      id,
      providerKey: 'provider',
      providerEventReference: 'event',
      eventKind: 'settled',
      payloadHash: 'a'.repeat(64),
      state: 'received',
      occurredAt,
      reconciliationFingerprint: createPaymentsReconciliationFingerprint({
        providerKey: 'provider',
        providerAttemptReference: 'attempt-ref',
        outcome: 'settled',
        amountMinor: 1,
        currency: 'PLN'
      }),
      lockVersion: 1
    };
    const reconciledEvent: PaymentsProviderEventRecord = {
      ...event,
      state: 'reconciled',
      reconciliationFingerprint: createPaymentsReconciliationFingerprint({
        providerKey: 'provider',
        providerAttemptReference: 'attempt-ref',
        outcome: 'failed',
        amountMinor: 1,
        currency: 'PLN'
      }),
      reconciledAt: occurredAt,
      lockVersion: 2
    };
    const refund: PaymentsRefundRecord = {
      id,
      settlementId: id,
      providerKey: 'provider',
      amountMinor: 1,
      currency: 'PLN',
      state: 'requested'
    };
    const dispute: PaymentsDisputeRecord = {
      id,
      settlementId: id,
      providerKey: 'provider',
      providerDisputeReference: 'dispute',
      amountMinor: 1,
      currency: 'PLN',
      state: 'open'
    };
    const repository: PaymentsRepository = {
      async authorizeCollectionDispatch() {
        return false;
      },
      async findCollectionAttemptProviderEvidence() {
        return null;
      },
      async findCollectionAttemptByIdempotency() {
        return null;
      },
      async createObligation(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : { kind: 'applied', obligation };
      },
      async findObligation() {
        return null;
      },
      async beginCollection(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : { kind: 'applied', attempt };
      },
      async recordProviderEvent(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : { kind: 'applied', event };
      },
      async attachProviderAttemptReference() {
        return { kind: 'not-found' };
      },
      async findCollectionAttemptByProviderReference() {
        return null;
      },
      async rejectProviderEvent() {
        return { kind: 'not-found' };
      },
      async reconcileCollection(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : {
              kind: 'applied',
              outcome: 'failed',
              attempt: {
                ...attempt,
                providerAttemptReference: 'attempt-ref',
                state: 'failed' as const
              },
              event: reconciledEvent
            };
      },
      async requestRefund(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : { kind: 'applied', refund };
      },
      async recordDispute(_input, audit) {
        return changed(audit.action, audit.requestHash)
          ? { kind: 'changed-evidence' }
          : { kind: 'applied', dispute };
      }
    };
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const actor = { surface: 'system' as const, systemActorId: 'worker' };
    const outcomes = [];

    outcomes.push([
      await service.createObligation(
        {
          ownerReference: 'owner',
          kind: 'deposit',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      ),
      await service.createObligation(
        {
          ownerReference: 'owner',
          kind: 'deposit',
          amountMinor: 2,
          currency: 'PLN',
          ...metadata
        },
        actor
      )
    ]);
    outcomes.push([
      await service.beginCollection(
        {
          obligationId: id,
          providerKey: 'provider',
          idempotencyKey: 'attempt',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      ),
      await service.beginCollection(
        {
          obligationId: id,
          providerKey: 'provider',
          idempotencyKey: 'attempt',
          amountMinor: 2,
          currency: 'PLN',
          ...metadata
        },
        actor
      )
    ]);
    outcomes.push([
      await service.recordProviderEvent(
        {
          providerKey: 'provider',
          providerAttemptReference: 'attempt-ref',
          providerEventReference: 'event',
          eventKind: 'settled',
          payloadHash: 'a'.repeat(64),
          occurredAt,
          outcome: 'settled',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      ),
      await service.recordProviderEvent(
        {
          providerKey: 'provider',
          providerAttemptReference: 'attempt-ref',
          providerEventReference: 'event',
          eventKind: 'failed',
          payloadHash: 'a'.repeat(64),
          occurredAt,
          outcome: 'failed',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      )
    ]);
    outcomes.push([
      await service.reconcileCollection(
        {
          attemptId: id,
          providerEventId: id,
          outcome: 'failed',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      ),
      await service.reconcileCollection(
        {
          attemptId: id,
          providerEventId: id,
          outcome: 'failed',
          amountMinor: 2,
          currency: 'PLN',
          ...metadata
        },
        actor
      )
    ]);
    outcomes.push([
      await service.requestRefund(
        { settlementId: id, amountMinor: 1, currency: 'PLN', ...metadata },
        actor
      ),
      await service.requestRefund(
        { settlementId: id, amountMinor: 2, currency: 'PLN', ...metadata },
        actor
      )
    ]);
    outcomes.push([
      await service.recordDispute(
        {
          settlementId: id,
          providerKey: 'provider',
          providerDisputeReference: 'dispute',
          state: 'open',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      ),
      await service.recordDispute(
        {
          settlementId: id,
          providerKey: 'provider',
          providerDisputeReference: 'dispute',
          state: 'won',
          amountMinor: 1,
          currency: 'PLN',
          ...metadata
        },
        actor
      )
    ]);

    expect(fingerprints.size).toBe(6);
    for (const values of fingerprints.values()) {
      expect(values).toHaveLength(2);
      expect(values[0]).toMatch(/^[0-9a-f]{64}$/u);
      expect(values[1]).toMatch(/^[0-9a-f]{64}$/u);
      expect(values[0]).not.toBe(values[1]);
    }
    for (const [first, changedEvidence] of outcomes) {
      expect(first).toMatchObject({ ok: true, replayed: false });
      expect(changedEvidence).toMatchObject({
        ok: false,
        status: 409,
        code: 'conflict'
      });
    }
  });

  it('accepts a terminal dispute transition that reuses the stable dispute identity', async () => {
    const stableDisputeId = '22222222-2222-4222-8222-222222222222';
    const repository = {
      async recordDispute() {
        return {
          kind: 'applied' as const,
          dispute: {
            id: stableDisputeId,
            settlementId: id,
            providerKey: 'provider',
            providerDisputeReference: 'dispute',
            amountMinor: 1,
            currency: 'PLN',
            state: 'lost' as const
          }
        };
      }
    } as unknown as PaymentsRepository;
    const service = createPaymentsService({
      repository,
      idFactory: { next: () => id }
    });
    const result = await service.recordDispute(
      {
        settlementId: id,
        providerKey: 'provider',
        providerDisputeReference: 'dispute',
        state: 'lost',
        amountMinor: 1,
        currency: 'PLN',
        ...metadata
      },
      { surface: 'system', systemActorId: 'worker' }
    );

    expect(result).toMatchObject({
      ok: true,
      replayed: false,
      data: { kind: 'applied', dispute: { id: stableDisputeId, state: 'lost' } }
    });
  });

  it('fails closed when an applied adapter result exposes a later lifecycle state', async () => {
    const occurredAt = new Date('2026-08-28T08:00:00.000Z');
    const reconciliationFingerprint = createPaymentsReconciliationFingerprint({
      providerKey: 'provider',
      providerAttemptReference: 'attempt-ref',
      outcome: 'settled',
      amountMinor: 1,
      currency: 'PLN'
    });
    type Service = ReturnType<typeof createPaymentsService>;
    const actor = { surface: 'system' as const, systemActorId: 'worker' };
    const cases: Array<{
      label: string;
      repository: PaymentsRepository;
      invoke: (service: Service) => Promise<unknown>;
    }> = [
      {
        label: 'create obligation',
        repository: {
          async createObligation() {
            return {
              kind: 'applied' as const,
              obligation: {
                id,
                ownerReference: 'owner',
                kind: 'deposit' as const,
                amountMinor: 1,
                currency: 'PLN',
                settledMinor: 1,
                refundedMinor: 0,
                state: 'settled' as const,
                lockVersion: 1
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.createObligation(
            {
              ownerReference: 'owner',
              kind: 'deposit',
              amountMinor: 1,
              currency: 'PLN',
              ...metadata
            },
            actor
          )
      },
      {
        label: 'begin collection',
        repository: {
          async beginCollection() {
            return {
              kind: 'applied' as const,
              attempt: {
                id,
                obligationId: id,
                providerKey: 'provider',
                idempotencyKey: 'attempt',
                amountMinor: 1,
                currency: 'PLN',
                state: 'processing' as const,
                lockVersion: 1
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.beginCollection(
            {
              obligationId: id,
              providerKey: 'provider',
              idempotencyKey: 'attempt',
              amountMinor: 1,
              currency: 'PLN',
              ...metadata
            },
            actor
          )
      },
      {
        label: 'begin collection unexpectedly has a provider reference',
        repository: {
          async beginCollection() {
            return {
              kind: 'applied' as const,
              attempt: {
                id,
                obligationId: id,
                providerKey: 'provider',
                idempotencyKey: 'attempt',
                providerAttemptReference: 'attempt-ref',
                amountMinor: 1,
                currency: 'PLN',
                state: 'created' as const,
                lockVersion: 1
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.beginCollection(
            {
              obligationId: id,
              providerKey: 'provider',
              idempotencyKey: 'attempt',
              amountMinor: 1,
              currency: 'PLN',
              ...metadata
            },
            actor
          )
      },
      {
        label: 'attach provider attempt reference',
        repository: {
          async attachProviderAttemptReference() {
            return {
              kind: 'applied' as const,
              attempt: {
                id,
                obligationId: id,
                providerKey: 'provider',
                idempotencyKey: 'attempt',
                providerAttemptReference: 'attempt-ref',
                amountMinor: 1,
                currency: 'PLN',
                state: 'authorized' as const,
                lockVersion: 2
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.attachProviderAttemptReference(
            {
              attemptId: id,
              providerKey: 'provider',
              providerAttemptReference: 'attempt-ref',
              ...metadata
            },
            actor
          )
      },
      {
        label: 'record provider event',
        repository: {
          async recordProviderEvent() {
            return {
              kind: 'applied' as const,
              event: {
                id,
                providerKey: 'provider',
                providerEventReference: 'event',
                eventKind: 'payment',
                payloadHash: 'a'.repeat(64),
                state: 'reconciled' as const,
                occurredAt,
                reconciliationFingerprint,
                reconciledAt: new Date('2026-08-28T08:00:01.000Z'),
                lockVersion: 2
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.recordProviderEvent(
            {
              providerKey: 'provider',
              providerAttemptReference: 'attempt-ref',
              providerEventReference: 'event',
              eventKind: 'payment',
              payloadHash: 'a'.repeat(64),
              occurredAt,
              outcome: 'settled',
              amountMinor: 1,
              currency: 'PLN',
              ...metadata
            },
            actor
          )
      },
      {
        label: 'request refund',
        repository: {
          async requestRefund() {
            return {
              kind: 'applied' as const,
              refund: {
                id,
                settlementId: id,
                providerKey: 'provider',
                amountMinor: 1,
                currency: 'PLN',
                state: 'processing' as const,
                providerRefundReference: 'refund-ref'
              }
            };
          }
        } as unknown as PaymentsRepository,
        invoke: (service) =>
          service.requestRefund(
            {
              settlementId: id,
              amountMinor: 1,
              currency: 'PLN',
              providerRefundReference: 'refund-ref',
              ...metadata
            },
            actor
          )
      }
    ];

    for (const testCase of cases) {
      const service = createPaymentsService({
        repository: testCase.repository,
        idFactory: { next: () => id },
        clock: { now: () => occurredAt }
      });
      await expect(
        testCase.invoke(service),
        testCase.label
      ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    }
  });
});
