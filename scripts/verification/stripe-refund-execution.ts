import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type {
  PaymentsRepository,
  PaymentsSystemActor
} from '@carlinacms/module-payments/server/contracts';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import { createPaymentsRefundDispatchService } from '@carlinacms/module-payments/server/refund-dispatch';
import {
  accepted,
  createStripeRefundRuntimeFixture
} from './stripe-refund-fixture';
import { verifyStripeRefundSuspension } from './stripe-refund-suspension';
import { verifyStripeRefundFailure } from './stripe-refund-failure';

/** Only called by the existing Payments verifier against its fresh owned database. */
export async function verifyStripeRefundExecution(options: {
  pool: Pool;
  repository: PaymentsRepository;
  service: ReturnType<typeof createPaymentsService>;
  actor: PaymentsSystemActor;
}): Promise<void> {
  const { pool, repository, actor } = options;
  const rows = async (query: string, parameters: string[] = []) =>
    (await pool.query<RowDataPacket[]>(query, parameters))[0];
  const fixture = createStripeRefundRuntimeFixture(options);
  const lost = await fixture('lost');
  lost.loseResponse();
  const concurrent = await Promise.all([
    lost.executor().executeRefund(lost.request),
    lost.executor().executeRefund(lost.request)
  ]);
  assert.ok(concurrent.some((value) => value.ok));
  assert.equal((await lost.executor().executeRefund(lost.request)).ok, true);
  assert.equal(lost.createCalls(), 1);
  assert.equal((await lost.totals())?.refundedMinor, 200);
  assert.equal((await lost.totals())?.state, 'settled');
  assert.equal(
    (
      await rows(
        "SELECT id FROM payments_transition_audits WHERE entity_id = ? AND action = 'payments.refund.dispatch'",
        [lost.refund.id]
      )
    ).length,
    1
  );
  assert.equal(
    (
      await rows(
        "SELECT id FROM payments_transition_audits WHERE entity_id = ? AND action = 'payments.refund.complete'",
        [lost.refund.id]
      )
    ).length,
    1
  );
  const changed = await lost
    .executor()
    .executeRefund({ ...lost.request, correlationId: 'different-correlation' });
  assert.equal(changed.ok, false);
  assert.equal(lost.createCalls(), 1);

  const pending = await fixture('pending');
  pending.setStatus('pending');
  const unfinished = await pending.executor().executeRefund(pending.request);
  assert.ok(unfinished.ok && unfinished.outcome === 'pending');
  assert.equal((await pending.totals())?.refundedMinor, 0);
  pending.setStatus('succeeded');
  assert.equal(
    (await pending.executor().executeRefund(pending.request)).ok,
    true
  );
  assert.equal(pending.createCalls(), 1);
  assert.equal((await pending.totals())?.refundedMinor, 200);

  const interrupted = await fixture('interrupted');
  const dispatch = createPaymentsRefundDispatchService({
    repository,
    systemActorId: actor.systemActorId
  });
  assert.equal(
    accepted(await dispatch.claimRefundDispatch(interrupted.dispatchInput))
      .kind,
    'claimed'
  );
  // A process died after its claim and before any observable provider request.
  // Even after the provider idempotency window, recovery never dispatches again.
  await pool.query(
    "UPDATE payments_settlements SET settled_at = '2019-12-30 00:00:00' WHERE id = ?",
    [interrupted.request.settlementId]
  );
  await pool.query(
    "UPDATE payments_refunds SET requested_at = '2019-12-31 00:00:00', updated_at = '2020-01-01 00:00:00' WHERE id = ?",
    [interrupted.refund.id]
  );
  await pool.query(
    "UPDATE payments_transition_audits SET occurred_at = '2020-01-01 00:00:00' WHERE request_id = ?",
    [interrupted.dispatchInput.requestId]
  );
  assert.equal(
    accepted(await dispatch.claimRefundDispatch(interrupted.dispatchInput))
      .kind,
    'replay'
  );
  const unresolved = await interrupted
    .executor()
    .executeRefund(interrupted.request);
  assert.equal(!unresolved.ok && unresolved.error.code, 'not-found');
  assert.equal(interrupted.createCalls(), 0);
  assert.equal((await interrupted.totals())?.refundedMinor, 0);
  assert.equal(
    (
      await dispatch.claimRefundDispatch({
        ...interrupted.dispatchInput,
        requestId: 'different-dispatch'
      })
    ).ok,
    false
  );

  assert.equal(
    (
      await dispatch.claimRefundDispatch({
        ...interrupted.dispatchInput,
        executionScope: 'stripe-live-v1'
      })
    ).ok,
    false
  );
  const otherActor = createPaymentsRefundDispatchService({
    repository,
    systemActorId: 'another-refund-worker'
  });
  assert.equal(
    (await otherActor.claimRefundDispatch(interrupted.dispatchInput)).ok,
    false
  );

  const exhausted = await fixture('exhausted');
  await pool.query(
    'UPDATE payments_obligations SET lock_version = 2147483647 WHERE id = ?',
    [exhausted.obligation.id]
  );
  assert.equal(
    (await exhausted.executor().executeRefund(exhausted.request)).ok,
    false
  );
  assert.equal(exhausted.createCalls(), 0);
  assert.equal(
    (
      await rows('SELECT state FROM payments_refunds WHERE id = ?', [
        exhausted.refund.id
      ])
    )[0]?.state,
    'requested'
  );

  const rollback = await fixture('rollback');
  await pool.query(
    `CREATE TRIGGER stripe_refund_fail_complete BEFORE INSERT ON payments_transition_audits FOR EACH ROW BEGIN IF NEW.action = 'payments.refund.complete' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic completion audit failure'; END IF; END`
  );
  try {
    assert.equal(
      (await rollback.executor().executeRefund(rollback.request)).ok,
      false
    );
    assert.equal(rollback.createCalls(), 1);
    assert.equal((await rollback.totals())?.refundedMinor, 0);
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          rollback.refund.id
        ])
      )[0]?.state,
      'processing'
    );
  } finally {
    await pool.query('DROP TRIGGER stripe_refund_fail_complete');
  }
  assert.equal(
    (await rollback.executor().executeRefund(rollback.request)).ok,
    true
  );
  assert.equal(rollback.createCalls(), 1);
  assert.equal((await rollback.totals())?.refundedMinor, 200);

  const claimRollback = await fixture('claim_rollback');
  await pool.query(
    `CREATE TRIGGER stripe_refund_fail_dispatch BEFORE INSERT ON payments_transition_audits FOR EACH ROW BEGIN IF NEW.action = 'payments.refund.dispatch' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic dispatch audit failure'; END IF; END`
  );
  try {
    assert.equal(
      (await claimRollback.executor().executeRefund(claimRollback.request)).ok,
      false
    );
    assert.equal(claimRollback.createCalls(), 0);
    assert.equal(
      (
        await rows('SELECT state FROM payments_refunds WHERE id = ?', [
          claimRollback.refund.id
        ])
      )[0]?.state,
      'requested'
    );
  } finally {
    await pool.query('DROP TRIGGER stripe_refund_fail_dispatch');
  }
  assert.equal(
    (await claimRollback.executor().executeRefund(claimRollback.request)).ok,
    true
  );
  assert.equal(claimRollback.createCalls(), 1);
  await verifyStripeRefundFailure(options);
  await verifyStripeRefundSuspension(options);
  console.log(
    'Stripe refund execution: concurrent/lost-response recovery, pending completion, interrupted claim refusal and audit rollback passed.'
  );
}
