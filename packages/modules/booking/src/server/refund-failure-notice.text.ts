import type { BookingCommunicationLocale } from './communication-contracts';

export interface BookingRefundFailureNoticeInput {
  readonly reservationReference: string;
  readonly arrival: string;
  readonly departure: string;
  readonly amountMinor: number;
  readonly currency: string;
  /**
   * `failed`: the guest did not get it. `unconfirmed`: nobody knows yet.
   * `found`: it had been given up, and the provider has it after all.
   */
  readonly outcome: 'failed' | 'unconfirmed' | 'found';
  /** What the refund was for; for a cancellation whether it completed. */
  readonly cause:
    | { readonly kind: 'cancellation'; readonly datesReleased: boolean }
    | { readonly kind: 'price-adjustment' };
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
  readonly unconfirmedPriceIntro: string;
  readonly unconfirmedAction: string;
  readonly unconfirmedReserved: string;
  readonly unconfirmedPriceHold: string;
  readonly foundSubject: string;
  readonly foundIntro: string;
  readonly foundPriceIntro: string;
  readonly foundAction: string;
}

const TEXT: Readonly<Record<BookingCommunicationLocale, NoticeText>> = {
  en: {
    subject: 'Refund did not reach the guest',
    intro:
      'The refund for a cancelled booking did not go through. The money is in your account with the payment provider and the guest has not received it.',
    priceIntro:
      'The refund for a reduced price did not go through. The money is in your account with the payment provider and the guest has not received it.',
    booking: 'Booking',
    arrival: 'Arrival',
    departure: 'Departure',
    amount: 'Refund',
    action:
      'Please agree another way to pay the guest, such as a bank transfer. The website will not try this refund again.',
    released: 'The cancellation is complete and the dates are released.',
    reserved:
      'The cancellation is not complete yet and the dates remain reserved. The reservations screen of the website shows what it is waiting for.',
    unconfirmedSubject: 'Refund not confirmed',
    unconfirmedIntro:
      'The payment provider has not confirmed the refund for a cancelled booking for more than a day. The guest may not have received it.',
    unconfirmedPriceIntro:
      'The payment provider has not confirmed the refund for a reduced price for more than a day. The guest may not have received it.',
    unconfirmedAction:
      'Please look for this refund in your account with the payment provider. If it is not there, open the booking on the reservations screen of the website and mark the refund as failed. The website keeps checking until then.',
    unconfirmedReserved:
      'The cancellation is not complete and the dates remain reserved until the refund is settled.',
    unconfirmedPriceHold:
      'The booking cannot be cancelled until the refund is settled.',
    foundSubject: 'Refund found after all',
    foundIntro:
      'The refund for a cancelled booking had been marked as failed because the payment provider did not have it. The provider has it after all and is paying it to the guest.',
    foundPriceIntro:
      'The refund for a reduced price had been marked as failed because the payment provider did not have it. The provider has it after all and is paying it to the guest.',
    foundAction:
      'Please do not pay the guest this amount another way. If you already have, agree with the guest how to correct it.'
  },
  pl: {
    subject: 'Zwrot nie dotarł do gościa',
    intro:
      'Zwrot za anulowaną rezerwację nie doszedł do skutku. Środki są na Państwa koncie u operatora płatności, a gość ich nie otrzymał.',
    priceIntro:
      'Zwrot po obniżeniu ceny rezerwacji nie doszedł do skutku. Środki są na Państwa koncie u operatora płatności, a gość ich nie otrzymał.',
    booking: 'Rezerwacja',
    arrival: 'Przyjazd',
    departure: 'Wyjazd',
    amount: 'Zwrot',
    action:
      'Prosimy uzgodnić z gościem inny sposób wypłaty, na przykład przelew. Strona nie ponowi tego zwrotu.',
    released: 'Anulowanie jest zakończone, a termin zwolniony.',
    reserved:
      'Anulowanie nie jest jeszcze zakończone i termin pozostaje zajęty. Na co czeka, pokazuje ekran rezerwacji w witrynie.',
    unconfirmedSubject: 'Zwrot niepotwierdzony',
    unconfirmedIntro:
      'Od ponad doby operator płatności nie potwierdził zwrotu za anulowaną rezerwację. Gość mógł go nie otrzymać.',
    unconfirmedPriceIntro:
      'Od ponad doby operator płatności nie potwierdził zwrotu po obniżeniu ceny rezerwacji. Gość mógł go nie otrzymać.',
    unconfirmedAction:
      'Prosimy odszukać ten zwrot na koncie u operatora płatności. Jeśli go tam nie ma, prosimy otworzyć rezerwację na ekranie rezerwacji w panelu strony i oznaczyć zwrot jako nieudany. Do tego czasu strona nadal sprawdza jego stan.',
    unconfirmedReserved:
      'Anulowanie nie jest zakończone, a termin pozostaje zajęty do czasu rozliczenia zwrotu.',
    unconfirmedPriceHold:
      'Do czasu rozliczenia zwrotu rezerwacji nie można anulować.',
    foundSubject: 'Zwrot jednak odnaleziony',
    foundIntro:
      'Zwrot za anulowaną rezerwację został oznaczony jako nieudany, ponieważ operator płatności go nie miał. Okazało się, że operator jednak go ma i wypłaca środki gościowi.',
    foundPriceIntro:
      'Zwrot po obniżeniu ceny rezerwacji został oznaczony jako nieudany, ponieważ operator płatności go nie miał. Okazało się, że operator jednak go ma i wypłaca środki gościowi.',
    foundAction:
      'Prosimy nie wypłacać gościowi tej kwoty w inny sposób. Jeśli już to nastąpiło, prosimy uzgodnić z gościem korektę.'
  },
  de: {
    subject: 'Rückerstattung nicht beim Gast angekommen',
    intro:
      'Die Rückerstattung für eine stornierte Buchung ist fehlgeschlagen. Das Geld liegt auf Ihrem Konto beim Zahlungsanbieter; der Gast hat es nicht erhalten.',
    priceIntro:
      'Die Rückerstattung nach einer Preissenkung ist fehlgeschlagen. Das Geld liegt auf Ihrem Konto beim Zahlungsanbieter; der Gast hat es nicht erhalten.',
    booking: 'Buchung',
    arrival: 'Anreise',
    departure: 'Abreise',
    amount: 'Rückerstattung',
    action:
      'Bitte vereinbaren Sie mit dem Gast einen anderen Weg, zum Beispiel eine Überweisung. Die Website wiederholt diese Rückerstattung nicht.',
    released:
      'Die Stornierung ist abgeschlossen und die Termine sind freigegeben.',
    reserved:
      'Die Stornierung ist noch nicht abgeschlossen und die Termine bleiben reserviert. Worauf sie wartet, zeigt die Reservierungsübersicht der Website.',
    unconfirmedSubject: 'Rückerstattung nicht bestätigt',
    unconfirmedIntro:
      'Der Zahlungsanbieter hat die Rückerstattung für eine stornierte Buchung seit mehr als einem Tag nicht bestätigt. Möglicherweise hat der Gast sie nicht erhalten.',
    unconfirmedPriceIntro:
      'Der Zahlungsanbieter hat die Rückerstattung nach einer Preissenkung seit mehr als einem Tag nicht bestätigt. Möglicherweise hat der Gast sie nicht erhalten.',
    unconfirmedAction:
      'Bitte suchen Sie diese Rückerstattung in Ihrem Konto beim Zahlungsanbieter. Ist sie dort nicht vorhanden, öffnen Sie die Buchung in der Reservierungsübersicht der Website und markieren Sie die Rückerstattung als fehlgeschlagen. Bis dahin prüft die Website weiter.',
    unconfirmedReserved:
      'Die Stornierung ist nicht abgeschlossen und die Termine bleiben reserviert, bis die Rückerstattung geklärt ist.',
    unconfirmedPriceHold:
      'Bis die Rückerstattung geklärt ist, kann die Buchung nicht storniert werden.',
    foundSubject: 'Rückerstattung doch gefunden',
    foundIntro:
      'Die Rückerstattung für eine stornierte Buchung war als fehlgeschlagen markiert, weil der Zahlungsanbieter sie nicht hatte. Der Anbieter hat sie nun doch und zahlt sie dem Gast aus.',
    foundPriceIntro:
      'Die Rückerstattung nach einer Preissenkung war als fehlgeschlagen markiert, weil der Zahlungsanbieter sie nicht hatte. Der Anbieter hat sie nun doch und zahlt sie dem Gast aus.',
    foundAction:
      'Bitte zahlen Sie dem Gast diesen Betrag nicht auf anderem Weg. Falls Sie das schon getan haben, vereinbaren Sie mit dem Gast eine Korrektur.'
  }
};

/** The staff email about a refund that failed, is unconfirmed or turned up. */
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
  const { cause } = input;
  const cancellation = cause.kind === 'cancellation';
  const { subject, intro, action, state } = {
    failed: {
      subject: text.subject,
      intro: cancellation ? text.intro : text.priceIntro,
      action: text.action,
      state: cancellation
        ? cause.datesReleased
          ? text.released
          : text.reserved
        : null
    },
    unconfirmed: {
      subject: text.unconfirmedSubject,
      intro: cancellation ? text.unconfirmedIntro : text.unconfirmedPriceIntro,
      action: text.unconfirmedAction,
      state: cancellation ? text.unconfirmedReserved : text.unconfirmedPriceHold
    },
    found: {
      subject: text.foundSubject,
      intro: cancellation ? text.foundIntro : text.foundPriceIntro,
      action: text.foundAction,
      state: null
    }
  }[input.outcome];
  return {
    subject: `${subject}: ${input.reservationReference}`,
    text: [
      intro,
      '',
      `${text.booking}: ${input.reservationReference}`,
      `${text.arrival}: ${input.arrival}`,
      `${text.departure}: ${input.departure}`,
      `${text.amount}: ${money.format(input.amountMinor / 10 ** digits)}`,
      '',
      action,
      ...(state === null ? [] : ['', state])
    ].join('\n')
  };
}
