import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import type {
  PaymentsRepository,
  PaymentsResult,
  PaymentsSystemActor
} from '@carlinacms/module-payments/server/contracts';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import { createPaymentsObligationCancellationProvider } from '@carlinacms/module-payments/server/obligation-cancellation';

function accepted<T extends PaymentsResult<unknown>>(
  result: T
): Extract<T, { ok: true }>['data'] {
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error('Expected successful ledger result');
  return result.data as Extract<T, { ok: true }>['data'];
}

/** Runs only inside the owning verifier's fresh disposable database. */
export async function verifyRefundCompletion(options: {
  pool: Pool;
  database: PaymentsDatabase;
  repository: PaymentsRepository;
  service: ReturnType<typeof createPaymentsService>;
  actor: PaymentsSystemActor;
}): Promise<void> {
  const { pool, database, repository, service, actor } = options;
  const completion = createPaymentsRefundCompletionService({
    repository,
    systemActorId: actor.systemActorId
  });
  const meta = (key: string) => ({
    requestId: `completion:${key}`,
    correlationId: 'completion:correlation'
  });
  const rows = async (query: string, parameters: string[] = []) =>
    (await pool.query<RowDataPacket[]>(query, parameters))[0];
  const createSettlement = async (key: string, amountMinor = 600) => {
    const obligation = accepted(
      await service.createObligation(
        {
          ownerReference: `completion:${key}`,
          kind: 'deposit',
          amountMinor: 1000,
          currency: 'PLN',
          ...meta(`${key}:obligation`)
        },
        actor
      )
    ).obligation;
    const attempt = accepted(
      await service.beginCollection(
        {
          obligationId: obligation.id,
          providerKey: 'runtime-provider',
          amountMinor,
          currency: 'PLN',
          idempotencyKey: `completion:${key}:attempt`,
          ...meta(`${key}:attempt`)
        },
        actor
      )
    ).attempt;
    accepted(
      await service.attachProviderAttemptReference(
        {
          attemptId: attempt.id,
          providerKey: 'runtime-provider',
          providerAttemptReference: `completion:${key}:provider-attempt`,
          ...meta(`${key}:attach`)
        },
        actor
      )
    );
    const event = accepted(
      await service.recordProviderEvent(
        {
          providerKey: 'runtime-provider',
          providerAttemptReference: `completion:${key}:provider-attempt`,
          providerEventReference: `completion:${key}:event`,
          eventKind: 'payment.result',
          payloadHash: 'a'.repeat(64),
          occurredAt: new Date('2026-08-28T12:00:00Z'),
          outcome: 'settled',
          amountMinor,
          currency: 'PLN',
          ...meta(`${key}:event`)
        },
        actor
      )
    ).event;
    const result = accepted(
      await service.reconcileCollection(
        {
          attemptId: attempt.id,
          providerEventId: event.id,
          outcome: 'settled',
          providerSettlementReference: `completion:${key}:settlement`,
          amountMinor,
          currency: 'PLN',
          ...meta(`${key}:settle`)
        },
        actor
      )
    );
    assert.ok('settlement' in result && result.settlement);
    return { obligationId: obligation.id, settlementId: result.settlement.id };
  };
  const fixture = await createSettlement('main');
  const request = {
    settlementId: fixture.settlementId,
    amountMinor: 200,
    currency: 'PLN',
    ...meta('refund-request')
  };
  const refund = accepted(await service.requestRefund(request, actor)).refund;
  const beforeCancel = await repository.findObligation(fixture.obligationId);
  assert.ok(beforeCancel);
  const cancellation = createPaymentsObligationCancellationProvider({
    service,
    systemActorId: actor.systemActorId
  });
  const cancelInput = {
    obligationId: fixture.obligationId,
    ownerReference: beforeCancel.ownerReference,
    lockVersion: beforeCancel.lockVersion,
    idempotencyKey: 'completion:cancel',
    correlationId: 'completion:correlation'
  };
  const cancelled = await cancellation.cancelObligation(cancelInput);
  assert.equal(cancelled.ok, true);
  const input = {
    refundId: refund.id,
    settlementId: fixture.settlementId,
    providerKey: 'runtime-provider',
    providerRefundReference: 'completion:provider-refund',
    amountMinor: 200,
    currency: 'PLN',
    evidenceHash: 'b'.repeat(64),
    ...meta('refund-complete')
  };
  const initial = await repository.findObligation(fixture.obligationId);
  assert.ok(initial);
  const pendingBefore = await rows(
    'SELECT * FROM payments_refunds WHERE id = ?',
    [refund.id]
  );
  for (const patch of [
    { amountMinor: 201 },
    { currency: 'EUR' },
    { providerKey: 'other-provider' },
    { settlementId: '99999999-9999-4999-8999-999999999999' }
  ]) {
    assert.equal(
      (await completion.completeRefund({ ...input, ...patch })).ok,
      false
    );
  }
  assert.deepEqual(
    await rows('SELECT * FROM payments_refunds WHERE id = ?', [refund.id]),
    pendingBefore
  );
  assert.deepEqual(
    await repository.findObligation(fixture.obligationId),
    initial
  );
  const concurrent = await Promise.all([
    completion.completeRefund(input),
    completion.completeRefund(input)
  ]);
  const completed = concurrent.map(accepted);
  assert.deepEqual(completed.map((value) => value.kind).sort(), [
    'applied',
    'replay'
  ]);
  assert.equal(
    completed[0].completedAt.getTime(),
    completed[1].completedAt.getTime()
  );
  const after = await repository.findObligation(fixture.obligationId);
  assert.ok(after);
  assert.equal(after.state, 'cancelled');
  assert.equal(after.refundedMinor, 200);
  assert.equal(after.settledMinor, 600);
  assert.equal(after.lockVersion, initial.lockVersion + 1);
  assert.deepEqual(await cancellation.cancelObligation(cancelInput), {
    ...cancelled,
    outcome: 'replayed'
  });
  const requestedAgain = accepted(await service.requestRefund(request, actor));
  assert.equal(requestedAgain.kind, 'replay');
  assert.equal(requestedAgain.refund.state, 'succeeded');
  assert.equal(
    requestedAgain.refund.providerRefundReference,
    input.providerRefundReference
  );
  const snapshot = async () => ({
    obligation: await repository.findObligation(fixture.obligationId),
    refunds: await rows(
      'SELECT * FROM payments_refunds WHERE settlement_id = ? ORDER BY id',
      [fixture.settlementId]
    ),
    audits: await rows(
      "SELECT * FROM payments_transition_audits WHERE action = 'payments.refund.complete' ORDER BY id"
    )
  });
  const stable = await snapshot();
  for (const patch of [
    { amountMinor: 201 },
    { currency: 'EUR' },
    { evidenceHash: 'c'.repeat(64) },
    { providerKey: 'other-provider' },
    { providerRefundReference: 'other-reference' },
    { requestId: 'completion:changed-request' },
    { correlationId: 'completion:changed-correlation' }
  ]) {
    const refusal = await completion.completeRefund({ ...input, ...patch });
    assert.equal(refusal.ok, false, JSON.stringify(patch));
    if (!refusal.ok) assert.equal(refusal.code, 'conflict');
  }
  const otherActor = createPaymentsRefundCompletionService({
    repository,
    systemActorId: 'different-actor'
  });
  assert.equal((await otherActor.completeRefund(input)).ok, false);
  assert.deepEqual(
    await snapshot(),
    stable,
    'changed evidence and actor make no writes'
  );
  assert.equal(stable.audits.length, 1, 'one successful completion audit');

  const secondRequest = {
    settlementId: fixture.settlementId,
    amountMinor: 100,
    currency: 'PLN',
    providerRefundReference: 'completion:second-reference',
    ...meta('second-request')
  };
  const second = accepted(
    await service.requestRefund(secondRequest, actor)
  ).refund;
  const secondInput = {
    ...input,
    refundId: second.id,
    amountMinor: 100,
    providerRefundReference: secondRequest.providerRefundReference,
    ...meta('second-complete')
  };
  // The transaction reaches both mutations before failing to allocate its audit.
  const failingRepository = createPaymentsRepository({
    database,
    idFactory: {
      next() {
        throw new Error('synthetic audit write failure');
      }
    }
  });
  const failing = createPaymentsRefundCompletionService({
    repository: failingRepository,
    systemActorId: actor.systemActorId
  });
  const rollbackSnapshot = await snapshot();
  const failure = await failing.completeRefund(secondInput);
  assert.equal(failure.ok, false);
  if (!failure.ok) assert.equal(failure.code, 'unavailable');
  assert.deepEqual(
    await snapshot(),
    rollbackSnapshot,
    'failed audit rolls back refund and totals'
  );
  accepted(await completion.completeRefund(secondInput));
  assert.equal(
    (await repository.findObligation(fixture.obligationId))?.refundedMinor,
    300
  );
  const firstReplay = accepted(await completion.completeRefund(input));
  assert.equal(firstReplay.kind, 'replay');
  assert.equal(
    firstReplay.completedAt.getTime(),
    completed[0].completedAt.getTime()
  );
  assert.equal(
    accepted(await service.requestRefund(secondRequest, actor)).kind,
    'replay'
  );
  assert.deepEqual(await cancellation.cancelObligation(cancelInput), {
    ...cancelled,
    outcome: 'replayed'
  });

  const thirdRequest = {
    settlementId: fixture.settlementId,
    amountMinor: 100,
    currency: 'PLN',
    ...meta('third-request')
  };
  const third = accepted(
    await service.requestRefund(thirdRequest, actor)
  ).refund;
  const thirdInput = {
    ...input,
    refundId: third.id,
    amountMinor: 100,
    ...meta('third-complete')
  };
  const beforeCollision = await snapshot();
  assert.equal(
    (await completion.completeRefund(thirdInput)).ok,
    false,
    'provider refund reference cannot be reused'
  );
  assert.deepEqual(await snapshot(), beforeCollision);
  // Distinct requests for one refund still have only one successful completion.
  const thirdResults = await Promise.all([
    completion.completeRefund({
      ...thirdInput,
      providerRefundReference: 'completion:third-reference'
    }),
    completion.completeRefund({
      ...thirdInput,
      providerRefundReference: 'completion:third-reference',
      ...meta('third-competing')
    })
  ]);
  assert.equal(thirdResults.filter((result) => result.ok).length, 1);
  assert.equal(
    (await repository.findObligation(fixture.obligationId))?.refundedMinor,
    400
  );

  const fourth = accepted(
    await service.requestRefund(
      {
        settlementId: fixture.settlementId,
        amountMinor: 100,
        currency: 'PLN',
        ...meta('fourth-request')
      },
      actor
    )
  ).refund;
  const fifth = accepted(
    await service.requestRefund(
      {
        settlementId: fixture.settlementId,
        amountMinor: 100,
        currency: 'PLN',
        ...meta('fifth-request')
      },
      actor
    )
  ).refund;
  for (const result of await Promise.all(
    [fourth, fifth].map((value, index) =>
      completion.completeRefund({
        ...input,
        refundId: value.id,
        amountMinor: 100,
        providerRefundReference: `completion:parallel-${index}`,
        ...meta(`parallel-${index}`)
      })
    )
  ))
    accepted(result);
  const fullyRefunded = await repository.findObligation(fixture.obligationId);
  assert.ok(fullyRefunded);
  assert.equal(
    fullyRefunded.refundedMinor,
    600,
    'concurrent different refunds do not lose an increment'
  );
  assert.equal(fullyRefunded.state, 'cancelled');
  assert.equal(fullyRefunded.lockVersion, initial.lockVersion + 5);
  assert.equal(
    (
      await rows(
        "SELECT * FROM payments_transition_audits WHERE action = 'payments.refund.complete'"
      )
    ).length,
    5
  );
  assert.deepEqual(await cancellation.cancelObligation(cancelInput), {
    ...cancelled,
    outcome: 'replayed'
  });
  assert.equal(
    (
      await service.requestRefund(
        { ...request, amountMinor: 1, ...meta('over-cap') },
        actor
      )
    ).ok,
    false
  );
  const full = await createSettlement('fully-settled', 1000);
  const fullRefund = accepted(
    await service.requestRefund(
      {
        settlementId: full.settlementId,
        amountMinor: 1000,
        currency: 'PLN',
        providerRefundReference: 'completion:full-reference',
        ...meta('full-request')
      },
      actor
    )
  ).refund;
  const fullInput = {
    ...input,
    refundId: fullRefund.id,
    settlementId: full.settlementId,
    amountMinor: 1000,
    providerRefundReference: 'completion:full-reference',
    ...meta('full-complete')
  };
  const fullBefore = await repository.findObligation(full.obligationId);
  assert.ok(fullBefore);
  assert.equal(fullBefore.state, 'settled');
  assert.equal(
    (
      await completion.completeRefund({
        ...fullInput,
        providerRefundReference: 'different-reference'
      })
    ).ok,
    false
  );
  await pool.query(
    'UPDATE payments_obligations SET lock_version = 2147483647 WHERE id = ?',
    [full.obligationId]
  );
  assert.equal(
    (await completion.completeRefund(fullInput)).ok,
    false,
    'version exhaustion refuses completion'
  );
  await pool.query(
    'UPDATE payments_obligations SET lock_version = ? WHERE id = ?',
    [fullBefore.lockVersion, full.obligationId]
  );
  await pool.query(
    "UPDATE payments_settlements SET state = 'reversed', reversed_at = UTC_TIMESTAMP(6) WHERE id = ?",
    [full.settlementId]
  );
  assert.equal(
    (await completion.completeRefund(fullInput)).ok,
    false,
    'reversed settlement refuses completion'
  );
  await pool.query(
    "UPDATE payments_settlements SET state = 'settled', reversed_at = NULL WHERE id = ?",
    [full.settlementId]
  );
  for (const state of ['failed', 'cancelled']) {
    await pool.query('UPDATE payments_refunds SET state = ? WHERE id = ?', [
      state,
      fullRefund.id
    ]);
    assert.equal(
      (await completion.completeRefund(fullInput)).ok,
      false,
      `${state} refund cannot complete`
    );
  }
  await pool.query(
    "UPDATE payments_refunds SET state = 'processing' WHERE id = ?",
    [fullRefund.id]
  );
  assert.deepEqual(
    await repository.findObligation(full.obligationId),
    fullBefore,
    'refused transitions preserve totals and version'
  );
  accepted(await completion.completeRefund(fullInput));
  const fullAfter = await repository.findObligation(full.obligationId);
  assert.ok(fullAfter);
  assert.equal(fullAfter.refundedMinor, 1000);
  assert.equal(fullAfter.settledMinor, 1000);
  assert.equal(
    fullAfter.state,
    'settled',
    'fully refunded collection is never reopened'
  );
  assert.equal(fullAfter.lockVersion, fullBefore.lockVersion + 1);
  console.log(
    'Refund completion: atomic totals, rollback, concurrent replay and cancellation proof passed.'
  );
}
