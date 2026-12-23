export type BookingPaymentPresentationStatus =
  | 'ready'
  | 'awaiting-payment'
  | 'processing'
  | 'confirmed'
  | 'expired'
  | 'needs-assistance';

export interface BookingPaymentPresentation {
  readonly title: string;
  readonly body: string;
}

const english = {
  ready: {
    title: 'Continue to secure payment',
    body: 'Your reservation details are saved. Continue to the secure payment page to finish the reservation.'
  },
  'awaiting-payment': {
    title: 'Continue your payment',
    body: 'Your reservation is not confirmed yet. You can safely return to the secure payment page.'
  },
  processing: {
    title: 'Payment is processing',
    body: 'We are waiting for payment processing to finish. Your reservation is not confirmed yet.'
  },
  confirmed: {
    title: 'Payment received',
    body: 'Your reservation is confirmed. You do not need to take any further action.'
  },
  expired: {
    title: 'Payment window expired',
    body: 'The payment window has expired and the reservation was not confirmed.'
  },
  'needs-assistance': {
    title: 'Payment needs assistance',
    body: 'We could not confirm the payment status. Please contact us and do not submit payment details again.'
  }
} as const satisfies Record<
  BookingPaymentPresentationStatus,
  BookingPaymentPresentation
>;

const polish = {
  ready: {
    title: 'Przejdź do bezpiecznej płatności',
    body: 'Dane rezerwacji zostały zapisane. Przejdź do bezpiecznej strony płatności, aby dokończyć rezerwację.'
  },
  'awaiting-payment': {
    title: 'Kontynuuj płatność',
    body: 'Rezerwacja nie jest jeszcze potwierdzona. Możesz bezpiecznie wrócić do strony płatności.'
  },
  processing: {
    title: 'Płatność jest przetwarzana',
    body: 'Czekamy na zakończenie przetwarzania płatności. Rezerwacja nie jest jeszcze potwierdzona.'
  },
  confirmed: {
    title: 'Płatność otrzymana',
    body: 'Rezerwacja jest potwierdzona. Nie musisz podejmować dalszych działań.'
  },
  expired: {
    title: 'Okno płatności wygasło',
    body: 'Okno płatności wygasło, a rezerwacja nie została potwierdzona.'
  },
  'needs-assistance': {
    title: 'Płatność wymaga pomocy',
    body: 'Nie mogliśmy potwierdzić statusu płatności. Skontaktuj się z nami i nie wysyłaj ponownie danych płatniczych.'
  }
} as const satisfies Record<
  BookingPaymentPresentationStatus,
  BookingPaymentPresentation
>;

/** Why the payment start sent the guest back, as the page data's `notice`. */
export type BookingPaymentNoticeCode =
  'retry' | 'pending' | 'refused' | 'ended';

const englishNotices = {
  retry:
    'We could not open the payment page. This attempt did not charge you. Please try again in a moment.',
  pending:
    'Your previous request is still being processed. This attempt did not charge you. Wait a moment, then try again.',
  refused:
    'We could not start the payment. This attempt did not charge you. Please try again, and contact us if it happens again.',
  ended:
    'You can no longer pay for this booking here, for example because the time to pay has run out. This attempt did not charge you.',
  endedTitle: 'This payment step has ended',
  held: 'Your dates stay held while the time to pay lasts.'
} as const;

const polishNotices = {
  retry:
    'Nie udało się otworzyć strony płatności. Przy tej próbie nie pobrano żadnej opłaty. Spróbuj ponownie za chwilę.',
  pending:
    'Poprzednie zgłoszenie jest jeszcze przetwarzane. Przy tej próbie nie pobrano żadnej opłaty. Poczekaj chwilę i spróbuj ponownie.',
  refused:
    'Nie udało się rozpocząć płatności. Przy tej próbie nie pobrano żadnej opłaty. Spróbuj ponownie, a jeśli problem się powtórzy, skontaktuj się z nami.',
  ended:
    'Nie można już tutaj zapłacić za tę rezerwację, na przykład dlatego, że minął czas na płatność. Przy tej próbie nie pobrano żadnej opłaty.',
  endedTitle: 'Ten etap płatności się zakończył',
  held: 'Wybrany termin pozostaje zablokowany, dopóki trwa czas na płatność.'
} as const;

/**
 * The notice's copy. `payable` is whether the page offers the payment form:
 * only then are the dates known to be held. `title` replaces the status title
 * once the step is over.
 */
export function bookingPaymentNotice(
  locale: string,
  notice: BookingPaymentNoticeCode,
  payable: boolean
): Readonly<{ title: string | null; body: string }> {
  const catalog = locale === 'pl' ? polishNotices : englishNotices;
  return Object.freeze({
    title: notice === 'ended' ? catalog.endedTitle : null,
    body: payable ? `${catalog[notice]} ${catalog.held}` : catalog[notice]
  });
}

/** Installation-owned, bounded return-page copy; no provider data enters it. */
export function bookingPaymentPresentation(
  locale: string,
  status: BookingPaymentPresentationStatus
): BookingPaymentPresentation {
  const catalog = locale === 'pl' ? polish : english;
  return Object.freeze({ ...catalog[status] });
}
