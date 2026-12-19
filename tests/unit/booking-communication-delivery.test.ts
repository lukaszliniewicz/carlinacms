import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TransactionalMailDeliveryError,
  type TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';
import type { OutboundCommunicationTimelineContract } from '@carlinacms/domain-contracts';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  planBookingCommunicationDispatches
} from '@carlinacms/module-booking/server/communication';
import type { BookingGuestSnapshot } from '@carlinacms/module-booking/server/reservation-intake';
import {
  BOOKING_COMMUNICATION_HANDLER_KEYS,
  createBookingCommunicationDeliveryHandler,
  createBookingCommunicationDeliveryHandlerRegistry,
  type BookingCommunicationDeliveryRepository,
  type BookingCommunicationDeliverySnapshot
} from '@carlinacms/module-booking/server/communication-delivery';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';

const NOW = new Date('2026-08-28T12:00:00.000Z');
const GUEST: BookingGuestSnapshot = {
  snapshotVersion: 'booking-guest-snapshot-v1',
  snapshotId: 'guest-snapshot-1',
  partyId: 'party-1',
  partyVersion: 1,
  preferredLocale: 'pl-PL',
  givenName: 'Alicja',
  familyName: 'Gość',
  email: 'guest@example.com',
  phone: '+48123456789',
  address: {
    streetAddress: 'ul. Testowa 1',
    postalCode: '00-001',
    locality: 'Warsaw',
    countryCode: 'PL'
  }
};
const configuration = normalizeBookingCommunicationDispatchConfiguration({
  internalRecipient: 'bookings@example.com',
  internalLocale: 'en',
  messageIdDomain: 'mail.example.com',
  retentionDays: 30
})!;
const plans = planBookingCommunicationDispatches({
  reservationId: 'reservation-1',
  partyId: 'party-1',
  guest: GUEST,
  arrival: '2026-09-01',
  departure: '2026-09-05',
  resourceName: 'Seaside Villa',
  guestCount: 4,
  now: NOW,
  dispatchIds: [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  ],
  configuration
});

type Preparation = Awaited<
  ReturnType<BookingCommunicationDeliveryRepository['prepare']>
>;

function job(overrides: Partial<DurableOutboxJob> = {}): DurableOutboxJob {
  return {
    id: 'job-1',
    owner: 'carlinacms.booking',
    topic: 'reservation-confirmation',
    payload: {
      contractVersion: 'booking-communication-dispatch-v1',
      dispatchId: plans[0]!.id
    },
    payloadClassification: 'personal',
    payloadHash: 'hash',
    deduplicationKey: plans[0]!.deduplicationKey,
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: NOW,
    retentionExpiresAt: plans[0]!.retentionExpiresAt,
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: '33333333-3333-4333-8333-333333333333',
    leaseExpiresAt: new Date('2026-08-28T12:10:00.000Z'),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: plans[0]!.correlationId,
    inboxReceiptId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides
  };
}

function snapshot(index = 0): BookingCommunicationDeliverySnapshot {
  const plan = plans[index]!;
  return {
    id: plan.id,
    partyId: plan.partyId,
    topic: plan.topic,
    recipient: plan.recipient,
    locale: plan.locale,
    subject: plan.renderedSubject,
    text: plan.renderedText,
    messageId: plan.messageId,
    deduplicationKey: plan.deduplicationKey,
    correlationId: plan.correlationId,
    createdAt: NOW,
    retentionExpiresAt: plan.retentionExpiresAt,
    privacyVersion: 1,
    sendStartedAt: NOW,
    sendAttemptId: '33333333-3333-4333-8333-333333333333'
  };
}

function context(currentJob = job()) {
  return {
    job: currentJob,
    renewLease: vi.fn(async () => undefined)
  };
}

function mailDelivery(
  implementation: TransactionalMailDeliveryAdapter['sendTransactional']
) {
  return {
    send: vi.fn(async () => undefined),
    sendTransactional:
      vi.fn<TransactionalMailDeliveryAdapter['sendTransactional']>(
        implementation
      )
  } satisfies TransactionalMailDeliveryAdapter;
}

function crmTimeline(
  implementation: OutboundCommunicationTimelineContract['recordAccepted'] = async () => ({
    ok: true,
    outcome: 'recorded',
    correlationId: plans[0]!.correlationId
  })
) {
  return {
    recordAccepted:
      vi.fn<OutboundCommunicationTimelineContract['recordAccepted']>(
        implementation
      )
  } satisfies OutboundCommunicationTimelineContract;
}

function repository(
  preparation: Preparation
): BookingCommunicationDeliveryRepository & {
  accepted: unknown[];
  crm: unknown[];
  failures: unknown[];
} {
  const accepted: unknown[] = [];
  const crm: unknown[] = [];
  const failures: unknown[] = [];
  return {
    accepted,
    crm,
    failures,
    prepare: vi.fn(async () => preparation),
    markAccepted: vi.fn(async (value) => {
      accepted.push(value);
    }),
    markCrmRecorded: vi.fn(async (value) => {
      crm.push(value);
    }),
    markDeliveryFailure: vi.fn(async (value) => {
      failures.push(value);
    })
  };
}

function handlerFor(
  prepared: Preparation,
  mailDelivery: TransactionalMailDeliveryAdapter,
  crmTimeline: OutboundCommunicationTimelineContract,
  repo = repository(prepared)
) {
  const handler = createBookingCommunicationDeliveryHandler({
    database: {} as never,
    clock: { now: () => NOW },
    repository: repo,
    mailDelivery,
    crmTimeline
  });
  return { handler, repo };
}

describe('Booking communication durable delivery handler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes exactly the six closed registry keys', () => {
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const registry = createBookingCommunicationDeliveryHandlerRegistry({
      database: {} as never,
      repository: repository({ kind: 'complete' }),
      mailDelivery: mail,
      crmTimeline: crm
    });
    expect(Object.keys(registry)).toEqual([
      ...BOOKING_COMMUNICATION_HANDLER_KEYS
    ]);
    expect(new Set(Object.values(registry)).size).toBe(1);
  });

  it('rejects malformed worker jobs before repository or providers', async () => {
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const repo = repository({ kind: 'complete' });
    const handler = createBookingCommunicationDeliveryHandler({
      database: {} as never,
      repository: repo,
      mailDelivery: mail,
      crmTimeline: crm
    });
    await expect(
      handler(
        context({
          ...job(),
          payload: {
            contractVersion: 'booking-communication-dispatch-v1',
            dispatchId: plans[0]!.id,
            extra: 'nope'
          }
        })
      )
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    await expect(
      handler(
        context({
          ...job(),
          topic: 'arrival-instructions',
          payload: {
            contractVersion: 'booking-scheduled-communication-v1',
            dispatchId: plans[0]!.id
          }
        })
      )
    ).rejects.toBeInstanceOf(DurableWorkHandlerError);
    expect(repo.prepare).not.toHaveBeenCalled();
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('sends a queued snapshot, records CRM metadata, and completes', async () => {
    const mail = mailDelivery(async () => ({
      acceptedAt: new Date('2026-08-28T12:00:00.000Z'),
      providerMessageReference: 'smtp-1'
    }));
    const crm = crmTimeline(async () => ({
      ok: true,
      outcome: 'recorded',
      correlationId: plans[0]!.correlationId
    }));
    const prep: Preparation = { kind: 'send', dispatch: snapshot() };
    const { handler, repo } = handlerFor(prep, mail, crm);
    const ctx = context();
    await handler(ctx);
    expect(ctx.renewLease).toHaveBeenCalledTimes(1);
    expect(mail.sendTransactional).toHaveBeenCalledWith({
      to: 'guest@example.com',
      subject: plans[0]!.renderedSubject,
      text: plans[0]!.renderedText,
      idempotencyKey: plans[0]!.deduplicationKey,
      messageId: plans[0]!.messageId
    });
    expect(crm.recordAccepted).toHaveBeenCalledWith({
      partyId: 'party-1',
      dispatchId: plans[0]!.id,
      owner: 'carlinacms.booking',
      topic: 'reservation-confirmation',
      locale: 'pl',
      acceptedAt: '2026-08-28T12:00:00.000Z',
      correlationId: plans[0]!.correlationId
    });
    expect(JSON.stringify(crm.recordAccepted.mock.calls[0]![0])).not.toMatch(
      /guest@example\.com|Alicja|smtp-1/u
    );
    expect(repo.accepted).toHaveLength(1);
    expect(repo.crm).toHaveLength(1);
  });

  it("hands the job's shutdown signal to the mail provider call", async () => {
    const shutdown = new AbortController();
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const { handler } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crmTimeline()
    );

    await handler({ ...context(), signal: shutdown.signal });

    expect(mail.sendTransactional).toHaveBeenCalledWith(expect.anything(), {
      signal: shutdown.signal
    });
  });

  it('treats a shutdown seen before submission as retryable, not uncertain', async () => {
    const shutdown = new AbortController();
    shutdown.abort();
    const mail = mailDelivery(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    const { handler, repo } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crmTimeline()
    );

    await expect(
      handler({ ...context(), signal: shutdown.signal })
    ).rejects.toMatchObject({ retryable: true });
    expect(repo.failures).toMatchObject([{ failureCode: 'retryable' }]);
    // Nothing was handed to the provider, so the adapter was not called.
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('treats a shutdown during the first lease renewal as retryable, without calling the provider', async () => {
    const shutdown = new AbortController();
    const mail = mailDelivery(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    const { handler, repo } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crmTimeline()
    );
    const ctx = context();
    // The shutdown arrives after the check before submission, while the
    // heartbeat renews the lease for the first time.
    ctx.renewLease.mockImplementationOnce(async () => {
      shutdown.abort();
    });

    await expect(
      handler({ ...ctx, signal: shutdown.signal })
    ).rejects.toMatchObject({ retryable: true });
    expect(repo.failures).toMatchObject([{ failureCode: 'retryable' }]);
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('forwards an optional HTML alternative with the persisted plain text', async () => {
    const html = '<!doctype html><html><body><p>Hello</p></body></html>';
    const dispatch = { ...snapshot(), html };
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const { handler } = handlerFor({ kind: 'send', dispatch }, mail, crm);

    await handler(context());

    expect(mail.sendTransactional).toHaveBeenCalledWith({
      to: dispatch.recipient,
      subject: dispatch.subject,
      text: dispatch.text,
      html,
      idempotencyKey: dispatch.deduplicationKey,
      messageId: dispatch.messageId
    });
  });

  it('renews repeatedly while a slow provider call exceeds the original lease', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const repo = repository({ kind: 'send', dispatch: snapshot() });
    const mail = mailDelivery(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
      return { acceptedAt: new Date() };
    });
    const crm = crmTimeline(async () => ({
      ok: true,
      outcome: 'recorded',
      correlationId: plans[0]!.correlationId
    }));
    const handler = createBookingCommunicationDeliveryHandler({
      database: {} as never,
      clock: { now: () => new Date() },
      repository: repo,
      mailDelivery: mail,
      crmTimeline: crm
    });
    const ctx = context(
      job({
        leaseExpiresAt: new Date(NOW.getTime() + 90)
      })
    );

    const delivery = handler(ctx);
    await vi.advanceTimersByTimeAsync(101);
    await delivery;

    expect(ctx.renewLease.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(repo.accepted).toHaveLength(1);
    expect(repo.crm).toHaveLength(1);
  });

  it('measures the lease with the Booking clock rather than the process clock', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const repo = repository({ kind: 'send', dispatch: snapshot() });
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const handler = createBookingCommunicationDeliveryHandler({
      database: {} as never,
      clock: { now: () => new Date(NOW.getTime() + 10 * 60_000) },
      repository: repo,
      mailDelivery: mail,
      crmTimeline: crmTimeline()
    });

    await expect(
      handler(context(job({ leaseExpiresAt: new Date(NOW.getTime() + 90) })))
    ).rejects.toBeInstanceOf(DurableWorkLeaseLostError);
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('repairs accepted CRM state without sending again and treats recorded state as a no-op', async () => {
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline(async () => ({
      ok: true,
      outcome: 'replayed',
      correlationId: plans[0]!.correlationId
    }));
    const accepted: Preparation = {
      kind: 'repair-crm',
      dispatch: snapshot(),
      acceptedAt: new Date('2026-08-28T12:00:00.000Z')
    };
    const { handler, repo } = handlerFor(accepted, mail, crm);
    await handler(context());
    expect(mail.sendTransactional).not.toHaveBeenCalled();
    expect(crm.recordAccepted).toHaveBeenCalledTimes(1);
    expect(repo.crm).toHaveLength(1);

    const noOp = handlerFor({ kind: 'complete' }, mail, crm);
    await noOp.handler(context());
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('marks explicit retryable rejection and permits one later attempt', async () => {
    const repo = repository({ kind: 'send', dispatch: snapshot() });
    const mail = mailDelivery(
      vi
        .fn()
        .mockRejectedValueOnce(new TransactionalMailDeliveryError('retryable'))
        .mockResolvedValueOnce({ acceptedAt: NOW })
    );
    const crm = crmTimeline();
    const { handler } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crm,
      repo
    );
    await expect(handler(context())).rejects.toMatchObject({ retryable: true });
    expect(repo.failures).toMatchObject([{ failureCode: 'retryable' }]);
    await handler(context());
    expect(mail.sendTransactional).toHaveBeenCalledTimes(2);
    expect(repo.accepted).toHaveLength(1);
  });

  it('delivers the reminder topic to the guest recipient', async () => {
    const reminder = { ...snapshot(), topic: 'payment-reminder' as const };
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const { handler } = handlerFor(
      { kind: 'send', dispatch: reminder },
      mail,
      crm
    );
    await handler(context(job({ topic: 'payment-reminder' })));
    expect(mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'guest@example.com'
      })
    );
    expect(crm.recordAccepted).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: 'payment-reminder'
      })
    );
  });

  it('terminalizes explicit permanent rejection and an ambiguous provider outcome', async () => {
    const crm = crmTimeline();
    for (const [error, code] of [
      [new TransactionalMailDeliveryError('permanent'), 'permanent'],
      [new Error('opaque provider details'), 'uncertain']
    ] as const) {
      const repo = repository({ kind: 'send', dispatch: snapshot() });
      const mail = mailDelivery(async () => {
        throw error;
      });
      const { handler } = handlerFor(
        { kind: 'send', dispatch: snapshot() },
        mail,
        crm,
        repo
      );
      await expect(handler(context())).rejects.toMatchObject({
        retryable: false
      });
      expect(repo.failures).toMatchObject([{ failureCode: code }]);
      expect(mail.sendTransactional).toHaveBeenCalledTimes(1);
      expect(repo.accepted).toHaveLength(0);
    }
  });

  it('never sends a recovered or terminalized intent', async () => {
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const { handler } = handlerFor({ kind: 'terminal' }, mail, crm);
    await expect(handler(context())).rejects.toMatchObject({
      retryable: false
    });
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('does not retry a permanent failure on a later claimed job', async () => {
    const repo = repository({ kind: 'send', dispatch: snapshot() });
    repo.prepare = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'send', dispatch: snapshot() })
      .mockResolvedValueOnce({ kind: 'terminal' });
    const mail = mailDelivery(async () => {
      throw new TransactionalMailDeliveryError('permanent');
    });
    const { handler } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crmTimeline(),
      repo
    );
    await expect(handler(context())).rejects.toMatchObject({
      retryable: false
    });
    await expect(handler(context())).rejects.toMatchObject({
      retryable: false
    });
    expect(mail.sendTransactional).toHaveBeenCalledTimes(1);
  });

  it('leaves accepted result unrecorded when the acceptance write fails', async () => {
    const repo = repository({ kind: 'send', dispatch: snapshot() });
    repo.markAccepted = vi.fn(async () => {
      throw new Error('database unavailable');
    });
    const mail = mailDelivery(async () => ({ acceptedAt: NOW }));
    const crm = crmTimeline();
    const { handler } = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mail,
      crm,
      repo
    );
    await expect(handler(context())).rejects.toThrow('database unavailable');
    expect(repo.failures).toHaveLength(0);
    expect(crm.recordAccepted).not.toHaveBeenCalled();
    expect(mail.sendTransactional).toHaveBeenCalledTimes(1);
  });

  it('fails safely on provider errors, invalid results, CRM errors, and lease loss', async () => {
    const crm = crmTimeline(async () => ({
      ok: true,
      outcome: 'recorded',
      correlationId: plans[0]!.correlationId
    }));
    const throwingMail = mailDelivery(async () => {
      throw new Error('guest@example.com secret');
    });
    const throwing = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      throwingMail,
      crm
    );
    let thrown: unknown;
    try {
      await throwing.handler(context());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ name: 'DurableWorkHandlerError' });
    expect(String(thrown)).not.toContain('guest@example.com');
    expect(throwing.repo.failures).toMatchObject([
      { failureCode: 'uncertain' }
    ]);

    const invalidMail = mailDelivery(async () => ({
      // Simulate an untrusted provider returning a malformed timestamp so the runtime check is exercised.
      acceptedAt: 'not-a-date' as unknown as Date
    }));
    const invalid = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      invalidMail,
      crm
    );
    await expect(invalid.handler(context())).rejects.toBeInstanceOf(
      DurableWorkHandlerError
    );
    expect(crm.recordAccepted).not.toHaveBeenCalled();

    const badCrm = crmTimeline(async () => ({
      ok: false,
      error: {
        code: 'not-found',
        retryable: false,
        correlationId: plans[0]!.correlationId
      }
    }));
    const accepted = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mailDelivery(async () => ({
        acceptedAt: new Date('2026-08-28T12:00:00.000Z')
      })),
      badCrm
    );
    await expect(accepted.handler(context())).rejects.toBeInstanceOf(
      DurableWorkHandlerError
    );
    expect(accepted.repo.accepted).toHaveLength(1);
    expect(accepted.repo.crm).toHaveLength(0);

    const lostRepo = repository({ kind: 'send', dispatch: snapshot() });
    lostRepo.markAccepted = vi.fn(async () => {
      throw new DurableWorkLeaseLostError();
    });
    const lost = handlerFor(
      { kind: 'send', dispatch: snapshot() },
      mailDelivery(async () => ({
        acceptedAt: new Date('2026-08-28T12:00:00.000Z')
      })),
      crm,
      lostRepo
    );
    await expect(lost.handler(context())).rejects.toBeInstanceOf(
      DurableWorkLeaseLostError
    );
    expect(crm.recordAccepted).not.toHaveBeenCalled();
  });

  it('requires transactional mail and CRM capability at composition', () => {
    expect(() =>
      createBookingCommunicationDeliveryHandler({
        database: {} as never,
        mailDelivery: { send: vi.fn() },
        crmTimeline: { recordAccepted: vi.fn() }
      } as never)
    ).toThrow(/transactional mail/u);
  });
});
