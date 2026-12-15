import {
  BOOKING_COMMUNICATION_LOCALES,
  BOOKING_COMMUNICATION_RECIPIENT_KINDS,
  BOOKING_COMMUNICATION_TOPICS,
  createBookingCommunicationTemplate,
  bookingCommunicationTopicRecipientKind,
  type BookingCommunicationLocale,
  type BookingCommunicationRecipientKind,
  type BookingCommunicationTemplate,
  type BookingCommunicationTemplateInput,
  type BookingCommunicationTopic
} from './communication-contracts';
import { BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE } from './scheduled-communication-catalogue';

const RESERVATION_CONFIRMATION_VARIABLES = Object.freeze([
  'arrivalDate',
  'departureDate',
  'guestCount',
  'guestName',
  'reservationReference',
  'resourceName'
] as const);

const RESERVATION_INTERNAL_NOTIFICATION_VARIABLES = Object.freeze([
  'arrivalDate',
  'departureDate',
  'guestCount',
  'guestEmail',
  'guestName',
  'reservationReference',
  'resourceName'
] as const);

const PAYMENT_REMINDER_VARIABLES = Object.freeze([
  'arrivalDate',
  'amountDue',
  'departureDate',
  'guestName',
  'paymentDeadline',
  'paymentReference',
  'resourceName'
] as const);

const PAYMENT_OVERDUE_INTERNAL_NOTIFICATION_VARIABLES = Object.freeze([
  'arrivalDate',
  'amountDue',
  'departureDate',
  'guestEmail',
  'guestName',
  'paymentDeadline',
  'paymentReference',
  'resourceName'
] as const);

const BUILTIN_TEMPLATE_INPUTS: readonly BookingCommunicationTemplateInput[] =
  Object.freeze([
    {
      templateId: 'booking.reservation-confirmation',
      templateVersion: 1,
      locale: 'de',
      topic: 'reservation-confirmation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Buchung bestätigt: {{reservationReference}}',
      textTemplate: [
        'Guten Tag {{guestName}},',
        '',
        'Ihre Buchung wurde bestätigt.',
        '',
        'Buchung: {{reservationReference}}',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Gäste: {{guestCount}}',
        '',
        'Wir freuen uns darauf, Sie willkommen zu heißen.'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-confirmation',
      templateVersion: 1,
      locale: 'en',
      topic: 'reservation-confirmation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Reservation confirmed: {{reservationReference}}',
      textTemplate: [
        'Hello {{guestName}},',
        '',
        'Your reservation has been confirmed.',
        '',
        'Reservation: {{reservationReference}}',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Guests: {{guestCount}}',
        '',
        'We look forward to welcoming you.'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-confirmation',
      templateVersion: 1,
      locale: 'pl',
      topic: 'reservation-confirmation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Potwierdzenie rezerwacji: {{reservationReference}}',
      textTemplate: [
        'Dzień dobry {{guestName}},',
        '',
        'Twoja rezerwacja została potwierdzona.',
        '',
        'Rezerwacja: {{reservationReference}}',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Liczba gości: {{guestCount}}',
        '',
        'Cieszymy się na powitanie.'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-internal-notification',
      templateVersion: 1,
      locale: 'de',
      topic: 'reservation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Neue bestätigte Buchung: {{reservationReference}}',
      textTemplate: [
        'Eine Buchung wurde bestätigt.',
        '',
        'Buchung: {{reservationReference}}',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Gäste: {{guestCount}}',
        'Gast: {{guestName}}',
        'E-Mail des Gastes: {{guestEmail}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-internal-notification',
      templateVersion: 1,
      locale: 'en',
      topic: 'reservation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'New reservation confirmed: {{reservationReference}}',
      textTemplate: [
        'A reservation has been confirmed.',
        '',
        'Reservation: {{reservationReference}}',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Guests: {{guestCount}}',
        'Guest: {{guestName}}',
        'Guest email: {{guestEmail}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-internal-notification',
      templateVersion: 1,
      locale: 'pl',
      topic: 'reservation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Nowa potwierdzona rezerwacja: {{reservationReference}}',
      textTemplate: [
        'Potwierdzono rezerwację.',
        '',
        'Rezerwacja: {{reservationReference}}',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Liczba gości: {{guestCount}}',
        'Gość: {{guestName}}',
        'E-mail gościa: {{guestEmail}}'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-reminder',
      templateVersion: 1,
      locale: 'de',
      topic: 'payment-reminder',
      recipientKind: 'guest',
      variables: PAYMENT_REMINDER_VARIABLES,
      subjectTemplate: 'Zahlungserinnerung: {{paymentReference}}',
      textTemplate: [
        'Guten Tag {{guestName}},',
        '',
        'Ihre Buchungsanfrage wartet noch auf die Zahlung.',
        '',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Fälliger Betrag: {{amountDue}}',
        'Zahlungsfrist: {{paymentDeadline}}',
        'Verwendungszweck: {{paymentReference}}',
        '',
        'Die Verfügbarkeit wird nur bis zur Zahlungsfrist freigehalten. Falls Sie bereits bezahlt haben, müssen Sie nichts tun, während wir die Überweisung zuordnen.'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-reminder',
      templateVersion: 1,
      locale: 'en',
      topic: 'payment-reminder',
      recipientKind: 'guest',
      variables: PAYMENT_REMINDER_VARIABLES,
      subjectTemplate: 'Payment reminder: {{paymentReference}}',
      textTemplate: [
        'Hello {{guestName}},',
        '',
        'Your booking request is still awaiting payment.',
        '',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Amount due: {{amountDue}}',
        'Payment deadline: {{paymentDeadline}}',
        'Transfer reference: {{paymentReference}}',
        '',
        'Availability is held only until the payment deadline. If you have already paid, no action is needed while we match the transfer.'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-reminder',
      templateVersion: 1,
      locale: 'pl',
      topic: 'payment-reminder',
      recipientKind: 'guest',
      variables: PAYMENT_REMINDER_VARIABLES,
      subjectTemplate: 'Przypomnienie o płatności: {{paymentReference}}',
      textTemplate: [
        'Dzień dobry {{guestName}},',
        '',
        'Twoje zgłoszenie rezerwacyjne nadal oczekuje na płatność.',
        '',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Kwota do zapłaty: {{amountDue}}',
        'Termin płatności: {{paymentDeadline}}',
        'Tytuł przelewu: {{paymentReference}}',
        '',
        'Termin pozostaje zarezerwowany tylko do upływu terminu płatności. Jeśli przelew został już wysłany, nie musisz nic robić — potrzebujemy tylko chwili, aby przypisać go do rezerwacji.'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-overdue-internal-notification',
      templateVersion: 1,
      locale: 'de',
      topic: 'payment-overdue-internal-notification',
      recipientKind: 'internal',
      variables: PAYMENT_OVERDUE_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Zahlungsfrist abgelaufen: {{paymentReference}}',
      textTemplate: [
        'Eine ausstehende Buchungszahlung muss geprüft werden.',
        '',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Betrag: {{amountDue}}',
        'Zahlungsfrist: {{paymentDeadline}}',
        'Verwendungszweck: {{paymentReference}}',
        'Gast: {{guestName}}',
        'E-Mail des Gastes: {{guestEmail}}',
        '',
        'Prüfen Sie den Kontoauszug und die Abstimmungswarteschlange, bevor Sie den Gast kontaktieren. Bestätigen Sie die Buchung nicht ohne Zahlungsnachweis.'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-overdue-internal-notification',
      templateVersion: 1,
      locale: 'en',
      topic: 'payment-overdue-internal-notification',
      recipientKind: 'internal',
      variables: PAYMENT_OVERDUE_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Payment deadline passed: {{paymentReference}}',
      textTemplate: [
        'A pending booking payment needs review.',
        '',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Amount: {{amountDue}}',
        'Payment deadline: {{paymentDeadline}}',
        'Transfer reference: {{paymentReference}}',
        'Guest: {{guestName}}',
        'Guest email: {{guestEmail}}',
        '',
        'Check the bank statement and reconciliation queue before contacting the guest. Do not confirm the booking without settlement evidence.'
      ].join('\n')
    },
    {
      templateId: 'booking.payment-overdue-internal-notification',
      templateVersion: 1,
      locale: 'pl',
      topic: 'payment-overdue-internal-notification',
      recipientKind: 'internal',
      variables: PAYMENT_OVERDUE_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Minął termin płatności: {{paymentReference}}',
      textTemplate: [
        'Oczekująca płatność za rezerwację wymaga sprawdzenia.',
        '',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Kwota: {{amountDue}}',
        'Termin płatności: {{paymentDeadline}}',
        'Tytuł przelewu: {{paymentReference}}',
        'Gość: {{guestName}}',
        'E-mail gościa: {{guestEmail}}',
        '',
        'Przed kontaktem z gościem sprawdź wyciąg bankowy i kolejkę uzgodnień. Nie potwierdzaj rezerwacji bez dowodu rozliczenia.'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation',
      templateVersion: 1,
      locale: 'en',
      topic: 'reservation-cancellation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Booking cancelled: {{reservationReference}}',
      textTemplate: [
        'Hello {{guestName}},',
        '',
        'Your booking has been cancelled.',
        '',
        'Booking: {{reservationReference}}',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Guests: {{guestCount}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation-internal-notification',
      templateVersion: 1,
      locale: 'en',
      topic: 'reservation-cancellation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate:
        'Booking cancellation completed: {{reservationReference}}',
      textTemplate: [
        'The booking cancellation is complete.',
        '',
        'Booking: {{reservationReference}}',
        'Accommodation: {{resourceName}}',
        'Arrival: {{arrivalDate}}',
        'Departure: {{departureDate}}',
        'Guests: {{guestCount}}',
        'Guest: {{guestName}}',
        'Guest email: {{guestEmail}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation',
      templateVersion: 1,
      locale: 'pl',
      topic: 'reservation-cancellation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Rezerwacja anulowana: {{reservationReference}}',
      textTemplate: [
        'Dzień dobry {{guestName}},',
        '',
        'Twoja rezerwacja została anulowana.',
        '',
        'Rezerwacja: {{reservationReference}}',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Goście: {{guestCount}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation-internal-notification',
      templateVersion: 1,
      locale: 'pl',
      topic: 'reservation-cancellation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate:
        'Anulowanie rezerwacji zakończone: {{reservationReference}}',
      textTemplate: [
        'Anulowanie rezerwacji zostało zakończone.',
        '',
        'Rezerwacja: {{reservationReference}}',
        'Obiekt: {{resourceName}}',
        'Przyjazd: {{arrivalDate}}',
        'Wyjazd: {{departureDate}}',
        'Goście: {{guestCount}}',
        'Gość: {{guestName}}',
        'E-mail gościa: {{guestEmail}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation',
      templateVersion: 1,
      locale: 'de',
      topic: 'reservation-cancellation',
      recipientKind: 'guest',
      variables: RESERVATION_CONFIRMATION_VARIABLES,
      subjectTemplate: 'Buchung storniert: {{reservationReference}}',
      textTemplate: [
        'Guten Tag {{guestName}},',
        '',
        'Ihre Buchung wurde storniert.',
        '',
        'Buchung: {{reservationReference}}',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Gäste: {{guestCount}}'
      ].join('\n')
    },
    {
      templateId: 'booking.reservation-cancellation-internal-notification',
      templateVersion: 1,
      locale: 'de',
      topic: 'reservation-cancellation-internal-notification',
      recipientKind: 'internal',
      variables: RESERVATION_INTERNAL_NOTIFICATION_VARIABLES,
      subjectTemplate: 'Stornierung abgeschlossen: {{reservationReference}}',
      textTemplate: [
        'Die Stornierung der Buchung ist abgeschlossen.',
        '',
        'Buchung: {{reservationReference}}',
        'Unterkunft: {{resourceName}}',
        'Anreise: {{arrivalDate}}',
        'Abreise: {{departureDate}}',
        'Gäste: {{guestCount}}',
        'Gast: {{guestName}}',
        'E-Mail des Gastes: {{guestEmail}}'
      ].join('\n')
    }
  ]);

/**
 * Code-owned, immutable catalogue. It is intentionally not a CMS/admin
 * surface; installations may select a topic and locale but cannot edit these
 * templates through this package.
 */
export const BOOKING_COMMUNICATION_LEGACY_CATALOGUE: readonly BookingCommunicationTemplate[] =
  Object.freeze(
    BUILTIN_TEMPLATE_INPUTS.map((input) =>
      createBookingCommunicationTemplate(input)
    )
  );

/** Current alternatives share identical content; v1 remains available to queues. */
export const BOOKING_COMMUNICATION_CATALOGUE: readonly BookingCommunicationTemplate[] =
  Object.freeze([
    ...BUILTIN_TEMPLATE_INPUTS.map((input) =>
      createBookingCommunicationTemplate({
        ...input,
        templateVersion: 2,
        bodyFormat: 'text-html-v1'
      })
    ),
    ...BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE.filter(
      (item) => item.topic === 'arrival-instructions'
    )
  ]);

/** British spelling alias for callers using the architecture terminology. */
export { BOOKING_COMMUNICATION_CATALOGUE as BOOKING_COMMUNICATION_CATALOG };

export function getBookingCommunicationTemplate(
  topic: BookingCommunicationTopic,
  locale: BookingCommunicationLocale,
  recipientKind?: BookingCommunicationRecipientKind,
  templateVersion: number = topic === 'arrival-instructions' ? 1 : 2
): BookingCommunicationTemplate {
  const expectedRecipient = bookingCommunicationTopicRecipientKind(topic);
  if (recipientKind !== undefined && recipientKind !== expectedRecipient) {
    throw new Error(
      'Booking communication topic and recipient kind do not match.'
    );
  }
  const catalogue = [
    ...BOOKING_COMMUNICATION_LEGACY_CATALOGUE,
    ...BOOKING_COMMUNICATION_CATALOGUE,
    ...BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE
  ];
  const template = catalogue.find(
    (item) =>
      item.topic === topic &&
      item.locale === locale &&
      item.templateVersion === templateVersion &&
      item.recipientKind === expectedRecipient
  );
  if (!template)
    throw new Error('Booking communication template is not catalogued.');
  return template;
}

export function listBookingCommunicationTemplates(): readonly BookingCommunicationTemplate[] {
  return BOOKING_COMMUNICATION_CATALOGUE;
}

export const BOOKING_COMMUNICATION_CATALOGUE_DIMENSIONS = Object.freeze({
  locales: BOOKING_COMMUNICATION_LOCALES,
  recipientKinds: BOOKING_COMMUNICATION_RECIPIENT_KINDS,
  topics: BOOKING_COMMUNICATION_TOPICS
});
