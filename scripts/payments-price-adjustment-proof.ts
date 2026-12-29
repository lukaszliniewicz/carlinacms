import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';
import {
  normalizePaymentPriceAdjustmentProof,
  normalizePaymentPriceAdjustmentRequest,
  type PaymentAttemptResolutionContract,
  type PaymentPriceAdjustmentProof,
  type PaymentPriceAdjustmentRefundResult,
  type PaymentPriceAdjustmentRequest,
  type PaymentPriceAdjustmentResult,
  type PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import { createPaymentsPriceAdjustmentProvider } from '@carlinacms/module-payments/server/price-adjustment';
import { createPaymentsCancellationInspectionProvider } from '@carlinacms/module-payments/server/cancellation-inspection';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import {
  createPaymentsRefundCompletionFingerprint,
  PAYMENTS_REFUND_COMPLETION_ACTION
} from '@carlinacms/module-payments/server/refund-completion-evidence';
import {
  createPaymentsRefundFailureFingerprint,
  PAYMENTS_REFUND_FAILURE_ACTION
} from '@carlinacms/module-payments/server/refund-failure-evidence';
import {
  paymentsCollectionAttempts,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';

type ServiceResult = {
  readonly ok: boolean;
  readonly data?: unknown;
};
type ExecutionMode =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'no-provider'
  | 'unavailable'
  | 'unavailable-ended';
type RefundRow = {
  readonly id: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly state: string;
  readonly providerRefundReference: string | null;
  readonly requestId: string;
  readonly requestedAt: Date;
  readonly updatedAt: Date;
};

function accepted<T>(result: unknown, label: string): T {
  const value = result as ServiceResult;
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(result)}`);
  return value.data as T;
}

function expectApplied(
  result: PaymentPriceAdjustmentResult,
  request: PaymentPriceAdjustmentRequest,
  label: string
): PaymentPriceAdjustmentProof {
  assert.equal(result.ok, true, `${label}: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error(label);
  const proof = normalizePaymentPriceAdjustmentProof(result.proof, request);
  assert.ok(proof, `${label}: proof must echo the request`);
  assert.deepEqual(proof, result.proof);
  assert.equal(Object.isFrozen(result.proof), true);
  return result.proof;
}

function expectCode(
  result: PaymentPriceAdjustmentResult,
  code: 'not-found' | 'conflict' | 'payment-in-progress' | 'unavailable',
  label: string
): void {
  assert.equal(result.ok, false, `${label}: ${JSON.stringify(result)}`);
  if (result.ok) throw new Error(label);
  assert.equal(result.code, code, `${label}: ${JSON.stringify(result)}`);
}

/** Only called by the existing Payments verifier against its fresh owned database. */
export async function verifyPaymentsPriceAdjustment(
  database: PaymentsDatabase
): Promise<void> {
  const actor = {
    surface: 'system' as const,
    systemActorId: 'payments-runtime-verifier'
  };
  let tick = 0;
  const clock = {
    now(): Date {
      tick += 1;
      return new Date(Date.parse('2026-08-28T10:00:00.000Z') + tick * 17);
    }
  };
  const repository = createPaymentsRepository({ database });
  const service = createPaymentsService({ repository, clock });
  const provider = createPaymentsPriceAdjustmentProvider({
    database,
    systemActorId: actor.systemActorId
  });

  function providerWith(refundExecution?: PaymentRefundExecutionContract) {
    return createPaymentsPriceAdjustmentProvider({
      database,
      systemActorId: actor.systemActorId,
      ...(refundExecution ? { refundExecution } : {})
    });
  }

  async function obligationOf(obligationId: string) {
    const value = await repository.findObligation(obligationId);
    assert.ok(value, `obligation ${obligationId} must exist`);
    return value;
  }

  async function bindingOf(obligationId: string) {
    const value = await obligationOf(obligationId);
    return {
      obligationId: value.id,
      ownerReference: value.ownerReference,
      amountMinor: value.amountMinor,
      currency: value.currency
    };
  }

  async function createObligation(prefix: string, amountMinor: number) {
    const data = accepted<{
      readonly obligation: { readonly id: string; readonly state: string };
    }>(
      await service.createObligation(
        {
          ownerReference: `pa-proof:${prefix}`,
          kind: 'balance',
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:create`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} obligation`
    );
    assert.equal(data.obligation.state, 'open');
    return data.obligation.id;
  }

  async function settle(
    prefix: string,
    obligationId: string,
    amountMinor: number,
    label: string
  ) {
    const attempt = accepted<{
      readonly attempt: { readonly id: string };
    }>(
      await service.beginCollection(
        {
          obligationId,
          providerKey: 'proof-provider',
          idempotencyKey: `pa-proof:${prefix}:attempt:${label}`,
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:attempt:${label}`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} ${label} attempt`
    );
    const attemptId = attempt.attempt.id;
    const providerAttemptReference = `pa-proof:${prefix}:attempt-ref:${label}`;
    accepted(
      await service.attachProviderAttemptReference(
        {
          attemptId,
          providerKey: 'proof-provider',
          providerAttemptReference,
          requestId: `pa-proof:${prefix}:attach:${label}`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} ${label} attach`
    );
    const event = accepted<{
      readonly event: { readonly id: string };
    }>(
      await service.recordProviderEvent(
        {
          providerKey: 'proof-provider',
          providerAttemptReference,
          providerEventReference: `pa-proof:${prefix}:event:${label}`,
          eventKind: 'payment.result',
          payloadHash: 'a'.repeat(64),
          occurredAt: new Date('2026-08-28T10:01:02.123Z'),
          outcome: 'settled',
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:event:${label}`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} ${label} event`
    );
    const reconciled = accepted<{
      readonly settlement: { readonly id: string };
    }>(
      await service.reconcileCollection(
        {
          attemptId,
          providerEventId: event.event.id,
          outcome: 'settled',
          amountMinor,
          currency: 'PLN',
          providerSettlementReference: `pa-proof:${prefix}:settlement:${label}`,
          requestId: `pa-proof:${prefix}:reconcile:${label}`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} ${label} reconcile`
    );
    assert.ok(reconciled.settlement);
    return {
      attemptId,
      eventId: event.event.id,
      settlementId: reconciled.settlement.id
    };
  }

  async function failAttempt(
    prefix: string,
    obligationId: string,
    amountMinor: number
  ) {
    const attempt = accepted<{
      readonly attempt: { readonly id: string };
    }>(
      await service.beginCollection(
        {
          obligationId,
          providerKey: 'proof-provider',
          idempotencyKey: `pa-proof:${prefix}:failed-attempt`,
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:failed-attempt`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} failed attempt`
    );
    const attemptId = attempt.attempt.id;
    const providerAttemptReference = `pa-proof:${prefix}:failed-attempt-ref`;
    accepted(
      await service.attachProviderAttemptReference(
        {
          attemptId,
          providerKey: 'proof-provider',
          providerAttemptReference,
          requestId: `pa-proof:${prefix}:failed-attempt-attach`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} failed attempt attach`
    );
    const event = accepted<{
      readonly event: { readonly id: string };
    }>(
      await service.recordProviderEvent(
        {
          providerKey: 'proof-provider',
          providerAttemptReference,
          providerEventReference: `pa-proof:${prefix}:failed-event`,
          eventKind: 'payment.result',
          payloadHash: 'b'.repeat(64),
          occurredAt: new Date('2026-08-28T10:01:03.123Z'),
          outcome: 'failed',
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:failed-event`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} failed event`
    );
    accepted(
      await service.reconcileCollection(
        {
          attemptId,
          providerEventId: event.event.id,
          outcome: 'failed',
          amountMinor,
          currency: 'PLN',
          requestId: `pa-proof:${prefix}:failed-reconcile`,
          correlationId: `pa-proof:${prefix}`
        },
        actor
      ),
      `${prefix} failed reconcile`
    );
    return attemptId;
  }

  async function auditsFor(requestId: string) {
    return await database
      .select()
      .from(paymentsTransitionAudits)
      .where(eq(paymentsTransitionAudits.requestId, requestId))
      .limit(2);
  }

  async function singleAudit(requestId: string, label: string) {
    const rows = await auditsFor(requestId);
    assert.equal(rows.length, 1, `${label}: one audit receipt`);
    return rows[0]!;
  }

  async function auditCount() {
    const rows = await database
      .select({ id: paymentsTransitionAudits.id })
      .from(paymentsTransitionAudits);
    return rows.length;
  }

  async function refundsFor(obligationId: string): Promise<RefundRow[]> {
    return await database
      .select({
        id: paymentsRefunds.id,
        settlementId: paymentsRefunds.settlementId,
        providerKey: paymentsRefunds.providerKey,
        amountMinor: paymentsRefunds.amountMinor,
        currency: paymentsRefunds.currency,
        state: paymentsRefunds.state,
        providerRefundReference: paymentsRefunds.providerRefundReference,
        requestId: paymentsRefunds.requestId,
        requestedAt: paymentsRefunds.requestedAt,
        updatedAt: paymentsRefunds.updatedAt
      })
      .from(paymentsRefunds)
      .innerJoin(
        paymentsSettlements,
        eq(paymentsSettlements.id, paymentsRefunds.settlementId)
      )
      .where(eq(paymentsSettlements.obligationId, obligationId))
      .orderBy(asc(paymentsRefunds.id));
  }

  /** An obligation's only refund, as an adjustment has to report it. */
  async function reported(
    obligationId: string,
    amountMinor: number,
    state: 'paid' | 'pending' | 'failed'
  ) {
    const refunds = await refundsFor(obligationId);
    assert.equal(refunds.length, 1);
    const [{ id }] = refunds as [RefundRow];
    return [{ refundId: id, amountMinor, state, attestedAbsentBefore: false }];
  }

  function receiptHash(request: PaymentPriceAdjustmentRequest) {
    const normalized = normalizePaymentPriceAdjustmentRequest(request);
    assert.ok(normalized, 'request must normalize');
    return createHash('sha256')
      .update(
        JSON.stringify({
          request: normalized,
          systemActorId: actor.systemActorId
        })
      )
      .digest('hex');
  }

  function makeRefundExecutor(
    readMode: () => ExecutionMode
  ): PaymentRefundExecutionContract {
    return Object.freeze({
      async executeRefund(
        input: Parameters<PaymentRefundExecutionContract['executeRefund']>[0]
      ) {
        const [refund] = await database
          .select()
          .from(paymentsRefunds)
          .where(eq(paymentsRefunds.id, input.refundId))
          .limit(1);
        if (!refund || refund.settlementId !== input.settlementId) {
          return Object.freeze({
            ok: false as const,
            code: 'conflict' as const
          });
        }
        const mode = readMode();
        if (mode === 'pending') {
          return Object.freeze({
            ok: false as const,
            code: 'pending' as const
          });
        }
        if (mode === 'no-provider') {
          return Object.freeze({
            ok: false as const,
            code: 'no-provider' as const
          });
        }
        if (mode === 'unavailable') {
          return Object.freeze({
            ok: false as const,
            code: 'unavailable' as const
          });
        }
        if (mode === 'failed') {
          const providerRefundReference = `pa-proof:fail-ref:${refund.id}`;
          const evidenceHash = 'e'.repeat(64);
          const completionRequestId = `pa-proof:fail-completion:${refund.id}`;
          const completionEvidenceHash = 'f'.repeat(64);
          const requestId = `pa-proof:fail:${refund.id}`;
          const fingerprint = createPaymentsRefundFailureFingerprint({
            refundId: refund.id,
            settlementId: refund.settlementId,
            providerKey: refund.providerKey,
            providerRefundReference,
            amountMinor: refund.amountMinor,
            currency: refund.currency,
            outcome: 'failed',
            evidenceHash,
            completionRequestId,
            completionEvidenceHash
          });
          assert.ok(repository.failRefund);
          const result = await repository.failRefund(
            {
              refundId: refund.id,
              settlementId: refund.settlementId,
              providerKey: refund.providerKey,
              providerRefundReference,
              amountMinor: refund.amountMinor,
              currency: refund.currency,
              outcome: 'failed',
              evidenceHash,
              completionRequestId,
              completionEvidenceHash
            },
            {
              action: PAYMENTS_REFUND_FAILURE_ACTION,
              entityType: 'payments_refund',
              entityId: refund.id,
              nextState: 'failed',
              requestId,
              requestHash: fingerprint,
              correlationId: input.correlationId,
              actor,
              at: new Date()
            }
          );
          assert.ok(
            result.kind === 'applied' || result.kind === 'replay',
            `fail refund: ${JSON.stringify(result)}`
          );
          return Object.freeze({ ok: false as const, code: 'failed' as const });
        }
        const providerRefundReference = `pa-proof:paid-ref:${refund.id}`;
        const evidenceHash = 'c'.repeat(64);
        const requestId = `pa-proof:complete:${refund.id}`;
        const fingerprint = createPaymentsRefundCompletionFingerprint({
          refundId: refund.id,
          settlementId: refund.settlementId,
          providerKey: refund.providerKey,
          providerRefundReference,
          amountMinor: refund.amountMinor,
          currency: refund.currency,
          evidenceHash
        });
        assert.ok(repository.completeRefund);
        const result = await repository.completeRefund(
          {
            refundId: refund.id,
            settlementId: refund.settlementId,
            providerKey: refund.providerKey,
            providerRefundReference,
            amountMinor: refund.amountMinor,
            currency: refund.currency,
            evidenceHash
          },
          {
            action: PAYMENTS_REFUND_COMPLETION_ACTION,
            entityType: 'payments_refund',
            entityId: refund.id,
            nextState: 'succeeded',
            requestId,
            requestHash: fingerprint,
            correlationId: input.correlationId,
            actor,
            at: new Date()
          }
        );
        assert.ok(
          result.kind === 'applied' || result.kind === 'replay',
          `complete refund: ${JSON.stringify(result)}`
        );
        return mode === 'unavailable-ended'
          ? Object.freeze({ ok: false as const, code: 'unavailable' as const })
          : Object.freeze({ ok: true as const });
      }
    });
  }

  // Lower an open balance.
  const lowerOpenId = await createObligation('lower-open', 1000);
  const lowerOpenRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(lowerOpenId)],
    change: { obligationId: lowerOpenId, nextAmountMinor: 700 },
    refundMinor: 0,
    correlationId: 'pa-proof:lower-open:apply'
  };
  const lowerOpenProof = expectApplied(
    await provider.applyPriceAdjustment(lowerOpenRequest),
    lowerOpenRequest,
    'lower open'
  );
  const lowerOpenRow = await obligationOf(lowerOpenId);
  assert.equal(lowerOpenRow.amountMinor, 700);
  assert.equal(lowerOpenRow.state, 'open');
  assert.equal(lowerOpenRow.settledMinor, 0);
  assert.equal(lowerOpenRow.lockVersion, 2);
  const lowerOpenReceipt = await singleAudit(
    `price-adjustment:${lowerOpenRequest.adjustmentId}`,
    'lower open receipt'
  );
  assert.equal(lowerOpenReceipt.action, 'payments.price-adjustment.apply');
  assert.equal(lowerOpenReceipt.entityType, 'payments_obligation');
  assert.equal(lowerOpenReceipt.entityId, lowerOpenId);
  assert.equal(lowerOpenReceipt.previousState, 'open');
  assert.equal(lowerOpenReceipt.nextState, 'open');
  assert.equal(lowerOpenReceipt.correlationId, lowerOpenRequest.correlationId);
  assert.equal(lowerOpenReceipt.actorKind, 'system');
  assert.equal(lowerOpenReceipt.actorReference, actor.systemActorId);
  assert.equal(lowerOpenReceipt.requestHash, receiptHash(lowerOpenRequest));
  assert.equal(
    lowerOpenReceipt.occurredAt.toISOString(),
    lowerOpenProof.appliedAt
  );

  // Lower a partly paid balance to exactly what was paid.
  const lowerPartialId = await createObligation('lower-partial', 1000);
  await settle('lower-partial', lowerPartialId, 400, 'paid');
  const lowerPartialBefore = await obligationOf(lowerPartialId);
  assert.equal(lowerPartialBefore.amountMinor, 1000);
  assert.equal(lowerPartialBefore.settledMinor, 400);
  assert.equal(lowerPartialBefore.state, 'partially-settled');
  const lowerPartialRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(lowerPartialId)],
    change: { obligationId: lowerPartialId, nextAmountMinor: 400 },
    refundMinor: 0,
    correlationId: 'pa-proof:lower-partial:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(lowerPartialRequest),
    lowerPartialRequest,
    'lower partly paid'
  );
  const lowerPartialAfter = await obligationOf(lowerPartialId);
  assert.equal(lowerPartialAfter.amountMinor, 400);
  assert.equal(lowerPartialAfter.settledMinor, 400);
  assert.equal(lowerPartialAfter.state, 'settled');
  assert.equal(
    lowerPartialAfter.lockVersion,
    lowerPartialBefore.lockVersion + 1
  );

  // Release an unpaid balance.
  const releaseId = await createObligation('release', 500);
  const releaseRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(releaseId)],
    change: { obligationId: releaseId, nextAmountMinor: null },
    refundMinor: 0,
    correlationId: 'pa-proof:release:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(releaseRequest),
    releaseRequest,
    'release unpaid'
  );
  const releaseRow = await obligationOf(releaseId);
  assert.equal(releaseRow.amountMinor, 500);
  assert.equal(releaseRow.settledMinor, 0);
  assert.equal(releaseRow.state, 'cancelled');
  assert.equal(releaseRow.lockVersion, 2);
  const releaseReceipt = await singleAudit(
    `price-adjustment:${releaseRequest.adjustmentId}`,
    'release receipt'
  );
  assert.equal(releaseReceipt.previousState, 'open');
  assert.equal(releaseReceipt.nextState, 'cancelled');

  // Raise an open balance.
  const raiseOpenId = await createObligation('raise-open', 500);
  const raiseOpenRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(raiseOpenId)],
    change: { obligationId: raiseOpenId, nextAmountMinor: 750 },
    refundMinor: 0,
    correlationId: 'pa-proof:raise-open:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(raiseOpenRequest),
    raiseOpenRequest,
    'raise open'
  );
  const raiseOpenRow = await obligationOf(raiseOpenId);
  assert.equal(raiseOpenRow.amountMinor, 750);
  assert.equal(raiseOpenRow.settledMinor, 0);
  assert.equal(raiseOpenRow.state, 'open');

  // Raise a settled balance, then settle the rest through the normal service.
  const raiseSettledId = await createObligation('raise-settled', 500);
  await settle('raise-settled', raiseSettledId, 500, 'full');
  const raiseSettledBefore = await obligationOf(raiseSettledId);
  assert.equal(raiseSettledBefore.state, 'settled');
  const raiseSettledRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(raiseSettledId)],
    change: { obligationId: raiseSettledId, nextAmountMinor: 800 },
    refundMinor: 0,
    correlationId: 'pa-proof:raise-settled:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(raiseSettledRequest),
    raiseSettledRequest,
    'raise settled'
  );
  const raiseSettledAfter = await obligationOf(raiseSettledId);
  assert.equal(raiseSettledAfter.amountMinor, 800);
  assert.equal(raiseSettledAfter.settledMinor, 500);
  assert.equal(raiseSettledAfter.state, 'partially-settled');
  await settle('raise-settled', raiseSettledId, 300, 'rest');
  const settledRest = await obligationOf(raiseSettledId);
  assert.equal(settledRest.amountMinor, 800);
  assert.equal(settledRest.settledMinor, 800);
  assert.equal(settledRest.state, 'settled');

  // Refund from the newest of two settlements, overflowing to the older one.
  const refundOverflowId = await createObligation('refund-overflow', 1000);
  const older = await settle('refund-overflow', refundOverflowId, 400, 'older');
  const newer = await settle('refund-overflow', refundOverflowId, 300, 'newer');
  const refundOverflowBefore = await obligationOf(refundOverflowId);
  assert.equal(refundOverflowBefore.settledMinor, 700);
  const refundOverflowRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(refundOverflowId)],
    change: null,
    refundMinor: 500,
    correlationId: 'pa-proof:refund-overflow:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(refundOverflowRequest),
    refundOverflowRequest,
    'refund overflow'
  );
  const refundOverflowApplied = await obligationOf(refundOverflowId);
  assert.equal(refundOverflowApplied.amountMinor, 1000);
  assert.equal(refundOverflowApplied.settledMinor, 700);
  assert.equal(refundOverflowApplied.refundedMinor, 0);
  assert.equal(refundOverflowApplied.state, 'partially-settled');
  assert.equal(
    refundOverflowApplied.lockVersion,
    refundOverflowBefore.lockVersion
  );
  const overflowRows = (await refundsFor(refundOverflowId)).filter((row) =>
    row.requestId.startsWith(
      `price-adjustment-refund:${refundOverflowRequest.adjustmentId}:`
    )
  );
  assert.equal(overflowRows.length, 2);
  const overflowBySettlement = new Map(
    overflowRows.map((row) => [row.settlementId, row] as const)
  );
  assert.equal(overflowBySettlement.get(newer.settlementId)?.amountMinor, 300);
  assert.equal(overflowBySettlement.get(older.settlementId)?.amountMinor, 200);
  for (const row of overflowRows) {
    assert.equal(row.state, 'requested');
    assert.equal(row.providerKey, 'proof-provider');
    assert.equal(row.currency, 'PLN');
    assert.equal(row.providerRefundReference, null);
    assert.equal(
      row.requestId,
      `price-adjustment-refund:${refundOverflowRequest.adjustmentId}:${row.settlementId}`
    );
    const refundAudit = await singleAudit(
      row.requestId,
      'refund reserve audit'
    );
    assert.equal(
      refundAudit.action,
      'payments.price-adjustment.refund.request'
    );
    assert.equal(refundAudit.entityType, 'payments_refund');
    assert.equal(refundAudit.entityId, row.id);
    assert.equal(refundAudit.previousState, null);
    assert.equal(refundAudit.nextState, 'requested');
    assert.equal(refundAudit.actorKind, 'system');
    assert.equal(refundAudit.actorReference, actor.systemActorId);
    assert.equal(
      refundAudit.correlationId,
      refundOverflowRequest.correlationId
    );
  }
  const overflowMode: ExecutionMode = 'paid';
  const overflowProvider = providerWith(makeRefundExecutor(() => overflowMode));
  const overflowAdvanced = await overflowProvider.advanceRefunds(
    refundOverflowRequest
  );
  assert.ok(overflowAdvanced.ok);
  assert.deepEqual(
    {
      ...overflowAdvanced,
      refunds: [...overflowAdvanced.refunds].sort((left, right) =>
        left.refundId < right.refundId ? -1 : 1
      )
    },
    {
      ok: true,
      state: 'paid',
      refundedMinor: 500,
      refunds: overflowRows.map(({ id, amountMinor }) => ({
        refundId: id,
        amountMinor,
        state: 'paid',
        attestedAbsentBefore: false
      }))
    }
  );
  const overflowPaid = await obligationOf(refundOverflowId);
  assert.equal(overflowPaid.settledMinor, 700);
  assert.equal(overflowPaid.refundedMinor, 500);
  const overflowPaidRows = (await refundsFor(refundOverflowId)).filter((row) =>
    row.requestId.startsWith(
      `price-adjustment-refund:${refundOverflowRequest.adjustmentId}:`
    )
  );
  assert.ok(
    overflowPaidRows.every(
      (row) => row.state === 'succeeded' && row.providerRefundReference !== null
    )
  );

  // Refuse more refund than was paid.
  const overRefundId = await createObligation('over-refund', 500);
  await settle('over-refund', overRefundId, 300, 'paid');
  const overRefundBefore = await obligationOf(overRefundId);
  const overRefundRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(overRefundId)],
    change: null,
    refundMinor: 301,
    correlationId: 'pa-proof:over-refund:apply'
  };
  expectCode(
    await provider.applyPriceAdjustment(overRefundRequest),
    'conflict',
    'refund above paid amount'
  );
  const overRefundAfter = await obligationOf(overRefundId);
  assert.deepEqual(overRefundAfter, overRefundBefore);
  await singleAudit(
    `price-adjustment:${overRefundRequest.adjustmentId}`,
    'refused refund'
  );
  assert.equal((await refundsFor(overRefundId)).length, 0);

  // Refuse while a collection attempt is in progress.
  const inProgressId = await createObligation('in-progress', 1000);
  const { attempt: openAttempt } = accepted<{
    readonly attempt: { readonly id: string };
  }>(
    await service.beginCollection(
      {
        obligationId: inProgressId,
        providerKey: 'proof-provider',
        idempotencyKey: 'pa-proof:in-progress:attempt',
        amountMinor: 1000,
        currency: 'PLN',
        requestId: 'pa-proof:in-progress:attempt',
        correlationId: 'pa-proof:in-progress'
      },
      actor
    ),
    'in-progress attempt'
  );
  const inProgressBefore = await obligationOf(inProgressId);
  const inProgressRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(inProgressId)],
    change: { obligationId: inProgressId, nextAmountMinor: 800 },
    refundMinor: 0,
    correlationId: 'pa-proof:in-progress:apply'
  };
  expectCode(
    await provider.applyPriceAdjustment(inProgressRequest),
    'payment-in-progress',
    'attempt in progress'
  );
  assert.deepEqual(await obligationOf(inProgressId), inProgressBefore);
  // The owner drops a refused adjustment, so a second attempt at it must not
  // go through once the guest has given up paying.
  await database
    .update(paymentsCollectionAttempts)
    .set({ state: 'cancelled' })
    .where(eq(paymentsCollectionAttempts.id, openAttempt.id));
  expectCode(
    await provider.applyPriceAdjustment(inProgressRequest),
    'payment-in-progress',
    'a refusal stands'
  );
  assert.deepEqual(await obligationOf(inProgressId), inProgressBefore);
  await singleAudit(
    `price-adjustment:${inProgressRequest.adjustmentId}`,
    'refused during a payment'
  );
  const afterwards = {
    ...inProgressRequest,
    adjustmentId: randomUUID(),
    correlationId: 'pa-proof:in-progress:again'
  };
  expectApplied(
    await provider.applyPriceAdjustment(afterwards),
    afterwards,
    'a new adjustment after the payment ended'
  );

  // Refuse after collection was stopped.
  const stoppedId = await createObligation('stopped', 1000);
  const stopProvider = createPaymentsCollectionStopProvider({
    database,
    systemActorId: actor.systemActorId
  });
  const stoppedBinding = await bindingOf(stoppedId);
  const stopped = await stopProvider.stopCollection({
    cancellationId: randomUUID(),
    bindings: [stoppedBinding],
    correlationId: 'pa-proof:stopped:stop'
  });
  assert.equal(stopped.ok, true, JSON.stringify(stopped));
  const stoppedRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [stoppedBinding],
    change: { obligationId: stoppedId, nextAmountMinor: 900 },
    refundMinor: 0,
    correlationId: 'pa-proof:stopped:apply'
  };
  expectCode(
    await provider.applyPriceAdjustment(stoppedRequest),
    'conflict',
    'collection stop blocks adjustment'
  );
  await singleAudit(
    `price-adjustment:${stoppedRequest.adjustmentId}`,
    'stopped collection'
  );

  // Replay returns the original proof after later adjustments and settlement.
  const replayId = await createObligation('replay', 1000);
  const replayRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(replayId)],
    change: { obligationId: replayId, nextAmountMinor: 800 },
    refundMinor: 0,
    correlationId: 'pa-proof:replay:first'
  };
  const replayFirst = await provider.applyPriceAdjustment(replayRequest);
  const replayProof = expectApplied(replayFirst, replayRequest, 'replay first');
  const laterRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(replayId)],
    change: { obligationId: replayId, nextAmountMinor: 700 },
    refundMinor: 0,
    correlationId: 'pa-proof:replay:later'
  };
  expectApplied(
    await provider.applyPriceAdjustment(laterRequest),
    laterRequest,
    'replay later adjustment'
  );
  await settle('replay', replayId, 100, 'after');
  const replayObligationBefore = await obligationOf(replayId);
  const replayAuditsBefore = await auditCount();
  const replay = await provider.applyPriceAdjustment(replayRequest);
  expectApplied(replay, replayRequest, 'replay after movement');
  assert.deepEqual(replay, replayFirst);
  assert.equal(replay.ok && replay.proof.appliedAt, replayProof.appliedAt);
  assert.deepEqual(await obligationOf(replayId), replayObligationBefore);
  assert.equal(await auditCount(), replayAuditsBefore);
  expectCode(
    await provider.applyPriceAdjustment({
      ...replayRequest,
      correlationId: 'pa-proof:replay:changed'
    }),
    'conflict',
    'replay changed correlation'
  );
  const otherActorProvider = createPaymentsPriceAdjustmentProvider({
    database,
    systemActorId: 'payments-runtime-verifier-other'
  });
  expectCode(
    await otherActorProvider.applyPriceAdjustment(replayRequest),
    'conflict',
    'replay changed actor'
  );
  assert.equal(await auditCount(), replayAuditsBefore);

  // Two concurrent identical requests write one receipt.
  const concurrentId = await createObligation('concurrent', 1000);
  const concurrentRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(concurrentId)],
    change: { obligationId: concurrentId, nextAmountMinor: 600 },
    refundMinor: 0,
    correlationId: 'pa-proof:concurrent:apply'
  };
  const concurrentResults = await Promise.all([
    provider.applyPriceAdjustment(concurrentRequest),
    provider.applyPriceAdjustment(concurrentRequest)
  ]);
  for (const [index, result] of concurrentResults.entries()) {
    expectApplied(result, concurrentRequest, `concurrent ${index}`);
  }
  assert.deepEqual(concurrentResults[0], concurrentResults[1]);
  const concurrentRow = await obligationOf(concurrentId);
  assert.equal(concurrentRow.amountMinor, 600);
  assert.equal(concurrentRow.state, 'open');
  assert.equal(concurrentRow.lockVersion, 2);
  assert.equal(
    (await auditsFor(`price-adjustment:${concurrentRequest.adjustmentId}`))
      .length,
    1
  );

  // Refund execution pending, then paid.
  const pendingPaidId = await createObligation('pending-paid', 1000);
  await settle('pending-paid', pendingPaidId, 400, 'paid');
  const pendingPaidRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(pendingPaidId)],
    change: null,
    refundMinor: 200,
    correlationId: 'pa-proof:pending-paid:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(pendingPaidRequest),
    pendingPaidRequest,
    'pending then paid apply'
  );
  assert.deepEqual(await provider.advanceRefunds(pendingPaidRequest), {
    ok: true,
    state: 'pending',
    refundedMinor: 0,
    refunds: await reported(pendingPaidId, 200, 'pending')
  });
  let pendingMode: ExecutionMode = 'pending';
  const pendingProvider = providerWith(makeRefundExecutor(() => pendingMode));
  assert.deepEqual(await pendingProvider.advanceRefunds(pendingPaidRequest), {
    ok: true,
    state: 'pending',
    refundedMinor: 0,
    refunds: await reported(pendingPaidId, 200, 'pending')
  });
  pendingMode = 'no-provider';
  assert.deepEqual(await pendingProvider.advanceRefunds(pendingPaidRequest), {
    ok: true,
    state: 'pending',
    refundedMinor: 0,
    refunds: await reported(pendingPaidId, 200, 'pending')
  });
  pendingMode = 'unavailable';
  const pendingUnavailable: PaymentPriceAdjustmentRefundResult =
    await pendingProvider.advanceRefunds(pendingPaidRequest);
  assert.deepEqual(pendingUnavailable, { ok: false, code: 'unavailable' });
  pendingMode = 'paid';
  assert.deepEqual(await pendingProvider.advanceRefunds(pendingPaidRequest), {
    ok: true,
    state: 'paid',
    refundedMinor: 200,
    refunds: await reported(pendingPaidId, 200, 'paid')
  });
  const pendingPaidAfter = await obligationOf(pendingPaidId);
  assert.equal(pendingPaidAfter.settledMinor, 400);
  assert.equal(pendingPaidAfter.refundedMinor, 200);
  assert.equal(pendingPaidAfter.state, 'partially-settled');

  // Refund execution failed.
  const failedRefundId = await createObligation('failed-refund', 1000);
  await settle('failed-refund', failedRefundId, 300, 'paid');
  const failedRefundRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(failedRefundId)],
    change: null,
    refundMinor: 150,
    correlationId: 'pa-proof:failed-refund:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(failedRefundRequest),
    failedRefundRequest,
    'failed refund apply'
  );
  const failedMode: ExecutionMode = 'failed';
  const failedProvider = providerWith(makeRefundExecutor(() => failedMode));
  assert.deepEqual(await failedProvider.advanceRefunds(failedRefundRequest), {
    ok: true,
    state: 'failed',
    refundedMinor: 0,
    refunds: await reported(failedRefundId, 150, 'failed')
  });
  const failedRefundAfter = await obligationOf(failedRefundId);
  assert.equal(failedRefundAfter.settledMinor, 300);
  assert.equal(failedRefundAfter.refundedMinor, 0);
  const failedRows = await refundsFor(failedRefundId);
  assert.equal(failedRows.length, 1);
  assert.equal(failedRows[0]?.state, 'failed');

  // An unavailable execution still reports once every refund row has ended.
  const endedId = await createObligation('unavailable-ended', 1000);
  await settle('unavailable-ended', endedId, 200, 'paid');
  const endedRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(endedId)],
    change: null,
    refundMinor: 100,
    correlationId: 'pa-proof:unavailable-ended:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(endedRequest),
    endedRequest,
    'unavailable ended apply'
  );
  const endedMode: ExecutionMode = 'unavailable-ended';
  const endedProvider = providerWith(makeRefundExecutor(() => endedMode));
  assert.deepEqual(await endedProvider.advanceRefunds(endedRequest), {
    ok: true,
    state: 'paid',
    refundedMinor: 100,
    refunds: await reported(endedId, 100, 'paid')
  });
  const endedAfter = await obligationOf(endedId);
  assert.equal(endedAfter.settledMinor, 200);
  assert.equal(endedAfter.refundedMinor, 100);

  // A failed attempt larger than a lowered amount keeps inspection and stop working.
  const loweredFailedId = await createObligation('lowered-failed', 1000);
  const failedAttemptId = await failAttempt(
    'lowered-failed',
    loweredFailedId,
    1000
  );
  const loweredRequest: PaymentPriceAdjustmentRequest = {
    adjustmentId: randomUUID(),
    bindings: [await bindingOf(loweredFailedId)],
    change: { obligationId: loweredFailedId, nextAmountMinor: 400 },
    refundMinor: 0,
    correlationId: 'pa-proof:lowered-failed:apply'
  };
  expectApplied(
    await provider.applyPriceAdjustment(loweredRequest),
    loweredRequest,
    'lower with failed attempt'
  );
  const [failedAttempt] = await database
    .select()
    .from(paymentsCollectionAttempts)
    .where(eq(paymentsCollectionAttempts.id, failedAttemptId))
    .limit(1);
  assert.equal(failedAttempt?.state, 'failed');
  assert.equal(failedAttempt?.amountMinor, 1000);
  const loweredBinding = await bindingOf(loweredFailedId);
  assert.equal(loweredBinding.amountMinor, 400);
  const inspection = createPaymentsCancellationInspectionProvider({ database });
  const inspected = await inspection.inspectCancellation({
    bindings: [loweredBinding],
    correlationId: 'pa-proof:inspect-larger-failed'
  });
  assert.equal(inspected.ok, true, JSON.stringify(inspected));
  if (!inspected.ok) throw new Error('Expected inspection snapshot.');
  const observation = inspected.snapshot.obligations[0];
  assert.ok(observation);
  assert.equal(observation.obligationId, loweredFailedId);
  assert.equal(observation.amountMinor, 400);
  assert.equal(observation.state, 'open');
  assert.equal(observation.settledMinor, 0);
  assert.equal(observation.unresolvedAttemptCount, 0);
  const loweredCancellationId = randomUUID();
  const loweredStopRequest = {
    cancellationId: loweredCancellationId,
    bindings: [loweredBinding],
    correlationId: 'pa-proof:stop-larger-failed'
  };
  const loweredStop = await stopProvider.stopCollection(loweredStopRequest);
  assert.equal(loweredStop.ok, true, JSON.stringify(loweredStop));
  if (!loweredStop.ok) throw new Error('Expected collection stop proof.');
  const resolutionProvider = createPaymentsCollectionResolutionProvider({
    database,
    systemActorId: actor.systemActorId,
    collectionStop: stopProvider,
    attemptResolution: Object.freeze({
      async resolveAttempt(
        request: Parameters<
          PaymentAttemptResolutionContract['resolveAttempt']
        >[0]
      ) {
        return Object.freeze({
          ok: true as const,
          proof: Object.freeze({
            ...request,
            outcome: 'closed' as const,
            providerSettlementReference: null
          })
        });
      }
    })
  });
  const resolved =
    await resolutionProvider.resolveCollection(loweredStopRequest);
  assert.equal(resolved.ok, true, JSON.stringify(resolved));

  console.log(
    'Payments price adjustment: ledger changes, refunds, replay, concurrency and lowered-attempt review passed.'
  );
}
