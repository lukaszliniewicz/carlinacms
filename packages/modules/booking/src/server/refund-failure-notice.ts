import {
  TransactionalMailDeliveryError,
  type TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';
import { DurableWorkHandlerError } from '@carlinacms/sveltekit/server/durable-work';
import type { NormalizedBookingCommunicationDispatchConfiguration } from './communication-dispatch';
import {
  bookingRefundFailureNotice,
  type BookingRefundFailureNoticeInput
} from './refund-failure-notice.text';

/** About 80 minutes, so that a mail outage does not lose the only email. */
export const BOOKING_REFUND_NOTICE_ATTEMPTS = 24;
export const BOOKING_REFUND_NOTICE_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** How long a refund stays unconfirmed before staff are asked to look for it. */
export const BOOKING_REFUND_UNCONFIRMED_MS = 24 * 60 * 60_000;

/** Tell staff, from a worker job, about a refund they may have to act on. */
export async function sendBookingRefundFailureNotice(
  options: {
    readonly communication: NormalizedBookingCommunicationDispatchConfiguration;
    readonly mailDelivery: Pick<
      TransactionalMailDeliveryAdapter,
      'sendTransactional'
    >;
    readonly signal?: AbortSignal | undefined;
  },
  reference: string,
  input: BookingRefundFailureNoticeInput
): Promise<void> {
  const { communication, mailDelivery, signal } = options;
  try {
    await mailDelivery.sendTransactional(
      {
        to: communication.internalRecipient,
        ...bookingRefundFailureNotice(communication.internalLocale, input),
        idempotencyKey: `booking:refund-failure:${reference}`,
        messageId: `<booking-refund-failure.${reference}@${communication.messageIdDomain}>`
      },
      signal ? { signal } : undefined
    );
  } catch (error) {
    // An unreachable mail server also counts as an uncertain send. Staff
    // reading this twice is better than nobody reading it.
    throw new DurableWorkHandlerError('handler_failed', {
      retryable: !(
        error instanceof TransactionalMailDeliveryError &&
        error.outcome === 'permanent'
      )
    });
  }
}
