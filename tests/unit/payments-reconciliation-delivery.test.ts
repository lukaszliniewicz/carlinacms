import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
  PAYMENTS_RECONCILIATION_DURABLE_KEY,
  PAYMENTS_RECONCILIATION_DURABLE_OWNER,
  PAYMENTS_RECONCILIATION_DURABLE_TOPIC,
  createPaymentsReconciliationDeliveryHandler,
  createPaymentsReconciliationDeliveryHandlerRegistry,
  planPaymentsReconciliationDelivery,
  type PaymentsReconciliationDeliveryPayload
} from '@carlinacms/module-payments/server/reconciliation-delivery';
import type {
  PaymentsCollectionAttemptRecord,
  PaymentsProviderEventRecord,
  PaymentsReconciliationResult,
  PaymentsRepository,
  PaymentsResult
} from '@carlinacms/module-payments/server/contracts';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  durablePayloadHash,
  type DurableJson,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import { createPaymentsReconciliationFingerprint } from '@carlinacms/module-payments/server/reconciliation-evidence';
import type { PaymentSettlementConsumerContract } from '@carlinacms/core/private-domain-capabilities';

type PaymentsService = ReturnType<
  typeof import('@carlinacms/module-payments/server/service').createPaymentsService
>;
type PaymentsReconciliationService = Pick<
  PaymentsService,
  'recordProviderEvent' | 'rejectProviderEvent' | 'reconcileCollection'
>;
type PaymentsReconciliationServiceMocks = {
  [Key in keyof PaymentsReconciliationService]: Mock<
    PaymentsReconciliationService[Key]
  >;
};
type ReconcileResponse = Awaited<
  ReturnType<PaymentsService['reconcileCollection']>
>;
type SettledReconcileData = Extract<
  PaymentsReconciliationResult,
  { readonly outcome: 'settled' }
>;
type SettledReconcileResponse = Extract<
  PaymentsResult<SettledReconcileData>,
  { readonly ok: true }
> & {
  readonly status: 200;
};

const UUID = '11111111-1111-4111-8111-111111111111';
const EVENT_ID = '22222222-2222-4222-8222-222222222222';
const ATTEMPT_ID = '33333333-3333-4333-8333-333333333333';
const SETTLEMENT_ID = '44444444-4444-4444-8444-444444444444';
const INBOX_ID = '55555555-5555-4555-8555-555555555555';
const LEASE_TOKEN = '66666666-6666-4666-8666-666666666666';
const NOW = new Date('2026-08-28T12:00:00.000Z');

function payload(
  overrides: Partial<PaymentsReconciliationDeliveryPayload> = {}
): PaymentsReconciliationDeliveryPayload {
  const result: PaymentsReconciliationDeliveryPayload = {
    contractVersion: PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
    providerKey: 'stripe',
    providerAttemptReference: 'pi_123',
    providerEventReference: 'evt_123',
    eventKind: 'collection.settled',
    payloadHash: 'a'.repeat(64),
    occurredAt: '2026-08-28T11:59:00.000Z',
    outcome: 'settled',
    amountMinor: 15000,
    currency: 'PLN',
    providerSettlementReference: 'ch_123',
    ...overrides
  };
  if (result.outcome === 'failed') {
    const {
      providerSettlementReference: _providerSettlementReference,
      ...failed
    } = result;
    return failed;
  }
  return result;
}

function event(
  value = payload(),
  overrides: Partial<PaymentsProviderEventRecord> = {}
): PaymentsProviderEventRecord {
  const result: PaymentsProviderEventRecord = {
    id: EVENT_ID,
    providerKey: value.providerKey,
    providerEventReference: value.providerEventReference,
    eventKind: value.eventKind,
    payloadHash: value.payloadHash,
    reconciliationFingerprint: createPaymentsReconciliationFingerprint({
      providerKey: value.providerKey,
      providerAttemptReference: value.providerAttemptReference,
      outcome: value.outcome,
      amountMinor: value.amountMinor,
      currency: value.currency
    }),
    state: 'received',
    occurredAt: new Date(value.occurredAt),
    lockVersion: 1,
    ...overrides
  };
  return result;
}

function attempt(
  value = payload(),
  overrides: Partial<PaymentsCollectionAttemptRecord> = {}
): PaymentsCollectionAttemptRecord {
  return {
    id: ATTEMPT_ID,
    obligationId: UUID,
    providerKey: value.providerKey,
    idempotencyKey: 'payment-1',
    providerAttemptReference: value.providerAttemptReference,
    state: 'processing',
    amountMinor: value.amountMinor,
    currency: value.currency,
    lockVersion: 1,
    ...overrides
  };
}

function buildSettledResult(
  value: PaymentsReconciliationDeliveryPayload
): SettledReconcileResponse {
  return {
    ok: true,
    status: 200,
    replayed: false,
    data: {
      kind: 'applied',
      outcome: 'settled',
      attempt: attempt(value, { state: 'settled' }),
      event: event(value, { state: 'reconciled', reconciledAt: NOW }),
      settlement: {
        id: SETTLEMENT_ID,
        obligationId: UUID,
        attemptId: ATTEMPT_ID,
        providerEventId: EVENT_ID,
        providerKey: value.providerKey,
        state: 'settled',
        providerSettlementReference: value.providerSettlementReference!,
        amountMinor: value.amountMinor,
        currency: value.currency,
        settledAt: new Date('2026-08-28T11:58:00.000Z')
      }
    }
  };
}

function settledResult(): SettledReconcileResponse {
  return buildSettledResult(payload());
}

function buildReconcileResult(
  value: PaymentsReconciliationDeliveryPayload
): ReconcileResponse {
  if (value.outcome === 'settled') return buildSettledResult(value);
  return {
    ok: true,
    status: 200,
    replayed: false,
    data: {
      kind: 'applied',
      outcome: 'failed',
      attempt: attempt(value, { state: 'failed' }),
      event: event(value, { state: 'reconciled', reconciledAt: NOW })
    }
  };
}

function job(
  value = payload(),
  overrides: Partial<DurableOutboxJob> = {}
): DurableOutboxJob {
  const current = new Date();
  const later = new Date(current.getTime() + 60_000);
  const retention = new Date(current.getTime() + 86_400_000);
  const planned = planPaymentsReconciliationDelivery({
    payload: value,
    correlationId: 'correlation-1',
    retentionExpiresAt: retention
  });
  return {
    id: UUID,
    owner: PAYMENTS_RECONCILIATION_DURABLE_OWNER,
    topic: PAYMENTS_RECONCILIATION_DURABLE_TOPIC,
    payload: value as unknown as DurableJson,
    payloadClassification: 'restricted',
    payloadHash: durablePayloadHash(value as unknown as DurableJson),
    deduplicationKey: planned.deduplicationKey,
    status: 'processing',
    attempts: 1,
    maxAttempts: 3,
    availableAt: current,
    retentionExpiresAt: retention,
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: LEASE_TOKEN,
    leaseExpiresAt: later,
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: 'correlation-1',
    inboxReceiptId: INBOX_ID,
    createdAt: current,
    updatedAt: current,
    ...overrides
  };
}

function fakes(value = payload()) {
  const repository = {
    findCollectionAttemptByProviderReference: vi.fn<
      PaymentsRepository['findCollectionAttemptByProviderReference']
    >(async () => attempt(value))
  };
  const service: PaymentsReconciliationServiceMocks = {
    recordProviderEvent: vi.fn<PaymentsService['recordProviderEvent']>(
      async () => ({
        ok: true as const,
        status: 201 as const,
        replayed: false,
        data: { kind: 'applied' as const, event: event(value) }
      })
    ),
    rejectProviderEvent: vi.fn<PaymentsService['rejectProviderEvent']>(
      async (input) => ({
        ok: true as const,
        status: 200 as const,
        replayed: false,
        data: {
          kind: 'applied' as const,
          event: event(value, {
            state: 'rejected',
            rejectionCode:
              input.rejectionCode as PaymentsProviderEventRecord['rejectionCode'],
            reconciledAt: NOW
          })
        }
      })
    ),
    reconcileCollection: vi.fn<PaymentsService['reconcileCollection']>(
      async () => buildReconcileResult(value)
    )
  };
  return { repository, service };
}

function handler(value = payload(), fake = fakes(value)) {
  return {
    ...fake,
    handler: createPaymentsReconciliationDeliveryHandler({
      repository: fake.repository,
      service: fake.service,
      clock: { now: () => NOW }
    })
  };
}

function context(current = job()) {
  return { job: current, renewLease: vi.fn(async () => undefined) };
}

function invocationOrder(mock: {
  readonly mock: { readonly invocationCallOrder: readonly number[] };
}): readonly number[] {
  return mock.mock.invocationCallOrder;
}

describe('Payments reconciliation durable delivery', () => {
  it('plans closed restricted work with deterministic, hash-only dedupe', () => {
    const input = {
      payload: payload(),
      correlationId: 'correlation-1',
      retentionExpiresAt: new Date(Date.now() + 86_400_000)
    };
    const first = planPaymentsReconciliationDelivery(input);
    const second = planPaymentsReconciliationDelivery({
      ...input,
      payload: { ...input.payload }
    });
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      owner: PAYMENTS_RECONCILIATION_DURABLE_OWNER,
      topic: PAYMENTS_RECONCILIATION_DURABLE_TOPIC,
      payloadClassification: 'restricted',
      correlationId: 'correlation-1'
    });
    expect(first.deduplicationKey).toMatch(
      /^payments-provider-event-reconciliation-v1-[0-9a-f]{64}$/u
    );
    expect(first.deduplicationKey.length).toBeLessThanOrEqual(191);
    expect(JSON.stringify(first)).not.toMatch(
      /card|customer|email|browser|raw/u
    );
  });

  it('rejects malformed, getter, prototype, and tampered durable jobs before any Payments call', async () => {
    const { handler: run, repository, service } = handler();
    const cases: unknown[] = [
      { ...job(), payload: { ...payload(), raw: 'forbidden' } },
      { ...job(), rawProviderBody: 'forbidden' } as unknown as DurableOutboxJob,
      { ...job(), payloadHash: 'b'.repeat(64) },
      { ...job(), owner: 'wrong-owner' },
      { ...job(), topic: 'wrong-topic' },
      { ...job(), payloadClassification: 'personal' },
      { ...job(), inboxReceiptId: null },
      { ...job(), leaseExpiresAt: new Date(NOW.getTime() - 1) },
      { ...job(), retentionExpiresAt: new Date(NOW.getTime() - 1) },
      Object.create({ ...job() })
    ];
    const getter = job();
    Object.defineProperty(getter, 'payload', {
      enumerable: true,
      get: () => payload()
    });
    cases.push(getter);
    for (const invalid of cases) {
      await expect(
        run(context(invalid as DurableOutboxJob))
      ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    }
    expect(
      repository.findCollectionAttemptByProviderReference
    ).not.toHaveBeenCalled();
    expect(service.recordProviderEvent).not.toHaveBeenCalled();
  });

  it('records and reconciles settled evidence with lease renewals before every mutation', async () => {
    const { handler: run, repository, service } = handler();
    const ctx = context();
    await run(ctx);
    expect(ctx.renewLease).toHaveBeenCalledTimes(2);
    expect(service.recordProviderEvent).toHaveBeenCalledTimes(1);
    expect(
      repository.findCollectionAttemptByProviderReference
    ).toHaveBeenCalledWith('stripe', 'pi_123');
    expect(service.reconcileCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: ATTEMPT_ID,
        providerEventId: EVENT_ID,
        outcome: 'settled',
        providerSettlementReference: 'ch_123',
        correlationId: 'correlation-1'
      }),
      expect.objectContaining({ surface: 'system' })
    );
    const recordRequest = service.recordProviderEvent.mock.calls[0]![0]
      .requestId as string;
    const reconcileRequest = service.reconcileCollection.mock.calls[0]![0]
      .requestId as string;
    expect(recordRequest).toMatch(/^payments-record-[0-9a-f]{64}$/u);
    expect(reconcileRequest).toMatch(/^payments-reconcile-[0-9a-f]{64}$/u);
    expect(recordRequest).not.toBe(reconcileRequest);
    expect(recordRequest.length).toBeLessThanOrEqual(128);
    const renewOrder = invocationOrder(ctx.renewLease);
    const recordOrder = invocationOrder(service.recordProviderEvent);
    const reconcileOrder = invocationOrder(service.reconcileCollection);
    const firstRenew = renewOrder[0]!;
    expect(firstRenew).toBeLessThan(recordOrder[0]!);
    expect(renewOrder[1]!).toBeLessThan(reconcileOrder[0]!);
  });

  it('propagates exact persisted settlement evidence after lease renewal', async () => {
    const fake = fakes();
    const consumeSettlement = vi.fn<
      PaymentSettlementConsumerContract['consumeSettlement']
    >(async (evidence) => ({
      ok: true as const,
      outcome: 'recorded' as const,
      value: evidence
    }));
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement
    };
    const run = createPaymentsReconciliationDeliveryHandler({
      repository: fake.repository,
      service: fake.service,
      settlementConsumer: consumer,
      clock: { now: () => NOW }
    });
    const ctx = context();
    await run(ctx);
    expect(consumer.consumeSettlement).toHaveBeenCalledWith({
      settlementId: SETTLEMENT_ID,
      obligationId: UUID,
      amountMinor: 15000,
      currency: 'PLN',
      settledAt: '2026-08-28T11:58:00.000Z',
      idempotencyKey: `payments-settlement:${SETTLEMENT_ID}`,
      correlationId: 'correlation-1'
    });
    expect(invocationOrder(ctx.renewLease)[2]!).toBeLessThan(
      invocationOrder(consumeSettlement)[0]!
    );
  });

  it('replays settlement evidence to the consumer after a Payments replay', async () => {
    const fake = fakes();
    fake.service.recordProviderEvent.mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: {
        kind: 'replay',
        event: event(payload(), { state: 'reconciled', reconciledAt: NOW })
      }
    });
    fake.service.reconcileCollection.mockResolvedValue({
      ...settledResult(),
      replayed: true,
      data: {
        ...settledResult().data,
        kind: 'replay',
        settlement: { ...settledResult().data.settlement, state: 'settled' }
      }
    });
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: true as const,
        outcome: 'replayed' as const,
        value: evidence
      }))
    };
    await createPaymentsReconciliationDeliveryHandler({
      repository: fake.repository,
      service: fake.service,
      settlementConsumer: consumer,
      clock: { now: () => NOW }
    })(context());
    expect(consumer.consumeSettlement).toHaveBeenCalledTimes(1);
    expect(consumer.consumeSettlement).toHaveBeenCalledWith(
      expect.objectContaining({
        settledAt: '2026-08-28T11:58:00.000Z',
        idempotencyKey: `payments-settlement:${SETTLEMENT_ID}`
      })
    );
  });

  it('fails closed before consumer delivery for a reversed settlement replay', async () => {
    const fake = fakes();
    fake.service.recordProviderEvent.mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: {
        kind: 'replay',
        event: event(payload(), { state: 'reconciled', reconciledAt: NOW })
      }
    });
    fake.service.reconcileCollection.mockResolvedValue({
      ...settledResult(),
      replayed: true,
      data: {
        ...settledResult().data,
        kind: 'replay',
        settlement: { ...settledResult().data.settlement, state: 'reversed' }
      }
    });
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: true as const,
        outcome: 'recorded' as const,
        value: evidence
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: fake.repository,
        service: fake.service,
        settlementConsumer: consumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });
    expect(consumer.consumeSettlement).not.toHaveBeenCalled();
  });

  it('retries unavailable consumer outcomes without completing the durable job', async () => {
    const fake = fakes();
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: false as const,
        error: {
          code: 'unavailable' as const,
          retryable: true,
          correlationId: evidence.correlationId
        }
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: fake.repository,
        service: fake.service,
        settlementConsumer: consumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_unavailable' });
  });

  it('fails closed on consumer conflict or malformed success without completing', async () => {
    const conflictFake = fakes();
    const conflictConsumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: false as const,
        error: {
          code: 'conflict' as const,
          retryable: false,
          correlationId: evidence.correlationId
        }
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: conflictFake.repository,
        service: conflictFake.service,
        settlementConsumer: conflictConsumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });

    const malformedFake = fakes();
    const malformedConsumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async () => ({
        ok: true as const,
        outcome: 'recorded' as const,
        value: {} as never
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: malformedFake.repository,
        service: malformedFake.service,
        settlementConsumer: malformedConsumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });

    const unavailableFalseFake = fakes();
    const unavailableFalseConsumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: false as const,
        error: {
          code: 'unavailable' as const,
          retryable: false,
          correlationId: evidence.correlationId
        }
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: unavailableFalseFake.repository,
        service: unavailableFalseFake.service,
        settlementConsumer: unavailableFalseConsumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });

    const conflictRetryableFake = fakes();
    const conflictRetryableConsumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async (evidence) => ({
        ok: false as const,
        error: {
          code: 'conflict' as const,
          retryable: true,
          correlationId: evidence.correlationId
        }
      }))
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: conflictRetryableFake.repository,
        service: conflictRetryableFake.service,
        settlementConsumer: conflictRetryableConsumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });
  });

  it('contains consumer-thrown handler failures as safe failures', async () => {
    const fake = fakes();
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn(async () => {
        throw new DurableWorkHandlerError('handler_unavailable');
      })
    };
    await expect(
      createPaymentsReconciliationDeliveryHandler({
        repository: fake.repository,
        service: fake.service,
        settlementConsumer: consumer,
        clock: { now: () => NOW }
      })(context())
    ).rejects.toMatchObject({ code: 'handler_failed' });
  });

  it('does not invoke the consumer for failed payment outcomes', async () => {
    const failed = payload({
      outcome: 'failed',
      eventKind: 'collection.failed',
      providerSettlementReference: undefined
    });
    const fake = fakes(failed);
    const consumer: PaymentSettlementConsumerContract = {
      consumeSettlement: vi.fn()
    };
    await createPaymentsReconciliationDeliveryHandler({
      repository: fake.repository,
      service: fake.service,
      settlementConsumer: consumer,
      clock: { now: () => NOW }
    })(context(job(failed)));
    expect(consumer.consumeSettlement).not.toHaveBeenCalled();
  });

  it('uses trusted handler time to fence an expired lease before any Payments mutation', async () => {
    const fake = fakes();
    const current = new Date();
    const expiredForTrustedClock = job(payload(), {
      leaseExpiresAt: new Date(current.getTime() + 1_000),
      retentionExpiresAt: new Date(current.getTime() + 86_400_000)
    });
    const run = createPaymentsReconciliationDeliveryHandler({
      repository: fake.repository as never,
      service: fake.service as never,
      clock: { now: () => new Date(current.getTime() + 2_000) }
    });
    await expect(run(context(expiredForTrustedClock))).rejects.toBeInstanceOf(
      DurableWorkHandlerError
    );
    expect(fake.service.recordProviderEvent).not.toHaveBeenCalled();
    expect(
      fake.repository.findCollectionAttemptByProviderReference
    ).not.toHaveBeenCalled();
  });

  it('reconciles a fresh authorized attempt through the injected service', async () => {
    const fake = fakes();
    fake.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      attempt(payload(), { state: 'authorized' })
    );
    await handler(payload(), fake).handler(context());
    expect(fake.service.reconcileCollection).toHaveBeenCalledTimes(1);
    expect(fake.service.rejectProviderEvent).not.toHaveBeenCalled();
  });

  it('handles failed reconciliation and exact reconciled replay without provider work', async () => {
    const failed = payload({
      outcome: 'failed',
      eventKind: 'collection.failed',
      providerSettlementReference: undefined
    });
    const fake = fakes(failed);
    fake.service.reconcileCollection.mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: {
        kind: 'replay',
        outcome: 'failed',
        attempt: attempt(failed, { state: 'failed' }),
        event: event(failed, { state: 'reconciled', reconciledAt: NOW })
      }
    });
    await handler(failed, fake).handler(context(job(failed)));
    expect(fake.service.reconcileCollection).toHaveBeenCalledWith(
      expect.not.objectContaining({
        providerSettlementReference: expect.anything()
      }),
      expect.anything()
    );

    const replay = fakes();
    replay.service.recordProviderEvent.mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: {
        kind: 'replay',
        event: event(payload(), { state: 'reconciled', reconciledAt: NOW })
      }
    });
    replay.service.reconcileCollection.mockResolvedValue({
      ...settledResult(),
      replayed: true,
      data: {
        ...settledResult().data,
        kind: 'replay',
        settlement: { ...settledResult().data.settlement, state: 'reversed' }
      }
    });
    await handler(payload(), replay).handler(context());
    expect(replay.service.reconcileCollection).toHaveBeenCalledTimes(1);
  });

  it('returns cleanly for an already rejected event, but rejects unsupported and terminal-domain evidence', async () => {
    const replay = fakes();
    replay.service.recordProviderEvent.mockResolvedValue({
      ok: true,
      status: 200,
      replayed: true,
      data: {
        kind: 'replay',
        event: event(payload(), {
          state: 'rejected',
          rejectionCode: 'unknown-attempt',
          reconciledAt: NOW
        })
      }
    });
    await handler(payload(), replay).handler(context());
    expect(
      replay.repository.findCollectionAttemptByProviderReference
    ).not.toHaveBeenCalled();

    const weirdPayload = payload({ eventKind: 'provider.weird' });
    const unsupported = fakes(weirdPayload);
    await handler(weirdPayload, unsupported).handler(
      context(job(weirdPayload))
    );
    expect(unsupported.service.rejectProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ rejectionCode: 'unsupported-event-kind' }),
      expect.anything()
    );

    const terminal = fakes();
    terminal.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      attempt(payload(), { state: 'created' })
    );
    await handler(payload(), terminal).handler(context());
    expect(terminal.service.rejectProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ rejectionCode: 'expired-domain-condition' }),
      expect.anything()
    );
  });

  it('maps immutable mismatches and only terminally rejects a missing attempt on its last try', async () => {
    const amount = fakes();
    amount.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      attempt(payload(), { amountMinor: 1 })
    );
    await handler(payload(), amount).handler(context());
    expect(amount.service.rejectProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ rejectionCode: 'amount-mismatch' }),
      expect.anything()
    );

    const currency = fakes();
    currency.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      attempt(payload(), { currency: 'EUR' })
    );
    await handler(payload(), currency).handler(context());
    expect(currency.service.rejectProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ rejectionCode: 'currency-mismatch' }),
      expect.anything()
    );

    const retry = fakes();
    retry.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      null
    );
    await expect(
      handler(payload(), retry).handler(context())
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(retry.service.rejectProviderEvent).not.toHaveBeenCalled();

    const finalTry = fakes();
    finalTry.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      null
    );
    await handler(payload(), finalTry).handler(
      context(job(payload(), { attempts: 3, maxAttempts: 3 }))
    );
    expect(finalTry.service.rejectProviderEvent).toHaveBeenCalledWith(
      expect.objectContaining({ rejectionCode: 'unknown-attempt' }),
      expect.anything()
    );
  });

  it('contains repository/service failures and preserves an explicit lease-lost fence', async () => {
    const unsafe = fakes();
    unsafe.service.recordProviderEvent.mockRejectedValue(
      new Error('raw customer@example.test token')
    );
    await expect(handler(payload(), unsafe).handler(context())).rejects.toEqual(
      expect.objectContaining({ code: 'handler_failed' })
    );

    const lost = fakes();
    const ctx = context();
    ctx.renewLease.mockRejectedValue(new DurableWorkLeaseLostError());
    await expect(handler(payload(), lost).handler(ctx)).rejects.toBeInstanceOf(
      DurableWorkLeaseLostError
    );
    expect(lost.service.recordProviderEvent).not.toHaveBeenCalled();
  });

  it('safe-fails malformed event, attempt, and settlement projections without terminal rejection', async () => {
    const malformedEvent = fakes();
    malformedEvent.service.recordProviderEvent.mockResolvedValue({
      ok: true,
      status: 201,
      replayed: false,
      data: { kind: 'applied', event: event(payload(), { lockVersion: 0 }) }
    });
    await expect(
      handler(payload(), malformedEvent).handler(context())
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(
      malformedEvent.repository.findCollectionAttemptByProviderReference
    ).not.toHaveBeenCalled();
    expect(malformedEvent.service.rejectProviderEvent).not.toHaveBeenCalled();
    expect(malformedEvent.service.reconcileCollection).not.toHaveBeenCalled();

    const malformedAttempt = fakes();
    malformedAttempt.repository.findCollectionAttemptByProviderReference.mockResolvedValue(
      attempt(payload(), { lockVersion: 0 })
    );
    await expect(
      handler(payload(), malformedAttempt).handler(context())
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(malformedAttempt.service.rejectProviderEvent).not.toHaveBeenCalled();
    expect(malformedAttempt.service.reconcileCollection).not.toHaveBeenCalled();

    const malformedSettlement = fakes();
    malformedSettlement.service.reconcileCollection.mockResolvedValue({
      ...settledResult(),
      data: {
        ...settledResult().data,
        settlement: { ...settledResult().data.settlement, id: 'not-a-uuid' }
      }
    });
    await expect(
      handler(payload(), malformedSettlement).handler(context())
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(
      malformedSettlement.service.rejectProviderEvent
    ).not.toHaveBeenCalled();
    expect(
      malformedSettlement.service.reconcileCollection
    ).toHaveBeenCalledTimes(1);
  });

  it('exposes one frozen handler registry key', () => {
    const fake = fakes();
    const registry = createPaymentsReconciliationDeliveryHandlerRegistry({
      repository: fake.repository,
      service: fake.service
    });
    expect(Object.keys(registry)).toEqual([
      PAYMENTS_RECONCILIATION_DURABLE_KEY
    ]);
    expect(Object.isFrozen(registry)).toBe(true);
  });
});
