import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransactionalMailDeliveryError } from '@carlinacms/core/mail-delivery';
import {
  normalizePaymentCancellationCompletionProof,
  type PaymentCancellationRefund,
  type PaymentCancellationRefundReviewResult
} from '@carlinacms/domain-contracts';
import {
  auditEvents,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  DurableWorkDeferral,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import {
  bookingCancellationRequests,
  bookingReservations
} from '../../packages/modules/booking/src/server/db-schema';
import {
  hash,
  type RequestRow
} from '../../packages/modules/booking/src/server/cancellation-request-model';
import { bookingRefundFailureNotice } from '../../packages/modules/booking/src/server/refund-failure-notice.text';
import {
  BOOKING_REFUND_FAILED_ACTION,
  BOOKING_REFUND_FOUND_ACTION,
  BOOKING_REFUND_NOTICE_HANDLER_KEY,
  BOOKING_REFUND_NOTICE_TOPIC,
  BOOKING_REFUND_REVIEW_HANDLER_KEY,
  BOOKING_REFUND_REVIEW_TOPIC,
  createBookingRefundReviewHandlerRegistry
} from '../../packages/modules/booking/src/server/cancellation-refund-review';

const cancellationId = '11111111-1111-4111-8111-111111111111';
const reservationId = '22222222-2222-4222-8222-222222222222';
const refund: PaymentCancellationRefund = {
  refundId: '33333333-3333-4333-8333-333333333333',
  amountMinor: 20_000,
  currency: 'PLN'
};
const otherRefund: PaymentCancellationRefund = {
  ...refund,
  refundId: '44444444-4444-4444-8444-444444444444'
};
const completedAt = new Date('2026-12-01T10:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const communication = {
  internalRecipient: 'reception@example.test',
  internalLocale: 'en',
  messageIdDomain: 'example.test',
  retentionDays: 30
} as const;

function requestRow(open: boolean): RequestRow {
  const bindings = [
    {
      obligationId: '55555555-5555-4555-8555-555555555555',
      ownerReference: 'booking-test',
      amountMinor: 20_000,
      currency: 'PLN'
    }
  ];
  const fields = {
    reservationId,
    expectedVersion: 1,
    requestId: '66666666-6666-4666-8666-666666666666',
    correlationId: 'booking:test',
    actorReference: 'admin',
    bindingsHash: hash(bindings),
    quoteSnapshotHash: 'a'.repeat(64),
    scheduleSnapshotHash: 'b'.repeat(64)
  };
  const at = completedAt.toISOString();
  const proofRequest = {
    cancellationId,
    bindings,
    correlationId: 'booking:test',
    refundBasisPoints: 10_000,
    policyHash: 'c'.repeat(64),
    evaluatedAt: at
  };
  const proof = normalizePaymentCancellationCompletionProof(
    {
      ...proofRequest,
      proofVersion: 'payment-cancellation-completion-v1',
      collectionResolvedAt: at,
      completedAt: at,
      settledMinor: 20_000,
      refundedMinor: 20_000,
      policyRefundMinor: 20_000,
      refundsHash: 'd'.repeat(64)
    },
    proofRequest
  );
  if (!proof) throw new Error('Invalid test completion proof');
  return {
    id: cancellationId,
    reservationId,
    scheduleId: '77777777-7777-4777-8777-777777777777',
    reservationVersion: 1,
    quoteSnapshotHash: fields.quoteSnapshotHash,
    scheduleSnapshotHash: fields.scheduleSnapshotHash,
    bindings,
    bindingsHash: fields.bindingsHash,
    requestId: fields.requestId,
    requestHash: hash(fields),
    actorReference: 'admin',
    correlationId: 'booking:test',
    state: open ? 'collection-stopped' : 'completed',
    lockVersion: open ? 2 : 3,
    requestedAt: completedAt,
    updatedAt: completedAt,
    collectionStoppedAt: completedAt,
    completedAt: open ? null : completedAt,
    financialProof: open ? null : proof,
    financialProofHash: open ? null : hash(proof),
    resolution: null
  };
}

/** Keeps audit rows and queued jobs, which is all the review writes. */
function fakeDatabase(
  recorded: readonly string[] = [],
  found: readonly string[] = [],
  open = false
) {
  const audits: Record<string, unknown>[] = [
    ...recorded.map((refundId) => ({
      action: BOOKING_REFUND_FAILED_ACTION,
      payload: { refundId }
    })),
    ...found.map((refundId) => ({
      action: BOOKING_REFUND_FOUND_ACTION,
      payload: { refundId }
    }))
  ];
  const jobs: Record<string, unknown>[] = [];
  let state = open;
  const rows = (table: unknown): unknown[] => {
    if (table === bookingCancellationRequests) return [requestRow(state)];
    if (table === bookingReservations)
      return [
        { id: reservationId, arrival: '2027-03-01', departure: '2027-03-08' }
      ];
    if (table === auditEvents) return audits;
    if (table === durableOutboxJobs) return jobs.slice(-1);
    return [{ now: '2026-12-01 10:10:00.000000' }];
  };
  const query = (table: unknown) => {
    const result = Object.assign(Promise.resolve(rows(table)), {
      where: () => query(table),
      limit: () => query(table),
      for: () => query(table)
    });
    return result;
  };
  const database = {
    select: () =>
      Object.assign(query(undefined), {
        from: (table: unknown) => query(table)
      }),
    insert: (table: unknown) => ({
      values: (value: Record<string, unknown>) => {
        (table === auditEvents ? audits : jobs).push(value);
        return Object.assign(Promise.resolve(), {
          onDuplicateKeyUpdate: async () => undefined
        });
      }
    }),
    execute: async () => [[{ now: '2026-12-01 10:10:00.000000' }]],
    transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work(database)
  };
  const complete = () => {
    state = false;
  };
  return {
    database: database as unknown as BookingDatabase,
    audits,
    jobs,
    complete
  };
}

function job(topic: string, payload: object): DurableOutboxJob {
  return {
    owner: 'carlinacms.booking',
    topic,
    payload,
    status: 'processing',
    leaseExpiresAt: new Date(Date.now() + MINUTE)
  } as unknown as DurableOutboxJob;
}

const reviewJob = () =>
  job(BOOKING_REFUND_REVIEW_TOPIC, {
    contractVersion: 'booking-cancellation-refund-review-v1',
    cancellationId
  });
const noticeJob = (extra: object = {}) =>
  job(BOOKING_REFUND_NOTICE_TOPIC, {
    contractVersion: 'booking-cancellation-refund-failure-notice-v1',
    cancellationId,
    ...refund,
    ...extra
  });

function answer(
  overrides: Partial<
    Extract<PaymentCancellationRefundReviewResult, { ok: true }>
  > = {}
): PaymentCancellationRefundReviewResult {
  return {
    ok: true,
    pending: false,
    paidAt: completedAt.toISOString(),
    unanswered: false,
    failedRefunds: [],
    ...overrides
  };
}

function setup(
  options: {
    result?: PaymentCancellationRefundReviewResult;
    recorded?: readonly string[];
    found?: readonly string[];
    /** Booking has not completed the cancellation yet. */
    open?: boolean;
    notify?: boolean;
  } = {}
) {
  const store = fakeDatabase(options.recorded, options.found, options.open);
  const reviewRefunds = vi.fn(async () => options.result ?? answer());
  const sendTransactional = vi.fn(async () => ({ acceptedAt: new Date() }));
  const registry = createBookingRefundReviewHandlerRegistry({
    database: store.database,
    cancellationCompletion: { reviewRefunds },
    mailDelivery: { sendTransactional },
    ...(options.notify === false ? {} : { communication })
  });
  const renewLease = async () => undefined;
  return {
    ...store,
    reviewRefunds,
    sendTransactional,
    review: () =>
      registry[BOOKING_REFUND_REVIEW_HANDLER_KEY]!({
        job: reviewJob(),
        renewLease
      }),
    notice: (extra?: object) =>
      registry[BOOKING_REFUND_NOTICE_HANDLER_KEY]!({
        job: noticeJob(extra),
        renewLease
      })
  };
}

describe('Booking refund review', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(completedAt.getTime() + 10 * MINUTE));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [10 * MINUTE, 10 * MINUTE],
    [3 * 60 * MINUTE, 3 * 60 * MINUTE],
    [5 * DAY, DAY]
  ])('asks again later, %i ms after the refund', async (age, delay) => {
    vi.setSystemTime(new Date(completedAt.getTime() + age));
    const { review, audits, jobs } = setup();
    await expect(review()).resolves.toEqual(new DurableWorkDeferral(delay));
    expect(audits).toEqual([]);
    expect(jobs).toEqual([]);
  });

  it('stops when a bank can no longer return the refund', async () => {
    vi.setSystemTime(new Date(completedAt.getTime() + 31 * DAY));
    await expect(setup().review()).resolves.toBeUndefined();
    await expect(
      setup({ result: answer({ pending: true }) }).review()
    ).resolves.toEqual(new DurableWorkDeferral(DAY));
  });

  it('counts the 31 days from the payment, however late it was', async () => {
    vi.setSystemTime(new Date(completedAt.getTime() + 40 * DAY));
    const paidAt = new Date(completedAt.getTime() + 33 * DAY).toISOString();
    await expect(
      setup({
        result: answer({ paidAt, failedRefunds: [otherRefund] })
      }).review()
    ).resolves.toEqual(new DurableWorkDeferral(DAY));
  });

  it('has nothing to follow without a paid or unfinished refund', async () => {
    await expect(
      setup({ result: answer({ paidAt: null }) }).review()
    ).resolves.toBeUndefined();
  });

  it('keeps watching through an outage and reports one at the end', async () => {
    const result = answer({ unanswered: true });
    await expect(setup({ result }).review()).resolves.toBeInstanceOf(
      DurableWorkDeferral
    );
    vi.setSystemTime(new Date(completedAt.getTime() + 31 * DAY));
    await expect(setup({ result }).review()).rejects.toMatchObject({
      code: 'handler_failed'
    });
  });

  it('retries when the refunds cannot be read', async () => {
    await expect(
      setup({ result: { ok: false, code: 'unavailable' } }).review()
    ).rejects.toMatchObject({ code: 'handler_failed', retryable: true });
  });

  it('records a failed refund and queues one email for it', async () => {
    const { review, audits, jobs } = setup({
      result: answer({ paidAt: null, failedRefunds: [refund] })
    });
    await expect(review()).resolves.toBeUndefined();
    expect(audits).toMatchObject([
      {
        action: 'booking.reservation.cancellation.refund-failed',
        entityId: cancellationId,
        payload: { reservationId, ...refund }
      }
    ]);
    expect(jobs).toMatchObject([
      {
        topic: BOOKING_REFUND_NOTICE_TOPIC,
        maxAttempts: 24,
        deduplicationKey: `booking:refund-failure:${refund.refundId}`
      }
    ]);
  });

  it('records each refund once and keeps watching the others', async () => {
    const { review, audits, jobs } = setup({
      result: answer({ failedRefunds: [refund, otherRefund] }),
      recorded: [refund.refundId]
    });
    await expect(review()).resolves.toBeInstanceOf(DurableWorkDeferral);
    expect(audits).toHaveLength(2);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      deduplicationKey: `booking:refund-failure:${otherRefund.refundId}`
    });
  });

  it('watches a refund that staff gave up, and corrects the record if it turns up', async () => {
    const attestedAbsentAt = completedAt.toISOString();
    const watching = setup({
      result: answer({
        paidAt: null,
        failedRefunds: [refund],
        attestedAbsentAt
      }),
      recorded: [refund.refundId]
    });
    await expect(watching.review()).resolves.toEqual(
      new DurableWorkDeferral(10 * MINUTE)
    );
    expect(watching.jobs).toEqual([]);

    const turnedUp = setup({
      result: answer({
        acceptedRefunds: [{ ...refund, attestedAbsentBefore: true }]
      }),
      recorded: [refund.refundId]
    });
    await expect(turnedUp.review()).resolves.toBeInstanceOf(
      DurableWorkDeferral
    );
    expect(turnedUp.audits.at(-1)).toMatchObject({
      action: BOOKING_REFUND_FOUND_ACTION,
      payload: { ...refund, outcome: 'refund-found' }
    });
    expect(turnedUp.jobs).toMatchObject([
      {
        deduplicationKey: `booking:refund-found:${refund.refundId}`,
        payload: { ...refund, about: 'found' }
      }
    ]);
    // A second look adds nothing.
    await turnedUp.review();
    expect(turnedUp.jobs).toHaveLength(1);
  });

  it('reports a found refund that the bank then refuses as a new failure', async () => {
    const { review, jobs } = setup({
      result: answer({ paidAt: null, failedRefunds: [refund] }),
      recorded: [refund.refundId],
      found: [refund.refundId]
    });
    await review();
    expect(jobs).toMatchObject([
      {
        deduplicationKey: `booking:refund-failure:${refund.refundId}:2`,
        payload: { ...refund, occurrence: 2 }
      }
    ]);
  });

  it.each([
    ['given up', { paidAt: null, attestedAbsentAt: true }],
    ['paid', { paidAt: true }],
    ['refused', { paidAt: null }]
  ])(
    'watches a refund that was %s until the cancellation is complete',
    async (_, seen) => {
      const longAgo = new Date(Date.now() - 60 * DAY).toISOString();
      const result = answer({
        failedRefunds: [refund],
        paidAt: seen.paidAt ? longAgo : null,
        ...('attestedAbsentAt' in seen ? { attestedAbsentAt: longAgo } : {})
      });
      const open = setup({ result, recorded: [refund.refundId], open: true });
      await expect(open.review()).resolves.toBeInstanceOf(DurableWorkDeferral);
      expect(open.reviewRefunds).toHaveBeenCalledWith(expect.anything(), {
        leaveEnded: true
      });
    }
  );

  it('looks again at once when the cancellation completes during the review', async () => {
    const { complete, review, reviewRefunds, jobs } = setup({
      result: answer({ pending: true }),
      open: true
    });
    reviewRefunds.mockImplementationOnce(async () => {
      complete();
      return answer({ pending: true });
    });
    await expect(review()).resolves.toEqual(new DurableWorkDeferral(1));
    // By now the ended refunds are asked about, and one of them has failed.
    reviewRefunds.mockResolvedValueOnce(answer({ failedRefunds: [refund] }));
    await review();
    expect(reviewRefunds).toHaveBeenLastCalledWith(expect.anything(), {
      leaveEnded: false
    });
    expect(jobs).toMatchObject([
      { deduplicationKey: `booking:refund-failure:${refund.refundId}` }
    ]);
  });

  it('reports a refund that was given up and found before the first look', async () => {
    const { review, audits, jobs } = setup({
      result: answer({
        acceptedRefunds: [{ ...refund, attestedAbsentBefore: true }]
      })
    });
    await review();
    await review();
    expect(audits.map(({ action }) => action)).toEqual([
      BOOKING_REFUND_FAILED_ACTION,
      BOOKING_REFUND_FOUND_ACTION
    ]);
    expect(jobs).toMatchObject([
      { deduplicationKey: `booking:refund-found:${refund.refundId}` }
    ]);
  });

  it('says nothing about an accepted refund that never failed', async () => {
    const { review, audits, jobs } = setup({
      result: answer({
        acceptedRefunds: [{ ...refund, attestedAbsentBefore: false }]
      })
    });
    await review();
    expect(audits).toEqual([]);
    expect(jobs).toEqual([]);
  });

  it('emails staff about an unconfirmed and a found refund', async () => {
    const unconfirmed = setup({ open: true });
    await unconfirmed.notice({ about: 'unconfirmed' });
    expect(unconfirmed.sendTransactional).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        subject: `Refund not confirmed: ${reservationId}`,
        text: expect.stringContaining('mark the refund as failed'),
        messageId: `<booking-refund-failure.${refund.refundId}.unconfirmed@example.test>`
      }),
      undefined
    );
    // By now the refund was settled and the cancellation is done.
    const late = setup();
    await late.notice({ about: 'unconfirmed' });
    expect(late.sendTransactional).not.toHaveBeenCalled();

    const found = setup({
      recorded: [refund.refundId, refund.refundId],
      found: [refund.refundId, refund.refundId]
    });
    await found.notice({ about: 'found', occurrence: 2 });
    expect(found.sendTransactional).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        subject: `Refund found after all: ${reservationId}`,
        text: expect.stringContaining('do not pay the guest'),
        messageId: `<booking-refund-failure.${refund.refundId}.found.2@example.test>`
      }),
      undefined
    );
    await expect(setup().notice({ about: 'other' })).rejects.toMatchObject({
      retryable: false
    });
  });

  it('leaves an email unsent once it is out of date', async () => {
    const id = refund.refundId;
    const cases = [
      { recorded: [id], found: [id], job: {} },
      { recorded: [id, id], found: [id], job: {} },
      { recorded: [id, id], found: [id], job: { about: 'found' } },
      { recorded: [id], job: { about: 'unconfirmed' } }
    ];
    for (const { job: extra, ...events } of cases) {
      const { notice, sendTransactional } = setup(events);
      await notice(extra);
      expect(sendTransactional).not.toHaveBeenCalled();
    }
    const { notice, sendTransactional } = setup({
      recorded: [id, id],
      found: [id]
    });
    await notice({ occurrence: 2 });
    expect(sendTransactional).toHaveBeenCalledOnce();
  });

  it('records the failure without an email when Booking mail is off', async () => {
    const { review, audits, jobs } = setup({
      result: answer({ failedRefunds: [refund] }),
      notify: false
    });
    await review();
    expect(audits).toHaveLength(1);
    expect(jobs).toEqual([]);
  });

  it('emails staff with the amount and the state of the dates', async () => {
    const { notice, sendTransactional } = setup({ open: true });
    await notice();
    expect(sendTransactional).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: 'reception@example.test',
        subject: `Refund did not reach the guest: ${reservationId}`,
        text: expect.stringMatching(
          /PLN\s200\.00[\s\S]*the dates remain reserved/u
        ),
        messageId: `<booking-refund-failure.${refund.refundId}@example.test>`
      }),
      undefined
    );
  });

  it.each([
    ['retryable', true],
    ['uncertain', true],
    ['permanent', false]
  ] as const)(
    'treats a %s mail failure as such',
    async (outcome, retryable) => {
      const { notice, sendTransactional } = setup();
      sendTransactional.mockRejectedValue(
        new TransactionalMailDeliveryError(outcome)
      );
      await expect(notice()).rejects.toMatchObject({
        code: 'handler_failed',
        retryable
      });
    }
  );

  it.each(['en', 'pl', 'de'] as const)('writes the %s email', (locale) => {
    const input = {
      reservationReference: reservationId,
      arrival: '2027-03-01',
      departure: '2027-03-08',
      amountMinor: 20_000,
      currency: 'PLN',
      outcome: 'failed' as const
    };
    const released = bookingRefundFailureNotice(locale, {
      ...input,
      cause: { kind: 'cancellation', datesReleased: true }
    });
    const reserved = bookingRefundFailureNotice(locale, {
      ...input,
      cause: { kind: 'cancellation', datesReleased: false }
    });
    expect(released.subject).toContain(reservationId);
    expect(released.text).toContain('200');
    expect(released.text).not.toBe(reserved.text);
    const texts = (['failed', 'unconfirmed', 'found'] as const).flatMap(
      (outcome) =>
        (
          [
            { kind: 'cancellation', datesReleased: false },
            { kind: 'price-adjustment' }
          ] as const
        ).map(
          (cause) =>
            bookingRefundFailureNotice(locale, { ...input, outcome, cause })
              .text
        )
    );
    expect(new Set(texts).size).toBe(texts.length);
  });
});
