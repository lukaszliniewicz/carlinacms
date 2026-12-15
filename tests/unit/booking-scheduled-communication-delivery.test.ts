import { describe, expect, it, vi } from 'vitest';
import {
  TransactionalMailDeliveryError,
  type TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';
import type { OutboundCommunicationTimelineContract } from '@carlinacms/core/private-domain-capabilities';
import {
  BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS,
  createBookingScheduledCommunicationDeliveryHandler,
  createBookingScheduledCommunicationDeliveryHandlerRegistry,
  createBookingScheduledCommunicationDeliveryRepository,
  type BookingScheduledCommunicationPolicyTransaction
} from '@carlinacms/module-booking/server/scheduled-communication-delivery';
import { getBookingCommunicationTemplate } from '@carlinacms/module-booking/server/communication-catalogue';
import { renderBookingCommunication } from '@carlinacms/module-booking/server/communication-renderer';
import type {
  BookingCommunicationDeliveryPreparation,
  BookingCommunicationDeliveryRepository,
  BookingCommunicationDeliverySnapshot
} from '@carlinacms/module-booking/server/communication-delivery';
import {
  durablePayloadHash,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import { bookingScheduledMailDispatches } from '@carlinacms/module-booking/server/db-schema';
import { lockScheduledCommunicationEligibility } from '@carlinacms/module-booking/server/scheduled-communication-eligibility';

vi.mock(
  '@carlinacms/module-booking/server/scheduled-communication-eligibility',
  () => ({
    lockScheduledCommunicationEligibility: vi.fn(async () => true)
  })
);

const NOW = new Date('2026-10-09T12:00:00.000Z');
const ID = '11111111-1111-4111-8111-111111111111';
const LEASE = '22222222-2222-4222-8222-222222222222';
const OWNER = 'carlinacms.booking.scheduled-communication';

function job(overrides: Partial<DurableOutboxJob> = {}): DurableOutboxJob {
  return {
    id: 'job-1',
    owner: OWNER,
    topic: 'arrival-instructions',
    payload: {
      contractVersion: 'booking-scheduled-communication-v1',
      dispatchId: ID
    },
    payloadClassification: 'personal',
    payloadHash: 'hash',
    deduplicationKey: 'scheduled-dedupe-1',
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: NOW,
    retentionExpiresAt: new Date('2026-10-10T12:00:00.000Z'),
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: LEASE,
    leaseExpiresAt: new Date('2026-10-09T12:10:00.000Z'),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: 'scheduled-correlation-1',
    inboxReceiptId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides
  };
}

function snapshot(): BookingCommunicationDeliverySnapshot {
  return {
    id: ID,
    partyId: 'party-1',
    topic: 'arrival-instructions',
    recipient: 'guest@example.invalid',
    locale: 'pl',
    subject: 'Arrival',
    text: 'Private instructions',
    html: '<p>Private instructions</p>',
    messageId: '<scheduled@example.invalid>',
    deduplicationKey: 'scheduled-dedupe-1',
    correlationId: 'scheduled-correlation-1',
    createdAt: new Date('2026-10-09T11:00:00.000Z'),
    retentionExpiresAt: new Date('2026-10-10T12:00:00.000Z'),
    privacyVersion: 1,
    sendStartedAt: NOW,
    sendAttemptId: LEASE
  };
}

function fixture(preparation: BookingCommunicationDeliveryPreparation) {
  const repository: BookingCommunicationDeliveryRepository = {
    prepare: vi.fn(async () => preparation),
    markAccepted: vi.fn(async () => undefined),
    markDeliveryFailure: vi.fn(async () => undefined),
    markCrmRecorded: vi.fn(async () => undefined)
  };
  const mailDelivery = {
    send: vi.fn(async () => undefined),
    sendTransactional: vi.fn(async () => ({ acceptedAt: NOW }))
  } satisfies TransactionalMailDeliveryAdapter;
  const crmTimeline = {
    recordAccepted: vi.fn(async () => ({
      ok: true as const,
      outcome: 'recorded' as const,
      correlationId: 'scheduled-correlation-1'
    }))
  } satisfies OutboundCommunicationTimelineContract;
  const options = {
    database: {} as never,
    clock: { now: () => NOW },
    repository,
    mailDelivery,
    crmTimeline
  };
  const handler = createBookingScheduledCommunicationDeliveryHandler(options);
  const context = {
    job: job(),
    renewLease: vi.fn(async () => undefined)
  };
  return { handler, context, repository, mailDelivery, crmTimeline, options };
}

function queuedDatabase(
  options: {
    readonly databaseNow?: Date;
    readonly initialAvailableAt?: Date;
    readonly outboxAvailableAt?: Date;
    readonly accepted?: boolean;
  } = {}
) {
  const template = getBookingCommunicationTemplate(
    'arrival-instructions',
    'pl',
    'guest',
    1
  );
  const rendered = renderBookingCommunication(template, {
    arrivalDate: '2026-10-10',
    departureDate: '2026-10-12',
    guestName: 'Test Guest',
    resourceName: 'Test Resource',
    reservationReference: 'reservation-1',
    checkInTime: '14:00',
    checkOutTime: '11:00',
    location: 'Sample address',
    contactPhone: '+48000000000',
    arrivalInstructions: 'Entry instructions',
    keySafePin: ''
  });
  const currentJob = job();
  const outbox = {
    ...currentJob,
    availableAt: options.outboxAvailableAt ?? NOW,
    payloadHash: durablePayloadHash(currentJob.payload as never)
  };
  const dispatch = {
    id: ID,
    partyId: 'party-1',
    topic: 'arrival-instructions',
    recipientKind: 'guest',
    recipient: 'guest@example.invalid',
    locale: 'pl',
    templateId: template.templateId,
    templateVersion: template.templateVersion,
    templateHash: template.templateHash,
    renderedSubject: rendered.subject,
    renderedText: rendered.text,
    renderedHash: rendered.renderedHash,
    messageId: '<scheduled@example.invalid>',
    deduplicationKey: currentJob.deduplicationKey,
    correlationId: currentJob.correlationId,
    outboxJobId: currentJob.id,
    dispatchState: options.accepted ? 'accepted' : 'queued',
    sendStartedAt: options.accepted
      ? new Date('2026-10-09T11:30:00.000Z')
      : null,
    sendAttemptId: options.accepted ? LEASE : null,
    failureCode: null,
    acceptedAt: options.accepted ? NOW : null,
    providerMessageReference: null,
    crmRecordedAt: null,
    privacyState: 'active',
    privacyVersion: 1,
    retentionExpiresAt: currentJob.retentionExpiresAt,
    payloadRedactedAt: null,
    createdAt: new Date('2026-10-09T11:00:00.000Z'),
    basis: 'arrival',
    resourceId: 'resource-1',
    intakeId: 'intake-1',
    reservationId: 'reservation-1',
    paymentScheduleId: null,
    paymentScheduleItemId: null,
    paymentHoldId: null,
    sourceHash: 'a'.repeat(64),
    policyVersion: 3,
    policyHash: 'b'.repeat(64),
    availableAt: options.initialAvailableAt ?? NOW,
    eligibleUntil: new Date('2026-10-10T11:00:00.000Z')
  };
  const events: string[] = [];
  const writes: unknown[] = [];
  const tx = {
    execute: vi.fn(async () => [[{ now: options.databaseNow ?? NOW }]]),
    select: vi.fn((selection?: unknown) => {
      let table: unknown;
      const query = {
        from(value: unknown) {
          table = value;
          return query;
        },
        where() {
          return query;
        },
        limit() {
          return query;
        },
        for() {
          return query;
        },
        then(resolve: (rows: unknown[]) => unknown) {
          if (selection) {
            events.push(
              Object.keys(selection).length === 1
                ? 'initial-state-probe'
                : 'policy-probe'
            );
            return Promise.resolve(
              resolve([
                {
                  basis: dispatch.basis,
                  policyVersion: dispatch.policyVersion,
                  policyHash: dispatch.policyHash,
                  dispatchState: dispatch.dispatchState,
                  availableAt: dispatch.availableAt
                }
              ])
            );
          }
          events.push(
            table === durableOutboxJobs ? 'outbox-lock' : 'dispatch-lock'
          );
          return Promise.resolve(
            resolve([table === durableOutboxJobs ? outbox : dispatch])
          );
        }
      };
      return query;
    }),
    update: vi.fn((table: unknown) => {
      expect(table).toBe(bookingScheduledMailDispatches);
      return {
        set(values: unknown) {
          writes.push(values);
          return { where: async () => [{ affectedRows: 1 }] };
        }
      };
    })
  };
  const database = {
    transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx)
  };
  return { database, currentJob, events, writes, tx };
}

describe('scheduled Booking communication delivery', () => {
  it('registers only the scheduled owner and three topics', () => {
    const f = fixture({ kind: 'complete' });
    const registry = createBookingScheduledCommunicationDeliveryHandlerRegistry(
      f.options
    );
    expect(Object.keys(registry)).toEqual([
      ...BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS
    ]);
    expect(Object.keys(registry)).toEqual([
      `${OWNER}:payment-reminder`,
      `${OWNER}:payment-overdue-internal-notification`,
      `${OWNER}:arrival-instructions`
    ]);
  });

  it('rejects old owner, old contract, extra payload, and unrelated topic before provider use', async () => {
    const invalidJobOverrides: readonly Partial<DurableOutboxJob>[] = [
      { owner: 'carlinacms.booking' },
      {
        payload: {
          contractVersion: 'booking-communication-dispatch-v1',
          dispatchId: ID
        }
      },
      {
        payload: {
          contractVersion: 'booking-scheduled-communication-v1',
          dispatchId: ID,
          extra: true
        }
      },
      { topic: 'reservation-confirmation' }
    ];
    for (const override of invalidJobOverrides) {
      const f = fixture({ kind: 'send', dispatch: snapshot() });
      await expect(
        f.handler({ ...f.context, job: job(override) })
      ).rejects.toThrow();
      expect(f.repository.prepare).not.toHaveBeenCalled();
      expect(f.mailDelivery.sendTransactional).not.toHaveBeenCalled();
    }
  });

  it('sends one immutable text/HTML snapshot, renews its lease, and records scheduled CRM metadata', async () => {
    const f = fixture({ kind: 'send', dispatch: snapshot() });
    await f.handler(f.context);
    expect(f.context.renewLease).toHaveBeenCalledTimes(1);
    expect(f.mailDelivery.sendTransactional).toHaveBeenCalledWith({
      to: 'guest@example.invalid',
      subject: 'Arrival',
      text: 'Private instructions',
      html: '<p>Private instructions</p>',
      idempotencyKey: 'scheduled-dedupe-1',
      messageId: '<scheduled@example.invalid>'
    });
    expect(f.repository.markAccepted).toHaveBeenCalledTimes(1);
    expect(f.crmTimeline.recordAccepted).toHaveBeenCalledWith({
      partyId: 'party-1',
      dispatchId: ID,
      owner: OWNER,
      topic: 'arrival-instructions',
      locale: 'pl',
      acceptedAt: NOW.toISOString(),
      correlationId: 'scheduled-correlation-1'
    });
    expect(f.repository.markCrmRecorded).toHaveBeenCalledTimes(1);
  });

  it('completes suppressed work without SMTP or CRM and repairs accepted CRM without resending', async () => {
    const suppressed = fixture({ kind: 'complete' });
    await suppressed.handler(suppressed.context);
    expect(suppressed.mailDelivery.sendTransactional).not.toHaveBeenCalled();
    expect(suppressed.crmTimeline.recordAccepted).not.toHaveBeenCalled();

    const repair = fixture({
      kind: 'repair-crm',
      dispatch: snapshot(),
      acceptedAt: NOW
    });
    await repair.handler(repair.context);
    expect(repair.mailDelivery.sendTransactional).not.toHaveBeenCalled();
    expect(repair.crmTimeline.recordAccepted).toHaveBeenCalledTimes(1);
    expect(repair.repository.markCrmRecorded).toHaveBeenCalledTimes(1);
  });

  it('suppresses a disabled queued policy after source checks and before send intent', async () => {
    const f = queuedDatabase();
    const enabled = vi.fn(async () => false);
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: enabled
    });
    await expect(repo.prepare(f.currentJob, NOW)).resolves.toEqual({
      kind: 'complete'
    });
    expect(enabled).toHaveBeenCalledWith(
      {
        basis: 'arrival',
        policyVersion: 3,
        policyHash: 'b'.repeat(64)
      },
      f.tx
    );
    expect(f.events).toEqual([
      'initial-state-probe',
      'policy-probe',
      'outbox-lock',
      'dispatch-lock'
    ]);
    expect(f.writes).toEqual([
      { dispatchState: 'suppressed', failureCode: null }
    ]);
  });

  it('keeps queued work untouched when the policy callback fails', async () => {
    const f = queuedDatabase();
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: async () => {
        throw new Error('private settings unavailable');
      }
    });
    await expect(repo.prepare(f.currentJob, NOW)).rejects.toThrow(
      'handler_failed'
    );
    expect(f.events).toEqual(['initial-state-probe', 'policy-probe']);
    expect(f.writes).toHaveLength(0);
  });

  it('passes the current transaction to policy checking before a send intent', async () => {
    const f = queuedDatabase();
    const enabled = vi.fn(
      async (
        _input: unknown,
        transaction: BookingScheduledCommunicationPolicyTransaction
      ) => {
        expect(transaction).toBe(f.tx);
        expect(f.writes).toHaveLength(0);
        f.events.push('policy-callback');
        return true;
      }
    );
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: enabled
    });
    await expect(repo.prepare(f.currentJob, NOW)).resolves.toMatchObject({
      kind: 'send'
    });
    expect(enabled).toHaveBeenCalledTimes(1);
    expect(f.events).toEqual([
      'initial-state-probe',
      'policy-probe',
      'policy-callback',
      'outbox-lock',
      'dispatch-lock'
    ]);
    expect(f.writes).toMatchObject([{ dispatchState: 'sending' }]);
  });

  it('keeps the initial due time while an outbox retry moves its next claim forward', async () => {
    const later = new Date(NOW.getTime() + 60_000);
    const f = queuedDatabase({
      databaseNow: later,
      outboxAvailableAt: later
    });
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: async () => true
    });
    await expect(repo.prepare(f.currentJob, later)).resolves.toMatchObject({
      kind: 'send'
    });
    expect(f.writes).toMatchObject([{ dispatchState: 'sending' }]);
  });

  it('repairs accepted CRM without revalidating current business or settings state', async () => {
    const sourceLock = vi.mocked(lockScheduledCommunicationEligibility);
    sourceLock.mockClear();
    const f = queuedDatabase({ accepted: true });
    const enabled = vi.fn(async () => false);
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: enabled
    });
    await expect(repo.prepare(f.currentJob, NOW)).resolves.toMatchObject({
      kind: 'repair-crm',
      acceptedAt: NOW
    });
    expect(sourceLock).not.toHaveBeenCalled();
    expect(enabled).not.toHaveBeenCalled();
    expect(f.events).toEqual([
      'initial-state-probe',
      'outbox-lock',
      'dispatch-lock'
    ]);
    expect(f.writes).toHaveLength(0);
  });

  it('leaves a premature database-time claim queued without an SMTP intent', async () => {
    const future = new Date(NOW.getTime() + 60_000);
    const f = queuedDatabase({
      initialAvailableAt: future,
      outboxAvailableAt: future
    });
    const enabled = vi.fn(async () => true);
    const repo = createBookingScheduledCommunicationDeliveryRepository({
      database: f.database as never,
      isPolicyEnabled: enabled
    });
    await expect(repo.prepare(f.currentJob, NOW)).rejects.toThrow(
      'handler_failed'
    );
    expect(enabled).not.toHaveBeenCalled();
    expect(f.writes).toHaveLength(0);
  });

  it('preserves temporary rejection retry, permanent terminalization, and uncertain terminalization', async () => {
    for (const [error, failureCode, retryable] of [
      [new TransactionalMailDeliveryError('retryable'), 'retryable', true],
      [new TransactionalMailDeliveryError('permanent'), 'permanent', false],
      [new Error('ambiguous provider result'), 'uncertain', false]
    ] as const) {
      const f = fixture({ kind: 'send', dispatch: snapshot() });
      f.mailDelivery.sendTransactional.mockRejectedValueOnce(error);
      await expect(f.handler(f.context)).rejects.toMatchObject({ retryable });
      expect(f.repository.markDeliveryFailure).toHaveBeenCalledWith(
        expect.objectContaining({ failureCode })
      );
      expect(f.repository.markAccepted).not.toHaveBeenCalled();
      expect(f.crmTimeline.recordAccepted).not.toHaveBeenCalled();
    }
    const recovered = fixture({ kind: 'terminal' });
    await expect(recovered.handler(recovered.context)).rejects.toMatchObject({
      retryable: false
    });
    expect(recovered.mailDelivery.sendTransactional).not.toHaveBeenCalled();
  });
});
