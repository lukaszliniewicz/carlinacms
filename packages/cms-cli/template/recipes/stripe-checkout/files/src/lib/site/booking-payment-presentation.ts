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

/** Installation-owned, bounded return-page copy; no provider data enters it. */
export function bookingPaymentPresentation(
  locale: string,
  status: BookingPaymentPresentationStatus
): BookingPaymentPresentation {
  const catalog = locale === 'pl' ? polish : english;
  return Object.freeze({ ...catalog[status] });
}
