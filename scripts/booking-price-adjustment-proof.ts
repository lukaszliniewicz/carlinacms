import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { asc, eq, isNull, like } from 'drizzle-orm';
import type {
  PaymentAttemptResolutionContract,
  PaymentPriceAdjustmentContract,
  PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
import type {
  BookingPriceAdjustmentChange,
  BookingPriceTarget
} from '@carlinacms/module-booking/types';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingCommunicationDispatches,
  bookingPaymentHolds,
  bookingPaymentScheduleItems,
  bookingReservationAdjustments,
  bookingReservationIntakes,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingCancellationPreflight } from '@carlinacms/module-booking/server/cancellation-preflight';
import { createBookingCancellationService } from '@carlinacms/module-booking/server/cancellation-requests';
import type { NormalizedBookingCommunicationDispatchConfiguration } from '@carlinacms/module-booking/server/communication-dispatch';
import { createBookingPaymentSettlementConsumer } from '@carlinacms/module-booking/server/payment-domain';
import { createBookingPaymentRepository } from '@carlinacms/module-booking/server/payment-repository';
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

import { verifyLostBookingRefunds } from './booking-lost-refund-proof';

const system = Object.freeze({
  surface: 'system' as const,
  systemActorId: 'price-adjustment-proof'
});
const staff = Object.freeze({
  surface: 'admin' as const,
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1'
});
const PROVIDER = 'stripe';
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
    readonly intakeId: string;
    readonly itemIds: readonly string[];
  }>;
  /** Let every payment hold run out. */
  readonly expireHolds: () => Promise<number>;
}): Promise<void> {
  const { admin, bookingDatabase, bookingPayments, paymentsDatabase } = options;
  const repository = createPaymentsRepository({ database: paymentsDatabase });
  const ledger = createPaymentsService({ repository });
  const mail = {
    internalRecipient: 'staff@example.test',
    internalLocale: 'en',
    messageIdDomain: 'example.test',
    retentionDays: 30
  } as const satisfies NormalizedBookingCommunicationDispatchConfiguration;
  /** The terms that confirmation emails state. */
  const confirmations: (object | undefined)[] = [];
  const consumer = createBookingPaymentSettlementConsumer(
    createBookingPaymentRepository(bookingDatabase, {
      communication: mail,
      communicationPresentation({ commercialTerms, recipientKind }) {
        if (recipientKind === 'guest') confirmations.push(commercialTerms);
        return undefined;
      }
    })
  );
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
      onRefundFailed: (tx, row, now, change) =>
        enqueueBookingPriceRefundNotice(tx, row, now, 'failure', change),
      onRefundFound: (tx, row, now, change) =>
        enqueueBookingPriceRefundNotice(tx, row, now, 'found', change)
    });
  const prices = serviceWith(payments);
  const sent: { readonly to: string; readonly text: string }[] = [];
  const handlers = createBookingPriceAdjustmentHandlerRegistry({
    database: bookingDatabase,
    service: prices,
    communication: mail,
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
    const reference = `cs_test_${randomUUID().replaceAll('-', '')}`;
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
              providerSettlementReference: `pi_test_${randomUUID().replaceAll('-', '')}`,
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

  /** Two nights for two at 250.00, 200.00 of it as a deposit still to pay. */
  async function booked(label: string) {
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
    const { intakeId } = fixture;
    let target: BookingPriceTarget = { intakeId };

    return {
      intakeId,
      holdId: fixture.holdId,
      depositId: deposit.id,
      balanceId: balance.id,
      scheduleId: balance.scheduleId,
      /** The deposit has arrived, so there is a reservation. */
      async confirmed() {
        const [reservation] = await bookingDatabase
          .select()
          .from(bookingReservations)
          .where(eq(bookingReservations.paymentHoldId, fixture.holdId));
        assert.equal(reservation?.state, 'confirmed');
        const reservationId = reservation!.id;
        target = { reservationId };
        return reservationId;
      },
      async price() {
        return accepted(await prices.read(target), 'price').data;
      },
      /** Preview and adjust exactly as staff do. */
      async adjust(
        change: BookingPriceAdjustmentChange,
        service = prices,
        requestId: string = randomUUID()
      ) {
        const preview = accepted(
          await prices.preview({ ...target, change }),
          'preview'
        ).data;
        return service.adjust(
          {
            ...target,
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

  /** The same stay once its deposit, or all of it, has been paid. */
  async function stay(label: string, paidInFull: boolean) {
    const guest = await booked(label);
    await (await collect(guest.depositId)).settle();
    const reservationId = await guest.confirmed();
    if (paidInFull) await (await collect(guest.balanceId)).settle();
    return { ...guest, reservationId };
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
    communication: mail,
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

  /** The only email that says which of a price change's refunds failed. */
  async function failureNoticeOf(adjustmentId: string) {
    const refunds = await paymentsDatabase
      .select({ id: paymentsRefunds.id })
      .from(paymentsRefunds)
      .where(
        like(
          paymentsRefunds.requestId,
          `price-adjustment-refund:${adjustmentId}:%`
        )
      );
    assert.equal(refunds.length, 1);
    return `booking:price-refund-failure:${refunds[0]!.id}`;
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
      await failureNoticeOf(own.id)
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

  // Nothing is paid yet: what is due later changes, the deposit does not, and
  // the reservation starts with the price agreed by then.
  {
    const guest = await booked('waiting');
    const { intakeId } = guest;
    const before = await guest.price();
    assert.equal(before.reservationId, null);
    assert.equal(before.intakeId, intakeId);
    assert.equal(before.reservationState, 'awaiting-payment');
    assert.equal(before.payments?.outstandingMinor, 50_000);
    accepted(
      await guest.adjust({ kind: 'discount', basisPoints: 1_000 }),
      'discount before the deposit'
    );
    const larger = accepted(
      await guest.adjust({ kind: 'guests', adults: 3, children: 1, pets: 0 }),
      'two more guests before the deposit'
    ).data;
    assert.equal(larger.totalMinor, 65_000);
    assert.deepEqual(await guest.balance(), {
      amount: 45_000,
      adjusted: 15_000,
      item: 'bound',
      obligation: 'open'
    });
    const [listed] = accepted(await prices.awaiting({}), 'waiting').data.filter(
      (booking) => booking.intakeId === intakeId
    );
    assert.ok(listed);
    assert.equal(listed.totalMinor, 65_000);
    assert.equal(listed.adults, 3);
    assert.equal(listed.dueMinor, 20_000);
    assert.equal(listed.paidMinor, 0);

    // More than is due later would reach the deposit the guest was asked for.
    const deeper = await prices.preview({
      intakeId,
      change: { kind: 'discount', amountMinor: 45_001 }
    });
    assert.equal(!deeper.ok && deeper.reason, 'first-payment');
    // A bank order for the deposit does not stand in the way of the balance.
    const paying = await collect(guest.depositId);
    accepted(
      await guest.adjust({ kind: 'charge', amountMinor: 1_000 }),
      'charge while the deposit is on its way'
    );

    confirmations.length = 0;
    await paying.settle();
    const reservationId = await guest.confirmed();
    assert.deepEqual(
      confirmations.map((terms) => {
        const { balanceMinor, confirmationPaymentMinor, totalMinor } =
          terms as Record<string, number>;
        return { balanceMinor, confirmationPaymentMinor, totalMinor };
      }),
      [
        {
          balanceMinor: 46_000,
          confirmationPaymentMinor: 20_000,
          totalMinor: 66_000
        }
      ]
    );
    const after = await guest.price();
    assert.equal(after.reservationId, reservationId);
    assert.equal(after.reservationState, 'confirmed');
    assert.equal(after.totalMinor, 66_000);
    assert.equal(after.children, 1);
    assert.equal(after.adjustments.length, 3);
    assert.deepEqual(
      accepted(await prices.read({ intakeId }), 'by intake').data,
      after
    );
    assert.ok(
      accepted(await prices.awaiting({}), 'waiting').data.every(
        (booking) => booking.intakeId !== intakeId
      )
    );
    assert.equal(
      accepted(
        await guest.adjust({ kind: 'discount', amountMinor: 1_000 }),
        'the next change'
      ).data.adjustments.at(-1)?.sequence,
      4
    );
    await (await collect(guest.balanceId)).settle();
    assert.equal(await cancelled({ ...guest, reservationId }), 32_500);
    const emails = await bookingDatabase
      .select({ text: bookingCommunicationDispatches.renderedText })
      .from(bookingCommunicationDispatches)
      .where(eq(bookingCommunicationDispatches.reservationId, reservationId));
    assert.equal(emails.length, 4, 'confirmation and cancellation');
    for (const { text } of emails) assert.match(text ?? '', /Guests: 4/u);
  }

  // The deposit alone covers a price lowered this far.
  {
    const guest = await booked('covered');
    accepted(
      await guest.adjust({ kind: 'discount', amountMinor: 30_000 }),
      'the whole balance off'
    );
    assert.equal((await guest.balance()).item, 'bound-expired');
    await (await collect(guest.depositId)).settle();
    await guest.confirmed();
    assert.deepEqual((await guest.price()).payments, {
      paidMinor: 20_000,
      refundedMinor: 0,
      outstandingMinor: 0
    });
  }

  // The deposit arrives while a change is under way: it is finished on the
  // reservation.
  {
    const guest = await booked('overtaken');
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
      'interrupted before the deposit'
    ).data;
    assert.equal(interrupted.adjustments[0]?.state, 'pending');
    await (await collect(guest.depositId)).settle();
    await guest.confirmed();
    assert.equal((await guest.price()).blockedBy, 'adjustment-pending');
    await resume(interrupted.adjustments[0]!.id);
    const after = await guest.price();
    assert.equal(after.totalMinor, 54_000);
    assert.equal(after.payments?.outstandingMinor, 34_000);
    assert.equal((await guest.balance()).adjusted, 4_000);
  }

  // The deposit and a change arrive together, in either order.
  {
    const guest = await booked('together');
    const paying = await collect(guest.depositId);
    const { deliver } = await paying.pay();
    const [changed, consumed] = await Promise.all([
      guest.adjust({ kind: 'discount', amountMinor: 1_000 }),
      deliver()
    ]);
    assert.ok(changed.ok && consumed.ok, JSON.stringify([changed, consumed]));
    await guest.confirmed();
    const after = await guest.price();
    assert.equal(after.totalMinor, 49_000);
    assert.equal(after.adjustments.length, 1);
    assert.equal((await guest.balance()).amount, 29_000);
  }

  // The deposit is recorded while a change is about to commit, so it has seen
  // the booking as it was before the change and must look again.
  {
    const guest = await booked('behind');
    const { deliver } = await (await collect(guest.depositId)).pay();
    let delivery: ReturnType<typeof deliver> | undefined;
    const overlapping = new Proxy(bookingDatabase, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver);
        const transaction: BookingDatabase['transaction'] = (action, config) =>
          target.transaction(async (tx) => {
            const result = await action(tx);
            if (!delivery) {
              delivery = deliver();
              // It answers only after this commits.
              await Promise.race([delivery, setTimeout(500)]);
            }
            return result;
          }, config);
        return transaction;
      }
    });
    accepted(
      await guest.adjust(
        { kind: 'discount', amountMinor: 1_000 },
        createBookingPriceAdjustmentService({
          database: overlapping,
          payments
        })
      ),
      'change ahead of the deposit'
    );
    assert.equal((await delivery)?.ok, true);
    await guest.confirmed();
    const after = await guest.price();
    assert.equal(after.totalMinor, 49_000);
    assert.equal(after.adjustments[0]?.state, 'applied');
  }

  // Not paid in time: nothing can change any more, and nothing is lost.
  {
    const guest = await booked('late');
    accepted(
      await guest.adjust({ kind: 'charge', amountMinor: 4_000 }),
      'charge before the deadline'
    );
    assert.ok((await options.expireHolds()) >= 1);
    const [hold] = await bookingDatabase
      .select({ state: bookingPaymentHolds.state })
      .from(bookingPaymentHolds)
      .where(eq(bookingPaymentHolds.id, guest.holdId));
    assert.equal(hold?.state, 'expired');
    const after = await guest.price();
    assert.equal(after.blockedBy, 'expired');
    assert.equal(after.totalMinor, 54_000);
    assert.equal(after.payments?.outstandingMinor, 0);
    const refused = await prices.preview({
      intakeId: guest.intakeId,
      change: { kind: 'charge', amountMinor: 1 }
    });
    assert.equal(!refused.ok && refused.reason, 'expired');
    assert.equal(accepted(await prices.awaiting({}), 'none').data.length, 0);
  }

  // An intake that nobody was asked to pay for is not a booking yet.
  {
    const missing = await prices.read({ intakeId: randomUUID() });
    assert.equal(!missing.ok && missing.code, 'not-found');
    const [unpriced] = await bookingDatabase
      .select({ id: bookingReservationIntakes.id })
      .from(bookingReservationIntakes)
      .where(isNull(bookingReservationIntakes.paymentHoldId))
      .limit(1);
    if (unpriced) {
      const read = await prices.read({ intakeId: unpriced.id });
      assert.equal(!read.ok && read.code, 'not-found');
    }
  }

  const unfinished = await bookingDatabase
    .select()
    .from(bookingReservationAdjustments)
    .where(eq(bookingReservationAdjustments.state, 'pending'));
  assert.equal(unfinished.length, 0);
  await verifyLostBookingRefunds({
    bookingDatabase,
    paymentsDatabase,
    repository,
    systemActorId,
    communication: mail,
    collectionStop: stop,
    collectionResolution,
    paidStay: (label) => stay(label, true),
    reviewCancellation: review
  });
  console.log('Booking price adjustments: ledger, refund and recovery passed.');
}
