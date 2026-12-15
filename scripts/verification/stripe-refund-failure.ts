import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { PaymentsFailRefundInput } from '@carlinacms/module-payments/server/contracts';
import { createPaymentsRefundFailureService } from '@carlinacms/module-payments/server/refund-failure';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import {
  accepted,
  createStripeRefundRuntimeFixture
} from './stripe-refund-fixture';

type Fixture = Awaited<
  ReturnType<ReturnType<typeof createStripeRefundRuntimeFixture>>
>;

/** Deterministic provider observations against the owning verifier's real database. */
export async function verifyStripeRefundFailure(
  options: Parameters<typeof createStripeRefundRuntimeFixture>[0] & {
    pool: Pool;
  }
): Promise<void> {
  const { pool, repository, service, actor } = options;
  const fixture = createStripeRefundRuntimeFixture(options);
  const rows = async (query: string, values: string[] = []) =>
    (await pool.query<RowDataPacket[]>(query, values))[0];
  const failure = createPaymentsRefundFailureService({
    repository,
    systemActorId: actor.systemActorId
  });
  const completion = createPaymentsRefundCompletionService({
    repository,
    systemActorId: actor.systemActorId
  });
  const failureInput = (
    value: Fixture,
    key: string,
    outcome: 'failed' | 'cancelled' = 'failed'
  ): PaymentsFailRefundInput => ({
    refundId: value.refund.id,
    settlementId: value.request.settlementId,
    providerKey: 'stripe',
    providerRefundReference: value.providerRefundReference,
    amountMinor: 200,
    currency: 'PLN',
    outcome,
    evidenceHash: 'f'.repeat(64),
    completionRequestId: `stripe-refund-complete:${value.refund.id}`,
    completionEvidenceHash:
      value.completionInput()?.evidenceHash ?? 'a'.repeat(64),
    requestId: `failure:${key}`,
    correlationId: value.request.correlationId
  });

  for (const [providerStatus, localState] of [
    ['failed', 'failed'],
    ['canceled', 'cancelled']
  ] as const) {
    const value = await fixture(`terminal_${localState}`);
    value.setStatus(providerStatus);
    const before = await value.totals();
    assert.ok(before);
    const colliding = failureInput(
      value,
      `colliding_${localState}`,
      localState
    );
    assert.equal(
      (
        await failure.failRefund({
          ...colliding,
          completionRequestId: colliding.requestId
        })
      ).ok,
      false,
      'failure cannot occupy its expected completion receipt identity'
    );
    assert.deepEqual(await value.totals(), before);
    const result = await value.executor().executeRefund(value.request);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.outcome, localState);
    assert.deepEqual(
      await value.totals(),
      before,
      'unsuccessful refund leaves obligation totals/version unchanged'
    );
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          value.refund.id
        ])
      )[0]?.state,
      localState
    );
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      true
    );
    assert.equal(value.createCalls(), 1);
    assert.equal(
      accepted(await service.requestRefund(value.refundRequest, actor)).refund
        .state,
      localState,
      'original request replays after provider reference assignment'
    );
    const replacement = accepted(
      await service.requestRefund(
        {
          ...value.refundRequest,
          amountMinor: 1000,
          requestId: `failure:${localState}:new-request`
        },
        actor
      )
    );
    assert.equal(
      replacement.refund.state,
      'requested',
      'terminal failure releases only local refund capacity'
    );
    assert.equal(
      value.createCalls(),
      1,
      'capacity release does not dispatch replacement money'
    );
  }

  const reversed = await fixture('late_failure');
  assert.equal(
    (await reversed.executor().executeRefund(reversed.request)).ok,
    true
  );
  const successInput = reversed.completionInput();
  assert.ok(successInput);
  const before = await reversed.totals();
  assert.ok(before);
  assert.equal(before.refundedMinor, 200);
  reversed.setStatus('failed');
  const concurrent = await Promise.all([
    reversed.executor().executeRefund(reversed.request),
    reversed.executor().executeRefund(reversed.request)
  ]);
  assert.ok(
    concurrent.every((value) => value.ok && value.outcome === 'failed')
  );
  const after = await reversed.totals();
  assert.ok(after);
  assert.equal(after.refundedMinor, 0);
  assert.equal(after.lockVersion, before.lockVersion + 1);
  assert.equal(after.state, before.state);
  assert.equal(after.settledMinor, before.settledMinor);
  assert.equal(reversed.createCalls(), 1);
  assert.equal(
    (
      await rows(
        "SELECT id FROM payments_transition_audits WHERE entity_id = ? AND action = 'payments.refund.fail'",
        [reversed.refund.id]
      )
    ).length,
    1
  );
  assert.equal(
    (await completion.completeRefund(successInput)).ok,
    false,
    'stale original success receipt cannot restore terminal failure'
  );
  reversed.setStatus('succeeded');
  assert.equal(
    (await reversed.executor().executeRefund(reversed.request)).ok,
    false,
    'stale provider success also cannot restore terminal failure'
  );
  assert.deepEqual(await reversed.totals(), after);
  reversed.setStatus('failed');
  assert.equal(
    (await reversed.executor().executeRefund(reversed.request)).ok,
    true
  );
  assert.deepEqual(
    await reversed.totals(),
    after,
    'failure replay never subtracts twice'
  );

  const canceled = await fixture('late_canceled');
  assert.equal(
    (await canceled.executor().executeRefund(canceled.request)).ok,
    true
  );
  const canceledBefore = await canceled.totals();
  assert.ok(canceledBefore);
  canceled.setStatus('canceled');
  const cancellation = await canceled
    .executor()
    .executeRefund(canceled.request);
  assert.equal(cancellation.ok, true);
  if (cancellation.ok) assert.equal(cancellation.outcome, 'cancelled');
  assert.equal((await canceled.totals())?.refundedMinor, 0);
  assert.equal(
    (await canceled.totals())?.lockVersion,
    canceledBefore.lockVersion + 1
  );
  assert.equal(
    (await canceled.executor().executeRefund(canceled.request)).ok,
    true
  );
  assert.equal(canceled.createCalls(), 1);

  const guarded = await fixture('proof_guard');
  assert.equal(
    (await guarded.executor().executeRefund(guarded.request)).ok,
    true
  );
  const guardedBefore = await guarded.totals();
  assert.ok(guardedBefore);
  const proof = failureInput(guarded, 'proof');
  for (const changed of [
    { ...proof, completionRequestId: 'missing-completion' },
    { ...proof, completionEvidenceHash: '0'.repeat(64) },
    { ...proof, providerRefundReference: 're_wrong' },
    { ...proof, amountMinor: 201 },
    { ...proof, correlationId: 'different-correlation' }
  ])
    assert.equal((await failure.failRefund(changed)).ok, false);
  assert.deepEqual(await guarded.totals(), guardedBefore);
  const otherActor = createPaymentsRefundFailureService({
    repository,
    systemActorId: 'wrong-reversal-actor'
  });
  assert.equal((await otherActor.failRefund(proof)).ok, false);
  assert.equal(accepted(await failure.failRefund(proof)).reversedMinor, 200);
  assert.equal(accepted(await failure.failRefund(proof)).kind, 'replay');
  assert.equal(
    (await failure.failRefund({ ...proof, requestId: 'different-reversal' }))
      .ok,
    false
  );
  assert.equal(
    (await failure.failRefund({ ...proof, evidenceHash: '1'.repeat(64) })).ok,
    false
  );

  const rollback = await fixture('failure_rollback');
  assert.equal(
    (await rollback.executor().executeRefund(rollback.request)).ok,
    true
  );
  const rollbackBefore = await rollback.totals();
  rollback.setStatus('failed');
  await pool.query(
    `CREATE TRIGGER stripe_refund_fail_terminal BEFORE INSERT ON payments_transition_audits FOR EACH ROW BEGIN IF NEW.action = 'payments.refund.fail' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic terminal audit failure'; END IF; END`
  );
  try {
    assert.equal(
      (await rollback.executor().executeRefund(rollback.request)).ok,
      false
    );
    assert.deepEqual(await rollback.totals(), rollbackBefore);
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          rollback.refund.id
        ])
      )[0]?.state,
      'succeeded'
    );
  } finally {
    await pool.query('DROP TRIGGER stripe_refund_fail_terminal');
  }
  assert.equal(
    (await rollback.executor().executeRefund(rollback.request)).ok,
    true
  );
  assert.equal((await rollback.totals())?.refundedMinor, 0);
  assert.equal(rollback.createCalls(), 1);

  const underflow = await fixture('failure_underflow');
  assert.equal(
    (await underflow.executor().executeRefund(underflow.request)).ok,
    true
  );
  await pool.query(
    'UPDATE payments_obligations SET refunded_minor = 0 WHERE id = ?',
    [underflow.obligation.id]
  );
  underflow.setStatus('failed');
  assert.equal(
    (await underflow.executor().executeRefund(underflow.request)).ok,
    false
  );
  assert.equal(
    (
      await rows('SELECT state FROM payments_refunds WHERE id = ?', [
        underflow.refund.id
      ])
    )[0]?.state,
    'succeeded'
  );
  const ceiling = await fixture('failure_ceiling');
  assert.equal(
    (await ceiling.executor().executeRefund(ceiling.request)).ok,
    true
  );
  await pool.query(
    'UPDATE payments_obligations SET lock_version = 2147483647 WHERE id = ?',
    [ceiling.obligation.id]
  );
  ceiling.setStatus('failed');
  assert.equal(
    (await ceiling.executor().executeRefund(ceiling.request)).ok,
    false
  );
  assert.equal((await ceiling.totals())?.refundedMinor, 200);

  const raced = await fixture('failure_race');
  const success = {
    refundId: raced.refund.id,
    settlementId: raced.request.settlementId,
    providerKey: 'stripe',
    providerRefundReference: raced.providerRefundReference,
    amountMinor: 200,
    currency: 'PLN',
    evidenceHash: 'a'.repeat(64),
    requestId: `stripe-refund-complete:${raced.refund.id}`,
    correlationId: raced.request.correlationId
  };
  const terminal = failureInput(raced, 'race');
  const results = await Promise.all([
    completion.completeRefund(success),
    failure.failRefund(terminal)
  ]);
  assert.equal(results[1].ok, true);
  assert.equal(
    (await raced.totals())?.refundedMinor,
    0,
    'either serial ordering leaves terminal failure and zero refunded total'
  );
  assert.equal(
    (
      await rows('SELECT state FROM payments_refunds WHERE id = ?', [
        raced.refund.id
      ])
    )[0]?.state,
    'failed'
  );
  assert.equal((await completion.completeRefund(success)).ok, false);
  console.log(
    'Stripe refund failure: terminal capacity, audited reversal, concurrency, stale success, receipt fences and rollback passed.'
  );
}
