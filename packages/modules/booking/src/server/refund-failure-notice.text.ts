import type { BookingCommunicationLocale } from './communication-contracts';

export interface BookingRefundFailureNoticeInput {
  readonly reservationReference: string;
  readonly arrival: string;
  readonly departure: string;
  readonly amountMinor: number;
  readonly currency: string;
  /**
   * What the refund was for; for a cancellation whether it completed, and for
   * a price adjustment whether the refund is known to have failed.
   */
  readonly cause:
    | { readonly kind: 'cancellation'; readonly datesReleased: boolean }
    | { readonly kind: 'price-adjustment'; readonly confirmed: boolean };
}

interface NoticeText {
  readonly subject: string;
  readonly intro: string;
  readonly priceIntro: string;
  readonly booking: string;
  readonly arrival: string;
  readonly departure: string;
  readonly amount: string;
  readonly action: string;
  readonly released: string;
  readonly reserved: string;
  readonly unconfirmedSubject: string;
  readonly unconfirmedIntro: string;
  readonly unconfirmedAction: string;
}

const TEXT: Readonly<Record<BookingCommunicationLocale, NoticeText>> = {
  en: {
    subject: 'Refund did not reach the guest',
    intro:
      'The refund for a cancelled booking did not go through. The money is back in your account with the payment provider and the guest has not received it.',
    priceIntro:
      'The refund for a reduced price did not go through. The money is back in your account with the payment provider and the guest has not received it.',
    booking: 'Booking',
    arrival: 'Arrival',
    departure: 'Departure',
    amount: 'Refund',
    action:
      'Please agree another way to pay the guest, such as a bank transfer. The website will not try this refund again.',
    released: 'The cancellation is complete and the dates are released.',
    reserved:
      'The cancellation is not complete and the dates remain reserved. Please contact the site operator.',
    unconfirmedSubject: 'Refund not confirmed',
    unconfirmedIntro:
      'The payment provider has not confirmed the refund for a reduced price for more than a day. The guest may not have received it.',
    unconfirmedAction:
      'Please look for this refund in your account with the payment provider. If it is not there, contact the site operator. The website keeps checking, and the booking cannot be cancelled until the refund is settled.'
  },
  pl: {
    subject: 'Zwrot nie dotarł do gościa',
    intro:
      'Zwrot za anulowaną rezerwację nie doszedł do skutku. Środki wróciły na konto u operatora płatności, a gość ich nie otrzymał.',
    priceIntro:
      'Zwrot po obniżeniu ceny rezerwacji nie doszedł do skutku. Środki wróciły na konto u operatora płatności, a gość ich nie otrzymał.',
    booking: 'Rezerwacja',
    arrival: 'Przyjazd',
    departure: 'Wyjazd',
    amount: 'Zwrot',
    action:
      'Prosimy uzgodnić z gościem inny sposób wypłaty, na przykład przelew. Strona nie ponowi tego zwrotu.',
    released: 'Anulowanie jest zakończone, a termin zwolniony.',
    reserved:
      'Anulowanie nie jest zakończone, a termin pozostaje zajęty. Prosimy o kontakt z operatorem witryny.',
    unconfirmedSubject: 'Zwrot niepotwierdzony',
    unconfirmedIntro:
      'Od ponad doby operator płatności nie potwierdził zwrotu po obniżeniu ceny rezerwacji. Gość mógł go nie otrzymać.',
    unconfirmedAction:
      'Prosimy odszukać ten zwrot na koncie u operatora płatności. Jeśli go tam nie ma, prosimy o kontakt z operatorem witryny. Strona nadal sprawdza jego stan, a do czasu rozliczenia zwrotu rezerwacji nie można anulować.'
  },
  de: {
    subject: 'Rückerstattung nicht beim Gast angekommen',
    intro:
      'Die Rückerstattung für eine stornierte Buchung ist fehlgeschlagen. Das Geld liegt wieder auf Ihrem Konto beim Zahlungsanbieter; der Gast hat es nicht erhalten.',
    priceIntro:
      'Die Rückerstattung nach einer Preissenkung ist fehlgeschlagen. Das Geld liegt wieder auf Ihrem Konto beim Zahlungsanbieter; der Gast hat es nicht erhalten.',
    booking: 'Buchung',
    arrival: 'Anreise',
    departure: 'Abreise',
    amount: 'Rückerstattung',
    action:
      'Bitte vereinbaren Sie mit dem Gast einen anderen Weg, zum Beispiel eine Überweisung. Die Website wiederholt diese Rückerstattung nicht.',
    released:
      'Die Stornierung ist abgeschlossen und die Termine sind freigegeben.',
    reserved:
      'Die Stornierung ist nicht abgeschlossen und die Termine bleiben reserviert. Bitte wenden Sie sich an den Betreiber der Website.',
    unconfirmedSubject: 'Rückerstattung nicht bestätigt',
    unconfirmedIntro:
      'Der Zahlungsanbieter hat die Rückerstattung nach einer Preissenkung seit mehr als einem Tag nicht bestätigt. Möglicherweise hat der Gast sie nicht erhalten.',
    unconfirmedAction:
      'Bitte suchen Sie diese Rückerstattung in Ihrem Konto beim Zahlungsanbieter. Ist sie dort nicht vorhanden, wenden Sie sich an den Betreiber der Website. Die Website prüft weiter, und bis die Rückerstattung geklärt ist, kann die Buchung nicht storniert werden.'
  }
};

/** The staff email about a refund that failed or that nobody has confirmed. */
export function bookingRefundFailureNotice(
  locale: BookingCommunicationLocale,
  input: BookingRefundFailureNoticeInput
): { readonly subject: string; readonly text: string } {
  const text = TEXT[locale];
  const money = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: input.currency
  });
  const digits = money.resolvedOptions().maximumFractionDigits ?? 2;
  const unconfirmed =
    input.cause.kind === 'price-adjustment' && !input.cause.confirmed;
  return {
    subject: `${unconfirmed ? text.unconfirmedSubject : text.subject}: ${input.reservationReference}`,
    text: [
      input.cause.kind === 'cancellation'
        ? text.intro
        : unconfirmed
          ? text.unconfirmedIntro
          : text.priceIntro,
      '',
      `${text.booking}: ${input.reservationReference}`,
      `${text.arrival}: ${input.arrival}`,
      `${text.departure}: ${input.departure}`,
      `${text.amount}: ${money.format(input.amountMinor / 10 ** digits)}`,
      '',
      unconfirmed ? text.unconfirmedAction : text.action,
      ...(input.cause.kind === 'cancellation'
        ? ['', input.cause.datesReleased ? text.released : text.reserved]
        : [])
    ].join('\n')
  };
}
