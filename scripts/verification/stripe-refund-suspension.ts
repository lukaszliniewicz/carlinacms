import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { PaymentsSuspendRefundInput } from '@carlinacms/module-payments/server/contracts';
import { createPaymentsRefundSuspensionService } from '@carlinacms/module-payments/server/refund-suspension';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import {
  accepted,
  createStripeRefundRuntimeFixture
} from './stripe-refund-fixture';

type Fixture = Awaited<
  ReturnType<ReturnType<typeof createStripeRefundRuntimeFixture>>
>;

/** Real transactions with deterministic provider observations; no provider calls. */
export async function verifyStripeRefundSuspension(
  options: Parameters<typeof createStripeRefundRuntimeFixture>[0] & {
    pool: Pool;
  }
): Promise<void> {
  const { repository, pool, actor, service } = options;
  const fixture = createStripeRefundRuntimeFixture(options);
  const suspension = createPaymentsRefundSuspensionService({
    repository,
    systemActorId: actor.systemActorId
  });
  const completion = createPaymentsRefundCompletionService({
    repository,
    systemActorId: actor.systemActorId
  });
  const rows = async (query: string, values: string[] = []) =>
    (await pool.query<RowDataPacket[]>(query, values))[0];
  const command = (
    value: Fixture,
    key: string
  ): PaymentsSuspendRefundInput => ({
    refundId: value.refund.id,
    settlementId: value.request.settlementId,
    providerKey: 'stripe',
    providerRefundReference: value.providerRefundReference,
    amountMinor: 200,
    currency: 'PLN',
    observedState: 'action-required',
    evidenceHash: 'b'.repeat(64),
    completionRequestId: `stripe-refund-complete:${value.refund.id}`,
    completionEvidenceHash:
      value.completionInput()?.evidenceHash ?? 'a'.repeat(64),
    requestId: `suspend:${key}`,
    correlationId: value.request.correlationId
  });

  const initial = await fixture('suspend_initial');
  initial.setStatus('requires_action');
  const initialBefore = await initial.totals();
  const unfinished = await initial.executor().executeRefund(initial.request);
  assert.ok(unfinished.ok && unfinished.outcome === 'pending');
  assert.deepEqual(await initial.totals(), initialBefore);
  assert.equal(
    (
      await rows(
        "SELECT id FROM payments_transition_audits WHERE entity_id = ? AND action = 'payments.refund.suspend'",
        [initial.refund.id]
      )
    ).length,
    0
  );
  initial.setStatus('succeeded');
  assert.equal(
    (await initial.executor().executeRefund(initial.request)).ok,
    true
  );
  assert.equal((await initial.totals())?.refundedMinor, 200);

  for (const observed of ['requires_action', 'pending']) {
    const value = await fixture(`suspend_${observed}`);
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      true
    );
    const before = await value.totals();
    const original = value.completionInput();
    assert.ok(before && original);
    value.setStatus(observed);
    const concurrent = await Promise.all([
      value.executor().executeRefund(value.request),
      value.executor().executeRefund(value.request)
    ]);
    assert.ok(
      concurrent.every((result) => result.ok && result.outcome === 'suspended')
    );
    const after = await value.totals();
    assert.ok(after);
    assert.equal(after.refundedMinor, 0);
    assert.equal(after.lockVersion, before.lockVersion + 1);
    assert.equal(after.state, before.state);
    assert.equal(after.settledMinor, before.settledMinor);
    assert.equal(value.createCalls(), 1);
    assert.equal(
      (
        await rows(
          "SELECT id FROM payments_transition_audits WHERE entity_id = ? AND action = 'payments.refund.suspend'",
          [value.refund.id]
        )
      ).length,
      1
    );
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          value.refund.id
        ])
      )[0]?.state,
      'processing'
    );
    assert.equal(
      accepted(await service.requestRefund(value.refundRequest, actor)).refund
        .state,
      'processing'
    );
    assert.equal(
      (
        await service.requestRefund(
          {
            ...value.refundRequest,
            amountMinor: 1000,
            requestId: `blocked-replacement:${observed}`
          },
          actor
        )
      ).ok,
      false,
      'suspension retains capacity reservation'
    );
    assert.equal((await completion.completeRefund(original)).ok, false);
    assert.equal(
      (
        await completion.completeRefund({
          ...original,
          requestId: `new-success:${observed}`
        })
      ).ok,
      false,
      'a different success command cannot bypass suspension'
    );
    value.setStatus('succeeded');
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      false
    );
    assert.deepEqual(await value.totals(), after);
    value.setStatus(observed);
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      true
    );
    assert.deepEqual(await value.totals(), after);

    // A verified terminal failure ends the hold without subtracting the credit twice.
    const terminalState = observed === 'pending' ? 'canceled' : 'failed';
    value.setStatus(terminalState);
    const terminal = await value.executor().executeRefund(value.request);
    assert.equal(terminal.ok, true);
    if (terminal.ok)
      assert.equal(
        terminal.outcome,
        terminalState === 'canceled' ? 'cancelled' : 'failed'
      );
    assert.deepEqual(await value.totals(), after);
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      true
    );
    assert.deepEqual(await value.totals(), after);
    assert.equal(
      accepted(
        await service.requestRefund(
          {
            ...value.refundRequest,
            amountMinor: 1000,
            requestId: `released-replacement:${observed}`
          },
          actor
        )
      ).refund.state,
      'requested'
    );
    value.setStatus(observed);
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      false,
      'old suspension cannot reopen a terminal refund'
    );
    assert.equal(value.createCalls(), 1);
  }

  const guarded = await fixture('suspend_guard');
  assert.equal(
    (await guarded.executor().executeRefund(guarded.request)).ok,
    true
  );
  const beforeGuard = await guarded.totals();
  const proof = command(guarded, 'guard');
  for (const changed of [
    { ...proof, completionRequestId: 'missing-completion' },
    { ...proof, completionEvidenceHash: '0'.repeat(64) },
    { ...proof, providerRefundReference: 're_wrong' },
    { ...proof, amountMinor: 201 },
    { ...proof, correlationId: 'wrong-correlation' },
    { ...proof, requestId: proof.completionRequestId }
  ])
    assert.equal((await suspension.suspendRefund(changed)).ok, false);
  const wrongActor = createPaymentsRefundSuspensionService({
    repository,
    systemActorId: 'wrong-suspension-actor'
  });
  assert.equal((await wrongActor.suspendRefund(proof)).ok, false);
  assert.deepEqual(await guarded.totals(), beforeGuard);
  assert.equal(
    accepted(await suspension.suspendRefund(proof)).reversedMinor,
    200
  );
  assert.equal(accepted(await suspension.suspendRefund(proof)).kind, 'replay');
  const guardedAfter = await guarded.totals();
  for (const changed of [
    { ...proof, requestId: 'other-suspension' },
    { ...proof, evidenceHash: 'c'.repeat(64) },
    { ...proof, observedState: 'pending' }
  ])
    assert.equal((await suspension.suspendRefund(changed)).ok, false);
  assert.deepEqual(await guarded.totals(), guardedAfter);

  const rollback = await fixture('suspend_rollback');
  assert.equal(
    (await rollback.executor().executeRefund(rollback.request)).ok,
    true
  );
  const rollbackBefore = await rollback.totals();
  rollback.setStatus('requires_action');
  await pool.query(
    "CREATE TRIGGER stripe_suspend_audit_failure BEFORE INSERT ON payments_transition_audits FOR EACH ROW BEGIN IF NEW.action = 'payments.refund.suspend' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic suspension audit failure'; END IF; END"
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
    await pool.query('DROP TRIGGER stripe_suspend_audit_failure');
  }
  assert.equal(
    (await rollback.executor().executeRefund(rollback.request)).ok,
    true
  );
  assert.equal((await rollback.totals())?.refundedMinor, 0);
  assert.equal(rollback.createCalls(), 1);

  for (const failure of ['underflow', 'version']) {
    const value = await fixture(`suspend_${failure}`);
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      true
    );
    await pool.query(
      failure === 'underflow'
        ? 'UPDATE payments_obligations SET refunded_minor = 0 WHERE id = ?'
        : 'UPDATE payments_obligations SET lock_version = 2147483647 WHERE id = ?',
      [value.obligation.id]
    );
    const before = await value.totals();
    value.setStatus('requires_action');
    assert.equal(
      (await value.executor().executeRefund(value.request)).ok,
      false
    );
    assert.deepEqual(await value.totals(), before);
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          value.refund.id
        ])
      )[0]?.state,
      'succeeded'
    );
  }

  const raced = await fixture('suspend_race');
  const input = command(raced, 'race');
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
  const results = await Promise.all([
    completion.completeRefund(success),
    suspension.suspendRefund(input)
  ]);
  assert.equal(results[0].ok, true);
  const suspended = accepted(results[1]);
  assert.equal(
    (await raced.totals())?.refundedMinor,
    suspended.kind === 'unchanged' ? 200 : 0
  );
  assert.equal(
    accepted(await suspension.suspendRefund(input)).reversedMinor,
    200
  );
  assert.equal((await raced.totals())?.refundedMinor, 0);
  assert.equal(
    (
      await completion.completeRefund({
        ...success,
        requestId: 'race-new-success'
      })
    ).ok,
    false
  );
  console.log(
    'Stripe refund suspension: initial pending, receipt-bound reversal, held capacity, stale success fences, terminal resolution, concurrency and rollback passed.'
  );
}
