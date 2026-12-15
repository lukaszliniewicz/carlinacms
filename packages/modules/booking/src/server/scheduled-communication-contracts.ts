import type { BookingCommunicationDispatchConfiguration } from './communication-dispatch';
import type { BookingCommunicationLocale } from './communication-contracts';
import type { BookingPaymentCollectionEvidence } from './payment-collection';

export const BOOKING_SCHEDULED_COMMUNICATION_OWNER =
  'carlinacms.booking.scheduled-communication' as const;
export const BOOKING_SCHEDULED_COMMUNICATION_CONTRACT_VERSION =
  'booking-scheduled-communication-v1' as const;
export const BOOKING_SCHEDULED_COMMUNICATION_TOPICS = Object.freeze([
  'payment-reminder',
  'payment-overdue-internal-notification',
  'arrival-instructions'
] as const);
export type BookingScheduledCommunicationTopic =
  (typeof BOOKING_SCHEDULED_COMMUNICATION_TOPICS)[number];
export type BookingCommunicationLocalizedValues = Readonly<
  Record<BookingCommunicationLocale, string>
>;

/** Installation-owned policy resolved against an immutable collection choice. */
export interface BookingPaymentCommunicationPolicy {
  readonly policyVersion: number;
  readonly policyHash: string;
  readonly reminderLeadSeconds: number;
  readonly overdueDelaySeconds: number;
  readonly paymentReference: string;
  readonly transferInstructions: BookingCommunicationLocalizedValues;
}

export type BookingPaymentCommunicationPolicyResolver = (input: {
  readonly collection: BookingPaymentCollectionEvidence;
  readonly obligationId: string;
  readonly scheduleId: string;
  readonly itemId: string;
}) => Promise<BookingPaymentCommunicationPolicy | null>;

export interface BookingPaymentCommunicationConfiguration {
  readonly communication: BookingCommunicationDispatchConfiguration;
  readonly resolvePolicy: BookingPaymentCommunicationPolicyResolver;
}

/** Server-only guest access details. Never an anonymous/public projection. */
export interface BookingArrivalCommunicationPolicy {
  readonly policyVersion: number;
  readonly policyHash: string;
  readonly leadDays: number;
  readonly sendLocalTime: string;
  readonly checkInTime: string;
  readonly checkOutTime: string;
  readonly location: BookingCommunicationLocalizedValues;
  readonly contactPhone: string;
  readonly instructions: BookingCommunicationLocalizedValues;
  readonly keySafePin: string | null;
}
