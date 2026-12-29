import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import type {
  PaymentCollectionResolutionContract,
  PaymentCollectionStopContract,
  PaymentRefundExecutionContract
} from '@carlinacms/domain-contracts';
import {
  createStripeCheckoutRefundExecutionTestProvider,
  STRIPE_API_VERSION,
  type StripeCheckoutClient
} from '@carlinacms/integration-stripe-checkout/server';
import type {
  BookingPriceAdjustmentChange,
  BookingReservationPrice
} from '@carlinacms/module-booking/types';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  bookingCancellationRequests,
  bookingPaymentScheduleItems
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingCancellationHandlerRegistry } from '@carlinacms/module-booking/server/cancellation-delivery';
import {
  BOOKING_REFUND_FAILED_ACTION,
  BOOKING_REFUND_FOUND_ACTION,
  createBookingRefundReviewHandlerRegistry
} from '@carlinacms/module-booking/server/cancellation-refund-review';
import { createBookingCancellationService } from '@carlinacms/module-booking/server/cancellation-requests';
import { createBookingCancellationStatusReader } from '@carlinacms/module-booking/server/cancellation-status';
import type { NormalizedBookingCommunicationDispatchConfiguration } from '@carlinacms/module-booking/server/communication-dispatch';
import {
  createBookingPriceAdjustmentHandlerRegistry,
  enqueueBookingPriceRefundNotice
} from '@carlinacms/module-booking/server/price-adjustment-delivery';
import {
  createBookingPriceAdjustmentService,
  type BookingPriceAdjustmentService
} from '@carlinacms/module-booking/server/price-adjustments';
import { createBookingRefundSettlementService } from '@carlinacms/module-booking/server/refund-settlement';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  paymentsCollectionAttempts,
  paymentsObligations,
  paymentsRefunds,
  paymentsSettlements,
  paymentsTransitionAudits
} from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsCancellationCompletionProvider } from '@carlinacms/module-payments/server/cancellation-completion';
import { createPaymentsPriceAdjustmentProvider } from '@carlinacms/module-payments/server/price-adjustment';
import { createPaymentsRefundSettlementProvider } from '@carlinacms/module-payments/server/refund-settlement';
import type { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  DurableWorkDeferral,
  requeueDurableWorkInTransaction,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';

const staff = Object.freeze({
  surface: 'admin' as const,
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1'
});

function accepted<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): Extract<T, { readonly ok: true }> {
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(value)}`);
  return value as Extract<T, { readonly ok: true }>;
}
const reasonOf = (value: object) =>
  'reason' in value ? value.reason : undefined;

/** A Stripe account that can lose a refund on the way, or have it refused. */
function stripeAccount(
  database: PaymentsDatabase,
  repository: ReturnType<typeof createPaymentsRepository>
) {
  const refunds: (Stripe.Refund & { arrived: boolean })[] = [];
  const requested = new Map<string, number>();
  let connection: 'works' | 'loses requests' = 'works';
  let bank: 'pays' | 'takes its time' = 'pays';
  const refundId = (refund: Pick<Stripe.Refund, 'metadata'>) =>
    refund.metadata?.carlinacms_refund_id ?? '';
  const client: StripeCheckoutClient = {
    checkout: {
      sessions: {
        create: () => Promise.reject(new Error('Unexpected Session.')),
        retrieve: () => Promise.reject(new Error('Unexpected Session.'))
      }
    },
    paymentIntents: {
      async retrieve(id) {
        const [paid] = await database
          .select({
            amount: paymentsSettlements.amountMinor,
            attempt: paymentsCollectionAttempts
          })
          .from(paymentsSettlements)
          .innerJoin(
            paymentsCollectionAttempts,
            eq(paymentsCollectionAttempts.id, paymentsSettlements.attemptId)
          )
          .where(eq(paymentsSettlements.providerSettlementReference, id));
        assert.ok(paid);
        const evidence = await repository.findCollectionAttemptProviderEvidence(
          'stripe',
          paid.attempt.providerAttemptReference!
        );
        return {
          id,
          object: 'payment_intent',
          livemode: false,
          amount: paid.amount,
          amount_received: paid.amount,
          currency: 'pln',
          status: 'succeeded',
          metadata: {
            carlinacms_attempt_id: paid.attempt.id,
            carlinacms_obligation_id: paid.attempt.obligationId,
            carlinacms_correlation_id: evidence!.correlationId
          }
        } as unknown as Stripe.PaymentIntent;
      }
    },
    refunds: {
      async list(params) {
        return {
          object: 'list',
          data: refunds.filter(
            (refund) =>
              refund.arrived && refund.payment_intent === params.payment_intent
          ),
          has_more: false
        };
      },
      async create(params) {
        const refund = {
          id: `re_test_${randomUUID().replaceAll('-', '')}`,
          object: 'refund',
          amount: params.amount,
          currency: 'pln',
          payment_intent: params.payment_intent,
          metadata: params.metadata,
          status: bank === 'pays' ? 'succeeded' : 'pending',
          arrived: connection === 'works'
        } as unknown as Stripe.Refund & { arrived: boolean };
        requested.set(
          refundId(refund),
          (requested.get(refundId(refund)) ?? 0) + 1
        );
        refunds.push(refund);
        if (connection === 'loses requests') throw new Error('No connection.');
        return refund;
      },
      async retrieve(id) {
        const refund = refunds.find((entry) => entry.id === id);
        assert.ok(refund?.arrived);
        return refund;
      }
    }
  };
  return {
    client,
    /** Every refund asked for within `work` gets lost on the way. */
    async losing<T>(work: () => Promise<T>): Promise<T> {
      connection = 'loses requests';
      try {
        return await work();
      } finally {
        connection = 'works';
      }
    },
    /** Stripe accepts every refund asked for within `work`, and no more yet. */
    async accepting<T>(work: () => Promise<T>): Promise<T> {
      bank = 'takes its time';
      try {
        return await work();
      } finally {
        bank = 'pays';
      }
    },
    /** The refund turns up at Stripe after all, or its bank has answered. */
    arrive(id: string, status = 'succeeded') {
      const refund = refunds.find((entry) => refundId(entry) === id);
      assert.ok(refund);
      Object.assign(refund, { arrived: true, status });
    },
    requested: (id: string) => requested.get(id) ?? 0
  };
}

interface Stay {
  readonly reservationId: string;
  readonly scheduleId: string;
  price(): Promise<BookingReservationPrice>;
  adjust(
    change: BookingPriceAdjustmentChange,
    service?: BookingPriceAdjustmentService
  ): ReturnType<BookingPriceAdjustmentService['adjust']>;
}

/**
 * Refunds that were lost on the way to Stripe, for a price change and for a
 * cancellation: staff can end one, never while Stripe has it, and one that
 * turns up later still counts. A cancellation's refund that Stripe reports as
 * failed ends by itself. Only Stripe's API is simulated.
 */
export async function verifyLostBookingRefunds(world: {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly repository: ReturnType<typeof createPaymentsRepository>;
  readonly systemActorId: string;
  readonly communication: NormalizedBookingCommunicationDispatchConfiguration;
  readonly collectionStop: PaymentCollectionStopContract;
  readonly collectionResolution: PaymentCollectionResolutionContract;
  /** A stay for 500.00, paid in full, that returns half when cancelled. */
  readonly paidStay: (label: string) => Promise<Stay>;
  /** Why the reservation cannot be cancelled, or what that would return. */
  readonly reviewCancellation: (reservationId: string) => Promise<object>;
}): Promise<void> {
  const {
    bookingDatabase,
    communication,
    paidStay,
    paymentsDatabase,
    repository,
    reviewCancellation,
    systemActorId
  } = world;
  const stripe = stripeAccount(paymentsDatabase, repository);
  const executor = createStripeCheckoutRefundExecutionTestProvider({
    stripe: stripe.client,
    mode: 'test',
    apiVersion: STRIPE_API_VERSION,
    repository,
    systemActorId
  });
  const refundExecution: PaymentRefundExecutionContract = {
    async executeRefund(input) {
      const result = await executor.executeRefund(input);
      if (result.ok)
        return result.outcome === 'succeeded'
          ? { ok: true }
          : {
              ok: false,
              code: result.outcome === 'pending' ? 'pending' : 'failed'
            };
      const { code } = result.error;
      if (code === 'not-found') return { ok: false, code: 'absent' };
      return {
        ok: false,
        code: code === 'unavailable' ? 'unavailable' : 'conflict'
      };
    }
  };
  const prices = createBookingPriceAdjustmentService({
    database: bookingDatabase,
    payments: createPaymentsPriceAdjustmentProvider({
      database: paymentsDatabase,
      systemActorId,
      refundExecution
    }),
    onRefundFailed: (tx, row, now, change) =>
      enqueueBookingPriceRefundNotice(tx, row, now, 'failure', change),
    onRefundFound: (tx, row, now, change) =>
      enqueueBookingPriceRefundNotice(tx, row, now, 'found', change)
  });
  const cancellationCompletion = createPaymentsCancellationCompletionProvider({
    database: paymentsDatabase,
    systemActorId,
    collectionResolution: world.collectionResolution,
    refundExecution
  });
  const cancellationWith = (completion: typeof cancellationCompletion) =>
    createBookingCancellationService({
      database: bookingDatabase,
      communication,
      collectionStop: world.collectionStop,
      collectionResolution: world.collectionResolution,
      cancellationCompletion: completion,
      priceAdjustments: prices,
      refundReview: true
    });
  const cancellation = cancellationWith(cancellationCompletion);
  /** The site stops after the ledger has completed a cancellation. */
  async function completeInLedgerOnly(id: string) {
    let completed = false;
    const result = await cancellationWith({
      ...cancellationCompletion,
      async completeCancellation(input) {
        const { ok } = await cancellationCompletion.completeCancellation(input);
        completed = ok;
        throw new Error('The site stopped.');
      }
    }).advanceCancellation(id);
    assert.equal(completed, true);
    assert.equal(result.ok, false);
  }
  const deskWith = (execution: PaymentRefundExecutionContract) =>
    createBookingRefundSettlementService({
      database: bookingDatabase,
      payments: createPaymentsRefundSettlementProvider({
        database: paymentsDatabase,
        refundExecution: execution
      })
    });
  const desk = deskWith(refundExecution);
  /** Staff who looked just before `meanwhile` happened. */
  const deskBehind = (meanwhile: () => Promise<unknown>) =>
    deskWith({
      async executeRefund(input) {
        const seen = await refundExecution.executeRefund(input);
        await meanwhile();
        return seen;
      }
    });

  const sent: { readonly subject: string; readonly text: string }[] = [];
  const mailDelivery = {
    async sendTransactional(message: (typeof sent)[number]) {
      sent.push(message);
      return { acceptedAt: new Date() };
    }
  };
  const handlers = {
    ...createBookingPriceAdjustmentHandlerRegistry({
      database: bookingDatabase,
      service: prices,
      communication,
      mailDelivery
    }),
    ...createBookingCancellationHandlerRegistry(cancellation),
    ...createBookingRefundReviewHandlerRegistry({
      database: bookingDatabase,
      cancellationCompletion,
      communication,
      mailDelivery
    })
  };
  const jobs = (deduplicationKey: string) =>
    bookingDatabase
      .select()
      .from(durableOutboxJobs)
      .where(eq(durableOutboxJobs.deduplicationKey, deduplicationKey));
  /** Run a queued job once, as the worker does, and put it back if it waits. */
  async function work(deduplicationKey: string) {
    const [job, ...others] = await jobs(deduplicationKey);
    assert.ok(job && others.length === 0, `${deduplicationKey} is queued once`);
    const handler = handlers[`${job.owner}:${job.topic}`];
    assert.ok(handler);
    const outcome = await handler({
      job: {
        ...job,
        status: 'processing',
        leaseOwner: 'lost-refund-proof',
        leaseToken: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000)
      } as DurableOutboxJob,
      renewLease: async () => undefined
    });
    if (outcome instanceof DurableWorkDeferral)
      await bookingDatabase
        .update(durableOutboxJobs)
        .set({ availableAt: new Date(Date.now() + outcome.delayMs) })
        .where(eq(durableOutboxJobs.id, job.id));
    return outcome;
  }
  /** The outcome of a refund makes the job that waited for it due at once. */
  async function carriesOn(deduplicationKey: string) {
    const [job] = await jobs(deduplicationKey);
    assert.equal(job?.status, 'queued');
    assert.ok(job.availableAt.getTime() <= Date.now() + 5_000);
    return work(deduplicationKey);
  }
  /** Run the job for one email and return that email. */
  async function emailOf(deduplicationKey: string) {
    const before = sent.length;
    await work(deduplicationKey);
    assert.equal(sent.length, before + 1, `${deduplicationKey} sends an email`);
    return sent.at(-1)!;
  }

  /** The email is out of date by now, so its job sends nothing. */
  async function outdated(deduplicationKey: string) {
    const before = sent.length;
    await work(deduplicationKey);
    assert.equal(sent.length, before, `${deduplicationKey} stays unsent`);
  }

  async function refundsOf(guest: Stay) {
    const rows = await paymentsDatabase
      .select({ refund: paymentsRefunds, settlement: paymentsSettlements })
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
    return rows.map(({ refund, settlement }) => ({
      ...refund,
      paymentReference: settlement.providerSettlementReference
    }));
  }
  /** The ledger asks Stripe about a sent refund, and Booking hears nothing. */
  async function askStripeAbout(
    refund: Awaited<ReturnType<typeof refundsOf>>[number]
  ) {
    const [claim] = await paymentsDatabase
      .select({ correlationId: paymentsTransitionAudits.correlationId })
      .from(paymentsTransitionAudits)
      .where(
        and(
          eq(paymentsTransitionAudits.entityId, refund.id),
          eq(paymentsTransitionAudits.action, 'payments.refund.dispatch')
        )
      );
    return refundExecution.executeRefund({
      refundId: refund.id,
      settlementId: refund.settlementId,
      correlationId: claim!.correlationId
    });
  }
  const stateOf = async (guest: Stay, id: string) =>
    (await refundsOf(guest)).find((refund) => refund.id === id)?.state;
  /** What the ledger says the guest got back, with both its totals agreeing. */
  async function returned(guest: Stay) {
    const total = (await refundsOf(guest))
      .filter(({ state }) => state === 'succeeded')
      .reduce((sum, { amountMinor }) => sum + amountMinor, 0);
    const obligations = await paymentsDatabase
      .select({ refundedMinor: paymentsObligations.refundedMinor })
      .from(paymentsObligations)
      .innerJoin(
        bookingPaymentScheduleItems,
        eq(bookingPaymentScheduleItems.obligationId, paymentsObligations.id)
      )
      .where(eq(bookingPaymentScheduleItems.scheduleId, guest.scheduleId));
    assert.equal(
      obligations.reduce((sum, { refundedMinor }) => sum + refundedMinor, 0),
      total
    );
    return total;
  }
  const earlier = (column: unknown, days: number) =>
    sql`DATE_SUB(${column}, INTERVAL ${sql.raw(String(days))} DAY)`;
  /** A stay that was paid three days ago. */
  async function paidEarlier(label: string) {
    const guest = await paidStay(label);
    await paymentsDatabase
      .update(paymentsSettlements)
      .set({ settledAt: earlier(paymentsSettlements.settledAt, 3) })
      .where(
        inArray(
          paymentsSettlements.obligationId,
          bookingDatabase
            .select({ id: bookingPaymentScheduleItems.obligationId })
            .from(bookingPaymentScheduleItems)
            .where(eq(bookingPaymentScheduleItems.scheduleId, guest.scheduleId))
        )
      );
    return guest;
  }
  /** Two days pass for refunds that were sent, and for the plan they follow. */
  async function age(ids: readonly string[], cancellationId?: string) {
    await paymentsDatabase
      .update(paymentsRefunds)
      .set({
        requestedAt: earlier(paymentsRefunds.requestedAt, 2),
        updatedAt: earlier(paymentsRefunds.updatedAt, 2)
      })
      .where(inArray(paymentsRefunds.id, [...ids]));
    await paymentsDatabase
      .update(paymentsTransitionAudits)
      .set({ occurredAt: earlier(paymentsTransitionAudits.occurredAt, 2) })
      .where(
        or(
          inArray(paymentsTransitionAudits.entityId, [...ids]),
          like(
            paymentsTransitionAudits.requestId,
            `cancellation-plan:${cancellationId}:%`
          )
        )
      );
  }
  const listed = async (refundId: string) =>
    accepted(await desk.unconfirmed({ limit: 100 }), 'list').data.find(
      (refund) => refund.refundId === refundId
    );
  const ask = (guest: Stay, refundId: string) => ({
    reservationId: guest.reservationId,
    refundId,
    requestId: randomUUID()
  });
  const countOf = async (action: string, entityId: string) =>
    (
      await bookingDatabase
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, action),
            eq(auditEvents.entityId, entityId)
          )
        )
    ).length;
  const attestations = async (refundId: string) =>
    (
      await paymentsDatabase
        .select({ actor: paymentsTransitionAudits.actorReference })
        .from(paymentsTransitionAudits)
        .where(
          and(
            eq(
              paymentsTransitionAudits.action,
              'payments.refund.attest-absent'
            ),
            eq(paymentsTransitionAudits.entityId, refundId)
          )
        )
    ).map(({ actor }) => actor);

  /** Two people attest the same refund: one of them ends it, once. */
  async function settleTogether(guest: Stay, refundId: string) {
    const requests = [ask(guest, refundId), ask(guest, refundId)];
    const audited = () =>
      countOf('booking.reservation.refund.settle', guest.reservationId);
    const earlier = await audited();
    const outcomes = await Promise.all(
      requests.map((request) => desk.settle(request, staff))
    );
    const winner = outcomes.findIndex(({ ok }) => ok);
    assert.equal(
      accepted(outcomes[winner]!, 'one of them settles it').data.state,
      'settled'
    );
    assert.equal(reasonOf(outcomes[1 - winner]!), 'already-settled');
    const again = accepted(
      await desk.settle(requests[winner], staff),
      'the same request again'
    );
    assert.equal(again.replayed, true);
    assert.equal(again.data.state, 'settled');
    assert.deepEqual(await attestations(refundId), [staff.userId]);
    assert.equal(await audited(), earlier + 1);
    assert.equal(await stateOf(guest, refundId), 'failed');
    assert.equal(await listed(refundId), undefined);
  }

  const DISCOUNT = 2_000;
  /** A discount whose refund never reached Stripe, two days ago. */
  async function lostDiscount(label: string) {
    const guest = await paidEarlier(label);
    const adjustment = accepted(
      await stripe.losing(() =>
        guest.adjust({ kind: 'discount', amountMinor: DISCOUNT }, prices)
      ),
      'discount'
    ).data.adjustments[0]!;
    assert.equal(adjustment.refundState, 'pending');
    const [refund] = await refundsOf(guest);
    assert.ok(refund);
    const early = await desk.settle(ask(guest, refund.id), staff);
    assert.equal(reasonOf(early), 'too-early');
    assert.equal(await listed(refund.id), undefined);
    await age([refund.id]);
    return {
      guest,
      refund,
      adjustmentId: adjustment.id,
      refundState: async () => (await guest.price()).adjustments[0]?.refundState
    };
  }
  const priceJob = (id: string) => `booking:price-adjustment:${id}`;

  async function request(guest: Stay) {
    return accepted(
      await cancellation.requestCancellation(
        {
          reservationId: guest.reservationId,
          expectedVersion: 1,
          requestId: randomUUID(),
          correlationId: `lost-refund:${randomUUID()}`,
          reviewedRefundBasisPoints: 5_000
        },
        staff
      ),
      'cancellation request'
    ).value.id;
  }
  const reservationState = async (guest: Stay) =>
    (await guest.price()).reservationState;
  const statusOf = async (guest: Stay) =>
    accepted(
      await createBookingCancellationStatusReader({
        database: bookingDatabase
      })(guest.reservationId),
      'cancellation status'
    ).value;
  const cancellationJob = (id: string) => `booking:cancellation:${id}`;
  /** The first attempts end without an answer, one refund at a time. */
  const loseAll = (job: string) =>
    stripe.losing(async () => {
      let failure: unknown;
      for (let attempt = 0; attempt < 5; attempt += 1)
        try {
          if ((await work(job)) instanceof DurableWorkDeferral) return;
        } catch (error) {
          failure = error;
        }
      throw new Error('The refunds were not lost.', { cause: failure });
    });
  /**
   * A stay whose cancellation returns money from one or both of its payments.
   * The ledger takes them in the order of their obligations' IDs, and only the
   * smaller one leaves something for the other.
   */
  async function splitStay(label: string, payments: 1 | 2 = 2) {
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const guest = await paidEarlier(`${label}-${attempt}`);
      const [first] = await paymentsDatabase
        .select({ amountMinor: paymentsSettlements.amountMinor })
        .from(paymentsSettlements)
        .innerJoin(
          bookingPaymentScheduleItems,
          eq(
            bookingPaymentScheduleItems.obligationId,
            paymentsSettlements.obligationId
          )
        )
        .where(eq(bookingPaymentScheduleItems.scheduleId, guest.scheduleId))
        .orderBy(paymentsSettlements.obligationId)
        .limit(1);
      if (first!.amountMinor < 25_000 === (payments === 2)) return guest;
    }
    throw new Error(`No stay that returns ${payments} payments.`);
  }
  /** A cancellation whose refunds never reached Stripe, two days ago. */
  async function lostCancellation(label: string, lose = loseAll) {
    const guest = await splitStay(label);
    const cancellationId = await request(guest);
    const job = cancellationJob(cancellationId);
    await lose(job);
    const refunds = await refundsOf(guest);
    assert.equal(
      refunds.reduce((sum, { amountMinor }) => sum + amountMinor, 0),
      25_000
    );
    const lost = refunds.find(({ state }) => state === 'processing');
    assert.ok(lost);
    const early = await desk.settle(ask(guest, lost.id), staff);
    assert.equal(reasonOf(early), 'too-early');
    await age(
      refunds.map(({ id }) => id),
      cancellationId
    );
    assert.equal(await reservationState(guest), 'confirmed');
    return { guest, cancellationId, job, refunds };
  }
  /** The worker's job has used up its attempts. */
  const giveUp = (job: string) =>
    bookingDatabase
      .update(durableOutboxJobs)
      .set({ status: 'dead', attempts: 8, deadLetteredAt: new Date() })
      .where(eq(durableOutboxJobs.deduplicationKey, job));

  // A price change: the lost refund blocks a cancellation until two people,
  // acting at once, end it.
  {
    const { adjustmentId, guest, refund, refundState } =
      await lostDiscount('lost-price');
    assert.deepEqual(await reviewCancellation(guest.reservationId), {
      ok: false,
      code: 'price-adjustment-pending'
    });
    const entry = await listed(refund.id);
    assert.ok(entry && Date.now() - Date.parse(entry.sentAt) > 47 * 3_600_000);
    const { arrival, departure, sentAt, ...facts } = entry;
    assert.ok(arrival < departure);
    assert.deepEqual(facts, {
      refundId: refund.id,
      reservationId: guest.reservationId,
      purpose: 'price-adjustment',
      amountMinor: DISCOUNT,
      currency: 'PLN',
      providerKey: 'stripe',
      paymentReference: refund.paymentReference
    });

    assert.ok(
      (await work(priceJob(adjustmentId))) instanceof DurableWorkDeferral
    );
    const asked = await emailOf(
      `booking:price-refund-unconfirmed:${adjustmentId}`
    );
    assert.match(asked.subject, /^Refund not confirmed/u);
    assert.match(asked.text, /cannot be cancelled until/u);

    assert.equal(
      accepted(await desk.check(ask(guest, refund.id), staff), 'check').data
        .state,
      'absent'
    );
    assert.equal(await stateOf(guest, refund.id), 'processing');
    assert.equal(await refundState(), 'pending');
    const elsewhere = await desk.settle(
      { ...ask(guest, refund.id), reservationId: randomUUID() },
      staff
    );
    assert.equal(!elsewhere.ok && elsewhere.code, 'not-found');
    const malformed = await desk.settle(
      { ...ask(guest, refund.id), force: true },
      staff
    );
    assert.equal(!malformed.ok && malformed.code, 'invalid-input');

    await settleTogether(guest, refund.id);
    assert.ok(
      (await carriesOn(priceJob(adjustmentId))) instanceof DurableWorkDeferral,
      'a refund that was given up stays watched'
    );
    assert.equal(await refundState(), 'failed');
    const failed = await emailOf(`booking:price-refund-failure:${refund.id}`);
    assert.match(failed.text, /another way to pay the guest/u);
    assert.equal(await returned(guest), 0);

    // Half of 480.00, and the 20.00 stays between staff and the guest.
    const reviewed = (await reviewCancellation(guest.reservationId)) as {
      readonly failedPriceRefundMinor?: number;
      readonly indicatedAdditionalRefundMinor?: number;
    };
    assert.equal(reviewed.failedPriceRefundMinor, DISCOUNT);
    assert.equal(reviewed.indicatedAdditionalRefundMinor, 24_000);

    // The refund turns up once a cancellation has fixed its amounts. That one
    // counts it as failed, so it has to finish first.
    const cancellationId = await request(guest);
    const cancelling = cancellationJob(cancellationId);
    await loseAll(cancelling);
    stripe.arrive(refund.id);
    assert.ok(
      (await work(priceJob(adjustmentId))) instanceof DurableWorkDeferral
    );
    assert.equal(await stateOf(guest, refund.id), 'failed');
    for (const { id } of await refundsOf(guest))
      if (id !== refund.id) stripe.arrive(id);
    await completeInLedgerOnly(cancellationId);
    assert.equal(await reservationState(guest), 'confirmed');
    assert.ok(
      (await work(priceJob(adjustmentId))) instanceof DurableWorkDeferral
    );
    assert.equal(await stateOf(guest, refund.id), 'failed');
    await work(cancelling);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await returned(guest), 24_000);
    stripe.arrive(refund.id, 'pending');
    assert.ok(
      (await work(priceJob(adjustmentId))) instanceof DurableWorkDeferral
    );
    assert.equal(await stateOf(guest, refund.id), 'processing');
    // Staff hear about it while the bank is still working on it.
    const found = await emailOf(`booking:price-refund-found:${refund.id}`);
    assert.match(found.text, /PLN\s*20\.00/u);
    await outdated(`booking:price-refund-failure:${refund.id}`);
    stripe.arrive(refund.id);
    assert.equal(await work(priceJob(adjustmentId)), undefined);
    assert.equal(await stateOf(guest, refund.id), 'succeeded');
    assert.equal(await returned(guest), 26_000);
    assert.equal(await refundState(), 'failed', 'as the cancellation took it');
    assert.equal(
      (await jobs(`booking:price-refund-found:${refund.id}:2`)).length,
      0
    );
    assert.equal(stripe.requested(refund.id), 1);
  }

  // A price change whose refund was given up: it turns up after a cancellation
  // was requested and before that one has fixed its amounts. The guest gets
  // the discount and half of the rest, whoever learns of the refund first.
  for (const learns of ['the price job', 'the ledger alone'] as const) {
    const { adjustmentId, guest, refund, refundState } = await lostDiscount(
      `found-for-${learns.replaceAll(' ', '-')}`
    );
    accepted(await desk.settle(ask(guest, refund.id), staff), 'attested');
    await carriesOn(priceJob(adjustmentId));
    assert.equal(await refundState(), 'failed');
    const cancelling = cancellationJob(await request(guest));
    stripe.arrive(refund.id, 'pending');
    if (learns === 'the price job') {
      await work(priceJob(adjustmentId));
      assert.equal(await refundState(), 'pending');
    } else {
      // The site stops right after the ledger has recorded it.
      await askStripeAbout(refund);
      assert.equal(await refundState(), 'failed');
    }
    assert.equal(await stateOf(guest, refund.id), 'processing');
    assert.ok(
      (await work(cancelling)) instanceof DurableWorkDeferral,
      'the cancellation waits for the bank'
    );
    assert.equal(await refundState(), 'pending');
    assert.equal(await reservationState(guest), 'confirmed');
    stripe.arrive(refund.id);
    assert.equal(await work(cancelling), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await refundState(), 'paid');
    assert.equal(await returned(guest), 26_000);
    await emailOf(`booking:price-refund-found:${refund.id}`);
    for (const { id } of await refundsOf(guest))
      assert.equal(stripe.requested(id), 1);
  }

  // A price change that returns money from both payments, and loses both
  // refunds. They are settled and found one by one, the last after the
  // cancellation, and staff hear about each amount once.
  {
    const guest = await paidEarlier('two-lost-refunds');
    const adjustmentId = accepted(
      await stripe.losing(() =>
        guest.adjust({ kind: 'discount', amountMinor: 35_000 }, prices)
      ),
      'discount'
    ).data.adjustments[0]!.id;
    const refunds = await refundsOf(guest);
    const large = refunds.find(({ amountMinor }) => amountMinor === 30_000);
    const small = refunds.find(({ amountMinor }) => amountMinor === 5_000);
    assert.ok(large && small && refunds.length === 2);
    await age([large.id, small.id]);
    const job = priceJob(adjustmentId);
    const refundState = async () =>
      (await guest.price()).adjustments[0]?.refundState;
    const notice = (about: 'failure' | 'found', { id }: { id: string }) =>
      `booking:price-refund-${about}:${id}`;

    accepted(await desk.settle(ask(guest, large.id), staff), 'the first');
    assert.ok((await carriesOn(job)) instanceof DurableWorkDeferral);
    assert.equal(await refundState(), 'pending');
    assert.match(
      (await emailOf(notice('failure', large))).text,
      /PLN\s*300\.00/u
    );
    accepted(await desk.settle(ask(guest, small.id), staff), 'the second');
    assert.ok((await carriesOn(job)) instanceof DurableWorkDeferral);
    assert.equal(await refundState(), 'failed');
    assert.match(
      (await emailOf(notice('failure', small))).text,
      /PLN\s*50\.00/u
    );

    stripe.arrive(large.id, 'pending');
    await work(job);
    assert.equal(await refundState(), 'pending');
    assert.match(
      (await emailOf(notice('found', large))).text,
      /PLN\s*300\.00/u
    );
    stripe.arrive(large.id);
    await work(job);
    assert.equal(await refundState(), 'failed', 'the second is still missing');
    for (const refund of refunds)
      assert.equal((await jobs(`${notice('failure', refund)}:2`)).length, 0);

    // Half of the 150.00 that the stay cost in the end.
    await work(cancellationJob(await request(guest)));
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await returned(guest), 30_000 + 7_500);
    stripe.arrive(small.id);
    assert.equal(await work(job), undefined);
    assert.equal(await returned(guest), 35_000 + 7_500);
    assert.match((await emailOf(notice('found', small))).text, /PLN\s*50\.00/u);
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  // One of two refunds is found while the bank refuses the other. Staff hear
  // about each, and the two amounts are not set off against each other.
  {
    const guest = await paidEarlier('found-and-refused');
    const adjustmentId = accepted(
      await stripe.losing(() =>
        guest.adjust({ kind: 'discount', amountMinor: 35_000 }, prices)
      ),
      'discount'
    ).data.adjustments[0]!.id;
    const refunds = await refundsOf(guest);
    const [given, refused] = refunds;
    assert.ok(given && refused && refunds.length === 2);
    await age(refunds.map(({ id }) => id));
    accepted(await desk.settle(ask(guest, given.id), staff), 'the first');
    await carriesOn(priceJob(adjustmentId));
    await emailOf(`booking:price-refund-failure:${given.id}`);
    stripe.arrive(given.id);
    stripe.arrive(refused.id, 'failed');
    assert.equal(await work(priceJob(adjustmentId)), undefined);
    for (const [refund, about] of [
      [given, 'found'],
      [refused, 'failure']
    ] as const) {
      const { text } = await emailOf(
        `booking:price-refund-${about}:${refund.id}`
      );
      assert.ok(
        text.replaceAll(',', '').includes((refund.amountMinor / 100).toFixed(2))
      );
    }
    assert.equal(await returned(guest), given.amountMinor);
  }

  // Found before the site has recorded that staff gave it up: they still hear
  // that they must not pay the guest.
  {
    const { adjustmentId, guest, refund, refundState } =
      await lostDiscount('found-at-once');
    accepted(await desk.settle(ask(guest, refund.id), staff), 'attested');
    stripe.arrive(refund.id);
    assert.equal(await carriesOn(priceJob(adjustmentId)), undefined);
    assert.equal(await refundState(), 'paid');
    const failure = `booking:price-refund-failure:${refund.id}`;
    assert.equal((await jobs(failure)).length, 0);
    const found = await emailOf(`booking:price-refund-found:${refund.id}`);
    assert.match(found.text, /do not pay the guest/u);
  }

  // The job that waits for the refund is on its last attempt when staff settle
  // it. They are asked to come back, and then it gets a new start.
  {
    const { adjustmentId, guest, refund, refundState } =
      await lostDiscount('settled-meanwhile');
    const job = priceJob(adjustmentId);
    const status = (value: 'processing' | 'dead') =>
      bookingDatabase
        .update(durableOutboxJobs)
        .set({ status: value })
        .where(eq(durableOutboxJobs.deduplicationKey, job));
    await status('processing');
    const attestation = ask(guest, refund.id);
    assert.equal(
      reasonOf(await desk.settle(attestation, staff)),
      'interrupted'
    );
    assert.equal(await stateOf(guest, refund.id), 'failed');
    assert.equal(
      reasonOf(await desk.settle(ask(guest, refund.id), staff)),
      'interrupted',
      'the same for somebody else'
    );
    // Somebody else settles it again, and the second look at it fails.
    const unread = createPaymentsRefundSettlementProvider({
      database: paymentsDatabase,
      refundExecution
    });
    assert.equal(
      reasonOf(
        await createBookingRefundSettlementService({
          database: bookingDatabase,
          payments: {
            ...unread,
            checkRefund: async () => ({ ok: false, code: 'unavailable' })
          }
        }).settle(ask(guest, refund.id), staff)
      ),
      'interrupted'
    );
    await status('dead');
    // The refund is no longer listed. The screen offers another look instead.
    assert.equal(await listed(refund.id), undefined);
    assert.equal(
      accepted(await desk.check(ask(guest, refund.id), staff), 'check').data
        .state,
      'settled'
    );
    await carriesOn(job);
    assert.equal(await refundState(), 'failed');
  }

  // The database is gone right after it has recorded the attestation. Staff
  // hear that the refund is settled, and the job carries on.
  {
    const { adjustmentId, guest, refund } = await lostDiscount('gone-after');
    let gone = false;
    const flaky = Object.create(paymentsDatabase, {
      select: {
        value: (...columns: []) => {
          if (gone) throw new Error('No database.');
          return paymentsDatabase.select(...columns);
        }
      },
      transaction: {
        value: async (run: never) => {
          const result = await paymentsDatabase.transaction(run);
          gone = true;
          return result;
        }
      }
    }) as PaymentsDatabase;
    await giveUp(priceJob(adjustmentId));
    assert.equal(
      accepted(
        await createBookingRefundSettlementService({
          database: bookingDatabase,
          payments: createPaymentsRefundSettlementProvider({
            database: flaky,
            refundExecution
          })
        }).settle(ask(guest, refund.id), staff),
        'settled'
      ).data.state,
      'settled'
    );
    assert.equal(gone, true);
    await carriesOn(priceJob(adjustmentId));
  }

  // The ledger has completed a cancellation and the site stops. A lookup that
  // began earlier now finds a refund that was given up. The cancellation still
  // gets the answer it had, and the refund counts as what it is.
  for (const arrives of ['pending', 'succeeded'] as const) {
    const { adjustmentId, guest, refund, refundState } = await lostDiscount(
      `found-behind-a-price-change-${arrives}`
    );
    accepted(await desk.settle(ask(guest, refund.id), staff), 'attested');
    await carriesOn(priceJob(adjustmentId));
    await emailOf(`booking:price-refund-failure:${refund.id}`);
    const cancellationId = await request(guest);
    await completeInLedgerOnly(cancellationId);
    stripe.arrive(refund.id, arrives);
    await askStripeAbout(refund);
    const now = arrives === 'pending' ? 'processing' : 'succeeded';
    assert.equal(await stateOf(guest, refund.id), now);
    await completeInLedgerOnly(cancellationId);
    assert.equal(await reservationState(guest), 'confirmed');
    assert.equal(await work(cancellationJob(cancellationId)), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    stripe.arrive(refund.id);
    assert.equal(await work(priceJob(adjustmentId)), undefined);
    assert.equal(await returned(guest), 26_000);
    assert.equal(await refundState(), 'failed', 'as the cancellation took it');
    await emailOf(`booking:price-refund-found:${refund.id}`);
    for (const { id } of await refundsOf(guest))
      assert.equal(stripe.requested(id), 1);
  }
  for (const arrives of ['pending', 'succeeded'] as const) {
    const { cancellationId, guest, job, refunds } = await lostCancellation(
      `found-behind-a-cancellation-${arrives}`
    );
    const [found, ...rest] = refunds;
    assert.ok(found && rest.length === 1);
    for (const { id } of refunds)
      accepted(await desk.settle(ask(guest, id), staff), 'attested');
    await completeInLedgerOnly(cancellationId);
    stripe.arrive(found.id, arrives);
    await askStripeAbout(found);
    const now = arrives === 'pending' ? 'processing' : 'succeeded';
    assert.equal(await stateOf(guest, found.id), now);
    assert.equal(await work(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    stripe.arrive(found.id);
    await work(`booking:refund-review:${cancellationId}`);
    assert.equal(await returned(guest), found.amountMinor);
    await emailOf(`booking:refund-found:${found.id}`);
    for (const { id } of rest) await emailOf(`booking:refund-failure:${id}`);
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  // A price change: the refund turns up before, during and after the
  // attestation, and Stripe is right each time.
  {
    const before = await lostDiscount('late-price-before');
    stripe.arrive(before.refund.id);
    assert.equal(
      accepted(
        await desk.settle(ask(before.guest, before.refund.id), staff),
        'attested although Stripe has it'
      ).data.state,
      'paid'
    );
    assert.deepEqual(await attestations(before.refund.id), []);
    await carriesOn(priceJob(before.adjustmentId));
    assert.equal(await before.refundState(), 'paid');
    assert.equal(await returned(before.guest), DISCOUNT);

    const during = await lostDiscount('late-price-during');
    const behind = deskBehind(async () => {
      stripe.arrive(during.refund.id);
      await work(priceJob(during.adjustmentId));
    });
    assert.equal(
      accepted(
        await behind.settle(ask(during.guest, during.refund.id), staff),
        'attested on an old answer'
      ).data.state,
      'paid'
    );
    assert.deepEqual(await attestations(during.refund.id), []);
    assert.equal(await during.refundState(), 'paid');

    const together = await lostDiscount('late-price-together');
    const racing = deskBehind(async () => stripe.arrive(together.refund.id));
    await Promise.all([
      racing.settle(ask(together.guest, together.refund.id), staff),
      racing.settle(ask(together.guest, together.refund.id), staff),
      work(priceJob(together.adjustmentId))
    ]);
    await work(priceJob(together.adjustmentId));
    assert.equal(
      await stateOf(together.guest, together.refund.id),
      'succeeded'
    );
    assert.equal(await together.refundState(), 'paid');
    assert.equal(await returned(together.guest), DISCOUNT);

    const after = await lostDiscount('late-price-after');
    // The site stops between the attestation and what follows from it.
    const attestation = ask(after.guest, after.refund.id);
    const interrupted = await createBookingRefundSettlementService({
      database: Object.create(bookingDatabase, {
        transaction: { value: () => Promise.reject(new Error('No database.')) }
      }) as BookingDatabase,
      payments: createPaymentsRefundSettlementProvider({
        database: paymentsDatabase,
        refundExecution
      })
    }).settle(attestation, staff);
    assert.equal(reasonOf(interrupted), 'interrupted');
    assert.equal(await stateOf(after.guest, after.refund.id), 'failed');
    const settlements = () =>
      countOf('booking.reservation.refund.settle', after.guest.reservationId);
    assert.equal(await settlements(), 0);
    // Somebody else tries, and the job that had given up runs again.
    await giveUp(priceJob(after.adjustmentId));
    assert.equal(
      reasonOf(await desk.settle(ask(after.guest, after.refund.id), staff)),
      'already-settled'
    );
    assert.equal(
      (await jobs(priceJob(after.adjustmentId)))[0]?.status,
      'queued'
    );
    assert.equal(
      accepted(await desk.settle(attestation, staff), 'sent again').replayed,
      true
    );
    assert.equal(await settlements(), 1);
    assert.ok(
      (await carriesOn(priceJob(after.adjustmentId))) instanceof
        DurableWorkDeferral
    );
    assert.equal(await after.refundState(), 'failed');
    stripe.arrive(after.refund.id, 'pending');
    assert.ok(
      (await work(priceJob(after.adjustmentId))) instanceof DurableWorkDeferral
    );
    assert.equal(await stateOf(after.guest, after.refund.id), 'processing');
    assert.equal(await after.refundState(), 'pending');
    const found = await emailOf(
      `booking:price-refund-found:${after.refund.id}`
    );
    assert.match(found.text, /do not pay the guest/u);
    await outdated(`booking:price-refund-failure:${after.refund.id}`);
    stripe.arrive(after.refund.id, 'failed');
    assert.equal(await work(priceJob(after.adjustmentId)), undefined);
    assert.equal(await after.refundState(), 'failed');
    await outdated(`booking:price-refund-found:${after.refund.id}`);
    await emailOf(`booking:price-refund-failure:${after.refund.id}:2`);
    const final = await desk.settle(ask(after.guest, after.refund.id), staff);
    assert.equal(final.ok && final.data.state, 'failed');
    for (const { refund } of [before, during, together, after])
      assert.equal(stripe.requested(refund.id), 1);
  }

  // A cancellation: its lost refunds hold the dates, also once its job has
  // given up, until staff end them. One turns up afterwards.
  {
    const { cancellationId, guest, job, refunds } =
      await lostCancellation('lost-cancellation');
    const [first, ...rest] = refunds;
    assert.ok(first && rest.length === 1);
    assert.equal((await listed(first.id))?.purpose, 'cancellation');
    assert.ok((await work(job)) instanceof DurableWorkDeferral);
    const asked = await emailOf(`booking:refund-unconfirmed:${first.id}`);
    assert.match(asked.text, /the dates remain reserved until/u);
    await giveUp(job);
    assert.equal(
      accepted(await desk.check(ask(guest, first.id), staff), 'check').data
        .state,
      'absent'
    );
    assert.equal((await jobs(job))[0]?.status, 'dead', 'nothing is known yet');
    assert.equal(await reservationState(guest), 'confirmed');

    // Staff learn about the one they gave up while the other is still open.
    const review = `booking:refund-review:${cancellationId}`;
    for (const refund of rest)
      accepted(await desk.settle(ask(guest, refund.id), staff), 'the others');
    assert.ok((await carriesOn(job)) instanceof DurableWorkDeferral);
    assert.equal(await reservationState(guest), 'confirmed');
    assert.ok((await work(review)) instanceof DurableWorkDeferral);
    for (const { id } of rest)
      assert.match(
        (await emailOf(`booking:refund-failure:${id}`)).text,
        /the dates remain reserved/u
      );

    await settleTogether(guest, first.id);
    // The site stops between the two ledgers, and the refund turns up. Asked
    // about now, it would keep the cancellation from ever completing.
    await completeInLedgerOnly(cancellationId);
    stripe.arrive(first.id);
    assert.ok((await work(review)) instanceof DurableWorkDeferral);
    assert.equal(await stateOf(guest, first.id), 'failed');
    assert.equal(await reservationState(guest), 'confirmed');
    assert.equal(await carriesOn(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await returned(guest), 0);
    assert.equal((await statusOf(guest))?.failedRefund?.amountMinor, 25_000);
    const failed = await emailOf(`booking:refund-failure:${first.id}`);
    assert.match(failed.text, /the dates are released/u);

    for (let round = 0; round < 2; round += 1)
      assert.ok((await work(review)) instanceof DurableWorkDeferral);
    assert.equal(await stateOf(guest, first.id), 'succeeded');
    assert.equal(await returned(guest), first.amountMinor);
    assert.equal(
      (await statusOf(guest))?.failedRefund?.amountMinor ?? 0,
      25_000 - first.amountMinor
    );
    assert.equal(
      await countOf(BOOKING_REFUND_FAILED_ACTION, cancellationId),
      refunds.length
    );
    assert.equal(await countOf(BOOKING_REFUND_FOUND_ACTION, cancellationId), 1);
    const found = await emailOf(`booking:refund-found:${first.id}`);
    assert.match(found.text, /do not pay the guest/u);
    await outdated(`booking:refund-failure:${first.id}`);
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  // A cancellation that lost its first refund and stopped before the second.
  // Settling the first sends nothing: staff hear that the second is still to
  // come, and the cancellation sends it. The first is found before anybody has
  // recorded that it failed, and staff still get the email.
  {
    const { cancellationId, guest, job, refunds } = await lostCancellation(
      'lost-and-unsent',
      async (first) => {
        await stripe.losing(() => work(first).catch(() => undefined));
      }
    );
    await giveUp(job);
    const lost = refunds.find(({ state }) => state === 'processing');
    const unsent = refunds.find(({ state }) => state === 'requested');
    assert.ok(lost && unsent && refunds.length === 2);
    assert.equal(await listed(unsent.id), undefined);
    const checked = accepted(
      await desk.check(ask(guest, lost.id), staff),
      'check'
    ).data;
    assert.equal(checked.state, 'absent');
    assert.equal(checked.unsentMinor, unsent.amountMinor);
    const settled = accepted(
      await desk.settle(ask(guest, lost.id), staff),
      'settle'
    ).data;
    assert.equal(settled.state, 'settled');
    assert.equal(settled.unsentMinor, unsent.amountMinor);
    const missing = await desk.check(ask(guest, unsent.id), staff);
    assert.equal(!missing.ok && missing.code, 'not-found');
    assert.equal(stripe.requested(unsent.id), 0, 'staff send no money');
    assert.equal(await stateOf(guest, unsent.id), 'requested');

    assert.equal(await carriesOn(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await returned(guest), unsent.amountMinor);

    stripe.arrive(lost.id);
    await work(`booking:refund-review:${cancellationId}`);
    assert.equal(await returned(guest), 25_000);
    assert.equal((await jobs(`booking:refund-failure:${lost.id}`)).length, 0);
    const found = await emailOf(`booking:refund-found:${lost.id}`);
    assert.match(found.text, /do not pay the guest/u);
    assert.equal((await statusOf(guest))?.failedRefund, undefined);
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  // A cancellation: the refunds turn up before the attestation, or while two
  // people and the worker act at once.
  {
    const before = await lostCancellation('late-cancellation-before');
    for (const { id } of before.refunds) {
      stripe.arrive(id);
      assert.equal(
        accepted(
          await desk.settle(ask(before.guest, id), staff),
          'attested although Stripe has it'
        ).data.state,
        'paid'
      );
      assert.deepEqual(await attestations(id), []);
    }
    await carriesOn(before.job);
    assert.equal(await reservationState(before.guest), 'cancelled');
    assert.equal(await returned(before.guest), 25_000);

    const together = await lostCancellation('late-cancellation-together');
    const arrive = () => {
      for (const { id } of together.refunds) stripe.arrive(id);
    };
    const racing = deskBehind(async () => arrive());
    await Promise.all([
      ...together.refunds.flatMap(({ id }) => [
        racing.settle(ask(together.guest, id), staff),
        racing.settle(ask(together.guest, id), staff)
      ]),
      work(together.job).catch(() => undefined)
    ]);
    arrive();
    await work(together.job).catch(() => undefined);
    assert.equal(await reservationState(together.guest), 'cancelled');
    await work(`booking:refund-review:${together.cancellationId}`);
    assert.equal(await returned(together.guest), 25_000);
    assert.equal((await statusOf(together.guest))?.failedRefund, undefined);
    for (const { id } of together.refunds)
      assert.equal(
        (await jobs(`booking:refund-found:${id}`)).length,
        (await attestations(id)).length,
        'staff hear about each refund they gave up in vain'
      );
    for (const { id } of [...before.refunds, ...together.refunds])
      assert.equal(stripe.requested(id), 1);
  }

  /** A cancellation whose refunds Stripe has accepted and the bank has not. */
  async function slowCancellation(label: string, payments: 1 | 2) {
    const guest = await splitStay(label, payments);
    const cancellationId = await request(guest);
    const job = cancellationJob(cancellationId);
    assert.ok(
      (await stripe.accepting(() => work(job))) instanceof DurableWorkDeferral
    );
    const refunds = await refundsOf(guest);
    assert.equal(refunds.length, payments);
    assert.equal(await reservationState(guest), 'confirmed');
    return { guest, cancellationId, job, refunds };
  }
  const financialProof = async (cancellationId: string) =>
    (
      await bookingDatabase
        .select({ proof: bookingCancellationRequests.financialProof })
        .from(bookingCancellationRequests)
        .where(eq(bookingCancellationRequests.id, cancellationId))
    )[0]?.proof as Record<string, unknown> | undefined;
  const completions = (cancellationId: string) =>
    countOf('booking.reservation.cancellation.complete', cancellationId);

  // A cancellation whose only refund failed at Stripe while the site still gave
  // up on that: its job is dead. Retried, two workers at once release the dates
  // without another refund, and staff hear that they have to pay the guest.
  {
    const { cancellationId, guest, job, refunds } = await slowCancellation(
      'failed-refund',
      1
    );
    const [refund] = refunds;
    assert.ok(refund);
    const [plan] = await paymentsDatabase
      .select({ correlationId: paymentsTransitionAudits.correlationId })
      .from(paymentsTransitionAudits)
      .where(eq(paymentsTransitionAudits.requestId, refund.requestId));
    stripe.arrive(refund.id, 'failed');
    assert.deepEqual(
      await refundExecution.executeRefund({
        refundId: refund.id,
        settlementId: refund.settlementId,
        correlationId: plan!.correlationId
      }),
      { ok: false, code: 'failed' }
    );
    assert.equal(await stateOf(guest, refund.id), 'failed');
    await giveUp(job);
    assert.equal(
      await bookingDatabase.transaction((tx) =>
        requeueDurableWorkInTransaction(tx, {
          owner: 'carlinacms.booking',
          deduplicationKey: job
        })
      ),
      'requeued'
    );
    await Promise.all([1, 2].map(() => work(job).catch(() => undefined)));
    assert.equal(await work(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await completions(cancellationId), 1);
    const proof = await financialProof(cancellationId);
    assert.equal(proof?.refundedMinor, 0);
    assert.equal(proof?.failedRefundMinor, 25_000);
    assert.equal(proof?.attestedAbsentMinor, undefined);
    assert.equal(await returned(guest), 0);

    const review = `booking:refund-review:${cancellationId}`;
    assert.equal(await carriesOn(review), undefined, 'nothing left to follow');
    const failed = await emailOf(`booking:refund-failure:${refund.id}`);
    assert.match(failed.text, /the dates are released/u);
    const status = await statusOf(guest);
    assert.equal(status?.delivery, 'refund-failed');
    assert.equal(status?.failedRefund?.amountMinor, 25_000);
    assert.equal(
      accepted(await desk.settle(ask(guest, refund.id), staff), 'settle').data
        .state,
      'failed'
    );
    assert.deepEqual(await attestations(refund.id), [], 'nothing to attest');
    assert.equal(stripe.requested(refund.id), 1);
  }

  // One refund fails beside one that the bank has not finished. The dates wait
  // for the second. The site then stops between the ledger's completion and
  // Booking's, and the bank returns the second refund at that very moment.
  {
    const { cancellationId, guest, job, refunds } = await slowCancellation(
      'failed-beside-pending',
      2
    );
    const [refused, slow] = refunds;
    assert.ok(refused && slow);
    stripe.arrive(refused.id, 'failed');
    assert.ok((await work(job)) instanceof DurableWorkDeferral);
    assert.equal(await reservationState(guest), 'confirmed');
    assert.equal(await stateOf(guest, slow.id), 'processing');
    const review = `booking:refund-review:${cancellationId}`;
    assert.ok((await carriesOn(review)) instanceof DurableWorkDeferral);
    const waiting = await emailOf(`booking:refund-failure:${refused.id}`);
    assert.match(waiting.text, /the dates remain reserved/u);
    const open = await statusOf(guest);
    assert.equal(open?.delivery, 'refund-pending');
    assert.equal(open.failedRefund?.amountMinor, refused.amountMinor);

    stripe.arrive(slow.id);
    await completeInLedgerOnly(cancellationId);
    stripe.arrive(slow.id, 'failed');
    assert.ok((await work(review)) instanceof DurableWorkDeferral);
    assert.equal(await stateOf(guest, slow.id), 'succeeded', 'not asked yet');
    assert.equal(await reservationState(guest), 'confirmed');
    assert.equal(await work(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    assert.equal(await completions(cancellationId), 1);
    const proof = await financialProof(cancellationId);
    assert.equal(proof?.refundedMinor, slow.amountMinor);
    assert.equal(proof?.failedRefundMinor, refused.amountMinor);

    // The review waited for its next turn; the completion makes it due.
    await carriesOn(review);
    assert.equal(await returned(guest), 0);
    assert.equal((await statusOf(guest))?.failedRefund?.amountMinor, 25_000);
    const later = await emailOf(`booking:refund-failure:${slow.id}`);
    assert.match(later.text, /the dates are released/u);
    assert.equal(
      await countOf(BOOKING_REFUND_FAILED_ACTION, cancellationId),
      2
    );
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  // One refund was lost and given up, and the other one fails: the proof keeps
  // the two apart, and neither counts as returned.
  {
    const { cancellationId, guest, job, refunds } = await lostCancellation(
      'lost-and-failed',
      async (first) => {
        await stripe.losing(() => work(first).catch(() => undefined));
      }
    );
    const lost = refunds.find(({ state }) => state === 'processing');
    const other = refunds.find(({ state }) => state === 'requested');
    assert.ok(lost && other);
    accepted(await desk.settle(ask(guest, lost.id), staff), 'settle');
    assert.ok(
      (await stripe.accepting(() => work(job))) instanceof DurableWorkDeferral
    );
    stripe.arrive(other.id, 'failed');
    assert.equal(await work(job), undefined);
    assert.equal(await reservationState(guest), 'cancelled');
    const proof = await financialProof(cancellationId);
    assert.equal(proof?.refundedMinor, 0);
    assert.equal(proof?.attestedAbsentMinor, lost.amountMinor);
    assert.equal(proof?.failedRefundMinor, other.amountMinor);
    for (const { id } of refunds) assert.equal(stripe.requested(id), 1);
  }

  console.log(
    'Lost refunds: attestation, late arrival and concurrent staff passed for price changes and cancellations.'
  );
  console.log(
    'Failed refunds: alone, beside a slow one, with two workers and after an interruption, cancellations completed.'
  );
}
