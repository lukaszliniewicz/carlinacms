import { describe, expect, it, vi } from 'vitest';
import {
  createBookingScheduledCommunicationRepository,
  lockScheduledCommunicationEligibility,
  validateBookingArrivalCommunicationPolicy,
  validateBookingPaymentCommunicationPolicy
} from '../../packages/modules/booking/src/server/scheduled-communication-repository';
import type { BookingDatabase } from '../../packages/modules/booking/src/server/database';
import {
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingResources,
  bookingScheduledMailDispatches,
  bookingPaymentHolds,
  bookingPaymentSchedules,
  bookingPaymentScheduleItems,
  bookingQuotes,
  bookingReservations,
  bookingPaymentReconciliationCases
} from '../../packages/modules/booking/src/server/db-schema';
import type { ScheduledTx } from '../../packages/modules/booking/src/server/scheduled-communication-source';
import * as scheduledSource from '../../packages/modules/booking/src/server/scheduled-communication-source';
import * as scheduleEvidence from '../../packages/modules/booking/src/server/repository-internals/payment-schedule-evidence';
import { BookingScheduledCommunicationNotReadyError } from '../../packages/modules/booking/src/server/scheduled-communication-eligibility';

const hash = 'a'.repeat(64);
const locales = { pl: 'Instrukcje', en: 'Instructions', de: 'Anweisungen' };
const payment = {
  policyVersion: 1,
  policyHash: hash,
  reminderLeadSeconds: 86_400,
  overdueDelaySeconds: 0,
  paymentReference: 'BOOKING-123',
  transferInstructions: locales
};
const arrival = {
  policyVersion: 1,
  policyHash: hash,
  leadDays: 2,
  sendLocalTime: '10:00',
  checkInTime: '14:00',
  checkOutTime: '11:00',
  location: locales,
  contactPhone: '+48 600 000 000',
  instructions: locales,
  keySafePin: null
};

describe('scheduled communication policy validation', () => {
  it('accepts exact bounded installation policies', () => {
    expect(validateBookingPaymentCommunicationPolicy(payment)).toEqual(payment);
    expect(validateBookingArrivalCommunicationPolicy(arrival)).toEqual(arrival);
  });

  it('rejects malformed payment policy before any persistence', () => {
    expect(() =>
      validateBookingPaymentCommunicationPolicy({
        ...payment,
        reminderLeadSeconds: 3_599
      })
    ).toThrow();
    expect(() =>
      validateBookingPaymentCommunicationPolicy({
        ...payment,
        policyHash: 'INVALID'
      })
    ).toThrow();
    expect(() =>
      validateBookingPaymentCommunicationPolicy({
        ...payment,
        paymentReference: 'x'.repeat(121)
      })
    ).toThrow();
    expect(() =>
      validateBookingPaymentCommunicationPolicy({
        ...payment,
        transferInstructions: { ...locales, en: 'https://example.invalid' }
      })
    ).toThrow();
    expect(() =>
      validateBookingPaymentCommunicationPolicy({ ...payment, extra: true })
    ).toThrow();
    expect(() => validateBookingPaymentCommunicationPolicy(null)).toThrow();
  });

  it('rejects unsafe arrival access values and timing', () => {
    for (const sendLocalTime of ['14:00', '15:00']) {
      expect(() =>
        validateBookingArrivalCommunicationPolicy({
          ...arrival,
          leadDays: 0,
          sendLocalTime
        })
      ).toThrow();
    }
    expect(
      validateBookingArrivalCommunicationPolicy({
        ...arrival,
        leadDays: 0,
        sendLocalTime: '13:59'
      }).leadDays
    ).toBe(0);
    expect(() =>
      validateBookingArrivalCommunicationPolicy({ ...arrival, leadDays: 15 })
    ).toThrow();
    expect(() =>
      validateBookingArrivalCommunicationPolicy({
        ...arrival,
        sendLocalTime: '9:00'
      })
    ).toThrow();
    expect(() =>
      validateBookingArrivalCommunicationPolicy({
        ...arrival,
        keySafePin: '<script>'
      })
    ).toThrow();
    expect(() =>
      validateBookingArrivalCommunicationPolicy({
        ...arrival,
        instructions: { ...locales, en: 'https://example.invalid' }
      })
    ).toThrow();
    expect(() =>
      validateBookingArrivalCommunicationPolicy({
        ...arrival,
        contactPhone: ''
      })
    ).toThrow();
  });

  it('returns the last scanned key as a bounded scheduler cursor', async () => {
    const rows = [
      { id: '00000000-0000-4000-8000-000000000001', arrival: '2026-10-10' },
      { id: '00000000-0000-4000-8000-000000000002', arrival: '2026-10-10' }
    ];
    const makeDatabase = (page: typeof rows): BookingDatabase =>
      ({
        transaction: async (work: (tx: unknown) => Promise<unknown>) =>
          work({
            execute: async () => [[{ now: '2026-10-09 08:00:00.000000' }]],
            select: () => {
              let candidateQuery = false;
              const query = {
                from: () => query,
                leftJoin: () => {
                  candidateQuery = true;
                  return query;
                },
                where: () => query,
                orderBy: () => query,
                limit: async () => (candidateQuery ? page : [])
              };
              return query;
            }
          })
      }) as unknown as BookingDatabase;
    const communication = {
      internalRecipient: 'operator@example.invalid',
      internalLocale: 'en' as const,
      messageIdDomain: 'example.invalid',
      retentionDays: 30
    };
    const first = await createBookingScheduledCommunicationRepository(
      makeDatabase(rows)
    ).materializeArrivalNotices({ policy: arrival, communication, limit: 2 });
    expect(first).toEqual({
      created: 0,
      examined: 2,
      saturated: true,
      nextCursor: { arrival: '2026-10-10', reservationId: rows[1]!.id }
    });
    const second = await createBookingScheduledCommunicationRepository(
      makeDatabase([])
    ).materializeArrivalNotices({
      policy: arrival,
      communication,
      limit: 2,
      cursor: first.nextCursor!
    });
    expect(second).toEqual({
      created: 0,
      examined: 0,
      saturated: false,
      nextCursor: null
    });
    await expect(
      createBookingScheduledCommunicationRepository(
        makeDatabase([])
      ).materializeArrivalNotices({
        policy: arrival,
        communication,
        cursor: {
          arrival: '2026-02-29',
          reservationId: rows[0]!.id
        }
      })
    ).rejects.toThrow('cursor');
  });

  it('projects review status without recipient, access data, or policy hashes', async () => {
    const at = new Date('2026-10-09T08:00:00.000Z');
    const row = {
      id: 'dispatch-1',
      basis: 'arrival',
      topic: 'arrival-instructions',
      dispatchState: 'uncertain',
      privacyState: 'active',
      policyVersion: 4,
      resourceId: 'resource-1',
      intakeId: 'intake-1',
      reservationId: 'reservation-1',
      paymentScheduleId: null,
      paymentScheduleItemId: null,
      outboxJobId: 'job-1',
      outboxStatus: 'dead',
      outboxAttempts: 2,
      outboxAvailableAt: at,
      outboxCompletedAt: null,
      availableAt: at,
      eligibleUntil: at,
      retentionExpiresAt: at,
      createdAt: at,
      sendStartedAt: at,
      acceptedAt: null,
      crmRecordedAt: null,
      failureCode: 'uncertain-send',
      sendAttemptId: 'attempt-1',
      policyHash: 'sensitive-commitment',
      recipient: 'guest@example.invalid',
      renderedText: 'PIN 1234'
    };
    const database = {
      select: () => {
        const query = {
          from: () => query,
          innerJoin: () => query,
          where: () => query,
          orderBy: () => query,
          limit: async () => [row]
        };
        return query;
      }
    } as unknown as BookingDatabase;
    const status =
      await createBookingScheduledCommunicationRepository(
        database
      ).listStatus();
    expect(status).toHaveLength(1);
    expect(status[0]).toMatchObject({
      topic: 'arrival-instructions',
      needsReview: true,
      outboxStatus: 'dead',
      outboxAttempts: 2,
      policyVersion: 4
    });
    expect(Object.keys(status[0]!)).not.toContain('policyHash');
    expect(Object.keys(status[0]!)).not.toContain('recipient');
    expect(Object.keys(status[0]!)).not.toContain('renderedText');
  });

  it('suppresses invalid guest source but propagates a failed guest query for retry', async () => {
    const now = new Date('2026-10-09T08:00:00.000Z');
    const queryFailure = new Error('synthetic guest query failure');
    const transaction = (guestRows: () => Promise<unknown[]>): ScheduledTx =>
      ({
        select: () => {
          let table: unknown;
          const query = {
            from: (value: unknown) => {
              table = value;
              return query;
            },
            where: () => query,
            limit: () => query,
            for: () => query,
            then: (
              resolve: (value: unknown[]) => void,
              reject: (reason: unknown) => void
            ) => {
              const rows =
                table === bookingScheduledMailDispatches
                  ? [
                      {
                        privacyState: 'active',
                        availableAt: new Date(now.getTime() - 1_000),
                        eligibleUntil: new Date(now.getTime() + 10_000),
                        retentionExpiresAt: new Date(now.getTime() + 10_000),
                        resourceId: 'resource-1',
                        intakeId: 'intake-1',
                        partyId: 'party-1',
                        recipientKind: 'guest',
                        recipient: 'guest@example.invalid',
                        basis: 'arrival'
                      }
                    ]
                  : table === bookingResources
                    ? [{ id: 'resource-1', state: 'active' }]
                    : table === bookingReservationIntakes
                      ? [
                          {
                            id: 'intake-1',
                            resourceId: 'resource-1',
                            privacyState: 'active',
                            state: 'confirmed',
                            partyId: 'party-1',
                            snapshot: {},
                            snapshotHash: 'a'.repeat(64)
                          }
                        ]
                      : null;
              const result =
                table === bookingReservationGuestSnapshots
                  ? guestRows()
                  : Promise.resolve(rows ?? []);
              return result.then(resolve, reject);
            }
          };
          return query;
        }
      }) as unknown as ScheduledTx;
    await expect(
      lockScheduledCommunicationEligibility(
        transaction(async () => []),
        { id: 'job-1' },
        now
      )
    ).resolves.toBe(false);
    await expect(
      lockScheduledCommunicationEligibility(
        transaction(async () => {
          throw queryFailure;
        }),
        { id: 'job-1' },
        now
      )
    ).rejects.toBe(queryFailure);
  });

  it('retries a valid pending first-required bind but suppresses an expired guest hold', async () => {
    const now = new Date('2026-10-09T08:00:00.000Z');
    const quoteHash = 'b'.repeat(64);
    const scheduleHash = 'c'.repeat(64);
    const guestSpy = vi
      .spyOn(scheduledSource, 'guestSnapshot')
      .mockResolvedValue({
        email: 'guest@example.invalid'
      } as Awaited<ReturnType<typeof scheduledSource.guestSnapshot>>);
    const quoteSpy = vi
      .spyOn(scheduledSource, 'quoteSnapshot')
      .mockReturnValue({
        resource: { timezone: 'Europe/Warsaw' }
      } as ReturnType<typeof scheduledSource.quoteSnapshot>);
    const scheduleSpy = vi
      .spyOn(scheduleEvidence, 'rehydratePaymentScheduleEvidence')
      .mockReturnValue({
        snapshotVersion: 'booking-payment-schedule-v2',
        collection: { method: 'bank-transfer' }
      } as ReturnType<
        typeof scheduleEvidence.rehydratePaymentScheduleEvidence
      >);
    const transaction = (expiresAt: Date): ScheduledTx =>
      ({
        select: () => {
          let table: unknown;
          const query = {
            from: (value: unknown) => {
              table = value;
              return query;
            },
            where: () => query,
            orderBy: () => query,
            limit: () => query,
            for: () => query,
            then: (
              resolve: (value: unknown[]) => void,
              reject: (reason: unknown) => void
            ) => {
              const rows =
                table === bookingScheduledMailDispatches
                  ? [
                      {
                        privacyState: 'active',
                        availableAt: new Date(now.getTime() - 1_000),
                        eligibleUntil: new Date(now.getTime() + 20_000),
                        retentionExpiresAt: new Date(now.getTime() + 20_000),
                        resourceId: 'resource-1',
                        intakeId: 'intake-1',
                        partyId: 'party-1',
                        recipientKind: 'guest',
                        recipient: 'guest@example.invalid',
                        basis: 'payment',
                        paymentHoldId: 'hold-1',
                        paymentScheduleId: 'schedule-1',
                        paymentScheduleItemId: 'item-1',
                        reservationId: null,
                        sourceHash: scheduleHash,
                        topic: 'payment-reminder'
                      }
                    ]
                  : table === bookingResources
                    ? [{ id: 'resource-1', state: 'active' }]
                    : table === bookingReservationIntakes
                      ? [
                          {
                            id: 'intake-1',
                            resourceId: 'resource-1',
                            privacyState: 'active',
                            state: 'prepared',
                            partyId: 'party-1',
                            snapshot: {},
                            snapshotHash: 'a'.repeat(64),
                            paymentHoldId: 'hold-1',
                            quoteSnapshotHash: quoteHash
                          }
                        ]
                      : table === bookingPaymentHolds
                        ? [
                            {
                              id: 'hold-1',
                              resourceId: 'resource-1',
                              quoteSnapshotHash: quoteHash,
                              state: 'active',
                              expiresAt
                            }
                          ]
                        : table === bookingPaymentSchedules
                          ? [
                              {
                                id: 'schedule-1',
                                resourceId: 'resource-1',
                                intakeId: 'intake-1',
                                paymentHoldId: 'hold-1',
                                quoteId: 'quote-1',
                                quoteSnapshotHash: quoteHash,
                                snapshotHash: scheduleHash,
                                state: 'pending-binding',
                                closedAt: null,
                                arrival: '2026-10-20',
                                departure: '2026-10-22'
                              }
                            ]
                          : table === bookingPaymentScheduleItems
                            ? [
                                {
                                  id: 'item-1',
                                  scheduleId: 'schedule-1',
                                  position: 0,
                                  requiredToConfirm: true,
                                  obligationId: 'obligation-1',
                                  state: 'bound',
                                  settledAmountMinor: 0,
                                  amountMinor: 100
                                }
                              ]
                            : table === bookingQuotes
                              ? [
                                  {
                                    id: 'quote-1',
                                    resourceId: 'resource-1',
                                    snapshotHash: quoteHash,
                                    arrival: '2026-10-20',
                                    departure: '2026-10-22'
                                  }
                                ]
                              : table === bookingReservations ||
                                  table === bookingPaymentReconciliationCases
                                ? []
                                : [];
              return Promise.resolve(rows).then(resolve, reject);
            }
          };
          return query;
        }
      }) as unknown as ScheduledTx;
    try {
      await expect(
        lockScheduledCommunicationEligibility(
          transaction(new Date(now.getTime() + 10_000)),
          { id: 'job-1' },
          now
        )
      ).rejects.toBeInstanceOf(BookingScheduledCommunicationNotReadyError);
      await expect(
        lockScheduledCommunicationEligibility(
          transaction(new Date(now.getTime() - 1_000)),
          { id: 'job-1' },
          now
        )
      ).resolves.toBe(false);
    } finally {
      guestSpy.mockRestore();
      quoteSpy.mockRestore();
      scheduleSpy.mockRestore();
    }
  });
});
