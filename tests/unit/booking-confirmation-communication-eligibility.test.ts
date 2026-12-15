import { describe, expect, it, vi } from 'vitest';
import {
  DurableWorkHandlerError,
  durablePayloadHash,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import { planBookingCommunicationDispatches } from '../../packages/modules/booking/src/server/communication-dispatch';
import { createBookingCommunicationDeliveryRepository } from '../../packages/modules/booking/src/server/communication-delivery';
import { isBookingConfirmationCommunicationEligible } from '../../packages/modules/booking/src/server/confirmation-communication-eligibility';
import {
  bookingCancellationRequests,
  bookingCommunicationDispatches,
  bookingReservations,
  bookingResources
} from '../../packages/modules/booking/src/server/db-schema';

const NOW = new Date('2026-08-28T12:00:00.000Z');
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';
const RESOURCE_ID = '55555555-5555-4555-8555-555555555555';
const JOB_ID = '66666666-6666-4666-8666-666666666666';
const LEASE_TOKEN = '77777777-7777-4777-8777-777777777777';

const plans = planBookingCommunicationDispatches({
  reservationId: RESERVATION_ID,
  partyId: 'party-1',
  guest: {
    snapshotVersion: 'booking-guest-snapshot-v1',
    snapshotId: 'guest-snapshot-1',
    partyId: 'party-1',
    partyVersion: 1,
    preferredLocale: 'en',
    givenName: 'Test',
    familyName: 'Guest',
    email: 'guest@example.com',
    phone: '+48123456789',
    address: {
      streetAddress: 'Test street 1',
      postalCode: '00-001',
      locality: 'Warsaw',
      countryCode: 'PL'
    }
  },
  arrival: '2026-09-01',
  departure: '2026-09-05',
  resourceName: 'Test Resource',
  guestCount: 2,
  now: NOW,
  dispatchIds: [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  ],
  configuration: {
    internalRecipient: 'bookings@example.com',
    internalLocale: 'en',
    messageIdDomain: 'mail.example.com',
    retentionDays: 30
  }
});

type ConfirmationTopic =
  'reservation-confirmation' | 'reservation-internal-notification';

function planFor(topic: ConfirmationTopic) {
  return plans.find((plan) => plan.topic === topic)!;
}

function eligibleJob(topic: string = 'reservation-confirmation') {
  const plan = planFor(
    topic === 'reservation-internal-notification'
      ? topic
      : 'reservation-confirmation'
  );
  return {
    id: JOB_ID,
    topic,
    payload: {
      contractVersion: 'booking-communication-dispatch-v1',
      dispatchId: plan.id
    }
  } as const;
}

type EligibilityRows = {
  readonly dispatches?: readonly Record<string, unknown>[];
  readonly reservationHints?: readonly Record<string, unknown>[];
  readonly resources?: readonly Record<string, unknown>[];
  readonly reservations?: readonly Record<string, unknown>[];
  readonly cancellationRequests?: readonly Record<string, unknown>[];
};

function eligibilityTransaction(rows: EligibilityRows = {}) {
  const events: string[] = [];
  const tx = {
    select(_selection?: Record<string, unknown>) {
      let table: unknown;
      let locking = false;
      let maximumRows = Number.POSITIVE_INFINITY;
      const query = {
        from(value: unknown) {
          table = value;
          return query;
        },
        where() {
          return query;
        },
        limit(value: number) {
          maximumRows = value;
          return query;
        },
        for() {
          locking = true;
          return query;
        },
        then(
          resolve: (value: readonly Record<string, unknown>[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) {
          let result: readonly Record<string, unknown>[];
          if (table === bookingCommunicationDispatches) {
            events.push('dispatch-hint');
            result = rows.dispatches ?? [];
          } else if (table === bookingReservations && locking) {
            events.push('reservation-lock');
            result = rows.reservations ?? [];
          } else if (table === bookingReservations) {
            events.push('reservation-hint');
            result = rows.reservationHints ?? [];
          } else if (table === bookingResources) {
            events.push(locking ? 'resource-lock' : 'resource-read');
            result = rows.resources ?? [];
          } else if (table === bookingCancellationRequests) {
            events.push(locking ? 'cancellation-lock' : 'cancellation-read');
            result = rows.cancellationRequests ?? [];
          } else {
            throw new Error('Unexpected table in eligibility query.');
          }
          return Promise.resolve(result.slice(0, maximumRows)).then(
            resolve,
            reject
          );
        }
      };
      return query;
    }
  };
  return { tx: tx as never, events };
}

function authorityRows(
  topic: ConfirmationTopic = 'reservation-confirmation',
  state = 'confirmed',
  overrides: EligibilityRows = {}
): EligibilityRows {
  const plan = planFor(topic);
  return {
    dispatches: [
      {
        id: plan.id,
        reservationId: RESERVATION_ID,
        outboxJobId: JOB_ID,
        topic
      }
    ],
    reservationHints: [{ resourceId: RESOURCE_ID }],
    resources: [{ id: RESOURCE_ID }],
    reservations: [{ id: RESERVATION_ID, resourceId: RESOURCE_ID, state }],
    cancellationRequests: [],
    ...overrides
  };
}

async function checkEligibility(
  rows: EligibilityRows,
  topic: ConfirmationTopic = 'reservation-confirmation'
) {
  const fixture = eligibilityTransaction(rows);
  const result = await isBookingConfirmationCommunicationEligible(
    fixture.tx,
    eligibleJob(topic) as never
  );
  return { result, events: fixture.events };
}

function leasedJob(topic: ConfirmationTopic) {
  const plan = planFor(topic);
  const payload = plan.payload;
  return {
    id: JOB_ID,
    owner: 'carlinacms.booking',
    topic,
    payload,
    payloadClassification: 'personal',
    payloadHash: durablePayloadHash(payload),
    deduplicationKey: plan.deduplicationKey,
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: NOW,
    retentionExpiresAt: plan.retentionExpiresAt,
    payloadRedactedAt: null,
    leaseOwner: 'worker-1',
    leaseToken: LEASE_TOKEN,
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    correlationId: plan.correlationId,
    inboxReceiptId: null,
    createdAt: NOW,
    updatedAt: NOW
  } satisfies DurableOutboxJob;
}

function dispatchRow(
  topic: ConfirmationTopic,
  state: 'queued' | 'accepted' | 'sending' | 'suppressed' = 'queued'
) {
  const plan = planFor(topic);
  const acceptedAt = state === 'accepted' ? NOW : null;
  return {
    id: plan.id,
    reservationId: RESERVATION_ID,
    partyId: plan.partyId,
    topic: plan.topic,
    recipientKind: plan.recipientKind,
    recipient: plan.recipient,
    locale: plan.locale,
    templateId: plan.templateId,
    templateVersion: plan.templateVersion,
    templateHash: plan.templateHash,
    renderedSubject: plan.renderedSubject,
    renderedText: plan.renderedText,
    renderedHash: plan.renderedHash,
    messageId: plan.messageId,
    deduplicationKey: plan.deduplicationKey,
    correlationId: plan.correlationId,
    outboxJobId: JOB_ID,
    dispatchState: state,
    sendStartedAt:
      state === 'queued' || state === 'suppressed'
        ? null
        : new Date(NOW.getTime() - 1_000),
    sendAttemptId:
      state === 'queued' || state === 'suppressed' ? null : LEASE_TOKEN,
    failureCode: null,
    acceptedAt,
    providerMessageReference: null,
    crmRecordedAt: null,
    privacyState: 'active',
    privacyVersion: 1,
    retentionExpiresAt: plan.retentionExpiresAt,
    payloadRedactedAt: null,
    createdAt: new Date(NOW.getTime() - 60_000)
  };
}

function preparationDatabase(
  topic: ConfirmationTopic,
  state: 'queued' | 'accepted' | 'sending' | 'suppressed',
  cancellationRequests: readonly Record<string, unknown>[] = [],
  failureAt?: string
) {
  const currentJob = leasedJob(topic);
  const outbox = { ...currentJob };
  const dispatch = dispatchRow(topic, state);
  const events: string[] = [];
  const writes: Record<string, unknown>[] = [];
  const committedWrites: Record<string, unknown>[] = [];
  const tx = {
    select(selection?: Record<string, unknown>) {
      let table: unknown;
      let locking = false;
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
          locking = true;
          return query;
        },
        then(
          resolve: (value: readonly Record<string, unknown>[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) {
          let result: readonly Record<string, unknown>[];
          if (table === bookingCommunicationDispatches) {
            if (selection && 'dispatchState' in selection) {
              events.push('dispatch-probe');
              result = [{ dispatchState: dispatch.dispatchState }];
            } else if (locking) {
              events.push('dispatch-lock');
              result = [dispatch];
            } else {
              events.push('dispatch-hint');
              result = [dispatch];
            }
          } else if (table === bookingReservations && locking) {
            events.push('reservation-lock');
            result = [
              {
                id: RESERVATION_ID,
                resourceId: RESOURCE_ID,
                state: 'confirmed'
              }
            ];
          } else if (table === bookingReservations) {
            events.push('reservation-hint');
            result = [{ resourceId: RESOURCE_ID }];
          } else if (table === bookingResources) {
            events.push(locking ? 'resource-lock' : 'resource-read');
            result = [{ id: RESOURCE_ID }];
          } else if (table === bookingCancellationRequests) {
            events.push(locking ? 'cancellation-lock' : 'cancellation-read');
            result = cancellationRequests;
          } else if (table === durableOutboxJobs) {
            events.push('outbox-lock');
            result = [outbox];
          } else {
            throw new Error('Unexpected table in repository query.');
          }
          if (events.at(-1) === failureAt) {
            const error = new Error('private database detail');
            if (reject) {
              reject(error);
              return Promise.resolve();
            }
            throw error;
          }
          return Promise.resolve(result).then(resolve, reject);
        }
      };
      return query;
    },
    update(table: unknown) {
      expect(table).toBe(bookingCommunicationDispatches);
      return {
        set(values: Record<string, unknown>) {
          writes.push(values);
          return { where: async () => [{ affectedRows: 1 }] };
        }
      };
    }
  };
  const transaction = vi.fn(
    async (callback: (transaction: typeof tx) => Promise<unknown>) => {
      const firstWrite = writes.length;
      const result = await callback(tx);
      committedWrites.push(...writes.slice(firstWrite));
      return result;
    }
  );
  const database = { transaction };
  return {
    database: database as never,
    currentJob,
    events,
    writes,
    committedWrites,
    transaction
  };
}

describe('Booking confirmation communication eligibility', () => {
  it.each([
    'reservation-confirmation',
    'reservation-internal-notification'
  ] as const)(
    'allows an eligible %s across the live reservation states',
    async (topic) => {
      for (const state of ['confirmed', 'checked-in', 'completed'] as const) {
        const outcome = await checkEligibility(
          authorityRows(topic, state),
          topic
        );
        expect(outcome.result).toBe(true);
        expect(outcome.events).toEqual([
          'dispatch-hint',
          'reservation-hint',
          'resource-lock',
          'reservation-lock',
          'cancellation-lock'
        ]);
      }
    }
  );

  it.each(['cancelled', 'unknown', 'pending'] as const)(
    'denies reservation state %s',
    async (state) => {
      const { result } = await checkEligibility(
        authorityRows(undefined, state)
      );
      expect(result).toBe(false);
    }
  );

  it.each(['requested', 'completed'] as const)(
    'denies a cancellation request in state %s',
    async (state) => {
      const { result } = await checkEligibility(
        authorityRows('reservation-confirmation', 'confirmed', {
          cancellationRequests: [{ id: 'cancellation-1', state }]
        })
      );
      expect(result).toBe(false);
    }
  );

  it('does no Booking authority queries for unrelated old topics', async () => {
    const select = vi.fn(() => {
      throw new Error('A non-confirmation topic must bypass business policy.');
    });
    const result = await isBookingConfirmationCommunicationEligible(
      { select } as never,
      eligibleJob('payment-reminder') as never
    );
    expect(result).toBe(true);
    expect(select).not.toHaveBeenCalled();
  });

  it.each([
    ['missing dispatch', { dispatches: [] }],
    [
      'ambiguous dispatch',
      {
        dispatches: [
          ...authorityRows().dispatches!,
          ...authorityRows().dispatches!
        ]
      }
    ],
    [
      'dispatch linked to another outbox job',
      {
        dispatches: [
          { ...authorityRows().dispatches![0], outboxJobId: 'other-job' }
        ]
      }
    ],
    ['missing reservation hint', { reservationHints: [] }],
    [
      'ambiguous reservation hint',
      {
        reservationHints: [
          { resourceId: RESOURCE_ID },
          { resourceId: RESOURCE_ID }
        ]
      }
    ],
    ['missing resource', { resources: [] }],
    ['missing reservation', { reservations: [] }],
    [
      'mismatched resource linkage',
      {
        reservations: [
          {
            id: RESERVATION_ID,
            resourceId: 'other-resource',
            state: 'confirmed'
          }
        ]
      }
    ]
  ] as const)('fails closed for %s', async (_name, overrides) => {
    const { result } = await checkEligibility(
      authorityRows('reservation-confirmation', 'confirmed', overrides)
    );
    expect(result).toBe(false);
  });

  it('locks the resource before the reservation and checks cancellation after both locks', async () => {
    const { result, events } = await checkEligibility(authorityRows());
    expect(result).toBe(true);
    expect(events).toEqual([
      'dispatch-hint',
      'reservation-hint',
      'resource-lock',
      'reservation-lock',
      'cancellation-lock'
    ]);
  });

  it('suppresses a queued send before creating a send intent when cancellation exists', async () => {
    const fixture = preparationDatabase('reservation-confirmation', 'queued', [
      { id: 'cancellation-1', state: 'requested' }
    ]);
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    const preparation = await repository.prepare(fixture.currentJob, NOW);

    expect(preparation.kind).toBe('complete');
    expect(fixture.writes).toEqual([
      { dispatchState: 'suppressed', failureCode: null }
    ]);
    expect(fixture.writes).not.toContainEqual(
      expect.objectContaining({ dispatchState: 'sending' })
    );
    expect(fixture.events).toEqual([
      'dispatch-probe',
      'dispatch-hint',
      'reservation-hint',
      'resource-lock',
      'reservation-lock',
      'cancellation-lock',
      'outbox-lock',
      'dispatch-lock'
    ]);
  });

  it('wraps transient eligibility database errors in the safe handler error', async () => {
    const fixture = preparationDatabase(
      'reservation-confirmation',
      'queued',
      [],
      'dispatch-hint'
    );
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    await expect(
      repository.prepare(fixture.currentJob, NOW)
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    } satisfies Partial<DurableWorkHandlerError>);
    expect(fixture.writes).toEqual([]);
  });

  it('completes a suppressed confirmation replay after revalidating its lease and snapshot', async () => {
    const fixture = preparationDatabase(
      'reservation-confirmation',
      'suppressed'
    );
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    const preparation = await repository.prepare(fixture.currentJob, NOW);

    expect(preparation.kind).toBe('complete');
    expect(fixture.writes).toEqual([]);
    expect(fixture.events).toEqual([
      'dispatch-probe',
      'outbox-lock',
      'dispatch-lock'
    ]);
  });

  it('retries one transient transaction conflict and commits one suppression', async () => {
    const fixture = preparationDatabase('reservation-confirmation', 'queued', [
      { id: 'cancellation-1', state: 'requested' }
    ]);
    fixture.transaction.mockRejectedValueOnce(
      new Error('database read conflict', {
        cause: { code: 'ER_CHECKREAD', errno: 1020 }
      })
    );
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    const preparation = await repository.prepare(fixture.currentJob, NOW);

    expect(preparation.kind).toBe('complete');
    expect(fixture.transaction).toHaveBeenCalledTimes(2);
    expect(fixture.writes).toEqual([
      { dispatchState: 'suppressed', failureCode: null }
    ]);
    expect(fixture.committedWrites).toEqual([
      { dispatchState: 'suppressed', failureCode: null }
    ]);
  });

  it('bounds repeated transient transaction conflicts at three attempts', async () => {
    const fixture = preparationDatabase('reservation-confirmation', 'queued', [
      { id: 'cancellation-1', state: 'requested' }
    ]);
    fixture.transaction.mockRejectedValue(
      new Error('database read conflict', {
        cause: { code: 'ER_CHECKREAD', errno: 1020 }
      })
    );
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    await expect(
      repository.prepare(fixture.currentJob, NOW)
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    });
    expect(fixture.transaction).toHaveBeenCalledTimes(3);
    expect(fixture.writes).toEqual([]);
    expect(fixture.committedWrites).toEqual([]);
  });

  it.each([
    ['ordinary database error', new Error('database unavailable')],
    [
      'duplicate-key error',
      new Error('duplicate key', {
        cause: { code: 'ER_DUP_ENTRY', errno: 1062 }
      })
    ]
  ] as const)('does not retry a %s', async (_name, error) => {
    const fixture = preparationDatabase('reservation-confirmation', 'queued', [
      { id: 'cancellation-1', state: 'requested' }
    ]);
    fixture.transaction.mockRejectedValue(error);
    const repository = createBookingCommunicationDeliveryRepository({
      database: fixture.database,
      clock: { now: () => NOW }
    });

    await expect(
      repository.prepare(fixture.currentJob, NOW)
    ).rejects.toMatchObject({
      name: 'DurableWorkHandlerError',
      code: 'handler_failed'
    });
    expect(fixture.transaction).toHaveBeenCalledTimes(1);
    expect(fixture.writes).toEqual([]);
    expect(fixture.committedWrites).toEqual([]);
  });

  it('skips business policy for accepted CRM repair and preserves uncertain sending state', async () => {
    const acceptedFixture = preparationDatabase(
      'reservation-confirmation',
      'accepted'
    );
    const acceptedRepository = createBookingCommunicationDeliveryRepository({
      database: acceptedFixture.database,
      clock: { now: () => NOW }
    });
    const accepted = await acceptedRepository.prepare(
      acceptedFixture.currentJob,
      NOW
    );
    expect(accepted.kind).toBe('repair-crm');
    expect(acceptedFixture.events).toEqual([
      'dispatch-probe',
      'outbox-lock',
      'dispatch-lock'
    ]);

    const sendingFixture = preparationDatabase(
      'reservation-confirmation',
      'sending'
    );
    const sendingRepository = createBookingCommunicationDeliveryRepository({
      database: sendingFixture.database,
      clock: { now: () => NOW }
    });
    const sending = await sendingRepository.prepare(
      sendingFixture.currentJob,
      NOW
    );
    expect(sending.kind).toBe('terminal');
    expect(sendingFixture.writes).toEqual([
      { dispatchState: 'uncertain', failureCode: 'uncertain' }
    ]);
    expect(sendingFixture.events).toEqual([
      'dispatch-probe',
      'outbox-lock',
      'dispatch-lock'
    ]);
  });
});
