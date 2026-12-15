import type { BookingCommunicationLocale } from './communication-contracts';
import type { BookingGuestSnapshot } from './reservation-intake';
import type {
  BookingArrivalCommunicationPolicy,
  BookingPaymentCommunicationPolicy
} from './scheduled-communication-contracts';

interface StayPresentation {
  readonly arrival: string;
  readonly departure: string;
  readonly resourceName: string;
  readonly guest: BookingGuestSnapshot;
}

export function scheduledPaymentCommunicationVariables(
  input: StayPresentation & {
    readonly amountMinor: number;
    readonly currency: string;
    readonly deadline: Date;
    readonly timezone: string;
    readonly policy: BookingPaymentCommunicationPolicy;
  },
  locale: BookingCommunicationLocale,
  internal: boolean
): Readonly<Record<string, string>> {
  const amountDue = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: input.currency
  }).format(input.amountMinor / 100);
  const paymentDeadline = `${new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: input.timezone
  }).format(input.deadline)} (${input.timezone})`;
  return Object.freeze({
    arrivalDate: input.arrival,
    amountDue,
    departureDate: input.departure,
    guestName: `${input.guest.givenName} ${input.guest.familyName}`.trim(),
    ...(internal ? { guestEmail: input.guest.email } : {}),
    paymentDeadline,
    paymentReference: input.policy.paymentReference,
    resourceName: input.resourceName,
    transferInstructions: input.policy.transferInstructions[locale]
  });
}

export function scheduledArrivalCommunicationVariables(
  input: StayPresentation & {
    readonly reservationId: string;
    readonly policy: BookingArrivalCommunicationPolicy;
  },
  locale: BookingCommunicationLocale
): Readonly<Record<string, string>> {
  return Object.freeze({
    arrivalDate: input.arrival,
    departureDate: input.departure,
    guestName: `${input.guest.givenName} ${input.guest.familyName}`.trim(),
    resourceName: input.resourceName,
    reservationReference: input.reservationId,
    checkInTime: input.policy.checkInTime,
    checkOutTime: input.policy.checkOutTime,
    location: input.policy.location[locale],
    contactPhone: input.policy.contactPhone,
    arrivalInstructions: input.policy.instructions[locale],
    keySafePin: input.policy.keySafePin ?? '—'
  });
}
