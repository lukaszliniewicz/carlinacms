/**
 * Stable, neutral interface messages for Booking's public reservation form.
 *
 * These messages describe the form controls, statuses, and bounded validation
 * codes only. Installations provide their own property copy and legal prose.
 */
export const bookingLocaleMessageKeys = [
  'booking.publicReservation.title',
  'booking.publicReservation.description',
  'booking.publicReservation.stay.legend',
  'booking.publicReservation.stay.arrival',
  'booking.publicReservation.stay.departure',
  'booking.publicReservation.stay.calendarMode',
  'booking.publicReservation.stay.compactMode',
  'booking.publicReservation.stay.previousMonth',
  'booking.publicReservation.stay.nextMonth',
  'booking.publicReservation.stay.chooseArrival',
  'booking.publicReservation.stay.chooseDeparture',
  'booking.publicReservation.stay.clearDates',
  'booking.publicReservation.stay.available',
  'booking.publicReservation.stay.unavailable',
  'booking.publicReservation.stay.past',
  'booking.publicReservation.stay.selectedArrival',
  'booking.publicReservation.stay.selectedDeparture',
  'booking.publicReservation.stay.availabilityUpdated',
  'booking.publicReservation.stay.manualHint',
  'booking.publicReservation.stay.nightlyRate',
  'booking.publicReservation.stay.nights.one',
  'booking.publicReservation.stay.nights.few',
  'booking.publicReservation.stay.nights.many',
  'booking.publicReservation.stay.nights.other',
  'booking.publicReservation.guests.legend',
  'booking.publicReservation.guests.adults',
  'booking.publicReservation.guests.children',
  'booking.publicReservation.guests.pets',
  'booking.publicReservation.guests.decrease',
  'booking.publicReservation.guests.increase',
  'booking.publicReservation.address.legend',
  'booking.publicReservation.address.givenName',
  'booking.publicReservation.address.familyName',
  'booking.publicReservation.address.email',
  'booking.publicReservation.address.phone',
  'booking.publicReservation.address.streetAddress',
  'booking.publicReservation.address.postalCode',
  'booking.publicReservation.address.locality',
  'booking.publicReservation.address.region',
  'booking.publicReservation.address.countryCode',
  'booking.publicReservation.address.specialWishes',
  'booking.publicReservation.field.locale',
  'booking.publicReservation.legal.legend',
  'booking.publicReservation.legal.termsAcknowledgement',
  'booking.publicReservation.legal.termsLink',
  'booking.publicReservation.legal.privacyNotice',
  'booking.publicReservation.legal.privacyLink',
  'booking.publicReservation.optional',
  'booking.publicReservation.submit',
  'booking.publicReservation.submitted',
  'booking.publicReservation.temporaryUnavailable',
  'booking.publicReservation.offer.title',
  'booking.publicReservation.offer.description',
  'booking.publicReservation.offer.continue',
  'booking.publicReservation.offer.replace',
  'booking.publicReservation.review.title',
  'booking.publicReservation.review.description',
  'booking.publicReservation.review.expiresAt',
  'booking.publicReservation.review.expiresIn',
  'booking.publicReservation.review.minutesRemaining',
  'booking.publicReservation.review.expired',
  'booking.publicReservation.review.stay',
  'booking.publicReservation.review.guests',
  'booking.publicReservation.review.pets',
  'booking.publicReservation.review.quote.accommodation',
  'booking.publicReservation.review.quote.mandatoryFees',
  'booking.publicReservation.review.quote.discount',
  'booking.publicReservation.review.quote.grandTotal',
  'booking.publicReservation.review.security.title',
  'booking.publicReservation.review.security.none',
  'booking.publicReservation.review.security.terms',
  'booking.publicReservation.review.details',
  'booking.publicReservation.review.manualAddress',
  'booking.publicReservation.review.continue',
  'booking.publicReservation.review.replace',
  'booking.publicReservation.error.expired',
  'booking.publicReservation.error.safe',
  'booking.publicReservation.error.summary',
  'booking.publicReservation.error.requestRejected',
  'booking.publicReservation.error.required',
  'booking.publicReservation.error.invalid',
  'booking.publicReservation.error.outOfRange',
  'booking.publicReservation.error.unknownField',
  'booking.publicReservation.error.duplicate',
  'booking.publicReservation.error.mismatch',
  'booking.publicReservation.error.controlCharacter'
] as const;

export type BookingLocaleMessageKey = (typeof bookingLocaleMessageKeys)[number];
export type BookingLocaleMessages = Record<BookingLocaleMessageKey, string>;

/** Stable roles for the controls of the reusable public reservation form. */
export const bookingPublicReservationMessageKeys = Object.freeze({
  title: 'booking.publicReservation.title',
  description: 'booking.publicReservation.description',
  stayLegend: 'booking.publicReservation.stay.legend',
  arrival: 'booking.publicReservation.stay.arrival',
  departure: 'booking.publicReservation.stay.departure',
  calendarMode: 'booking.publicReservation.stay.calendarMode',
  compactMode: 'booking.publicReservation.stay.compactMode',
  previousMonth: 'booking.publicReservation.stay.previousMonth',
  nextMonth: 'booking.publicReservation.stay.nextMonth',
  chooseArrival: 'booking.publicReservation.stay.chooseArrival',
  chooseDeparture: 'booking.publicReservation.stay.chooseDeparture',
  clearDates: 'booking.publicReservation.stay.clearDates',
  available: 'booking.publicReservation.stay.available',
  unavailable: 'booking.publicReservation.stay.unavailable',
  past: 'booking.publicReservation.stay.past',
  selectedArrival: 'booking.publicReservation.stay.selectedArrival',
  selectedDeparture: 'booking.publicReservation.stay.selectedDeparture',
  availabilityUpdated: 'booking.publicReservation.stay.availabilityUpdated',
  manualHint: 'booking.publicReservation.stay.manualHint',
  nightlyRate: 'booking.publicReservation.stay.nightlyRate',
  nightsOne: 'booking.publicReservation.stay.nights.one',
  nightsFew: 'booking.publicReservation.stay.nights.few',
  nightsMany: 'booking.publicReservation.stay.nights.many',
  nightsOther: 'booking.publicReservation.stay.nights.other',
  guestsLegend: 'booking.publicReservation.guests.legend',
  adults: 'booking.publicReservation.guests.adults',
  children: 'booking.publicReservation.guests.children',
  pets: 'booking.publicReservation.guests.pets',
  decrease: 'booking.publicReservation.guests.decrease',
  increase: 'booking.publicReservation.guests.increase',
  addressLegend: 'booking.publicReservation.address.legend',
  givenName: 'booking.publicReservation.address.givenName',
  familyName: 'booking.publicReservation.address.familyName',
  email: 'booking.publicReservation.address.email',
  phone: 'booking.publicReservation.address.phone',
  streetAddress: 'booking.publicReservation.address.streetAddress',
  postalCode: 'booking.publicReservation.address.postalCode',
  locality: 'booking.publicReservation.address.locality',
  region: 'booking.publicReservation.address.region',
  countryCode: 'booking.publicReservation.address.countryCode',
  specialWishes: 'booking.publicReservation.address.specialWishes',
  locale: 'booking.publicReservation.field.locale',
  legalLegend: 'booking.publicReservation.legal.legend',
  termsAcknowledgement: 'booking.publicReservation.legal.termsAcknowledgement',
  termsLink: 'booking.publicReservation.legal.termsLink',
  privacyNotice: 'booking.publicReservation.legal.privacyNotice',
  privacyLink: 'booking.publicReservation.legal.privacyLink',
  optional: 'booking.publicReservation.optional',
  submit: 'booking.publicReservation.submit',
  submitted: 'booking.publicReservation.submitted',
  temporaryUnavailable: 'booking.publicReservation.temporaryUnavailable',
  offerTitle: 'booking.publicReservation.offer.title',
  offerDescription: 'booking.publicReservation.offer.description',
  offerContinue: 'booking.publicReservation.offer.continue',
  offerReplace: 'booking.publicReservation.offer.replace',
  reviewTitle: 'booking.publicReservation.review.title',
  reviewDescription: 'booking.publicReservation.review.description',
  reviewExpiresAt: 'booking.publicReservation.review.expiresAt',
  reviewExpiresIn: 'booking.publicReservation.review.expiresIn',
  reviewMinutesRemaining: 'booking.publicReservation.review.minutesRemaining',
  reviewExpired: 'booking.publicReservation.review.expired',
  reviewStay: 'booking.publicReservation.review.stay',
  reviewGuests: 'booking.publicReservation.review.guests',
  reviewPets: 'booking.publicReservation.review.pets',
  reviewAccommodation: 'booking.publicReservation.review.quote.accommodation',
  reviewMandatoryFees: 'booking.publicReservation.review.quote.mandatoryFees',
  reviewDiscount: 'booking.publicReservation.review.quote.discount',
  reviewGrandTotal: 'booking.publicReservation.review.quote.grandTotal',
  reviewSecurityDeposit: 'booking.publicReservation.review.security.title',
  reviewSecurityDepositNone: 'booking.publicReservation.review.security.none',
  reviewSecurityDepositTerms: 'booking.publicReservation.review.security.terms',
  reviewDetails: 'booking.publicReservation.review.details',
  reviewManualAddress: 'booking.publicReservation.review.manualAddress',
  reviewContinue: 'booking.publicReservation.review.continue',
  reviewReplace: 'booking.publicReservation.review.replace',
  errorExpired: 'booking.publicReservation.error.expired',
  errorSafe: 'booking.publicReservation.error.safe',
  errorSummary: 'booking.publicReservation.error.summary',
  errorRequestRejected: 'booking.publicReservation.error.requestRejected',
  errorRequired: 'booking.publicReservation.error.required',
  errorInvalid: 'booking.publicReservation.error.invalid',
  errorOutOfRange: 'booking.publicReservation.error.outOfRange',
  errorUnknownField: 'booking.publicReservation.error.unknownField',
  errorDuplicate: 'booking.publicReservation.error.duplicate',
  errorMismatch: 'booking.publicReservation.error.mismatch',
  errorControlCharacter: 'booking.publicReservation.error.controlCharacter'
} as const satisfies Readonly<Record<string, BookingLocaleMessageKey>>);

export const defaultBookingLocaleMessages: Record<
  string,
  BookingLocaleMessages
> = {
  en: {
    'booking.publicReservation.title': 'Request a stay',
    'booking.publicReservation.description':
      'Send your details and preferred dates to request a reservation.',
    'booking.publicReservation.stay.legend': 'Stay',
    'booking.publicReservation.stay.arrival': 'Arrival',
    'booking.publicReservation.stay.departure': 'Departure',
    'booking.publicReservation.stay.calendarMode': 'Choose on calendar',
    'booking.publicReservation.stay.compactMode': 'Enter dates',
    'booking.publicReservation.stay.previousMonth': 'Previous month',
    'booking.publicReservation.stay.nextMonth': 'Next month',
    'booking.publicReservation.stay.chooseArrival': 'Choose your arrival date',
    'booking.publicReservation.stay.chooseDeparture':
      'Now choose your departure date',
    'booking.publicReservation.stay.clearDates': 'Clear dates',
    'booking.publicReservation.stay.available': 'Available',
    'booking.publicReservation.stay.unavailable': 'Unavailable',
    'booking.publicReservation.stay.past': 'Date is in the past',
    'booking.publicReservation.stay.selectedArrival': 'Selected arrival',
    'booking.publicReservation.stay.selectedDeparture': 'Selected departure',
    'booking.publicReservation.stay.availabilityUpdated':
      'Availability checked just now',
    'booking.publicReservation.stay.manualHint':
      'Enter an arrival and departure date. Availability is checked again before an offer is created.',
    'booking.publicReservation.stay.nightlyRate':
      'Nightly accommodation price; fees and options are included in the final offer',
    'booking.publicReservation.stay.nights.one': '{count} night',
    'booking.publicReservation.stay.nights.few': '{count} nights',
    'booking.publicReservation.stay.nights.many': '{count} nights',
    'booking.publicReservation.stay.nights.other': '{count} nights',
    'booking.publicReservation.guests.legend': 'Guests',
    'booking.publicReservation.guests.adults': 'Adults',
    'booking.publicReservation.guests.children': 'Children',
    'booking.publicReservation.guests.pets': 'Pets',
    'booking.publicReservation.guests.decrease': 'Decrease',
    'booking.publicReservation.guests.increase': 'Increase',
    'booking.publicReservation.address.legend': 'Your details',
    'booking.publicReservation.address.givenName': 'First name',
    'booking.publicReservation.address.familyName': 'Last name',
    'booking.publicReservation.address.email': 'Email address',
    'booking.publicReservation.address.phone': 'Phone number',
    'booking.publicReservation.address.streetAddress': 'Street address',
    'booking.publicReservation.address.postalCode': 'Postal code',
    'booking.publicReservation.address.locality': 'Town or city',
    'booking.publicReservation.address.region': 'State or region',
    'booking.publicReservation.address.countryCode': 'Country',
    'booking.publicReservation.address.specialWishes': 'Special requests',
    'booking.publicReservation.field.locale': 'Language',
    'booking.publicReservation.legal.legend': 'Terms and privacy',
    'booking.publicReservation.legal.termsAcknowledgement':
      'I have read and agree to the terms and conditions.',
    'booking.publicReservation.legal.termsLink':
      'Read the terms and conditions',
    'booking.publicReservation.legal.privacyNotice':
      'I have read the privacy notice.',
    'booking.publicReservation.legal.privacyLink': 'Read the privacy notice',
    'booking.publicReservation.optional': 'Optional',
    'booking.publicReservation.submit': 'Request reservation',
    'booking.publicReservation.submitted':
      'Your reservation request was submitted.',
    'booking.publicReservation.temporaryUnavailable':
      'Booking is temporarily unavailable. Please try again later.',
    'booking.publicReservation.offer.title': 'Check availability',
    'booking.publicReservation.offer.description':
      'Choose your dates and party size to receive a short-lived price offer.',
    'booking.publicReservation.offer.continue': 'Continue to your details',
    'booking.publicReservation.offer.replace': 'Choose different dates',
    'booking.publicReservation.review.title': 'Review your stay',
    'booking.publicReservation.review.description':
      'Your offer is held temporarily. Review the stay and complete your details before it expires.',
    'booking.publicReservation.review.expiresAt': 'Offer expires at',
    'booking.publicReservation.review.expiresIn': 'Time remaining',
    'booking.publicReservation.review.minutesRemaining':
      '{count} minutes remaining',
    'booking.publicReservation.review.expired': 'This offer has expired.',
    'booking.publicReservation.review.stay': 'Stay',
    'booking.publicReservation.review.guests': 'Guests · adults / children',
    'booking.publicReservation.review.pets': 'Pets',
    'booking.publicReservation.review.quote.accommodation': 'Accommodation',
    'booking.publicReservation.review.quote.mandatoryFees': 'Mandatory fees',
    'booking.publicReservation.review.quote.discount': 'Discount',
    'booking.publicReservation.review.quote.grandTotal': 'Total',
    'booking.publicReservation.review.security.title':
      'Refundable damage security deposit',
    'booking.publicReservation.review.security.none':
      'No damage security deposit is required.',
    'booking.publicReservation.review.security.terms':
      'Separate from the stay price. Collected manually on arrival; returned within {days} days after departure, subject to the agreed damage terms.',
    'booking.publicReservation.review.details': 'Guest details',
    'booking.publicReservation.review.manualAddress':
      'Please confirm your postal address manually. Address assistance is optional and never required to book.',
    'booking.publicReservation.review.continue': 'Confirm reservation',
    'booking.publicReservation.review.replace': 'Change stay',
    'booking.publicReservation.error.expired':
      'This offer is no longer available. Start again to choose new dates.',
    'booking.publicReservation.error.safe':
      'We could not complete this request. No reservation was made; please try again.',
    'booking.publicReservation.error.summary':
      'Please check the highlighted fields.',
    'booking.publicReservation.error.requestRejected':
      'The request could not be accepted. Review the form and try again.',
    'booking.publicReservation.error.required': 'This field is required.',
    'booking.publicReservation.error.invalid': 'Enter a valid value.',
    'booking.publicReservation.error.outOfRange':
      'This value is outside the allowed range.',
    'booking.publicReservation.error.unknownField':
      'This field is not supported.',
    'booking.publicReservation.error.duplicate':
      'Provide this field only once.',
    'booking.publicReservation.error.mismatch':
      'This value does not match the current document.',
    'booking.publicReservation.error.controlCharacter':
      'This value contains unsupported characters.'
  },
  pl: {
    'booking.publicReservation.title': 'Zapytaj o pobyt',
    'booking.publicReservation.description':
      'Podaj dane i preferowane terminy, aby wysłać zapytanie o rezerwację.',
    'booking.publicReservation.stay.legend': 'Pobyt',
    'booking.publicReservation.stay.arrival': 'Przyjazd',
    'booking.publicReservation.stay.departure': 'Wyjazd',
    'booking.publicReservation.stay.calendarMode': 'Wybierz w kalendarzu',
    'booking.publicReservation.stay.compactMode': 'Wpisz daty',
    'booking.publicReservation.stay.previousMonth': 'Poprzedni miesiąc',
    'booking.publicReservation.stay.nextMonth': 'Następny miesiąc',
    'booking.publicReservation.stay.chooseArrival': 'Wybierz dzień przyjazdu',
    'booking.publicReservation.stay.chooseDeparture':
      'Teraz wybierz dzień wyjazdu',
    'booking.publicReservation.stay.clearDates': 'Wyczyść daty',
    'booking.publicReservation.stay.available': 'Dostępny',
    'booking.publicReservation.stay.unavailable': 'Niedostępny',
    'booking.publicReservation.stay.past': 'Termin minął',
    'booking.publicReservation.stay.selectedArrival': 'Wybrany przyjazd',
    'booking.publicReservation.stay.selectedDeparture': 'Wybrany wyjazd',
    'booking.publicReservation.stay.availabilityUpdated':
      'Dostępność sprawdzona przed chwilą',
    'booking.publicReservation.stay.manualHint':
      'Wpisz dzień przyjazdu i wyjazdu. Dostępność sprawdzimy ponownie przed utworzeniem oferty.',
    'booking.publicReservation.stay.nightlyRate':
      'Cena noclegu za noc; opłaty i opcje uwzględnimy w ofercie końcowej',
    'booking.publicReservation.stay.nights.one': '{count} noc',
    'booking.publicReservation.stay.nights.few': '{count} noce',
    'booking.publicReservation.stay.nights.many': '{count} nocy',
    'booking.publicReservation.stay.nights.other': '{count} nocy',
    'booking.publicReservation.guests.legend': 'Goście',
    'booking.publicReservation.guests.adults': 'Dorośli',
    'booking.publicReservation.guests.children': 'Dzieci',
    'booking.publicReservation.guests.pets': 'Zwierzęta',
    'booking.publicReservation.guests.decrease': 'Zmniejsz',
    'booking.publicReservation.guests.increase': 'Zwiększ',
    'booking.publicReservation.address.legend': 'Twoje dane',
    'booking.publicReservation.address.givenName': 'Imię',
    'booking.publicReservation.address.familyName': 'Nazwisko',
    'booking.publicReservation.address.email': 'Adres e-mail',
    'booking.publicReservation.address.phone': 'Numer telefonu',
    'booking.publicReservation.address.streetAddress': 'Ulica i numer',
    'booking.publicReservation.address.postalCode': 'Kod pocztowy',
    'booking.publicReservation.address.locality': 'Miejscowość',
    'booking.publicReservation.address.region': 'Województwo lub region',
    'booking.publicReservation.address.countryCode': 'Kraj',
    'booking.publicReservation.address.specialWishes': 'Dodatkowe życzenia',
    'booking.publicReservation.field.locale': 'Język',
    'booking.publicReservation.legal.legend': 'Regulamin i prywatność',
    'booking.publicReservation.legal.termsAcknowledgement':
      'Zapoznałem(-am) się z regulaminem i akceptuję jego treść.',
    'booking.publicReservation.legal.termsLink': 'Przeczytaj regulamin',
    'booking.publicReservation.legal.privacyNotice':
      'Zapoznałem(-am) się z informacją o prywatności.',
    'booking.publicReservation.legal.privacyLink':
      'Przeczytaj informację o prywatności',
    'booking.publicReservation.optional': 'Opcjonalne',
    'booking.publicReservation.submit': 'Wyślij zapytanie o rezerwację',
    'booking.publicReservation.submitted': 'Wysłano zapytanie o rezerwację.',
    'booking.publicReservation.temporaryUnavailable':
      'Rezerwacje są tymczasowo niedostępne. Spróbuj ponownie później.',
    'booking.publicReservation.offer.title': 'Sprawdź dostępność',
    'booking.publicReservation.offer.description':
      'Wybierz terminy i liczbę osób, aby otrzymać krótkoterminową ofertę cenową.',
    'booking.publicReservation.offer.continue': 'Przejdź do danych',
    'booking.publicReservation.offer.replace': 'Wybierz inne terminy',
    'booking.publicReservation.review.title': 'Sprawdź pobyt',
    'booking.publicReservation.review.description':
      'Oferta jest tymczasowo utrzymana. Sprawdź pobyt i uzupełnij dane przed jej wygaśnięciem.',
    'booking.publicReservation.review.expiresAt': 'Oferta wygasa',
    'booking.publicReservation.review.expiresIn': 'Pozostały czas',
    'booking.publicReservation.review.minutesRemaining':
      'Pozostało minut: {count}',
    'booking.publicReservation.review.expired': 'Ta oferta wygasła.',
    'booking.publicReservation.review.stay': 'Pobyt',
    'booking.publicReservation.review.guests': 'Goście · dorośli / dzieci',
    'booking.publicReservation.review.pets': 'Zwierzęta',
    'booking.publicReservation.review.quote.accommodation': 'Zakwaterowanie',
    'booking.publicReservation.review.quote.mandatoryFees':
      'Obowiązkowe opłaty',
    'booking.publicReservation.review.quote.discount': 'Rabat',
    'booking.publicReservation.review.quote.grandTotal': 'Razem',
    'booking.publicReservation.review.security.title':
      'Zwrotna kaucja na wypadek szkód',
    'booking.publicReservation.review.security.none':
      'Kaucja nie jest pobierana.',
    'booking.publicReservation.review.security.terms':
      'Osobno od ceny pobytu. Pobierana ręcznie w dniu przyjazdu; zwrot do {days} dni po wyjeździe, zgodnie z uzgodnionymi zasadami dotyczącymi szkód.',
    'booking.publicReservation.review.details': 'Dane gościa',
    'booking.publicReservation.review.manualAddress':
      'Potwierdź adres pocztowy ręcznie. Podpowiedzi adresowe są opcjonalne i nigdy nie są wymagane do rezerwacji.',
    'booking.publicReservation.review.continue': 'Potwierdź rezerwację',
    'booking.publicReservation.review.replace': 'Zmień pobyt',
    'booking.publicReservation.error.expired':
      'Ta oferta nie jest już dostępna. Zacznij ponownie, aby wybrać nowe terminy.',
    'booking.publicReservation.error.safe':
      'Nie udało się dokończyć zgłoszenia. Rezerwacja nie została utworzona — spróbuj ponownie.',
    'booking.publicReservation.error.summary': 'Sprawdź zaznaczone pola.',
    'booking.publicReservation.error.requestRejected':
      'Nie udało się przyjąć zgłoszenia. Sprawdź formularz i spróbuj ponownie.',
    'booking.publicReservation.error.required': 'To pole jest wymagane.',
    'booking.publicReservation.error.invalid': 'Wprowadź prawidłową wartość.',
    'booking.publicReservation.error.outOfRange':
      'Wartość wykracza poza dozwolony zakres.',
    'booking.publicReservation.error.unknownField':
      'To pole nie jest obsługiwane.',
    'booking.publicReservation.error.duplicate': 'Podaj to pole tylko raz.',
    'booking.publicReservation.error.mismatch':
      'Wartość nie odpowiada bieżącemu dokumentowi.',
    'booking.publicReservation.error.controlCharacter':
      'Wartość zawiera niedozwolone znaki.'
  }
};

export function fallbackBookingLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): BookingLocaleMessages {
  const messages =
    defaultBookingLocaleMessages[locale] ??
    defaultBookingLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No built-in Booking interface-message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withBookingLocaleMessages<
  T extends Record<string, string | undefined>
>(
  messages: T,
  locale: string,
  fallbackLocale = 'en',
  fallbackOverrides: Partial<BookingLocaleMessages> = {}
): T & BookingLocaleMessages {
  return {
    ...fallbackBookingLocaleMessages(locale, fallbackLocale),
    ...fallbackOverrides,
    ...messages
  };
}
