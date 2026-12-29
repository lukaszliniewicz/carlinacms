import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type {
  PaymentAttemptResolutionContract,
  PaymentPriceAdjustmentContract,
  PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
import type { BookingPriceAdjustmentChange } from '@carlinacms/module-booking/types';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingPaymentScheduleItems,
  bookingReservationAdjustments,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingCancellationPreflight } from '@carlinacms/module-booking/server/cancellation-preflight';
import { createBookingCancellationService } from '@carlinacms/module-booking/server/cancellation-requests';
import type { NormalizedBookingCommunicationDispatchConfiguration } from '@carlinacms/module-booking/server/communication-dispatch';
import { createBookingPaymentSettlementConsumer } from '@carlinacms/module-booking/server/payment-domain';
import type { createBookingPaymentRepository } from '@carlinacms/module-booking/server/payment-repository';
import {
  BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY,
  BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY,
  createBookingPriceAdjustmentHandlerRegistry,
  enqueueBookingPriceRefundNotice
} from '@carlinacms/module-booking/server/price-adjustment-delivery';
import { createBookingPriceAdjustmentService } from '@carlinacms/module-booking/server/price-adjustments';
import type { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCancellationCompletionProvider } from '@carlinacms/module-payments/server/cancellation-completion';
import { createPaymentsCancellationInspectionProvider } from '@carlinacms/module-payments/server/cancellation-inspection';
import { createPaymentsCollectionResolutionProvider } from '@carlinacms/module-payments/server/collection-resolution';
import { createPaymentsCollectionStopProvider } from '@carlinacms/module-payments/server/collection-stop';
import { createPaymentsPriceAdjustmentProvider } from '@carlinacms/module-payments/server/price-adjustment';
import { createPaymentsRefundCompletionService } from '@carlinacms/module-payments/server/refund-completion';
import { createPaymentsRefundDispatchService } from '@carlinacms/module-payments/server/refund-dispatch';
import { createPaymentsRefundFailureService } from '@carlinacms/module-payments/server/refund-failure';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  DurableWorkDeferral,
  type DurableOutboxJob,
  type DurableWorkHandlerContext
} from '@carlinacms/sveltekit/server/durable-work';

const system = Object.freeze({
  surface: 'system' as const,
  systemActorId: 'price-adjustment-proof'
});
const staff = Object.freeze({
  surface: 'admin' as const,
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1'
});
const PROVIDER = 'price-adjustment-provider';
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

function accepted<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): Extract<T, { readonly ok: true }> {
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(value)}`);
  return value as Extract<T, { readonly ok: true }>;
}

/**
 * Price adjustments across the real Booking and Payments ledgers: what the
 * guest owes, what is returned, recovery after a crash, and a cancellation
 * afterwards. Only the payment provider is simulated.
 */
export async function verifyBookingPriceAdjustments(options: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly admin: ReturnType<typeof createBookingAdminService>;
  readonly bookingPayments: ReturnType<typeof createBookingPaymentRepository>;
  readonly createFixture: (
    prefix: string,
    resourceId: string
  ) => Promise<{
    readonly holdId: string;
    readonly itemIds: readonly string[];
  }>;
}): Promise<void> {
  const { admin, bookingDatabase, bookingPayments, paymentsDatabase } = options;
  const repository = createPaymentsRepository({ database: paymentsDatabase });
  const ledger = createPaymentsService({ repository });
  const consumer = createBookingPaymentSettlementConsumer(bookingPayments);
  const systemActorId = system.systemActorId;

  // The bank answers every refund the way the running scenario needs it.
  let bank: 'pays' | 'waits' | 'refuses' | 'silent' = 'pays';
  const dispatch = createPaymentsRefundDispatchService({
    repository,
    systemActorId
  });
  const completion = createPaymentsRefundCompletionService({
    repository,
    systemActorId
  });
  const refusal = createPaymentsRefundFailureService({
    repository,
    systemActorId
  });
  const refundExecution: PaymentRefundExecutionContract = {
    async executeRefund(input) {
      const [refund] = await paymentsDatabase
        .select()
        .from(paymentsRefunds)
        .where(eq(paymentsRefunds.id, input.refundId));
      assert.ok(refund);
      accepted(
        await dispatch.claimRefundDispatch({
          refundId: refund.id,
          settlementId: refund.settlementId,
          providerKey: refund.providerKey,
          executionScope: 'price-adjustment-proof-v1',
          requestId: `price-proof-dispatch:${refund.id}`,
          correlationId: input.correlationId
        }),
        'refund dispatch'
      );
      if (bank === 'waits') return { ok: false, code: 'pending' };
      if (bank === 'silent') return { ok: false, code: 'unavailable' };
      const evidence = {
        refundId: refund.id,
        settlementId: refund.settlementId,
        providerKey: refund.providerKey,
        providerRefundReference: `price-proof-refund:${refund.id}`,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
        correlationId: input.correlationId
      };
      const completed = {
        evidenceHash: digest(`paid:${refund.id}`),
        requestId: `price-proof-paid:${refund.id}`
      };
      if (bank === 'refuses') {
        accepted(
          await refusal.failRefund({
            ...evidence,
            outcome: 'failed',
            evidenceHash: digest(`refused:${refund.id}`),
            completionRequestId: completed.requestId,
            completionEvidenceHash: completed.evidenceHash,
            requestId: `price-proof-refused:${refund.id}`
          }),
          'refund failure'
        );
        return { ok: false, code: 'failed' };
      }
      accepted(
        await completion.completeRefund({
          ...evidence,
          ...completed
        }),
        'refund completion'
      );
      return { ok: true };
    }
  };
  const payments = createPaymentsPriceAdjustmentProvider({
    database: paymentsDatabase,
    systemActorId,
    refundExecution
  });
  const serviceWith = (provider: PaymentPriceAdjustmentContract) =>
    createBookingPriceAdjustmentService({
      database: bookingDatabase,
      payments: provider,
      onRefundFailed: enqueueBookingPriceRefundNotice
    });
  const prices = serviceWith(payments);
  const sent: { readonly to: string; readonly text: string }[] = [];
  const handlers = createBookingPriceAdjustmentHandlerRegistry({
    database: bookingDatabase,
    service: prices,
    communication: {
      internalRecipient: 'staff@example.test',
      internalLocale: 'en',
      messageIdDomain: 'example.test'
    } as NormalizedBookingCommunicationDispatchConfiguration,
    mailDelivery: {
      async sendTransactional(message) {
        sent.push(message as never);
        return undefined as never;
      }
    }
  });

  async function work(handlerKey: string, deduplicationKey: string) {
    const [job] = await bookingDatabase
      .select()
      .from(durableOutboxJobs)
      .where(eq(durableOutboxJobs.deduplicationKey, deduplicationKey));
    assert.ok(job, `${deduplicationKey} is queued`);
    const handler = handlers[handlerKey];
    assert.ok(handler);
    return handler({
      job: {
        ...job,
        status: 'processing',
        leaseOwner: 'price-proof',
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000)
      } as DurableOutboxJob,
      async renewLease() {}
    } as DurableWorkHandlerContext);
  }
  const resume = (id: string) =>
    work(
      BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY,
      `booking:price-adjustment:${id}`
    );

  async function collect(itemId: string, amountMinor?: number) {
    const [item] = await bookingDatabase
      .select()
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.id, itemId));
    assert.ok(item?.obligationId);
    const due = amountMinor ?? item.amountMinor - item.settledAmountMinor;
    const correlationId = `price-proof:${randomUUID()}`;
    const ids = () => ({ requestId: randomUUID(), correlationId });
    const reference = `price-proof-attempt:${randomUUID()}`;
    const { attempt } = accepted(
      await ledger.beginCollection(
        {
          obligationId: item.obligationId,
          providerKey: PROVIDER,
          idempotencyKey: randomUUID(),
          amountMinor: due,
          currency: 'PLN',
          ...ids()
        },
        system
      ),
      'collection'
    ).data;
    accepted(
      await ledger.attachProviderAttemptReference(
        {
          attemptId: attempt.id,
          providerKey: PROVIDER,
          providerAttemptReference: reference,
          ...ids()
        },
        system
      ),
      'attempt reference'
    );
    const paid = {
      /** Payments takes the money; Booking hears of it with `deliver`. */
      async pay() {
        const { event } = accepted(
          await ledger.recordProviderEvent(
            {
              providerKey: PROVIDER,
              providerAttemptReference: reference,
              providerEventReference: `price-proof-event:${randomUUID()}`,
              eventKind: 'payment-settled',
              payloadHash: digest(attempt.id),
              occurredAt: new Date(),
              outcome: 'settled',
              amountMinor: due,
              currency: 'PLN',
              ...ids()
            },
            system
          ),
          'provider event'
        ).data;
        accepted(
          await ledger.reconcileCollection(
            {
              attemptId: attempt.id,
              providerEventId: event.id,
              outcome: 'settled',
              providerSettlementReference: `price-proof-settlement:${randomUUID()}`,
              amountMinor: due,
              currency: 'PLN',
              ...ids()
            },
            system
          ),
          'reconciliation'
        );
        const [settlement] = await paymentsDatabase
          .select()
          .from(paymentsSettlements)
          .where(eq(paymentsSettlements.attemptId, attempt.id));
        assert.ok(settlement);
        return {
          deliver: () =>
            consumer.consumeSettlement({
              settlementId: settlement.id,
              obligationId: settlement.obligationId,
              amountMinor: settlement.amountMinor,
              currency: settlement.currency,
              settledAt: settlement.settledAt.toISOString(),
              idempotencyKey: `payments-settlement:${settlement.id}`,
              correlationId
            })
        };
      },
      async settle() {
        const { deliver } = await paid.pay();
        const consumed = await deliver();
        assert.equal(consumed.ok, true, 'the settlement reaches Booking');
      }
    };
    return paid;
  }

  /** Two nights for two at 250.00, 200.00 of it as a deposit. */
  async function stay(label: string, paidInFull: boolean) {
    const prefix = `price-${label}-${randomUUID().slice(0, 8)}`;
    const command = () => [randomUUID(), staff] as const;
    const resource = accepted(
      await admin.createResource(
        {
          code: prefix,
          label: 'Price adjustment proof',
          timezone: 'Europe/Warsaw',
          currency: 'PLN'
        },
        ...command()
      ),
      'resource'
    ).data;
    const draft = accepted(
      await admin.createPricingPlanDraft(
        { resourceId: resource.id, label: 'Price proof', currency: 'PLN' },
        ...command()
      ),
      'pricing'
    ).data;
    const rules = accepted(
      await admin.replacePricingPlanRules(
        {
          planId: draft.id,
          lockVersion: draft.version,
          rules: [
            { kind: 'nightly-base', priority: 0, rateMinor: 25_000 },
            {
              kind: 'occupancy-surcharge',
              priority: 0,
              basis: 'per-night',
              includedGuests: 2,
              amountMinor: 5_000
            }
          ]
        },
        ...command()
      ),
      'rules'
    ).data;
    accepted(
      await admin.publishPricingPlan(
        { planId: draft.id, lockVersion: rules.version },
        ...command()
      ),
      'pricing publication'
    );
    const policy = accepted(
      await admin.createReservationPolicyDraft(
        {
          resourceId: resource.id,
          label: 'Half back',
          deposit: {
            mode: 'fixed-minor',
            amountMinor: 20_000,
            dueWithinHours: 48
          },
          balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 14 },
          cancellation: {
            mode: 'tiered',
            refundBasis: 'amount-paid',
            tiers: [{ minimumDaysBeforeArrival: 0, refundBasisPoints: 5_000 }]
          }
        },
        ...command()
      ),
      'policy'
    ).data;
    accepted(
      await admin.publishReservationPolicy(
        { policyId: policy.id, lockVersion: policy.lockVersion },
        ...command()
      ),
      'policy publication'
    );
    const fixture = await options.createFixture(prefix, resource.id);
    for (const itemId of fixture.itemIds)
      assert.equal(
        (await bookingPayments.provisionAndBindObligation(itemId)).kind,
        'bound'
      );
    const items = await bookingDatabase
      .select()
      .from(bookingPaymentScheduleItems)
      .where(eq(bookingPaymentScheduleItems.id, fixture.itemIds[0]!))
      .then(([first]) =>
        bookingDatabase
          .select()
          .from(bookingPaymentScheduleItems)
          .where(eq(bookingPaymentScheduleItems.scheduleId, first!.scheduleId))
          .orderBy(asc(bookingPaymentScheduleItems.position))
      );
    const [deposit, balance] = items;
    assert.ok(deposit && balance);
    assert.deepEqual(
      items.map((item) => item.amountMinor),
      [20_000, 30_000]
    );
    await (await collect(deposit.id)).settle();
    if (paidInFull) await (await collect(balance.id)).settle();
    const [reservation] = await bookingDatabase
      .select()
      .from(bookingReservations)
      .where(eq(bookingReservations.paymentHoldId, fixture.holdId));
    assert.equal(reservation?.state, 'confirmed');
    const reservationId = reservation!.id;

    return {
      reservationId,
      balanceId: balance.id,
      scheduleId: balance.scheduleId,
      async price() {
        return accepted(await prices.read(reservationId), 'price').data;
      },
      /** Preview and adjust exactly as staff do. */
      async adjust(
        change: BookingPriceAdjustmentChange,
        service = prices,
        requestId: string = randomUUID()
      ) {
        const preview = accepted(
          await prices.preview({ reservationId, change }),
          'preview'
        ).data;
        return service.adjust(
          {
            reservationId,
            change,
            reason: 'Agreed by phone',
            reviewedTotalMinor: preview.totalMinor,
            reviewedRefundMinor: preview.payments?.refundMinor ?? 0,
            requestId
          },
          staff
        );
      },
      async balance() {
        const [item] = await bookingDatabase
          .select()
          .from(bookingPaymentScheduleItems)
          .where(eq(bookingPaymentScheduleItems.id, balance.id));
        const [obligation] = await paymentsDatabase
          .select()
          .from(paymentsObligations)
          .where(eq(paymentsObligations.id, balance.obligationId!));
        assert.ok(item && obligation);
        // Both ledgers always ask for the same amount.
        assert.equal(item.amountMinor, obligation.amountMinor);
        assert.equal(item.settledAmountMinor, obligation.settledMinor);
        // The job that created a payment can run again after its price changed.
        for (const { id } of items)
          assert.equal(
            (await bookingPayments.provisionAndBindObligation(id)).kind,
            'replayed'
          );
        return {
          amount: item.amountMinor,
          adjusted: item.adjustedMinor,
          item: item.state,
          obligation: obligation.state
        };
      }
    };
  }

  const inspection = createPaymentsCancellationInspectionProvider({
    database: paymentsDatabase
  });
  const preflight = createBookingCancellationPreflight({
    database: bookingDatabase,
    payments: inspection
  });
  const review = (reservationId: string) =>
    preflight({
      reservationId,
      expectedVersion: 1,
      correlationId: `price-proof-review:${reservationId}`
    });

  const stop = createPaymentsCollectionStopProvider({
    database: paymentsDatabase,
    systemActorId
  });
  const attemptResolution: PaymentAttemptResolutionContract = {
    async resolveAttempt(request) {
      const [settlement] = await paymentsDatabase
        .select()
        .from(paymentsSettlements)
        .where(eq(paymentsSettlements.attemptId, request.attemptId));
      return settlement
        ? {
            ok: true,
            proof: {
              ...request,
              outcome: 'settled',
              providerSettlementReference:
                settlement.providerSettlementReference
            }
          }
        : { ok: false, code: 'conflict' };
    }
  };
  const collectionResolution = createPaymentsCollectionResolutionProvider({
    database: paymentsDatabase,
    systemActorId,
    collectionStop: stop,
    attemptResolution
  });
  const cancellation = createBookingCancellationService({
    database: bookingDatabase,
    collectionStop: stop,
    collectionResolution,
    cancellationCompletion: createPaymentsCancellationCompletionProvider({
      database: paymentsDatabase,
      systemActorId,
      collectionResolution,
      refundExecution
    })
  });
  /** Cancel at half the price paid; what the guest got back altogether. */
  async function cancelled(guest: Awaited<ReturnType<typeof stay>>) {
    const requested = accepted(
      await cancellation.requestCancellation(
        {
          reservationId: guest.reservationId,
          expectedVersion: 1,
          requestId: randomUUID(),
          correlationId: `price-proof-cancel:${randomUUID()}`,
          reviewedRefundBasisPoints: 5_000
        },
        staff
      ),
      'cancellation request'
    ).value;
    assert.equal((await guest.price()).blockedBy, 'cancelled');
    assert.equal(
      accepted(
        await cancellation.advanceCancellation(requested.id),
        'cancellation'
      ).value.state,
      'completed'
    );
    const refunds = await paymentsDatabase
      .select({
        amountMinor: paymentsRefunds.amountMinor,
        state: paymentsRefunds.state
      })
      .from(paymentsRefunds)
      .innerJoin(
        paymentsSettlements,
        eq(paymentsSettlements.id, paymentsRefunds.settlementId)
      )
      .innerJoin(
        bookingPaymentScheduleItems,
        eq(
          bookingPaymentScheduleItems.obligationId,
          paymentsSettlements.obligationId
        )
      )
      .where(eq(bookingPaymentScheduleItems.scheduleId, guest.scheduleId));
    return refunds
      .filter((row) => row.state === 'succeeded')
      .reduce((total, row) => total + row.amountMinor, 0);
  }

  // Only the deposit is paid: changes move the balance, then reach the deposit.
  {
    const guest = await stay('deposit', false);
    assert.deepEqual((await guest.price()).payments, {
      paidMinor: 20_000,
      refundedMinor: 0,
      outstandingMinor: 30_000
    });
    const requestId = randomUUID();
    const discount = { kind: 'discount', basisPoints: 1_000 } as const;
    const first = accepted(
      await guest.adjust(discount, prices, requestId),
      'ten per cent off'
    );
    assert.equal(first.replayed, false);
    assert.equal(first.data.totalMinor, 45_000);
    assert.equal(first.data.payments?.outstandingMinor, 25_000);
    assert.equal(first.data.adjustments[0]?.state, 'applied');
    assert.deepEqual(await guest.balance(), {
      amount: 25_000,
      adjusted: -5_000,
      item: 'bound',
      obligation: 'open'
    });
    const command = {
      reservationId: guest.reservationId,
      change: discount,
      reason: 'Agreed by phone',
      reviewedTotalMinor: 45_000,
      reviewedRefundMinor: 0,
      requestId
    };
    assert.equal(
      accepted(await prices.adjust(command, staff), 'replay').replayed,
      true
    );
    const reused = await prices.adjust({ ...command, reason: 'Other' }, staff);
    assert.equal(!reused.ok && reused.reason, 'request-reused');
    const stale = await prices.adjust(
      { ...command, requestId: randomUUID() },
      staff
    );
    assert.equal(!stale.ok && stale.reason, 'preview-outdated');
    assert.equal((await guest.price()).adjustments.length, 1);

    const larger = accepted(
      await guest.adjust({ kind: 'guests', adults: 4, children: 0, pets: 0 }),
      'two more guests'
    ).data;
    assert.equal(larger.totalMinor, 65_000, 'two guests, two nights, 50.00');
    assert.equal(larger.adults, 4);
    assert.equal(larger.payments?.outstandingMinor, 45_000);

    bank = 'waits';
    const waived = accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 50_000 }),
      'more off than is still owed'
    ).data;
    assert.equal(waived.totalMinor, 15_000);
    assert.equal(waived.payments?.outstandingMinor, 0);
    const last = waived.adjustments.at(-1);
    assert.equal(last?.refundState, 'pending');
    assert.equal(last?.refundMinor, 5_000);
    assert.deepEqual(await guest.balance(), {
      amount: 45_000,
      adjusted: 15_000,
      item: 'bound-expired',
      obligation: 'cancelled'
    });
    assert.deepEqual(await review(guest.reservationId), {
      ok: false,
      code: 'price-adjustment-pending'
    });
    assert.ok((await resume(last!.id)) instanceof DurableWorkDeferral);
    bank = 'pays';
    assert.equal(await resume(last!.id), undefined);
    const settled = await guest.price();
    assert.equal(settled.payments?.refundedMinor, 5_000);
    assert.equal(settled.adjustments.at(-1)?.refundState, 'paid');
    const raised = await prices.preview({
      reservationId: guest.reservationId,
      change: { kind: 'charge', amountMinor: 1_000 }
    });
    assert.equal(!raised.ok && raised.reason, 'payment-released');
    // Half of the 150.00 the guest has paid in the end.
    const reviewed = await review(guest.reservationId);
    assert.equal(
      reviewed.ok && reviewed.indicatedAdditionalRefundMinor,
      7_500,
      JSON.stringify(reviewed)
    );
  }

  // Everything is paid: a charge reopens the balance, a discount pays back.
  {
    const guest = await stay('paid', true);
    const charged = accepted(
      await guest.adjust({ kind: 'charge', amountMinor: 4_000 }),
      'late charge'
    ).data;
    assert.equal(charged.payments?.outstandingMinor, 4_000);
    assert.deepEqual(await guest.balance(), {
      amount: 34_000,
      adjusted: 4_000,
      item: 'partial',
      obligation: 'partially-settled'
    });

    const paying = await collect(guest.balanceId);
    const during = await guest.adjust({ kind: 'charge', amountMinor: 500 });
    assert.equal(!during.ok && during.reason, 'payment-in-progress');
    const untouched = await guest.price();
    assert.equal(untouched.totalMinor, 54_000);
    assert.equal(untouched.adjustments.at(-1)?.state, 'rejected');
    assert.equal(untouched.blockedBy, undefined);
    await paying.settle();
    assert.equal((await guest.balance()).item, 'settled');

    const returned = accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 14_000 }),
      'discount after payment'
    ).data;
    assert.equal(returned.totalMinor, 40_000);
    assert.deepEqual(returned.payments, {
      paidMinor: 54_000,
      refundedMinor: 14_000,
      outstandingMinor: 0
    });
    assert.equal(returned.adjustments.at(-1)?.refundState, 'paid');

    const reviewed = await review(guest.reservationId);
    assert.equal(
      reviewed.ok && reviewed.indicatedAdditionalRefundMinor,
      20_000,
      'half of the 400.00 the stay cost in the end'
    );
    assert.equal(
      await cancelled(guest),
      34_000,
      '140.00 for the discount and 200.00 for the cancellation'
    );
    assert.equal((await guest.price()).reservationState, 'cancelled');
  }

  // Payments applied the change and the request died before Booking noted it.
  {
    const guest = await stay('crash', false);
    const dying = serviceWith({
      ...payments,
      async applyPriceAdjustment(request) {
        await payments.applyPriceAdjustment(request);
        throw new Error('the process ends here');
      }
    });
    const interrupted = accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 3_000 }, dying),
      'interrupted adjustment'
    ).data;
    const own = interrupted.adjustments[0]!;
    assert.equal(own.state, 'pending');
    assert.equal(interrupted.blockedBy, 'adjustment-pending');
    const second = await prices.preview({
      reservationId: guest.reservationId,
      change: { kind: 'charge', amountMinor: 1 }
    });
    assert.equal(!second.ok && second.reason, 'adjustment-pending');
    await Promise.all([resume(own.id), resume(own.id)]);
    await resume(own.id);
    assert.deepEqual(await guest.balance(), {
      amount: 27_000,
      adjusted: -3_000,
      item: 'bound',
      obligation: 'open'
    });
    const audits = await bookingDatabase
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, own.id));
    assert.deepEqual(
      audits.map((row) => (row.payload as { outcome: string }).outcome).sort(),
      ['applied', 'requested'],
      'finishing it twice records it once'
    );
    assert.ok(
      audits.every((row) => !JSON.stringify(row.payload).includes('phone')),
      'the reason stays out of the audit'
    );
  }

  // The guest pays a raised price before Booking has noted that it was raised.
  {
    const guest = await stay('early', true);
    const interrupted = accepted(
      await guest.adjust(
        { kind: 'charge', amountMinor: 4_000 },
        serviceWith({
          ...payments,
          async applyPriceAdjustment(request) {
            await payments.applyPriceAdjustment(request);
            throw new Error('the process ends here');
          }
        })
      ),
      'interrupted charge'
    ).data;
    assert.equal(interrupted.adjustments[0]?.state, 'pending');
    const { deliver } = await (await collect(guest.balanceId, 4_000)).pay();
    const early = await deliver();
    assert.equal(!early.ok && early.error.retryable, true, 'asked again later');
    await resume(interrupted.adjustments[0]!.id);
    assert.equal((await deliver()).ok, true);
    assert.deepEqual(await guest.balance(), {
      amount: 34_000,
      adjusted: 4_000,
      item: 'settled',
      obligation: 'settled'
    });
    assert.equal((await guest.price()).payments?.outstandingMinor, 0);
  }

  // Two operators act on the same preview: one change is made.
  {
    const guest = await stay('race', false);
    const change = { kind: 'charge', amountMinor: 700 } as const;
    const both = () =>
      prices.adjust(
        {
          reservationId: guest.reservationId,
          change,
          reason: 'Agreed by phone',
          reviewedTotalMinor: 50_700,
          reviewedRefundMinor: 0,
          requestId: randomUUID()
        },
        staff
      );
    const outcomes = await Promise.all([both(), both()]);
    assert.equal(outcomes.filter((result) => result.ok).length, 1);
    const price = await guest.price();
    assert.equal(price.totalMinor, 50_700);
    assert.equal((await guest.balance()).amount, 30_700);
    assert.equal(price.adjustments.length, 1);
  }

  // The bank refuses the refund: staff are told, and the price stays lowered.
  {
    const guest = await stay('refused', true);
    bank = 'refuses';
    const failed = accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 2_000 }),
      'refused refund'
    ).data;
    bank = 'pays';
    const own = failed.adjustments[0]!;
    assert.equal(own.refundState, 'failed');
    assert.equal(failed.totalMinor, 48_000);
    assert.equal(failed.payments?.refundedMinor, 0);
    await work(
      BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY,
      `booking:price-refund-failure:${own.id}`
    );
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, 'staff@example.test');
    assert.match(sent[0]!.text, /PLN\s*20\.00/u);
    assert.doesNotMatch(sent[0]!.text, /cancel/iu);
    // Staff return the 20.00 themselves, so the cancellation neither refunds
    // it again nor takes it for a payment: half of 480.00 is due.
    const reviewed = await review(guest.reservationId);
    assert.ok(reviewed.ok);
    assert.equal(reviewed.failedPriceRefundMinor, 2_000);
    assert.equal(reviewed.indicatedAdditionalRefundMinor, 24_000);
    assert.equal(await cancelled(guest), 24_000);
  }

  // Nobody can say what became of a refund: the site keeps asking, and staff
  // hear about it after a day.
  {
    const guest = await stay('silent', true);
    bank = 'silent';
    const own = accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 2_000 }),
      'unanswered refund'
    ).data.adjustments[0]!;
    assert.equal(own.state, 'applied');
    assert.equal(own.refundState, 'pending');
    const notice = `booking:price-refund-unconfirmed:${own.id}`;
    const queued = () =>
      bookingDatabase
        .select()
        .from(durableOutboxJobs)
        .where(eq(durableOutboxJobs.deduplicationKey, notice));
    assert.ok((await resume(own.id)) instanceof DurableWorkDeferral);
    assert.equal((await queued()).length, 0);
    await bookingDatabase
      .update(bookingReservationAdjustments)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60_000) })
      .where(eq(bookingReservationAdjustments.id, own.id));
    assert.ok((await resume(own.id)) instanceof DurableWorkDeferral);
    assert.ok((await resume(own.id)) instanceof DurableWorkDeferral);
    assert.equal((await queued()).length, 1);
    await work(BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY, notice);
    assert.equal(sent.length, 2);
    assert.match(sent[1]!.text, /has not confirmed/u);
    assert.match(sent[1]!.text, /PLN\s*20\.00/u);
    bank = 'pays';
    assert.equal(await resume(own.id), undefined);
    assert.equal((await guest.price()).adjustments[0]?.refundState, 'paid');
    await work(BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY, notice);
    assert.equal(sent.length, 2, 'nothing left to report');
  }

  const unfinished = await bookingDatabase
    .select()
    .from(bookingReservationAdjustments)
    .where(eq(bookingReservationAdjustments.state, 'pending'));
  assert.equal(unfinished.length, 0);
  console.log('Booking price adjustments: ledger, refund and recovery passed.');
}
