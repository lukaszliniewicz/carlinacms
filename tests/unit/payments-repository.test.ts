import { describe, expect, it } from 'vitest';

import {
  createPaymentsRepository,
  isRetryablePaymentsTransactionError
} from '../../packages/modules/payments/src/server/repository';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import type { PaymentsTransitionAudit } from '../../packages/modules/payments/src/server/contracts';
import { createPaymentsReconciliationFingerprint } from '../../packages/modules/payments/src/server/reconciliation-evidence';

const obligationId = '11111111-1111-4111-8111-111111111111';
const auditId = '22222222-2222-4222-8222-222222222222';
const replayCandidateId = '33333333-3333-4333-8333-333333333333';
const eventId = '44444444-4444-4444-8444-444444444444';
const eventCandidateId = '55555555-5555-4555-8555-555555555555';
const settlementId = '66666666-6666-4666-8666-666666666666';
const at = new Date('2026-08-28T12:00:00.123Z');

function audit(
  actor: PaymentsTransitionAudit['actor'] = {
    surface: 'system',
    systemActorId: 'worker'
  }
): PaymentsTransitionAudit {
  return {
    action: 'payments.obligation.create',
    entityType: 'payments_obligation',
    entityId: obligationId,
    nextState: 'open',
    requestId: 'request-1',
    requestHash: 'a'.repeat(64),
    correlationId: 'correlation-1',
    actor,
    at
  };
}

const obligationRow = {
  id: obligationId,
  ownerReference: 'owner-1',
  kind: 'deposit',
  amountMinor: 100,
  currency: 'PLN',
  settledMinor: 0,
  refundedMinor: 0,
  state: 'open',
  dueAt: null,
  expiresAt: null,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};

const collectionAttemptRow = {
  id: replayCandidateId,
  obligationId,
  providerKey: 'provider',
  idempotencyKey: 'collection-attempt-1',
  amountMinor: 100,
  currency: 'PLN',
  state: 'created',
  providerAttemptReference: null,
  lockVersion: 1,
  createdAt: at,
  updatedAt: at
};

function auditRow() {
  return {
    id: auditId,
    requestId: 'request-1',
    requestHash: 'a'.repeat(64),
    action: 'payments.obligation.create',
    entityType: 'payments_obligation',
    entityId: obligationId,
    previousState: null,
    nextState: 'open',
    correlationId: 'correlation-1',
    actorKind: 'system',
    actorReference: 'worker',
    occurredAt: at
  };
}

function eventAuditRow() {
  return {
    ...auditRow(),
    requestId: 'event-request-1',
    requestHash: 'b'.repeat(64),
    action: 'payments.provider-event.record',
    entityType: 'payments_provider_event',
    entityId: eventId,
    nextState: 'received'
  };
}

const reconciledEventRow = {
  id: eventId,
  providerKey: 'provider',
  providerEventReference: 'event-ref',
  eventKind: 'payment',
  payloadHash: 'c'.repeat(64),
  reconciliationFingerprint: 'd'.repeat(64),
  state: 'reconciled',
  occurredAt: at,
  reconciledAt: new Date('2026-08-28T12:01:00.123Z'),
  rejectionCode: null,
  lockVersion: 2,
  receivedAt: at,
  updatedAt: new Date('2026-08-28T12:01:00.123Z')
};

/** Minimal query-shaped harness: it exercises actual transaction command sequencing, not SQL semantics. */
function databaseWithSelects(
  selects: unknown[][],
  databaseNow = '2026-08-28 12:00:00.000000'
) {
  const inserted: unknown[] = [];
  const executed: unknown[] = [];
  const selectLocks: boolean[] = [];
  const query = () => {
    const rows = selects.shift() ?? [];
    const chain: Record<string, unknown> = {};
    let locked = false;
    chain.from = () => chain;
    chain.where = () => chain;
    chain.limit = () => chain;
    chain.orderBy = () => chain;
    chain.for = () => {
      locked = true;
      return chain;
    };
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      selectLocks.push(locked);
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  };
  const insert = () => ({
    values(value: unknown) {
      inserted.push(value);
      return Promise.resolve({ affectedRows: 1 });
    }
  });
  const update = () => {
    const chain: Record<string, unknown> = {};
    chain.set = () => chain;
    chain.where = () => Promise.resolve({ affectedRows: 1 });
    return chain;
  };
  const tx = {
    select: query,
    insert,
    update,
    execute(queryValue: unknown) {
      executed.push(queryValue);
      return Promise.resolve([[{ now: databaseNow }], undefined]);
    }
  };
  const database = {
    select: query,
    transaction: async (callback: (value: typeof tx) => unknown) => callback(tx)
  } as unknown as PaymentsDatabase;
  return { database, inserted, executed, selectLocks };
}

describe('payments repository', () => {
  it('retries only documented transient errors and a specifically opted-in audit race', () => {
    expect(
      isRetryablePaymentsTransactionError({ code: 'ER_LOCK_DEADLOCK' })
    ).toBe(true);
    expect(
      isRetryablePaymentsTransactionError({ cause: { errno: 1205 } })
    ).toBe(true);
    expect(isRetryablePaymentsTransactionError({ sqlState: '40001' })).toBe(
      true
    );
    expect(
      isRetryablePaymentsTransactionError({
        errno: 1062,
        sqlMessage: 'Duplicate entry for key payments_audits_request_unique'
      })
    ).toBe(false);
    expect(
      isRetryablePaymentsTransactionError(
        {
          errno: 1062,
          sqlMessage: 'Duplicate entry for key payments_audits_request_unique'
        },
        { allowKnownIdempotentRace: true }
      )
    ).toBe(true);
    expect(
      isRetryablePaymentsTransactionError(
        {
          errno: 1062,
          sqlMessage:
            'Duplicate entry for key payments_refunds_provider_reference_unique'
        },
        { allowKnownIdempotentRace: true }
      )
    ).toBe(false);
  });

  it('persists one receipt on create, returns an exact replay, and rejects changed evidence', async () => {
    const input = {
      id: obligationId,
      ownerReference: 'owner-1',
      kind: 'deposit' as const,
      amountMinor: 100,
      currency: 'PLN'
    };
    const first = databaseWithSelects([[], [], [obligationRow]]);
    const repository = createPaymentsRepository({
      database: first.database,
      idFactory: { next: () => auditId }
    });
    const applied = await repository.createObligation(input, audit());
    expect(applied).toMatchObject({
      kind: 'applied',
      obligation: { id: obligationId, state: 'open' }
    });
    expect(first.inserted).toHaveLength(2);
    expect(first.inserted[1]).toMatchObject({
      requestId: 'request-1',
      previousState: null,
      entityId: obligationId
    });

    const replay = databaseWithSelects([[auditRow()], [obligationRow]]);
    const replayRepository = createPaymentsRepository({
      database: replay.database,
      idFactory: { next: () => auditId }
    });
    await expect(
      replayRepository.createObligation(
        { ...input, id: replayCandidateId },
        {
          ...audit(),
          entityId: replayCandidateId,
          at: new Date('2026-08-28T12:05:00.999Z')
        }
      )
    ).resolves.toMatchObject({
      kind: 'replay',
      obligation: { id: obligationId }
    });
    expect(replay.inserted).toEqual([]);

    const changed = databaseWithSelects([[auditRow()]]);
    const changedRepository = createPaymentsRepository({
      database: changed.database,
      idFactory: { next: () => auditId }
    });
    await expect(
      changedRepository.createObligation(input, {
        ...audit(),
        correlationId: 'correlation-2'
      })
    ).resolves.toEqual({ kind: 'changed-evidence' });
    expect(changed.inserted).toEqual([]);
  });

  it('keeps the plain audit actor reference and writes MCP provenance to a core audit event', async () => {
    const input = {
      id: obligationId,
      ownerReference: 'owner-1',
      kind: 'deposit' as const,
      amountMinor: 100,
      currency: 'PLN'
    };
    const create = (actor: PaymentsTransitionAudit['actor']) => {
      const harness = databaseWithSelects([[], [], [obligationRow]]);
      return createPaymentsRepository({
        database: harness.database,
        idFactory: { next: () => auditId }
      })
        .createObligation(input, audit(actor))
        .then(() => harness);
    };

    const attested = await create({
      surface: 'mcp',
      actorId: 'payments-mcp-admin',
      credentialId: 'payments-mcp-test-credential',
      operatorAttested: true
    });
    expect(attested.inserted).toHaveLength(3);
    expect(attested.inserted[1]).toMatchObject({
      actorKind: 'admin',
      actorReference: 'payments-mcp-admin'
    });
    expect(attested.inserted[2]).toMatchObject({
      actorId: 'payments-mcp-admin',
      action: 'payments.obligation.create',
      entityType: 'payments_obligation',
      entityId: obligationId,
      payload: {
        surface: 'mcp',
        credentialId: 'payments-mcp-test-credential',
        operatorAttested: true,
        transitionAuditId: auditId
      }
    });

    const unattested = await create({
      surface: 'mcp',
      actorId: 'payments-mcp-admin',
      credentialId: 'payments-mcp-test-credential'
    });
    expect(unattested.inserted).toHaveLength(3);
    expect(unattested.inserted[1]).toMatchObject({
      actorKind: 'admin',
      actorReference: 'payments-mcp-admin'
    });
    expect(unattested.inserted[2]).toMatchObject({
      actorId: 'payments-mcp-admin',
      payload: {
        surface: 'mcp',
        credentialId: 'payments-mcp-test-credential',
        transitionAuditId: auditId
      }
    });
    expect(
      (unattested.inserted[2] as { payload: Record<string, unknown> }).payload
    ).not.toHaveProperty('operatorAttested');

    const admin = await create({ surface: 'admin', actorId: 'admin-1' });
    expect(admin.inserted).toHaveLength(2);
    expect(admin.inserted[1]).toMatchObject({
      actorKind: 'admin',
      actorReference: 'admin-1'
    });
  });

  it('uses transaction database time only for a new provision and never writes an expired request', async () => {
    const input = {
      id: obligationId,
      ownerReference: 'owner-1',
      kind: 'deposit' as const,
      amountMinor: 100,
      currency: 'PLN',
      provisioningDeadlineAt: new Date('2026-08-28T12:00:00.999Z')
    };
    const provisionAudit = {
      ...audit(),
      action: 'payments.obligation.provision',
      requestHash: 'b'.repeat(64)
    };
    const expired = databaseWithSelects([[]], '2026-08-28 12:00:00.999000');
    const expiredRepository = createPaymentsRepository({
      database: expired.database
    });
    await expect(
      expiredRepository.createObligation(input, provisionAudit)
    ).resolves.toEqual({ kind: 'expired' });
    expect(expired.inserted).toEqual([]);
    expect(expired.executed).toHaveLength(1);

    const replay = databaseWithSelects([
      [
        {
          ...auditRow(),
          action: 'payments.obligation.provision',
          requestHash: 'b'.repeat(64)
        }
      ],
      [obligationRow]
    ]);
    const replayRepository = createPaymentsRepository({
      database: replay.database
    });
    await expect(
      replayRepository.createObligation(
        {
          ...input,
          id: replayCandidateId,
          provisioningDeadlineAt: new Date('2026-08-28T11:00:00.000Z')
        },
        { ...provisionAudit, entityId: replayCandidateId }
      )
    ).resolves.toMatchObject({
      kind: 'replay',
      obligation: { id: obligationId }
    });
    expect(replay.executed).toEqual([]);
  });

  it('recovers only an exact provisioning receipt and preserves proof validity after lifecycle changes', async () => {
    const provisionAudit = {
      ...audit(),
      action: 'payments.obligation.provision',
      requestHash: 'b'.repeat(64)
    };
    const settled = {
      ...obligationRow,
      state: 'settled',
      settledMinor: 100,
      lockVersion: 2
    };
    const recovered = databaseWithSelects([
      [
        {
          ...auditRow(),
          action: 'payments.obligation.provision',
          requestHash: 'b'.repeat(64)
        }
      ],
      [settled]
    ]);
    const repository = createPaymentsRepository({
      database: recovered.database
    });
    await expect(
      repository.recoverProvisionedObligation?.(
        {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN'
        },
        provisionAudit
      )
    ).resolves.toMatchObject({
      kind: 'replay',
      obligation: { id: obligationId, state: 'settled' }
    });
    expect(recovered.inserted).toEqual([]);

    const absent = databaseWithSelects([[]]);
    await expect(
      createPaymentsRepository({
        database: absent.database
      }).recoverProvisionedObligation?.(
        {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN'
        },
        provisionAudit
      )
    ).resolves.toEqual({ kind: 'not-provisioned' });
  });

  it('rejects a new collection after obligation expiry but replays the prior receipt', async () => {
    const input = {
      id: replayCandidateId,
      obligationId,
      providerKey: 'provider',
      idempotencyKey: 'attempt-1',
      amountMinor: 100,
      currency: 'PLN'
    };
    const collectionAudit: PaymentsTransitionAudit = {
      ...audit(),
      action: 'payments.collection-attempt.begin',
      entityType: 'payments_collection_attempt',
      entityId: replayCandidateId,
      requestHash: 'c'.repeat(64),
      nextState: 'created'
    };
    const expired = databaseWithSelects([
      [{ ...obligationRow, expiresAt: new Date('2026-08-28T11:59:59.999Z') }],
      [],
      []
    ]);
    await expect(
      createPaymentsRepository({ database: expired.database }).beginCollection(
        input,
        collectionAudit
      )
    ).resolves.toEqual({ kind: 'conflict' });
    expect(expired.inserted).toEqual([]);
    expect(expired.executed).toHaveLength(1);

    const priorAttempt = {
      ...input,
      state: 'settled',
      providerAttemptReference: 'provider-attempt-settled',
      lockVersion: 2,
      createdAt: at,
      updatedAt: at
    };
    const replay = databaseWithSelects([
      [obligationRow],
      [],
      [
        {
          ...auditRow(),
          action: 'payments.collection-attempt.begin',
          entityType: 'payments_collection_attempt',
          entityId: replayCandidateId,
          requestHash: 'c'.repeat(64),
          nextState: 'created'
        }
      ],
      [priorAttempt]
    ]);
    await expect(
      createPaymentsRepository({ database: replay.database }).beginCollection(
        input,
        collectionAudit
      )
    ).resolves.toMatchObject({
      kind: 'replay',
      attempt: { id: replayCandidateId, state: 'settled' }
    });
    expect(replay.executed).toEqual([]);
    expect(replay.selectLocks).toEqual([true, true, true, false]);
  });

  it.each(['created', 'processing', 'authorized'] as const)(
    'rejects a new collection when another provider has a %s attempt on the obligation',
    async (state) => {
      const input = {
        id: replayCandidateId,
        obligationId,
        providerKey: 'new-provider',
        idempotencyKey: 'new-provider-attempt',
        amountMinor: 100,
        currency: 'PLN'
      };
      const sibling = {
        ...collectionAttemptRow,
        id: eventCandidateId,
        providerKey: 'existing-provider',
        idempotencyKey: 'existing-provider-attempt',
        state
      };
      const harness = databaseWithSelects([
        [obligationRow],
        [],
        [],
        [],
        [sibling]
      ]);
      const collectionAudit: PaymentsTransitionAudit = {
        ...audit(),
        action: 'payments.collection-attempt.begin',
        entityType: 'payments_collection_attempt',
        entityId: input.id,
        requestId: 'collection-begin-distinct-provider',
        requestHash: 'd'.repeat(64),
        nextState: 'created'
      };

      await expect(
        createPaymentsRepository({
          database: harness.database
        }).beginCollection(input, collectionAudit)
      ).resolves.toEqual({ kind: 'conflict' });
      expect(harness.inserted).toEqual([]);
      expect(harness.selectLocks).toEqual([true, true, true, true, false]);
    }
  );

  it('allows a new collection after a terminal sibling attempt', async () => {
    const input = {
      id: eventCandidateId,
      obligationId,
      providerKey: 'retry-provider',
      idempotencyKey: 'retry-provider-attempt',
      amountMinor: 100,
      currency: 'PLN'
    };
    const createdAttempt = {
      ...input,
      state: 'created',
      providerAttemptReference: null,
      lockVersion: 1,
      createdAt: at,
      updatedAt: at
    };
    const harness = databaseWithSelects([
      [obligationRow],
      [],
      [],
      [],
      [],
      [],
      [createdAttempt]
    ]);
    const collectionAudit: PaymentsTransitionAudit = {
      ...audit(),
      action: 'payments.collection-attempt.begin',
      entityType: 'payments_collection_attempt',
      entityId: input.id,
      requestId: 'collection-begin-terminal-retry',
      requestHash: 'e'.repeat(64),
      nextState: 'created'
    };

    await expect(
      createPaymentsRepository({ database: harness.database }).beginCollection(
        input,
        collectionAudit
      )
    ).resolves.toMatchObject({
      kind: 'applied',
      attempt: { state: 'created' }
    });
    expect(harness.inserted).toHaveLength(2);
    expect(harness.selectLocks).toEqual([
      true,
      true,
      true,
      true,
      false,
      true,
      true
    ]);
  });

  it('fails closed when legacy active siblings make dispatch ambiguous', async () => {
    const target = { ...collectionAttemptRow, amountMinor: 100 };
    const sibling = {
      ...collectionAttemptRow,
      id: eventCandidateId,
      providerKey: 'another-provider',
      idempotencyKey: 'another-provider-attempt',
      state: 'authorized'
    };
    const harness = databaseWithSelects([
      [obligationRow],
      [],
      [target],
      [{ id: target.id }, { id: sibling.id }]
    ]);
    const repository = createPaymentsRepository({ database: harness.database });

    await expect(
      repository.authorizeCollectionDispatch({
        attemptId: target.id,
        obligationId,
        providerKey: target.providerKey,
        idempotencyKey: target.idempotencyKey
      })
    ).resolves.toBe(false);
    expect(harness.selectLocks).toEqual([true, true, false, false]);
  });

  it('does not dispatch an attempt larger than the current outstanding amount', async () => {
    const partialObligation = {
      ...obligationRow,
      settledMinor: 60,
      state: 'partially-settled'
    };
    const oversizedAttempt = { ...collectionAttemptRow, amountMinor: 41 };
    const harness = databaseWithSelects([
      [partialObligation],
      [],
      [oversizedAttempt]
    ]);
    const repository = createPaymentsRepository({ database: harness.database });

    await expect(
      repository.authorizeCollectionDispatch({
        attemptId: oversizedAttempt.id,
        obligationId,
        providerKey: oversizedAttempt.providerKey,
        idempotencyKey: oversizedAttempt.idempotencyKey
      })
    ).resolves.toBe(false);
    expect(harness.executed).toHaveLength(1);
    expect(harness.selectLocks).toEqual([true, true, false]);
  });

  it('authorizes the sole active attempt when its amount fits outstanding capacity', async () => {
    const partialObligation = {
      ...obligationRow,
      settledMinor: 60,
      state: 'partially-settled'
    };
    const attempt = { ...collectionAttemptRow, amountMinor: 40 };
    const harness = databaseWithSelects([
      [partialObligation],
      [],
      [attempt],
      [{ id: attempt.id }]
    ]);
    const repository = createPaymentsRepository({ database: harness.database });

    await expect(
      repository.authorizeCollectionDispatch({
        attemptId: attempt.id,
        obligationId,
        providerKey: attempt.providerKey,
        idempotencyKey: attempt.idempotencyKey
      })
    ).resolves.toBe(true);
    expect(harness.selectLocks).toEqual([true, true, false, false]);
  });

  it('fails closed when an independently read persisted money value is unsafe', async () => {
    const invalid = {
      ...obligationRow,
      amountMinor: Number.MAX_SAFE_INTEGER + 1
    };
    const harness = databaseWithSelects([[invalid]]);
    const repository = createPaymentsRepository({ database: harness.database });
    await expect(repository.findObligation(obligationId)).resolves.toBeNull();
  });

  it('looks up collection attempts by exact provider/idempotency namespace without writes', async () => {
    const created = databaseWithSelects([[collectionAttemptRow]]);
    const repository = createPaymentsRepository({ database: created.database });
    await expect(
      repository.findCollectionAttemptByIdempotency(
        'provider',
        'collection-attempt-1'
      )
    ).resolves.toEqual({
      id: replayCandidateId,
      obligationId,
      providerKey: 'provider',
      idempotencyKey: 'collection-attempt-1',
      amountMinor: 100,
      currency: 'PLN',
      state: 'created',
      lockVersion: 1
    });
    expect(created.inserted).toEqual([]);
    expect(created.executed).toEqual([]);

    const processingRow = {
      ...collectionAttemptRow,
      state: 'processing',
      providerAttemptReference: 'provider-attempt-1',
      lockVersion: 2
    };
    const processing = databaseWithSelects([[processingRow]]);
    await expect(
      createPaymentsRepository({
        database: processing.database
      }).findCollectionAttemptByIdempotency('provider', 'collection-attempt-1')
    ).resolves.toMatchObject({
      id: replayCandidateId,
      state: 'processing',
      providerAttemptReference: 'provider-attempt-1',
      lockVersion: 2
    });
    expect(processing.inserted).toEqual([]);
    expect(processing.executed).toEqual([]);
  });

  it('does not cross providers or idempotency keys and returns null for absent attempts', async () => {
    const providerMismatch = databaseWithSelects([
      [{ ...collectionAttemptRow, providerKey: 'other-provider' }]
    ]);
    const repository = createPaymentsRepository({
      database: providerMismatch.database
    });
    await expect(
      repository.findCollectionAttemptByIdempotency(
        'provider',
        'collection-attempt-1'
      )
    ).resolves.toBeNull();
    expect(providerMismatch.inserted).toEqual([]);

    const keyMismatch = databaseWithSelects([
      [{ ...collectionAttemptRow, idempotencyKey: 'other-key' }]
    ]);
    await expect(
      createPaymentsRepository({
        database: keyMismatch.database
      }).findCollectionAttemptByIdempotency('provider', 'collection-attempt-1')
    ).resolves.toBeNull();
    expect(keyMismatch.inserted).toEqual([]);

    const absent = databaseWithSelects([[]]);
    await expect(
      createPaymentsRepository({
        database: absent.database
      }).findCollectionAttemptByIdempotency('provider', 'collection-attempt-1')
    ).resolves.toBeNull();
    expect(absent.inserted).toEqual([]);
  });

  it('fails closed on malformed idempotency lookup inputs without querying', async () => {
    const database = {
      select() {
        throw new Error('lookup must not run');
      }
    } as unknown as PaymentsDatabase;
    const repository = createPaymentsRepository({ database });
    await expect(
      repository.findCollectionAttemptByIdempotency('', 'collection-attempt-1')
    ).resolves.toBeNull();
    await expect(
      repository.findCollectionAttemptByIdempotency('provider', ' ')
    ).resolves.toBeNull();
    await expect(
      repository.findCollectionAttemptByIdempotency('provider', 'x'.repeat(129))
    ).resolves.toBeNull();
    await expect(
      repository.findCollectionAttemptByIdempotency(
        'provider\n',
        'collection-attempt-1'
      )
    ).resolves.toBeNull();
    await expect(
      repository.findCollectionAttemptByIdempotency(
        'provider',
        null as unknown as string
      )
    ).resolves.toBeNull();
  });

  it('reads provider ingress correlation only from one exact immutable collection-begin audit', async () => {
    const attached = {
      ...collectionAttemptRow,
      providerAttemptReference: 'cs_test_123',
      state: 'processing',
      lockVersion: 2
    };
    const beginAudit = {
      ...auditRow(),
      action: 'payments.collection-attempt.begin',
      entityType: 'payments_collection_attempt',
      entityId: replayCandidateId,
      nextState: 'created',
      correlationId: 'payment-start-correlation'
    };
    const exact = databaseWithSelects([[attached], [beginAudit]]);
    await expect(
      createPaymentsRepository({
        database: exact.database
      }).findCollectionAttemptProviderEvidence('provider', 'cs_test_123')
    ).resolves.toMatchObject({
      attempt: {
        id: replayCandidateId,
        providerAttemptReference: 'cs_test_123'
      },
      correlationId: 'payment-start-correlation'
    });

    const absent = databaseWithSelects([[]]);
    await expect(
      createPaymentsRepository({
        database: absent.database
      }).findCollectionAttemptProviderEvidence('provider', 'cs_test_123')
    ).resolves.toBeNull();

    const ambiguousAudit = databaseWithSelects([
      [attached],
      [beginAudit, { ...beginAudit, id: eventId }]
    ]);
    await expect(
      createPaymentsRepository({
        database: ambiguousAudit.database
      }).findCollectionAttemptProviderEvidence('provider', 'cs_test_123')
    ).resolves.toBeNull();

    const wrongAction = databaseWithSelects([
      [attached],
      [
        {
          ...beginAudit,
          action: 'payments.collection-attempt.attach-provider-reference'
        }
      ]
    ]);
    await expect(
      createPaymentsRepository({
        database: wrongAction.database
      }).findCollectionAttemptProviderEvidence('provider', 'cs_test_123')
    ).resolves.toBeNull();
  });

  it('replays an event from its receipt after reconciliation, but rejects a different commitment', async () => {
    const input = {
      id: eventCandidateId,
      providerKey: 'provider',
      providerEventReference: 'event-ref',
      eventKind: 'payment',
      payloadHash: 'c'.repeat(64),
      reconciliationFingerprint: 'd'.repeat(64),
      occurredAt: at
    };
    const receipt: PaymentsTransitionAudit = {
      action: 'payments.provider-event.record',
      entityType: 'payments_provider_event',
      entityId: eventCandidateId,
      nextState: 'received',
      requestId: 'event-request-1',
      requestHash: 'b'.repeat(64),
      correlationId: 'correlation-1',
      actor: { surface: 'system', systemActorId: 'worker' },
      at: new Date('2026-08-28T12:02:00.000Z')
    };
    const replay = databaseWithSelects([
      [eventAuditRow()],
      [reconciledEventRow]
    ]);
    const repository = createPaymentsRepository({ database: replay.database });
    await expect(
      repository.recordProviderEvent(input, receipt)
    ).resolves.toMatchObject({
      kind: 'replay',
      event: {
        id: eventId,
        state: 'reconciled',
        reconciliationFingerprint: 'd'.repeat(64)
      }
    });
    expect(replay.inserted).toEqual([]);

    const changed = databaseWithSelects([
      [eventAuditRow()],
      [reconciledEventRow]
    ]);
    const changedRepository = createPaymentsRepository({
      database: changed.database
    });
    await expect(
      changedRepository.recordProviderEvent(
        { ...input, reconciliationFingerprint: 'e'.repeat(64) },
        receipt
      )
    ).resolves.toEqual({ kind: 'changed-evidence' });
  });

  it('propagates a failed lookup rather than reporting a false absence', async () => {
    const database = {
      select() {
        throw new Error('connection unavailable');
      }
    } as unknown as PaymentsDatabase;
    const repository = createPaymentsRepository({ database });
    await expect(repository.findObligation(obligationId)).rejects.toThrow(
      'connection unavailable'
    );
    await expect(
      repository.findCollectionAttemptByProviderReference(
        'provider',
        'attempt-ref'
      )
    ).rejects.toThrow('connection unavailable');
  });

  it('reconciles a failed outcome after the obligation capacity has been settled', async () => {
    const failedAttemptId = replayCandidateId;
    const failedFingerprint = createPaymentsReconciliationFingerprint({
      providerKey: 'provider',
      providerAttemptReference: 'failed-attempt-ref',
      outcome: 'failed',
      amountMinor: 100,
      currency: 'PLN'
    });
    const processingAttemptRow = {
      id: failedAttemptId,
      obligationId: obligationId,
      providerKey: 'provider',
      idempotencyKey: 'failed-attempt',
      amountMinor: 100,
      currency: 'PLN',
      providerAttemptReference: 'failed-attempt-ref',
      state: 'processing',
      lockVersion: 1
    };
    const settledObligationRow = {
      ...obligationRow,
      settledMinor: 100,
      state: 'settled',
      lockVersion: 2
    };
    const receivedEventRow = {
      ...reconciledEventRow,
      providerAttemptReference: undefined,
      reconciliationFingerprint: failedFingerprint,
      state: 'received',
      reconciledAt: null,
      rejectionCode: null,
      lockVersion: 1
    };
    const reconciledEventAfterFailureRow = {
      ...receivedEventRow,
      state: 'reconciled',
      reconciledAt: new Date('2026-08-28T12:02:00.123Z'),
      lockVersion: 2
    };
    const failedAttemptRow = {
      ...processingAttemptRow,
      state: 'failed',
      lockVersion: 2
    };
    const harness = databaseWithSelects([
      [],
      [processingAttemptRow],
      [settledObligationRow],
      [receivedEventRow],
      [],
      [],
      [failedAttemptRow],
      [reconciledEventAfterFailureRow]
    ]);
    const repository = createPaymentsRepository({ database: harness.database });
    const result = await repository.reconcileCollection(
      {
        attemptId: failedAttemptId,
        providerEventId: eventId,
        outcome: 'failed',
        amountMinor: 100,
        currency: 'PLN',
        now: new Date('2026-08-28T12:02:00.123Z')
      },
      {
        action: 'payments.collection-attempt.reconcile',
        entityType: 'payments_collection_attempt',
        entityId: failedAttemptId,
        nextState: 'failed',
        requestId: 'failed-reconcile-request',
        requestHash: 'e'.repeat(64),
        correlationId: 'failed-correlation',
        actor: { surface: 'system', systemActorId: 'worker' },
        at: new Date('2026-08-28T12:02:00.123Z')
      }
    );

    expect(result).toMatchObject({
      kind: 'applied',
      outcome: 'failed',
      attempt: { id: failedAttemptId, state: 'failed' },
      event: {
        id: eventId,
        state: 'reconciled',
        reconciliationFingerprint: failedFingerprint
      }
    });
    expect(harness.inserted).toHaveLength(1);
    expect(harness.inserted[0]).toMatchObject({
      requestId: 'failed-reconcile-request',
      previousState: 'processing',
      nextState: 'failed'
    });
  });

  it('projects the persisted settlement acceptance time exactly', async () => {
    const settledAt = new Date('2026-08-28T12:01:23.456Z');
    const attemptId = replayCandidateId;
    const providerAttemptReference = 'settled-at-attempt-ref';
    const reconciliationFingerprint = createPaymentsReconciliationFingerprint({
      providerKey: 'provider',
      providerAttemptReference,
      outcome: 'settled',
      amountMinor: 100,
      currency: 'PLN'
    });
    const processingAttemptRow = {
      id: attemptId,
      obligationId,
      providerKey: 'provider',
      idempotencyKey: 'settled-at-attempt',
      amountMinor: 100,
      currency: 'PLN',
      providerAttemptReference,
      state: 'processing',
      lockVersion: 1
    };
    const receivedEventRow = {
      ...reconciledEventRow,
      providerAttemptReference: undefined,
      reconciliationFingerprint,
      state: 'received',
      reconciledAt: null,
      rejectionCode: null,
      lockVersion: 1
    };
    const settledAttemptRow = {
      ...processingAttemptRow,
      state: 'settled',
      lockVersion: 2
    };
    const reconciledEventAfterSettlementRow = {
      ...receivedEventRow,
      state: 'reconciled',
      reconciledAt: new Date('2026-08-28T12:02:00.123Z'),
      lockVersion: 2
    };
    const settlementRow = {
      id: settlementId,
      obligationId,
      attemptId,
      providerEventId: eventId,
      providerKey: 'provider',
      amountMinor: 100,
      currency: 'PLN',
      state: 'settled',
      providerSettlementReference: 'settled-at-provider-reference',
      settledAt,
      reversedAt: null,
      createdAt: settledAt
    };
    const harness = databaseWithSelects([
      [],
      [processingAttemptRow],
      [obligationRow],
      [receivedEventRow],
      [],
      [],
      [],
      [settledAttemptRow],
      [reconciledEventAfterSettlementRow],
      [settlementRow]
    ]);
    const repository = createPaymentsRepository({ database: harness.database });
    const result = await repository.reconcileCollection(
      {
        attemptId,
        providerEventId: eventId,
        outcome: 'settled',
        amountMinor: 100,
        currency: 'PLN',
        settlementId,
        providerSettlementReference: 'settled-at-provider-reference',
        now: new Date('2026-08-28T12:02:00.123Z')
      },
      {
        action: 'payments.collection-attempt.reconcile',
        entityType: 'payments_collection_attempt',
        entityId: attemptId,
        nextState: 'settled',
        requestId: 'settled-at-reconcile-request',
        requestHash: 'f'.repeat(64),
        correlationId: 'settled-at-correlation',
        actor: { surface: 'system', systemActorId: 'worker' },
        at: new Date('2026-08-28T12:02:00.123Z')
      }
    );

    expect(result).toMatchObject({ kind: 'applied', outcome: 'settled' });
    if (result.kind !== 'applied' || result.outcome !== 'settled')
      throw new Error('Expected settled reconciliation.');
    expect(result.settlement.settledAt).toEqual(settledAt);
    expect(result.settlement.settledAt).not.toBe(settledAt);
  });
});
