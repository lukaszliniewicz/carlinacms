import { and, eq } from 'drizzle-orm';
import type { DurableOutboxJob } from '@carlinacms/sveltekit/server/durable-work';
import type { BookingDatabase } from './database';
import {
  bookingCancellationRequests,
  bookingCommunicationDispatches,
  bookingReservations,
  bookingResources
} from './db-schema';

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

const CONFIRMATION_TOPICS = new Set([
  'reservation-confirmation',
  'reservation-internal-notification'
]);

/**
 * Recheck Booking authority before a queued confirmation creates a send intent.
 * Business locks follow cancellation's resource-then-reservation order so a
 * cancellation request and a new send intent cannot pass each other.
 */
export async function isBookingConfirmationCommunicationEligible(
  tx: BookingTransaction,
  job: Pick<DurableOutboxJob, 'id' | 'topic' | 'payload'>
): Promise<boolean> {
  if (!CONFIRMATION_TOPICS.has(job.topic)) return true;

  const payload = job.payload;
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload) ||
    !('dispatchId' in payload) ||
    typeof payload.dispatchId !== 'string'
  )
    return false;

  const dispatchRows = await tx
    .select({
      id: bookingCommunicationDispatches.id,
      reservationId: bookingCommunicationDispatches.reservationId,
      outboxJobId: bookingCommunicationDispatches.outboxJobId,
      topic: bookingCommunicationDispatches.topic
    })
    .from(bookingCommunicationDispatches)
    .where(
      and(
        eq(bookingCommunicationDispatches.id, payload.dispatchId),
        eq(bookingCommunicationDispatches.outboxJobId, job.id),
        eq(bookingCommunicationDispatches.topic, job.topic)
      )
    )
    .limit(2);
  if (
    dispatchRows.length !== 1 ||
    dispatchRows[0]!.id !== payload.dispatchId ||
    dispatchRows[0]!.outboxJobId !== job.id ||
    dispatchRows[0]!.topic !== job.topic
  )
    return false;

  const reservationId = dispatchRows[0]!.reservationId;
  const reservationHints = await tx
    .select({ resourceId: bookingReservations.resourceId })
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservationId))
    .limit(2);
  if (reservationHints.length !== 1) return false;

  const hintedResourceId = reservationHints[0]!.resourceId;
  const resources = await tx
    .select({ id: bookingResources.id })
    .from(bookingResources)
    .where(eq(bookingResources.id, hintedResourceId))
    .limit(2)
    .for('update');
  if (resources.length !== 1) return false;

  const reservations = await tx
    .select({
      id: bookingReservations.id,
      resourceId: bookingReservations.resourceId,
      state: bookingReservations.state
    })
    .from(bookingReservations)
    .where(eq(bookingReservations.id, reservationId))
    .limit(2)
    .for('update');
  if (
    reservations.length !== 1 ||
    reservations[0]!.id !== reservationId ||
    reservations[0]!.resourceId !== resources[0]!.id ||
    reservations[0]!.resourceId !== hintedResourceId ||
    !['confirmed', 'checked-in', 'completed'].includes(reservations[0]!.state)
  )
    return false;

  // FOR UPDATE makes this a current read. Any request state blocks a new send.
  const cancellationRequests = await tx
    .select({ id: bookingCancellationRequests.id })
    .from(bookingCancellationRequests)
    .where(eq(bookingCancellationRequests.reservationId, reservationId))
    .limit(2)
    .for('update');
  return cancellationRequests.length === 0;
}
