import {
  createBookingCommunicationTemplate,
  type BookingCommunicationLocale,
  type BookingCommunicationTemplateInput
} from './communication-contracts';

const paymentVariables = [
  'arrivalDate',
  'amountDue',
  'departureDate',
  'guestName',
  'paymentDeadline',
  'paymentReference',
  'resourceName',
  'transferInstructions'
] as const;
const arrivalVariables = [
  'arrivalDate',
  'departureDate',
  'guestName',
  'resourceName',
  'reservationReference',
  'checkInTime',
  'checkOutTime',
  'location',
  'contactPhone',
  'arrivalInstructions',
  'keySafePin'
] as const;

const copy: Record<
  BookingCommunicationLocale,
  {
    reminderSubject: string;
    reminder: readonly string[];
    overdueSubject: string;
    overdue: readonly string[];
    arrivalSubject: string;
    arrival: readonly string[];
  }
> = {
  pl: {
    reminderSubject: 'Przypomnienie o przelewie: {{paymentReference}}',
    reminder: [
      'Dzień dobry {{guestName}},',
      '',
      'Przypominamy o przelewie potrzebnym do potwierdzenia zgłoszenia rezerwacji.',
      '',
      'Obiekt: {{resourceName}}',
      'Przyjazd: {{arrivalDate}}',
      'Wyjazd: {{departureDate}}',
      'Kwota przelewu: {{amountDue}}',
      'Termin płatności: {{paymentDeadline}}',
      'Tytuł przelewu: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'Jeśli przelew został już wysłany, zachowaj potwierdzenie. Rezerwację potwierdzimy po zweryfikowaniu płatności.',
      'Po upływie terminu nieopłacone zgłoszenie przestaje blokować dostępność.'
    ],
    overdueSubject: 'Termin przelewu minął: {{paymentReference}}',
    overdue: [
      'Upłynął termin płatności zgłoszenia rezerwacji. Warunek potwierdzenia nie został spełniony.',
      '',
      'Obiekt: {{resourceName}}',
      'Przyjazd: {{arrivalDate}}',
      'Wyjazd: {{departureDate}}',
      'Gość: {{guestName}}',
      'E-mail gościa: {{guestEmail}}',
      'Pierwotnie wymagana kwota: {{amountDue}}',
      'Termin płatności: {{paymentDeadline}}',
      'Tytuł przelewu: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'Sprawdź zapisy płatności i sprawy uzgodnienia, zanim skontaktujesz się z gościem. Częściowy lub spóźniony przelew wymaga weryfikacji; ta wiadomość nie jest potwierdzeniem salda.'
    ],
    arrivalSubject: 'Informacje przed przyjazdem: {{resourceName}}',
    arrival: [
      'Dzień dobry {{guestName}},',
      '',
      'Przesyłamy informacje dotyczące Twojego potwierdzonego pobytu.',
      '',
      'Rezerwacja: {{reservationReference}}',
      'Obiekt: {{resourceName}}',
      'Przyjazd: {{arrivalDate}}, od {{checkInTime}}',
      'Wyjazd: {{departureDate}}, do {{checkOutTime}}',
      'Adres: {{location}}',
      'Telefon kontaktowy: {{contactPhone}}',
      '',
      '{{arrivalInstructions}}',
      '',
      'Kod do skrytki na klucze (jeśli dotyczy): {{keySafePin}}',
      '',
      'Jeśli uzgodniliśmy inne godziny lub sposób odbioru kluczy, obowiązują te ustalenia. W razie pytań prosimy o kontakt.'
    ]
  },
  en: {
    reminderSubject: 'Bank transfer reminder: {{paymentReference}}',
    reminder: [
      'Hello {{guestName}},',
      '',
      'This is a reminder about the bank transfer required to confirm your booking request.',
      '',
      'Property: {{resourceName}}',
      'Arrival: {{arrivalDate}}',
      'Departure: {{departureDate}}',
      'Transfer amount: {{amountDue}}',
      'Payment deadline: {{paymentDeadline}}',
      'Transfer reference: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'If you have already sent the transfer, keep your receipt. We will confirm the reservation after verifying the payment.',
      'An unpaid request stops blocking availability when its payment deadline passes.'
    ],
    overdueSubject: 'Bank transfer deadline passed: {{paymentReference}}',
    overdue: [
      'The booking request payment deadline has passed. Its confirmation condition has not been met.',
      '',
      'Property: {{resourceName}}',
      'Arrival: {{arrivalDate}}',
      'Departure: {{departureDate}}',
      'Guest: {{guestName}}',
      'Guest email: {{guestEmail}}',
      'Originally requested amount: {{amountDue}}',
      'Payment deadline: {{paymentDeadline}}',
      'Transfer reference: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'Check payment and reconciliation records before contacting the guest. Partial or late transfers need review; this notice is not a statement of the outstanding balance.'
    ],
    arrivalSubject: 'Information for your arrival: {{resourceName}}',
    arrival: [
      'Hello {{guestName}},',
      '',
      'Here are the arrival details for your confirmed stay.',
      '',
      'Reservation: {{reservationReference}}',
      'Property: {{resourceName}}',
      'Arrival: {{arrivalDate}}, from {{checkInTime}}',
      'Departure: {{departureDate}}, by {{checkOutTime}}',
      'Address: {{location}}',
      'Contact phone: {{contactPhone}}',
      '',
      '{{arrivalInstructions}}',
      '',
      'Key-safe code (if applicable): {{keySafePin}}',
      '',
      'Any individually agreed times or key handover arrangements take precedence. Please contact us if you have questions.'
    ]
  },
  de: {
    reminderSubject: 'Erinnerung an die Überweisung: {{paymentReference}}',
    reminder: [
      'Guten Tag {{guestName}},',
      '',
      'Wir erinnern an die Überweisung, die zur Bestätigung Ihrer Buchungsanfrage erforderlich ist.',
      '',
      'Unterkunft: {{resourceName}}',
      'Anreise: {{arrivalDate}}',
      'Abreise: {{departureDate}}',
      'Überweisungsbetrag: {{amountDue}}',
      'Zahlungsfrist: {{paymentDeadline}}',
      'Verwendungszweck: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'Falls Sie bereits überwiesen haben, bewahren Sie den Beleg auf. Wir bestätigen die Buchung nach Prüfung der Zahlung.',
      'Nach Ablauf der Zahlungsfrist blockiert eine unbezahlte Anfrage die Verfügbarkeit nicht mehr.'
    ],
    overdueSubject: 'Überweisungsfrist abgelaufen: {{paymentReference}}',
    overdue: [
      'Die Zahlungsfrist der Buchungsanfrage ist abgelaufen. Die Voraussetzung für die Bestätigung ist noch nicht erfüllt.',
      '',
      'Unterkunft: {{resourceName}}',
      'Anreise: {{arrivalDate}}',
      'Abreise: {{departureDate}}',
      'Gast: {{guestName}}',
      'E-Mail des Gastes: {{guestEmail}}',
      'Ursprünglich angeforderter Betrag: {{amountDue}}',
      'Zahlungsfrist: {{paymentDeadline}}',
      'Verwendungszweck: {{paymentReference}}',
      '',
      '{{transferInstructions}}',
      '',
      'Prüfen Sie Zahlungen und offene Abgleichfälle, bevor Sie den Gast kontaktieren. Teilzahlungen oder verspätete Zahlungen müssen geprüft werden; diese Nachricht bestätigt keinen offenen Saldo.'
    ],
    arrivalSubject: 'Informationen zu Ihrer Anreise: {{resourceName}}',
    arrival: [
      'Guten Tag {{guestName}},',
      '',
      'Hier finden Sie die Anreiseinformationen für Ihren bestätigten Aufenthalt.',
      '',
      'Buchung: {{reservationReference}}',
      'Unterkunft: {{resourceName}}',
      'Anreise: {{arrivalDate}}, ab {{checkInTime}}',
      'Abreise: {{departureDate}}, bis {{checkOutTime}}',
      'Adresse: {{location}}',
      'Kontakttelefon: {{contactPhone}}',
      '',
      '{{arrivalInstructions}}',
      '',
      'Schlüsseltresor-Code (falls zutreffend): {{keySafePin}}',
      '',
      'Individuell vereinbarte Zeiten oder Schlüsselübergaben haben Vorrang. Bei Fragen kontaktieren Sie uns bitte.'
    ]
  }
};

const inputs: BookingCommunicationTemplateInput[] = [];
for (const locale of ['de', 'en', 'pl'] as const) {
  const localized = copy[locale];
  inputs.push(
    {
      templateId: 'booking.payment-reminder',
      templateVersion: 3,
      locale,
      topic: 'payment-reminder',
      recipientKind: 'guest',
      variables: paymentVariables,
      bodyFormat: 'text-html-v1',
      subjectTemplate: localized.reminderSubject,
      textTemplate: localized.reminder.join('\n')
    },
    {
      templateId: 'booking.payment-overdue-internal-notification',
      templateVersion: 3,
      locale,
      topic: 'payment-overdue-internal-notification',
      recipientKind: 'internal',
      variables: [...paymentVariables, 'guestEmail'],
      bodyFormat: 'text-html-v1',
      subjectTemplate: localized.overdueSubject,
      textTemplate: localized.overdue.join('\n')
    },
    {
      templateId: 'booking.arrival-instructions',
      templateVersion: 1,
      locale,
      topic: 'arrival-instructions',
      recipientKind: 'guest',
      variables: arrivalVariables,
      bodyFormat: 'text-html-v1',
      subjectTemplate: localized.arrivalSubject,
      textTemplate: localized.arrival.join('\n')
    }
  );
}

export const BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE = Object.freeze(
  inputs.map((input) => createBookingCommunicationTemplate(input))
);
