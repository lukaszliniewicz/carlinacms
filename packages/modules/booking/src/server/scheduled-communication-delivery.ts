import { eq } from 'drizzle-orm';
import type {
  DurableWorkHandler,
  DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';
import { bookingScheduledMailDispatches } from './db-schema';
import type { BookingDatabase } from './database';
import {
  createDeliveryHandler,
  createDeliveryRepository,
  type BookingCommunicationDeliveryAdapter,
  type BookingCommunicationDeliveryHandlerOptions,
  type BookingCommunicationDeliveryRepository,
  type BookingCommunicationDeliveryRepositoryOptions
} from './communication-delivery';
import {
  BOOKING_SCHEDULED_COMMUNICATION_CONTRACT_VERSION,
  BOOKING_SCHEDULED_COMMUNICATION_OWNER,
  BOOKING_SCHEDULED_COMMUNICATION_TOPICS
} from './scheduled-communication-contracts';
import { lockScheduledCommunicationEligibility } from './scheduled-communication-eligibility';

/** The only durable worker keys accepted by the scheduled mail adapter. */
export const BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS = Object.freeze(
  BOOKING_SCHEDULED_COMMUNICATION_TOPICS.map(
    (topic) => `${BOOKING_SCHEDULED_COMMUNICATION_OWNER}:${topic}`
  )
);

const HASH = /^[0-9a-f]{64}$/u;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
type ScheduledRow = typeof bookingScheduledMailDispatches.$inferSelect;
export type BookingScheduledCommunicationPolicyTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

export interface BookingScheduledCommunicationDeliveryRepositoryOptions extends BookingCommunicationDeliveryRepositoryOptions {
  /** Installation policy fence for a queued send intent. */
  readonly isPolicyEnabled?: (
    input: {
      readonly basis: 'payment' | 'arrival';
      readonly policyVersion: number;
      readonly policyHash: string;
    },
    transaction: BookingScheduledCommunicationPolicyTransaction
  ) => Promise<boolean>;
}

export interface BookingScheduledCommunicationDeliveryHandlerOptions extends BookingCommunicationDeliveryHandlerOptions {
  readonly isPolicyEnabled?: BookingScheduledCommunicationDeliveryRepositoryOptions['isPolicyEnabled'];
}

function scheduledRowIsValid(value: unknown, outboxAvailableAt: Date): boolean {
  const row = value as ScheduledRow;
  if (
    !row ||
    !ID.test(row.resourceId) ||
    !ID.test(row.intakeId) ||
    !HASH.test(row.sourceHash) ||
    !HASH.test(row.policyHash) ||
    !Number.isSafeInteger(row.policyVersion) ||
    row.policyVersion < 1 ||
    !(row.createdAt instanceof Date) ||
    !(row.availableAt instanceof Date) ||
    !(row.eligibleUntil instanceof Date) ||
    !(outboxAvailableAt instanceof Date) ||
    !Number.isFinite(row.createdAt.getTime()) ||
    !Number.isFinite(row.availableAt.getTime()) ||
    !Number.isFinite(row.eligibleUntil.getTime()) ||
    row.createdAt > row.availableAt ||
    row.availableAt >= row.eligibleUntil ||
    row.eligibleUntil > row.retentionExpiresAt ||
    !Number.isFinite(outboxAvailableAt.getTime()) ||
    outboxAvailableAt < row.availableAt
  ) {
    return false;
  }
  if (row.basis === 'payment') {
    return (
      row.reservationId === null &&
      row.paymentScheduleId !== null &&
      ID.test(row.paymentScheduleId) &&
      row.paymentScheduleItemId !== null &&
      ID.test(row.paymentScheduleItemId) &&
      row.paymentHoldId !== null &&
      ID.test(row.paymentHoldId) &&
      (row.topic === 'payment-reminder' ||
        row.topic === 'payment-overdue-internal-notification') &&
      row.recipientKind ===
        (row.topic === 'payment-reminder' ? 'guest' : 'internal')
    );
  }
  return (
    row.basis === 'arrival' &&
    row.reservationId !== null &&
    ID.test(row.reservationId) &&
    row.paymentScheduleId === null &&
    row.paymentScheduleItemId === null &&
    row.paymentHoldId === null &&
    row.topic === 'arrival-instructions' &&
    row.recipientKind === 'guest'
  );
}

// The two tables have the same delivery columns. The adapter only reads and
// updates those columns; scheduled-only fields are checked above.
function scheduledAdapter(
  isPolicyEnabled: BookingScheduledCommunicationDeliveryRepositoryOptions['isPolicyEnabled']
): BookingCommunicationDeliveryAdapter {
  return {
    owner: BOOKING_SCHEDULED_COMMUNICATION_OWNER,
    contractVersion: BOOKING_SCHEDULED_COMMUNICATION_CONTRACT_VERSION,
    topics: BOOKING_SCHEDULED_COMMUNICATION_TOPICS,
    table:
      bookingScheduledMailDispatches as unknown as BookingCommunicationDeliveryAdapter['table'],
    recipientKind: (topic) =>
      topic === 'payment-overdue-internal-notification' ? 'internal' : 'guest',
    validateRow: (row, outbox) => scheduledRowIsValid(row, outbox.availableAt),
    probeQueued: async (tx, job) => {
      const [row] = await tx
        .select({ dispatchState: bookingScheduledMailDispatches.dispatchState })
        .from(bookingScheduledMailDispatches)
        .where(eq(bookingScheduledMailDispatches.outboxJobId, job.id))
        .limit(1);
      return row?.dispatchState === 'queued';
    },
    lockEligibility: lockScheduledCommunicationEligibility,
    ...(isPolicyEnabled
      ? {
          checkPolicy: async (
            tx: Parameters<
              NonNullable<
                BookingCommunicationDeliveryAdapter['lockEligibility']
              >
            >[0],
            job: Parameters<
              NonNullable<
                BookingCommunicationDeliveryAdapter['lockEligibility']
              >
            >[1],
            databaseNow: Date
          ): Promise<boolean> => {
            const [row] = await tx
              .select({
                basis: bookingScheduledMailDispatches.basis,
                policyVersion: bookingScheduledMailDispatches.policyVersion,
                policyHash: bookingScheduledMailDispatches.policyHash,
                dispatchState: bookingScheduledMailDispatches.dispatchState,
                availableAt: bookingScheduledMailDispatches.availableAt
              })
              .from(bookingScheduledMailDispatches)
              .where(eq(bookingScheduledMailDispatches.outboxJobId, job.id))
              .limit(1);
            if (
              !row ||
              row.dispatchState !== 'queued' ||
              row.availableAt > databaseNow
            )
              return true;
            if (
              (row.basis !== 'payment' && row.basis !== 'arrival') ||
              !Number.isSafeInteger(row.policyVersion) ||
              row.policyVersion < 1 ||
              !HASH.test(row.policyHash)
            ) {
              throw new Error('Invalid scheduled communication policy fence.');
            }
            const enabled = await isPolicyEnabled(
              {
                basis: row.basis,
                policyVersion: row.policyVersion,
                policyHash: row.policyHash
              },
              tx
            );
            if (typeof enabled !== 'boolean')
              throw new Error('Invalid scheduled communication policy result.');
            return enabled;
          }
        }
      : {})
  };
}

export function createBookingScheduledCommunicationDeliveryRepository(
  options: BookingScheduledCommunicationDeliveryRepositoryOptions
): BookingCommunicationDeliveryRepository {
  return createDeliveryRepository(
    options,
    scheduledAdapter(options.isPolicyEnabled)
  );
}

export function createBookingScheduledCommunicationDeliveryHandler(
  options: BookingScheduledCommunicationDeliveryHandlerOptions
): DurableWorkHandler {
  return createDeliveryHandler(
    options,
    scheduledAdapter(options.isPolicyEnabled)
  );
}

export function createBookingScheduledCommunicationDeliveryHandlerRegistry(
  options: BookingScheduledCommunicationDeliveryHandlerOptions
): DurableWorkHandlerRegistry {
  const handler = createBookingScheduledCommunicationDeliveryHandler(options);
  return Object.freeze(
    Object.fromEntries(
      BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS.map((key) => [key, handler])
    )
  );
}
