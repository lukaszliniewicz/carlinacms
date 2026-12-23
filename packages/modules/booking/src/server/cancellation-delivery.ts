import {
  DurableWorkDeferral,
  DurableWorkHandlerError,
  type DurableWorkHandlerRegistry,
  type DurableWorkHandler
} from '@carlinacms/sveltekit/server/durable-work';
import {
  BOOKING_CANCELLATION_OWNER,
  BOOKING_CANCELLATION_TOPIC,
  BOOKING_CANCELLATION_CONTRACT,
  type createBookingCancellationService
} from './cancellation-requests';
import { withLeaseHeartbeat } from '@carlinacms/sveltekit/server/lease-heartbeat';
const FIRST_REFUND_WAIT_MS = 30_000;
const LONGEST_REFUND_WAIT_MS = 60 * 60_000;

/** Wait half as long again as the refund has taken so far, at most an hour. */
function refundWait(requestedAt: string): DurableWorkDeferral {
  const age = Date.now() - Date.parse(requestedAt);
  return new DurableWorkDeferral(
    Math.min(
      Math.max(Math.round(age / 2), FIRST_REFUND_WAIT_MS),
      LONGEST_REFUND_WAIT_MS
    )
  );
}

export const BOOKING_CANCELLATION_HANDLER_KEY = `${BOOKING_CANCELLATION_OWNER}:${BOOKING_CANCELLATION_TOPIC}`;
export function createBookingCancellationHandlerRegistry(
  service: Pick<
    ReturnType<typeof createBookingCancellationService>,
    'advanceCancellation'
  >
): DurableWorkHandlerRegistry {
  if (!service || typeof service.advanceCancellation !== 'function')
    throw new TypeError('Booking cancellation worker requires its service.');
  const handler: DurableWorkHandler = async (context) => {
    const job = context.job;
    const payload = job.payload;
    if (
      job.owner !== BOOKING_CANCELLATION_OWNER ||
      job.topic !== BOOKING_CANCELLATION_TOPIC ||
      job.status !== 'processing' ||
      job.payloadClassification !== 'internal' ||
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      Object.keys(payload).length !== 2 ||
      ('contractVersion' in payload ? payload.contractVersion : undefined) !==
        BOOKING_CANCELLATION_CONTRACT ||
      !('cancellationId' in payload) ||
      typeof payload.cancellationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        payload.cancellationId
      ) ||
      job.deduplicationKey !== `booking:cancellation:${payload.cancellationId}`
    )
      throw new DurableWorkHandlerError('handler_failed');
    const id = payload.cancellationId;
    const result = await withLeaseHeartbeat(context, () =>
      service.advanceCancellation(id)
    );
    if (!result.ok && result.code === 'refund-pending')
      return refundWait(result.requestedAt);
    if (!result.ok && result.code === 'refund-failed')
      throw new DurableWorkHandlerError('handler_failed', { retryable: false });
    if (
      !result.ok ||
      !['collection-stopped', 'completed'].includes(result.value.state) ||
      result.value.id !== id
    )
      throw new DurableWorkHandlerError('handler_failed');
  };
  return Object.freeze({ [BOOKING_CANCELLATION_HANDLER_KEY]: handler });
}
