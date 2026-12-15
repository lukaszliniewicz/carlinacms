import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type {
  PaymentsObligationRecord,
  PaymentsRepository,
  PaymentsTransitionAudit
} from '../../packages/modules/payments/src/server/contracts';
import { createPaymentsObligationProvisioningProvider } from '../../packages/modules/payments/src/server/obligation-provisioning';
import { createPaymentsService } from '../../packages/modules/payments/src/server/service';

const IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
] as const;

const request = Object.freeze({
  ownerReference: 'booking:schedule-1:deposit',
  kind: 'deposit' as const,
  amountMinor: 12_345,
  currency: 'PLN',
  idempotencyKey: 'booking:request-1:deposit',
  ownerRequestHash: 'a'.repeat(64),
  correlationId: 'booking-correlation-1',
  provisioningDeadlineAt: '2026-08-28T12:01:00.000Z',
  dueAt: '2026-09-01T00:00:00.000Z',
  expiresAt: '2026-09-02T00:00:00.000Z'
});

function operationHash(
  action: string,
  fields: readonly (string | number | null)[]
): string {
  return createHash('sha256')
    .update(JSON.stringify([action, ...fields]), 'utf8')
    .digest('hex');
}

function obligationFrom(input: {
  id: string;
  ownerReference: string;
  kind: 'deposit' | 'balance' | 'custom';
  amountMinor: number;
  currency: string;
  dueAt?: Date;
  expiresAt?: Date;
}): PaymentsObligationRecord {
  return {
    id: input.id,
    ownerReference: input.ownerReference,
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: input.currency,
    settledMinor: 0,
    refundedMinor: 0,
    state: 'open',
    ...(input.dueAt === undefined
      ? {}
      : { dueAt: new Date(input.dueAt.getTime()) }),
    ...(input.expiresAt === undefined
      ? {}
      : { expiresAt: new Date(input.expiresAt.getTime()) }),
    lockVersion: 1
  };
}

function memoryRepository(now: () => Date) {
  const receipts = new Map<
    string,
    { requestHash: string; obligation: PaymentsObligationRecord }
  >();
  const audits: PaymentsTransitionAudit[] = [];
  const repository = {
    async createObligation(
      input: {
        id: string;
        ownerReference: string;
        kind: 'deposit' | 'balance' | 'custom';
        amountMinor: number;
        currency: string;
        provisioningDeadlineAt?: Date;
        dueAt?: Date;
        expiresAt?: Date;
      },
      audit: PaymentsTransitionAudit
    ) {
      audits.push(audit);
      const previous = receipts.get(audit.requestId);
      if (previous) {
        return previous.requestHash === audit.requestHash
          ? { kind: 'replay' as const, obligation: previous.obligation }
          : { kind: 'changed-evidence' as const };
      }
      if (
        input.provisioningDeadlineAt !== undefined &&
        input.provisioningDeadlineAt <= now()
      ) {
        return { kind: 'expired' as const };
      }
      const obligation = obligationFrom(input);
      receipts.set(audit.requestId, {
        requestHash: audit.requestHash,
        obligation
      });
      return { kind: 'applied' as const, obligation };
    },
    async recoverProvisionedObligation(
      input: {
        ownerReference: string;
        kind: 'deposit' | 'balance' | 'custom';
        amountMinor: number;
        currency: string;
        dueAt?: Date;
        expiresAt?: Date;
      },
      audit: PaymentsTransitionAudit
    ) {
      const previous = receipts.get(audit.requestId);
      if (!previous) return { kind: 'not-provisioned' as const };
      if (previous.requestHash !== audit.requestHash)
        return { kind: 'changed-evidence' as const };
      const obligation = previous.obligation;
      return obligation.ownerReference === input.ownerReference &&
        obligation.kind === input.kind &&
        obligation.amountMinor === input.amountMinor &&
        obligation.currency === input.currency &&
        (obligation.dueAt?.getTime() ?? undefined) ===
          (input.dueAt?.getTime() ?? undefined) &&
        (obligation.expiresAt?.getTime() ?? undefined) ===
          (input.expiresAt?.getTime() ?? undefined)
        ? { kind: 'replay' as const, obligation }
        : { kind: 'changed-evidence' as const };
    }
  } as unknown as PaymentsRepository;
  return { repository, receipts, audits };
}

function serviceWithMemory(initialNow = '2026-08-28T12:00:00.000Z') {
  let current = new Date(initialNow);
  const memory = memoryRepository(() => current);
  let next = 0;
  return {
    ...memory,
    service: createPaymentsService({
      repository: memory.repository,
      clock: { now: () => current },
      idFactory: { next: () => IDS[next++] ?? IDS.at(-1)! }
    }),
    setNow(value: string) {
      current = new Date(value);
    }
  };
}

describe('Payments obligation provisioning capability provider', () => {
  it('provisions an exact Core-normalized proof and replays it without provider or audit data', async () => {
    const { service, audits } = serviceWithMemory();
    const provider = createPaymentsObligationProvisioningProvider({
      service,
      systemActorId: 'booking-payment-bridge'
    });

    const first = await provider.provisionObligation(request);
    const replay = await provider.provisionObligation({ ...request });

    expect(first).toEqual({
      ok: true,
      outcome: 'provisioned',
      proof: {
        proofVersion: 'payment-obligation-proof-v1',
        obligationId: IDS[0],
        ...request
      }
    });
    expect(replay).toEqual({ ...first, outcome: 'replayed' });
    expect(Object.isFrozen(first)).toBe(true);
    if (first.ok) {
      expect(Object.isFrozen(first.proof)).toBe(true);
      expect(Object.keys(first.proof).sort()).toEqual([
        'amountMinor',
        'correlationId',
        'currency',
        'dueAt',
        'expiresAt',
        'idempotencyKey',
        'kind',
        'obligationId',
        'ownerReference',
        'ownerRequestHash',
        'proofVersion',
        'provisioningDeadlineAt'
      ]);
      expect(first.proof).not.toHaveProperty('providerKey');
      expect(first.proof).not.toHaveProperty('auditId');
    }
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({
      action: 'payments.obligation.provision',
      requestId: request.idempotencyKey,
      correlationId: request.correlationId,
      actor: { surface: 'system', systemActorId: 'booking-payment-bridge' }
    });
    expect(audits[0]?.requestHash).toBe(
      operationHash('payments.obligation.provision', [
        request.ownerReference,
        request.kind,
        request.amountMinor,
        request.currency,
        request.dueAt,
        request.expiresAt,
        request.ownerRequestHash,
        request.provisioningDeadlineAt
      ])
    );
  });

  it('treats a changed owner request commitment under one idempotency key as conflict without a second obligation', async () => {
    const { service, receipts } = serviceWithMemory();
    const provider = createPaymentsObligationProvisioningProvider({
      service,
      systemActorId: 'booking-payment-bridge'
    });

    await expect(provider.provisionObligation(request)).resolves.toMatchObject({
      ok: true,
      outcome: 'provisioned'
    });
    await expect(
      provider.provisionObligation({
        ...request,
        ownerRequestHash: 'b'.repeat(64)
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(receipts).toHaveLength(1);
  });

  it('replays an exact request after its deadline but never creates a new expired one', async () => {
    const { service, receipts, audits, setNow } = serviceWithMemory();
    const provider = createPaymentsObligationProvisioningProvider({
      service,
      systemActorId: 'booking-payment-bridge'
    });

    await expect(provider.provisionObligation(request)).resolves.toMatchObject({
      ok: true,
      outcome: 'provisioned'
    });
    setNow('2026-08-28T12:01:00.000Z');
    await expect(
      provider.provisionObligation({ ...request })
    ).resolves.toMatchObject({ ok: true, outcome: 'replayed' });
    await expect(
      provider.provisionObligation({
        ...request,
        idempotencyKey: 'booking:request-expired',
        ownerRequestHash: 'b'.repeat(64)
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'expired',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(receipts).toHaveLength(1);
    expect(audits).toHaveLength(3);
  });

  it('recovers only the exact persisted provision proof, including after a legitimate state change', async () => {
    const { service, receipts } = serviceWithMemory();
    const provider = createPaymentsObligationProvisioningProvider({
      service,
      systemActorId: 'booking-payment-bridge'
    });

    await provider.provisionObligation(request);
    const receipt = receipts.get(request.idempotencyKey)!;
    receipts.set(request.idempotencyKey, {
      ...receipt,
      obligation: {
        ...receipt.obligation,
        state: 'settled',
        settledMinor: request.amountMinor,
        lockVersion: 2
      }
    });
    await expect(
      provider.recoverObligation({ ...request })
    ).resolves.toMatchObject({
      ok: true,
      outcome: 'replayed',
      proof: { obligationId: IDS[0] }
    });
    await expect(
      provider.recoverObligation({
        ...request,
        idempotencyKey: 'booking:missing'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'not-provisioned',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    await expect(
      provider.recoverObligation({
        ...request,
        provisioningDeadlineAt: '2026-08-28T12:01:00.999Z'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
  });

  it('keeps legacy create-obligation action, request hash, and replay semantics byte-for-byte unchanged', async () => {
    const { service, audits } = serviceWithMemory();
    const legacyInput = {
      ownerReference: 'booking:schedule-legacy:deposit',
      kind: 'deposit' as const,
      amountMinor: 7_500,
      currency: 'PLN',
      requestId: 'legacy-request-1',
      correlationId: 'legacy-correlation-1',
      dueAt: new Date('2026-09-01T00:00:00.000Z'),
      expiresAt: new Date('2026-09-02T00:00:00.000Z')
    };
    const actor = {
      surface: 'system' as const,
      systemActorId: 'legacy-worker'
    };

    const first = await service.createObligation(legacyInput, actor);
    const replay = await service.createObligation({ ...legacyInput }, actor);

    expect(first).toMatchObject({
      ok: true,
      status: 201,
      replayed: false,
      data: { kind: 'applied' }
    });
    expect(replay).toMatchObject({
      ok: true,
      status: 200,
      replayed: true,
      data: { kind: 'replay' }
    });
    expect(audits.map((audit) => audit.action)).toEqual([
      'payments.obligation.create',
      'payments.obligation.create'
    ]);
    const expected = operationHash('payments.obligation.create', [
      legacyInput.ownerReference,
      legacyInput.kind,
      legacyInput.amountMinor,
      legacyInput.currency,
      legacyInput.dueAt.toISOString(),
      legacyInput.expiresAt.toISOString()
    ]);
    expect(audits.map((audit) => audit.requestHash)).toEqual([
      expected,
      expected
    ]);
  });

  it('preserves exact deadlines and maps malformed or failed service responses to safe capability outcomes', async () => {
    const { service } = serviceWithMemory();
    const provider = createPaymentsObligationProvisioningProvider({
      service,
      systemActorId: 'booking-payment-bridge'
    });
    const success = await provider.provisionObligation(request);
    expect(success).toMatchObject({
      ok: true,
      proof: { dueAt: request.dueAt, expiresAt: request.expiresAt }
    });

    const invalidService = {
      async createObligation() {
        return {
          ok: false as const,
          status: 400 as const,
          code: 'invalid-input' as const,
          message: 'ignored'
        };
      }
    } as unknown as typeof service;
    const unavailableService = {
      async createObligation() {
        throw new Error('database diagnostics must not escape');
      }
    } as unknown as typeof service;
    const malformedService = {
      async createObligation() {
        return {
          ok: true as const,
          status: 201 as const,
          replayed: false,
          data: {
            kind: 'applied' as const,
            obligation: { id: IDS[1], ownerReference: request.ownerReference }
          }
        };
      }
    } as unknown as typeof service;

    await expect(
      createPaymentsObligationProvisioningProvider({
        service: invalidService,
        systemActorId: 'booking-payment-bridge'
      }).provisionObligation(request)
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'invalid-input', retryable: false }
    });
    await expect(
      createPaymentsObligationProvisioningProvider({
        service: unavailableService,
        systemActorId: 'booking-payment-bridge'
      }).provisionObligation(request)
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'unavailable', retryable: true }
    });
    await expect(
      createPaymentsObligationProvisioningProvider({
        service: malformedService,
        systemActorId: 'booking-payment-bridge'
      }).provisionObligation(request)
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'unavailable', retryable: true }
    });
    expect(() =>
      createPaymentsObligationProvisioningProvider({
        service,
        systemActorId: 'not valid!'
      })
    ).toThrow(
      'Payments obligation provisioning requires a service and system actor id.'
    );
  });
});
