import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Booking reservations administration: stays, prices, cancellation and message status. */
export const reservationsAdminText = defineInterfaceText({
  en: {
    title: 'Reservations',
    lifecycleIntro:
      'Review booked stays and record guest arrival and departure.',
    stays: 'Booked stays',
    pageHint: 'Newest first · up to 25 per page',
    reference: 'Reservation reference',
    find: 'Find reservation',
    empty: 'No confirmed reservations on this page.',
    awaiting: 'Waiting for the first payment',
    awaitingHint:
      'These bookings become reservations once the first payment arrives.',
    awaitingReadError:
      'Bookings waiting for payment are temporarily unavailable. Refresh to try again.',
    stateAwaiting: 'Waiting for payment',
    payBy: 'Payment due by',
    firstPayment: 'First payment',
    awaitingNote:
      'The guest already has the amount of the first payment, so it stays as it is. Until it arrives, only what is due later can change.',
    choose: 'Choose a reservation to see its details.',
    latest: 'Latest reservations',
    older: 'Older reservations',
    stateConfirmed: 'Confirmed',
    stateCheckedIn: 'Checked in',
    stateCompleted: 'Completed',
    stateCancelled: 'Cancelled',
    arrival: 'Arrival',
    departure: 'Departure',
    confirmedAt: 'Confirmed at',
    checkedInAt: 'Checked in at',
    completedAt: 'Completed at',
    cancelledAt: 'Cancelled at',
    timezone: 'Property time zone',
    adults: 'Adults',
    children: 'Children',
    pets: 'Pets',
    price: 'Agreed price',
    accommodation: 'Accommodation',
    fees: 'Mandatory fees',
    discount: 'Discount',
    total: 'Booking total',
    priceHint:
      'The price saved when this booking was made. This is not a payment balance.',
    priceChanges: 'Price after booking',
    priceNow: 'Price now',
    pricePaid: 'Paid',
    priceRefunded: 'Refunded after price changes',
    priceOutstanding: 'Still to pay',
    priceReadError:
      'The present price and payments are temporarily unavailable. Refresh before taking another action.',
    priceCharge: 'Extra charge',
    priceGuests: 'Change of guests',
    pricePending: 'This price change is still being carried out.',
    pricePendingHint:
      'The next change can be made once this one has finished. Refresh to see its progress.',
    priceRejected: 'Not carried out. The price stayed as it was.',
    priceRefundPaid: 'Refunded: {amount}',
    priceRefundPending: 'Refund not finished yet: {amount}',
    priceRefundFailed:
      'A refund of {amount} did not reach the guest. Agree another way to pay the guest.',
    priceGiveDiscount: 'Give a discount',
    priceAddCharge: 'Add a charge',
    priceChangeGuests: 'Change the guests',
    priceAmount: 'Amount',
    priceUnit: 'Unit',
    pricePercent: '% of the price now',
    priceOwnChange: 'Your own price change',
    priceOwnChangeHint:
      'Leave this empty to use the price rules saved with this booking. Start with a minus sign to lower the price, or enter 0 to keep it.',
    priceReason: 'Reason, for staff only',
    pricePreview: 'Check the new price',
    priceReview: 'Check before changing the price',
    priceNewParty: 'New guests',
    priceNew: 'New price',
    priceNewOutstanding: 'Still to pay after the change',
    priceNewRefund: 'To be refunded to the guest',
    priceGuestNotTold:
      'The guest is not told automatically. To undo a change later, make the opposite one.',
    priceAttest:
      'This change is agreed with the guest, and any refund shown here may be paid out.',
    priceApply: 'Change the price',
    priceDiscard: 'Discard',
    priceErrorInvalid:
      'Check the amounts and the number of guests, and give a reason.',
    priceErrorCancelled:
      'The reservation is cancelled or being cancelled, so its price can no longer change.',
    priceErrorExpired:
      'This booking was not paid in time, so its price can no longer change.',
    priceErrorFirstPayment:
      'This would change the first payment, whose amount the guest already has. Change the price once that payment has arrived.',
    priceErrorPrivacy:
      'The price cannot change because the guest data of this reservation is restricted or erased.',
    priceErrorBelowZero: 'The reduction is larger than the price.',
    priceErrorParty:
      'The price rules saved with this booking do not cover these guests. Enter your own price change.',
    priceErrorNoChange: 'This would change neither the price nor the guests.',
    priceErrorReleased:
      'An earlier discount cancelled the remaining payment of this booking, so nothing more can be collected through the site.',
    priceErrorOutdated:
      'The price or the payments changed in the meantime. Check the new price again.',
    priceErrorPaying:
      'The guest is paying right now. Try again when that payment has ended.',
    priceErrorRefused:
      'The payment records did not allow this change, and nothing was changed. Refresh and check them first.',
    checkIn: 'Record check-in',
    complete: 'Complete stay',
    checkInHint:
      'Check-in is available from the arrival date until the day before departure, in the booked property time zone.',
    confirmCheckIn: 'I confirm the guests have arrived.',
    completionHint:
      'Complete the stay after departure, including an early departure. The original booked dates remain reserved.',
    confirmCompletion: 'I confirm the guests have departed.',
    lifecycleNote:
      'Check-in and stay completion record the stay only. They do not settle payments or send guest messages.',
    errorInvalid:
      'Check the reservation reference or reopen the latest reservations.',
    errorNotFound: 'This reservation could not be found.',
    errorExpired:
      'This booking was not paid in time and did not become a reservation.',
    errorUnavailable:
      'Reservation details are temporarily unavailable. Please try again.',
    errorInvalidAction:
      'Review the reservation and confirm the action before submitting.',
    errorConflict:
      'The reservation changed, or this action is not available on these dates. Review the current details before trying again.',
    errorActionUnavailable:
      'The action could not be confirmed. Review the current status before retrying.',
    errorForbidden:
      'This action requires an administrator and a form submitted from this site.',
    cancellationUnavailable:
      'Cancellation cannot be reviewed for this reservation at the moment. It requires a confirmed, payment-backed booking and verified payment records.',
    cancellationPricePending:
      'A price change or its refund is still being carried out. Cancel the reservation once that has finished.',
    cancellationChanged:
      'The reservation or cancellation policy has changed. Refresh the page and review cancellation again.',
    cancellationTitle: 'Cancel reservation',
    cancellationPreview: 'Review cancellation',
    cancellationConfirm: 'Confirm cancellation',
    cancellationAttest:
      'I authorise cancellation and any refund due under the saved booking policy.',
    cancellationRate: 'Refund rate under the saved policy',
    cancellationRetention: 'Maximum amount retained as the booking deposit',
    cancellationPaid: 'Recorded payments',
    cancellationRefunded: 'Already refunded',
    cancellationPriceRefundFailed:
      'Failed refund after a price change, to be returned separately',
    cancellationEstimate: 'Estimated additional refund',
    cancellationUnknown: 'Not yet determined',
    cancellationEstimateHint:
      'This estimate may change as pending payments finish. The saved policy determines the final refund. Dates remain reserved until cancellation is complete.',
    cancellationIrreversible:
      'Confirming starts the refund and cancellation process and cannot be withdrawn in this screen. Guest messages are not sent automatically.',
    cancellationReviewedAt: 'Estimate checked at',
    cancellationReason: 'Reviewed cancellation reason',
    cancellationPolicyReason:
      'The guest is responsible for cancelling, or the guest did not arrive',
    cancellationMutual: 'Mutual agreement: return all payments',
    cancellationNoFault: 'Neither party is responsible: return all payments',
    cancellationOperatorFault: 'Operator non-performance: return all payments',
    cancellationEvidence: 'Internal agreement or case reference',
    cancellationEvidenceHint:
      'For an exception, enter the recorded agreement or case reference (4–120 letters, digits, dots, underscores, colons or hyphens). Do not enter guest details. This screen cannot use these exceptions with older policies that refund a percentage.',
    cancellationCompensation:
      'Operator non-performance may also require separate compensation. This action refunds received payments only; arrange and record any additional amount separately.',
    cancellationRefresh: 'Refresh status',
    cancellationRequested: 'Cancellation requested',
    cancellationCollectionStopped:
      'Payments stopped · refund checks in progress',
    cancellationCompleted: 'Cancellation complete · dates released',
    cancellationQueued: 'Waiting for processing.',
    cancellationProcessing: 'Processing cancellation.',
    cancellationRetrying:
      'Processing will retry automatically. Dates remain reserved.',
    cancellationRefundPending:
      'Waiting for the bank to finish the refund, which can take a few hours. Dates remain reserved until then.',
    cancellationRefundFailed:
      'A refund of {amount} did not reach the guest and the money is with the payment provider. Agree another way to pay the guest.',
    cancellationRefundFailedReserved:
      'Dates remain reserved; contact the site operator.',
    cancellationAttention:
      'This cancellation needs operator attention. Dates remain reserved; contact the site operator to inspect the job before retrying.',
    cancellationStatusError:
      'Cancellation status is temporarily unavailable. Refresh before taking another action.',
    refundsTitle: 'Refunds to check',
    refundsHint:
      'The payment provider has not confirmed these for more than a day.',
    refundsReadError:
      'Refunds to check are temporarily unavailable. Refresh to try again.',
    refundTitle: 'Unconfirmed refund',
    refundIntro:
      'The site sent this refund to the payment provider, which has not confirmed it since. It will not be sent again.',
    refundHoldsDates:
      'The cancellation is waiting for it, and the dates remain reserved.',
    refundHoldsCancellation:
      'The reservation cannot be cancelled until it is settled.',
    refundHoldsMoney: 'The amount remains set aside until it is settled.',
    refundAmount: 'Refund',
    refundSentAt: 'Sent at',
    refundPayment: 'Payment reference at the provider',
    refundCheck: 'Ask the payment provider again',
    refundAbsent:
      'The payment provider does not have this refund. Find the payment in the provider’s dashboard with the reference above. If it shows no such refund, mark it as failed here and pay the guest another way.',
    refundUnsent:
      'A further {amount} of this return has not been sent yet. The site sends it by itself once this refund is settled, so do not pay that part another way.',
    refundAttest:
      'I have looked at this payment in the payment provider’s dashboard, and it shows no such refund.',
    refundSettle: 'Mark the refund as failed',
    refundSettled:
      'The refund of {amount} is marked as failed. Agree another way to pay the guest. The booking carries on in a moment. You will get an email if the refund turns up after all.',
    refundPaid: 'The payment provider has paid the refund of {amount}.',
    refundPending:
      'The payment provider has the refund of {amount}. The bank has not finished it yet.',
    refundFailed:
      'The payment provider has the refund of {amount}, but it did not reach the guest. Agree another way to pay the guest.',
    refundErrorTooEarly:
      'This refund was sent less than a day ago. The payment provider may still be processing it.',
    refundErrorSettled: 'This refund has already been settled.',
    refundErrorRefused:
      'The payment records did not allow this, and nothing was changed. Refresh the page and check again.',
    refundErrorInterrupted:
      'The payment provider answered, but the site could not carry on with the booking. If nothing has changed in an hour, its background job has to be retried.',
    refundErrorUnavailable:
      'The payment provider could not be asked, so nothing was changed. Try again later.',
    communicationTitle: 'Booking messages',
    communicationUnavailable: 'Message status is temporarily unavailable.',
    communicationEmpty: 'No messages yet.',
    communicationNotice:
      'Server acceptance does not confirm inbox delivery. Check messages needing review in the provider report before sending again.',
    communicationReservation: 'Booking',
    communicationKind: 'Message',
    communicationState: 'Status',
    communicationAttempts: 'Attempts',
    communicationNeedsReview: 'Needs review',
    communicationConfirmation: 'Confirmation',
    communicationCancellation: 'Cancellation',
    communicationReminder: 'Reminder',
    communicationTopicConfirmationInternal:
      'Confirmation · operator notification',
    communicationTopicCancellationInternal:
      'Cancellation · operator notification',
    communicationTopicReminderInternal: 'Reminder · operator notification',
    communicationStateQueued: 'Queued',
    communicationStateSending: 'Sending',
    communicationStateAccepted: 'Accepted by server',
    communicationStateFailed: 'Rejected',
    communicationStateUncertain: 'Send outcome unknown',
    communicationStateSuppressed: 'Sending suppressed'
  },
  pl: {
    title: 'Rezerwacje',
    lifecycleIntro: 'Przeglądaj pobyty oraz odnotowuj przyjazd i wyjazd gości.',
    stays: 'Zarezerwowane pobyty',
    pageHint: 'Od najnowszych · do 25 na stronie',
    reference: 'Numer rezerwacji',
    find: 'Znajdź rezerwację',
    empty: 'Brak potwierdzonych rezerwacji na tej stronie.',
    awaiting: 'Oczekujące na pierwszą płatność',
    awaitingHint:
      'Staną się potwierdzonymi rezerwacjami, gdy wpłynie pierwsza płatność.',
    awaitingReadError:
      'Lista oczekujących na płatność jest chwilowo niedostępna. Odśwież stronę, aby spróbować ponownie.',
    stateAwaiting: 'Oczekuje na płatność',
    payBy: 'Termin płatności',
    firstPayment: 'Pierwsza płatność',
    awaitingNote:
      'Gość zna już kwotę pierwszej płatności, więc pozostaje ona bez zmian. Dopóki nie wpłynie, można zmienić tylko to, co jest płatne później.',
    choose: 'Wybierz rezerwację, aby zobaczyć szczegóły.',
    latest: 'Najnowsze rezerwacje',
    older: 'Starsze rezerwacje',
    stateConfirmed: 'Potwierdzona',
    stateCheckedIn: 'Goście przyjęci',
    stateCompleted: 'Pobyt zakończony',
    stateCancelled: 'Anulowana',
    arrival: 'Przyjazd',
    departure: 'Wyjazd',
    confirmedAt: 'Potwierdzono',
    checkedInAt: 'Przyjęto gości',
    completedAt: 'Zakończono pobyt',
    cancelledAt: 'Anulowano',
    timezone: 'Strefa czasowa obiektu',
    adults: 'Dorośli',
    children: 'Dzieci',
    pets: 'Zwierzęta',
    price: 'Uzgodniona cena',
    accommodation: 'Noclegi',
    fees: 'Opłaty obowiązkowe',
    discount: 'Rabat',
    total: 'Łączna cena rezerwacji',
    priceHint: 'Cena zapisana podczas rezerwacji. Nie jest to saldo płatności.',
    priceChanges: 'Cena po rezerwacji',
    priceNow: 'Obecna cena',
    pricePaid: 'Zapłacono',
    priceRefunded: 'Zwrócono po zmianach ceny',
    priceOutstanding: 'Pozostało do zapłaty',
    priceReadError:
      'Obecna cena i płatności są chwilowo niedostępne. Odśwież stronę przed wykonaniem kolejnej czynności.',
    priceCharge: 'Dopłata',
    priceGuests: 'Zmiana liczby gości',
    pricePending: 'Ta zmiana ceny jest jeszcze w toku.',
    pricePendingHint:
      'Kolejną zmianę można wprowadzić po zakończeniu tej. Odśwież stronę, aby sprawdzić postęp.',
    priceRejected: 'Nie wprowadzono. Cena pozostała bez zmian.',
    priceRefundPaid: 'Zwrócono: {amount}',
    priceRefundPending: 'Zwrot jeszcze niezakończony: {amount}',
    priceRefundFailed:
      'Zwrot {amount} nie dotarł do gościa. Uzgodnij z gościem inny sposób wypłaty.',
    priceGiveDiscount: 'Udziel rabatu',
    priceAddCharge: 'Dodaj dopłatę',
    priceChangeGuests: 'Zmień liczbę gości',
    priceAmount: 'Kwota',
    priceUnit: 'Jednostka',
    pricePercent: '% obecnej ceny',
    priceOwnChange: 'Własna zmiana ceny',
    priceOwnChangeHint:
      'Pozostaw puste, aby zastosować zasady cenowe zapisane przy rezerwacji. Obniżkę poprzedź znakiem minus; wpisz 0, aby zachować cenę.',
    priceReason: 'Powód, widoczny tylko dla personelu',
    pricePreview: 'Sprawdź nową cenę',
    priceReview: 'Sprawdź przed zmianą ceny',
    priceNewParty: 'Nowa liczba gości',
    priceNew: 'Nowa cena',
    priceNewOutstanding: 'Do zapłaty po zmianie',
    priceNewRefund: 'Do zwrotu gościowi',
    priceGuestNotTold:
      'Gość nie otrzyma automatycznej wiadomości. Aby później cofnąć zmianę, wprowadź odwrotną.',
    priceAttest:
      'Zmiana jest uzgodniona z gościem, a podany tu zwrot można wypłacić.',
    priceApply: 'Zmień cenę',
    priceDiscard: 'Odrzuć',
    priceErrorInvalid: 'Sprawdź kwoty i liczbę gości oraz podaj powód.',
    priceErrorCancelled:
      'Rezerwacja jest anulowana lub w trakcie anulowania, więc jej ceny nie można już zmienić.',
    priceErrorExpired:
      'Za tę rezerwację nie zapłacono w terminie, więc jej ceny nie można już zmienić.',
    priceErrorFirstPayment:
      'Zmieniłoby to pierwszą płatność, której kwotę gość już zna. Zmień cenę, gdy ta płatność wpłynie.',
    priceErrorPrivacy:
      'Ceny nie można zmienić, ponieważ dane gościa tej rezerwacji są ograniczone lub usunięte.',
    priceErrorBelowZero: 'Obniżka jest większa niż cena.',
    priceErrorParty:
      'Zasady cenowe zapisane przy rezerwacji nie obejmują takiej liczby gości. Podaj własną zmianę ceny.',
    priceErrorNoChange: 'Nie zmieniłoby to ani ceny, ani liczby gości.',
    priceErrorReleased:
      'Wcześniejszy rabat anulował pozostałą płatność za tę rezerwację, więc strona nie może już pobrać kolejnych kwot.',
    priceErrorOutdated:
      'Cena lub płatności zmieniły się w międzyczasie. Sprawdź nową cenę ponownie.',
    priceErrorPaying:
      'Gość właśnie dokonuje płatności. Spróbuj ponownie po jej zakończeniu.',
    priceErrorRefused:
      'Ewidencja płatności nie pozwoliła na tę zmianę i niczego nie zmieniono. Odśwież stronę i najpierw ją sprawdź.',
    checkIn: 'Odnotuj przyjazd',
    complete: 'Zakończ pobyt',
    checkInHint:
      'Przyjazd można odnotować od dnia rozpoczęcia pobytu do dnia poprzedzającego wyjazd, w strefie czasowej zapisanej w rezerwacji.',
    confirmCheckIn: 'Potwierdzam przyjazd gości.',
    completionHint:
      'Zakończ pobyt po wyjeździe gości, również wcześniejszym. Pierwotny termin pozostanie zarezerwowany.',
    confirmCompletion: 'Potwierdzam wyjazd gości.',
    lifecycleNote:
      'Odnotowanie przyjazdu i zakończenie pobytu dotyczą wyłącznie przebiegu pobytu. Nie rozliczają płatności ani nie wysyłają wiadomości do gości.',
    errorInvalid:
      'Sprawdź numer rezerwacji lub otwórz ponownie najnowsze rezerwacje.',
    errorNotFound: 'Nie znaleziono tej rezerwacji.',
    errorExpired:
      'Za tę rezerwację nie zapłacono w terminie, więc nie została potwierdzona.',
    errorUnavailable:
      'Szczegóły rezerwacji są chwilowo niedostępne. Spróbuj ponownie.',
    errorInvalidAction:
      'Sprawdź rezerwację i potwierdź czynność przed wysłaniem formularza.',
    errorConflict:
      'Rezerwacja uległa zmianie lub czynność jest niedostępna w tym terminie. Sprawdź aktualne dane przed ponowną próbą.',
    errorActionUnavailable:
      'Nie udało się potwierdzić wykonania czynności. Sprawdź aktualny stan przed ponowną próbą.',
    errorForbidden:
      'Ta czynność wymaga konta administratora i formularza wysłanego z tej witryny.',
    cancellationUnavailable:
      'Nie można teraz sprawdzić warunków anulowania tej rezerwacji. Wymagana jest potwierdzona rezerwacja powiązana z płatnościami oraz zweryfikowana ewidencja płatności.',
    cancellationPricePending:
      'Zmiana ceny lub wynikający z niej zwrot jest jeszcze w toku. Anuluj rezerwację po jej zakończeniu.',
    cancellationChanged:
      'Rezerwacja lub warunki anulowania uległy zmianie. Odśwież stronę i ponownie sprawdź warunki anulowania.',
    cancellationTitle: 'Anulowanie rezerwacji',
    cancellationPreview: 'Sprawdź warunki anulowania',
    cancellationConfirm: 'Potwierdź anulowanie',
    cancellationAttest:
      'Zatwierdzam anulowanie i zwrot należny zgodnie z warunkami zapisanymi przy rezerwacji.',
    cancellationRate: 'Stawka zwrotu zgodnie z zapisanymi warunkami',
    cancellationRetention: 'Maksymalna kwota zatrzymana jako zadatek',
    cancellationPaid: 'Zarejestrowane płatności',
    cancellationRefunded: 'Już zwrócono',
    cancellationPriceRefundFailed:
      'Nieudany zwrot po zmianie ceny, do wypłaty osobno',
    cancellationEstimate: 'Szacowany dodatkowy zwrot',
    cancellationUnknown: 'Jeszcze nie ustalono',
    cancellationEstimateHint:
      'Szacunek może się zmienić po zakończeniu oczekujących płatności. Ostateczny zwrot wynika z zapisanych warunków. Termin pozostaje zajęty do zakończenia anulowania.',
    cancellationIrreversible:
      'Potwierdzenie rozpoczyna zwrot i anulowanie. Nie można tego wycofać na tym ekranie. Wiadomości do gości nie są wysyłane automatycznie.',
    cancellationReviewedAt: 'Szacunek sprawdzono',
    cancellationReason: 'Ustalona przyczyna anulowania',
    cancellationPolicyReason:
      'Anulowanie z przyczyny leżącej po stronie gościa lub nieprzyjazd gościa',
    cancellationMutual: 'Porozumienie stron: zwrot wszystkich wpłat',
    cancellationNoFault:
      'Brak odpowiedzialności obu stron: zwrot wszystkich wpłat',
    cancellationOperatorFault:
      'Niewykonanie przez wynajmującego: zwrot wszystkich wpłat',
    cancellationEvidence: 'Wewnętrzny numer porozumienia lub sprawy',
    cancellationEvidenceHint:
      'Przy wyjątku wpisz numer zapisanego porozumienia lub sprawy (4–120 liter, cyfr, kropek, podkreśleń, dwukropków lub myślników). Bez danych gościa. Ten ekran nie obsługuje tych wyjątków w przypadku starszych zasad, które przewidują zwrot procentowy.',
    cancellationCompensation:
      'Niewykonanie przez wynajmującego może wymagać osobnego odszkodowania. Ta czynność zwraca tylko otrzymane wpłaty; dodatkową kwotę uzgodnij i udokumentuj osobno.',
    cancellationRefresh: 'Odśwież stan',
    cancellationRequested: 'Zlecono anulowanie',
    cancellationCollectionStopped:
      'Płatności wstrzymane · trwa weryfikacja zwrotu',
    cancellationCompleted: 'Anulowanie zakończone · termin zwolniony',
    cancellationQueued: 'Oczekuje na przetworzenie.',
    cancellationProcessing: 'Trwa anulowanie rezerwacji.',
    cancellationRetrying:
      'Przetwarzanie zostanie automatycznie ponowione. Termin pozostaje zajęty.',
    cancellationRefundPending:
      'Oczekiwanie na realizację zwrotu przez bank, co może potrwać kilka godzin. Do tego czasu termin pozostaje zajęty.',
    cancellationRefundFailed:
      'Zwrot {amount} nie dotarł do gościa, a środki są u operatora płatności. Uzgodnij z gościem inny sposób wypłaty.',
    cancellationRefundFailedReserved:
      'Termin pozostaje zajęty; skontaktuj się z operatorem witryny.',
    cancellationAttention:
      'Anulowanie wymaga interwencji operatora. Termin pozostaje zajęty; poproś operatora witryny o sprawdzenie zadania przed ponowną próbą.',
    cancellationStatusError:
      'Stan anulowania jest chwilowo niedostępny. Odśwież stronę przed wykonaniem kolejnej czynności.',
    refundsTitle: 'Zwroty do sprawdzenia',
    refundsHint: 'Operator płatności nie potwierdził ich od ponad doby.',
    refundsReadError:
      'Lista zwrotów do sprawdzenia jest chwilowo niedostępna. Odśwież stronę, aby spróbować ponownie.',
    refundTitle: 'Niepotwierdzony zwrot',
    refundIntro:
      'Strona przekazała ten zwrot operatorowi płatności, który od tego czasu go nie potwierdził. Nie zostanie on wysłany ponownie.',
    refundHoldsDates: 'Anulowanie na niego czeka, a termin pozostaje zajęty.',
    refundHoldsCancellation:
      'Do czasu jego rozliczenia rezerwacji nie można anulować.',
    refundHoldsMoney: 'Do czasu rozliczenia kwota pozostaje zarezerwowana.',
    refundAmount: 'Zwrot',
    refundSentAt: 'Wysłano',
    refundPayment: 'Numer płatności u operatora',
    refundCheck: 'Zapytaj ponownie operatora płatności',
    refundAbsent:
      'Operator płatności nie ma tego zwrotu. Odszukaj płatność w panelu operatora według powyższego numeru. Jeśli nie widać tam takiego zwrotu, oznacz go tutaj jako nieudany i wypłać gościowi pieniądze w inny sposób.',
    refundUnsent:
      'Pozostała część zwrotu, {amount}, nie została jeszcze wysłana. Strona wyśle ją sama, gdy ten zwrot będzie rozliczony, więc nie wypłacaj jej w inny sposób.',
    refundAttest:
      'Sprawdziłem lub sprawdziłam tę płatność w panelu operatora płatności i nie ma przy niej takiego zwrotu.',
    refundSettle: 'Oznacz zwrot jako nieudany',
    refundSettled:
      'Zwrot {amount} jest oznaczony jako nieudany. Uzgodnij z gościem inny sposób wypłaty. Dalsze kroki w rezerwacji nastąpią za chwilę. Jeśli zwrot jednak się odnajdzie, otrzymasz e-mail.',
    refundPaid: 'Operator płatności wypłacił zwrot {amount}.',
    refundPending:
      'Operator płatności ma zwrot {amount}. Bank jeszcze go nie zakończył.',
    refundFailed:
      'Operator płatności ma zwrot {amount}, ale nie dotarł on do gościa. Uzgodnij z gościem inny sposób wypłaty.',
    refundErrorTooEarly:
      'Ten zwrot wysłano niecałą dobę temu. Operator płatności może go jeszcze przetwarzać.',
    refundErrorSettled: 'Ten zwrot został już rozliczony.',
    refundErrorRefused:
      'Zapisy płatności na to nie pozwoliły i nic nie zmieniono. Odśwież stronę i sprawdź ponownie.',
    refundErrorInterrupted:
      'Operator płatności odpowiedział, ale strona nie mogła dokończyć zmian w rezerwacji. Jeśli za godzinę nic się nie zmieni, trzeba ponowić jej zadanie w tle.',
    refundErrorUnavailable:
      'Nie udało się zapytać operatora płatności, więc nic nie zmieniono. Spróbuj ponownie później.',
    communicationTitle: 'Wiadomości dotyczące rezerwacji',
    communicationUnavailable: 'Status wiadomości jest chwilowo niedostępny.',
    communicationEmpty: 'Nie ma jeszcze wiadomości.',
    communicationNotice:
      'Przyjęcie wiadomości przez serwer nie oznacza dostarczenia do skrzynki. Wiadomości wymagające sprawdzenia zweryfikuj w raporcie dostawcy przed ponowną wysyłką.',
    communicationReservation: 'Rezerwacja',
    communicationKind: 'Wiadomość',
    communicationState: 'Status',
    communicationAttempts: 'Próby',
    communicationNeedsReview: 'Wymaga sprawdzenia',
    communicationConfirmation: 'Potwierdzenie',
    communicationCancellation: 'Anulowanie',
    communicationReminder: 'Przypomnienie',
    communicationTopicConfirmationInternal:
      'Potwierdzenie · powiadomienie dla operatora',
    communicationTopicCancellationInternal:
      'Anulowanie · powiadomienie dla operatora',
    communicationTopicReminderInternal:
      'Przypomnienie · powiadomienie dla operatora',
    communicationStateQueued: 'Oczekuje na wysłanie',
    communicationStateSending: 'Wysyłanie',
    communicationStateAccepted: 'Przyjęta przez serwer',
    communicationStateFailed: 'Odrzucona',
    communicationStateUncertain: 'Wynik wysyłki nieznany',
    communicationStateSuppressed: 'Wysyłka wstrzymana'
  },
  de: {
    title: 'Reservierungen',
    lifecycleIntro:
      'Prüfen Sie gebuchte Aufenthalte und erfassen Sie die Anreise und Abreise der Gäste.',
    stays: 'Gebuchte Aufenthalte',
    pageHint: 'Neueste zuerst · bis zu 25 pro Seite',
    reference: 'Reservierungsnummer',
    find: 'Reservierung finden',
    empty: 'Keine bestätigten Reservierungen auf dieser Seite.',
    awaiting: 'Warten auf die erste Zahlung',
    awaitingHint:
      'Diese Buchungen werden zu Reservierungen, sobald die erste Zahlung eingeht.',
    awaitingReadError:
      'Buchungen, die auf Zahlung warten, sind vorübergehend nicht verfügbar. Aktualisieren Sie die Seite, um es erneut zu versuchen.',
    stateAwaiting: 'Wartet auf Zahlung',
    payBy: 'Zahlbar bis',
    firstPayment: 'Erste Zahlung',
    awaitingNote:
      'Der Gast kennt den Betrag der ersten Zahlung bereits, daher bleibt er unverändert. Bis sie eingeht, kann sich nur ändern, was später fällig ist.',
    choose: 'Wählen Sie eine Reservierung, um ihre Details zu sehen.',
    latest: 'Neueste Reservierungen',
    older: 'Ältere Reservierungen',
    stateConfirmed: 'Bestätigt',
    stateCheckedIn: 'Eingecheckt',
    stateCompleted: 'Abgeschlossen',
    stateCancelled: 'Storniert',
    arrival: 'Anreise',
    departure: 'Abreise',
    confirmedAt: 'Bestätigt am',
    checkedInAt: 'Eingecheckt am',
    completedAt: 'Abgeschlossen am',
    cancelledAt: 'Storniert am',
    timezone: 'Zeitzone der Unterkunft',
    adults: 'Erwachsene',
    children: 'Kinder',
    pets: 'Haustiere',
    price: 'Vereinbarter Preis',
    accommodation: 'Unterkunft',
    fees: 'Pflichtgebühren',
    discount: 'Rabatt',
    total: 'Gesamtpreis der Buchung',
    priceHint:
      'Der beim Buchen gespeicherte Preis. Dies ist kein Zahlungssaldo.',
    priceChanges: 'Preis nach der Buchung',
    priceNow: 'Aktueller Preis',
    pricePaid: 'Bezahlt',
    priceRefunded: 'Nach Preisänderungen erstattet',
    priceOutstanding: 'Noch zu zahlen',
    priceReadError:
      'Der aktuelle Preis und die Zahlungen sind vorübergehend nicht verfügbar. Aktualisieren Sie die Seite, bevor Sie fortfahren.',
    priceCharge: 'Aufpreis',
    priceGuests: 'Geänderte Gästezahl',
    pricePending: 'Diese Preisänderung wird noch ausgeführt.',
    pricePendingHint:
      'Die nächste Änderung ist möglich, sobald diese abgeschlossen ist. Aktualisieren Sie die Seite, um den Stand zu sehen.',
    priceRejected: 'Nicht ausgeführt. Der Preis blieb unverändert.',
    priceRefundPaid: 'Erstattet: {amount}',
    priceRefundPending: 'Rückerstattung noch nicht abgeschlossen: {amount}',
    priceRefundFailed:
      'Eine Rückerstattung von {amount} hat den Gast nicht erreicht. Vereinbaren Sie mit dem Gast einen anderen Weg.',
    priceGiveDiscount: 'Rabatt gewähren',
    priceAddCharge: 'Aufpreis hinzufügen',
    priceChangeGuests: 'Gästezahl ändern',
    priceAmount: 'Betrag',
    priceUnit: 'Einheit',
    pricePercent: '% des aktuellen Preises',
    priceOwnChange: 'Eigene Preisänderung',
    priceOwnChangeHint:
      'Lassen Sie das Feld leer, um die mit der Buchung gespeicherten Preisregeln anzuwenden. Beginnen Sie für eine Senkung mit einem Minuszeichen, oder geben Sie 0 ein, um den Preis beizubehalten.',
    priceReason: 'Grund, nur für das Personal',
    pricePreview: 'Neuen Preis prüfen',
    priceReview: 'Vor der Preisänderung prüfen',
    priceNewParty: 'Neue Gästezahl',
    priceNew: 'Neuer Preis',
    priceNewOutstanding: 'Nach der Änderung noch zu zahlen',
    priceNewRefund: 'An den Gast zu erstatten',
    priceGuestNotTold:
      'Der Gast wird nicht automatisch benachrichtigt. Um eine Änderung später rückgängig zu machen, nehmen Sie die umgekehrte vor.',
    priceAttest:
      'Diese Änderung ist mit dem Gast vereinbart, und eine hier angezeigte Rückerstattung darf ausgezahlt werden.',
    priceApply: 'Preis ändern',
    priceDiscard: 'Verwerfen',
    priceErrorInvalid:
      'Prüfen Sie die Beträge und die Gästezahl, und geben Sie einen Grund an.',
    priceErrorCancelled:
      'Die Reservierung ist storniert oder wird storniert, daher kann ihr Preis nicht mehr geändert werden.',
    priceErrorExpired:
      'Diese Buchung wurde nicht rechtzeitig bezahlt, daher kann ihr Preis nicht mehr geändert werden.',
    priceErrorFirstPayment:
      'Damit würde sich die erste Zahlung ändern, deren Betrag der Gast bereits kennt. Ändern Sie den Preis, sobald diese Zahlung eingegangen ist.',
    priceErrorPrivacy:
      'Der Preis kann nicht geändert werden, weil die Gastdaten dieser Reservierung eingeschränkt oder gelöscht sind.',
    priceErrorBelowZero: 'Die Senkung ist größer als der Preis.',
    priceErrorParty:
      'Die mit der Buchung gespeicherten Preisregeln decken diese Gästezahl nicht ab. Geben Sie eine eigene Preisänderung ein.',
    priceErrorNoChange:
      'Damit würden sich weder der Preis noch die Gästezahl ändern.',
    priceErrorReleased:
      'Ein früherer Rabatt hat die restliche Zahlung dieser Buchung aufgehoben, daher kann die Website nichts mehr einziehen.',
    priceErrorOutdated:
      'Der Preis oder die Zahlungen haben sich inzwischen geändert. Prüfen Sie den neuen Preis erneut.',
    priceErrorPaying:
      'Der Gast bezahlt gerade. Versuchen Sie es erneut, wenn diese Zahlung abgeschlossen ist.',
    priceErrorRefused:
      'Die Zahlungsaufzeichnungen ließen diese Änderung nicht zu, und es wurde nichts geändert. Aktualisieren Sie die Seite und prüfen Sie sie zuerst.',
    checkIn: 'Anreise erfassen',
    complete: 'Aufenthalt abschließen',
    checkInHint:
      'Die Anreise kann vom Ankunftstag bis zum Tag vor der Abreise erfasst werden, in der Zeitzone der gebuchten Unterkunft.',
    confirmCheckIn: 'Ich bestätige, dass die Gäste angereist sind.',
    completionHint:
      'Schließen Sie den Aufenthalt nach der Abreise ab, auch bei einer vorzeitigen Abreise. Die ursprünglich gebuchten Termine bleiben reserviert.',
    confirmCompletion: 'Ich bestätige, dass die Gäste abgereist sind.',
    lifecycleNote:
      'Die Erfassung der Anreise und der Abschluss des Aufenthalts betreffen nur den Aufenthalt selbst. Sie begleichen keine Zahlungen und senden keine Nachrichten an Gäste.',
    errorInvalid:
      'Prüfen Sie die Reservierungsnummer oder öffnen Sie die neuesten Reservierungen erneut.',
    errorNotFound: 'Diese Reservierung wurde nicht gefunden.',
    errorExpired:
      'Diese Buchung wurde nicht rechtzeitig bezahlt und wurde nicht zur Reservierung.',
    errorUnavailable:
      'Die Reservierungsdetails sind vorübergehend nicht verfügbar. Bitte versuchen Sie es erneut.',
    errorInvalidAction:
      'Prüfen Sie die Reservierung und bestätigen Sie die Aktion, bevor Sie sie absenden.',
    errorConflict:
      'Die Reservierung wurde geändert, oder diese Aktion ist für diese Termine nicht verfügbar. Prüfen Sie die aktuellen Details, bevor Sie es erneut versuchen.',
    errorActionUnavailable:
      'Die Aktion konnte nicht bestätigt werden. Prüfen Sie den aktuellen Status, bevor Sie es erneut versuchen.',
    errorForbidden:
      'Diese Aktion erfordert eine Administratorrolle und ein Formular, das von dieser Website gesendet wurde.',
    cancellationUnavailable:
      'Die Stornierung dieser Reservierung kann derzeit nicht geprüft werden. Erforderlich sind eine bestätigte, zahlungsgebundene Buchung und überprüfte Zahlungsaufzeichnungen.',
    cancellationPricePending:
      'Eine Preisänderung oder ihre Rückerstattung ist noch nicht abgeschlossen. Stornieren Sie die Reservierung danach.',
    cancellationChanged:
      'Die Reservierung oder die Stornobedingungen wurden geändert. Aktualisieren Sie die Seite und prüfen Sie die Stornierung erneut.',
    cancellationTitle: 'Reservierung stornieren',
    cancellationPreview: 'Stornierung prüfen',
    cancellationConfirm: 'Stornierung bestätigen',
    cancellationAttest:
      'Ich autorisiere die Stornierung und jede nach den gespeicherten Buchungsbedingungen fällige Rückerstattung.',
    cancellationRate:
      'Rückerstattungssatz nach den gespeicherten Buchungsbedingungen',
    cancellationRetention: 'Höchstens einbehaltene Anzahlung',
    cancellationPaid: 'Erfasste Zahlungen',
    cancellationRefunded: 'Bereits rückerstattet',
    cancellationPriceRefundFailed:
      'Fehlgeschlagene Rückerstattung nach einer Preisänderung, gesondert auszuzahlen',
    cancellationEstimate: 'Geschätzte zusätzliche Rückerstattung',
    cancellationUnknown: 'Noch nicht festgestellt',
    cancellationEstimateHint:
      'Diese Schätzung kann sich ändern, wenn ausstehende Zahlungen abgeschlossen werden. Die endgültige Rückerstattung richtet sich nach den gespeicherten Bedingungen. Die Termine bleiben bis zum Abschluss der Stornierung reserviert.',
    cancellationIrreversible:
      'Die Bestätigung startet den Rückerstattungs- und Stornierungsvorgang und kann in dieser Ansicht nicht zurückgenommen werden. Nachrichten an Gäste werden nicht automatisch gesendet.',
    cancellationReviewedAt: 'Schätzung geprüft am',
    cancellationReason: 'Geprüfter Stornierungsgrund',
    cancellationPolicyReason:
      'Der Gast hat die Stornierung zu verantworten, oder der Gast ist nicht angereist',
    cancellationMutual:
      'Gegenseitiges Einvernehmen: Rückerstattung aller Zahlungen',
    cancellationNoFault:
      'Keine Partei ist verantwortlich: Rückerstattung aller Zahlungen',
    cancellationOperatorFault:
      'Nichtleistung des Betreibers: Rückerstattung aller Zahlungen',
    cancellationEvidence: 'Interne Referenz für Einigung oder Fall',
    cancellationEvidenceHint:
      'Geben Sie für eine Ausnahme die gespeicherte Referenz für die Einigung oder den Fall ein (4–120 Buchstaben, Ziffern, Punkte, Unterstriche, Doppelpunkte oder Bindestriche). Geben Sie keine Details zum Gast ein. Diese Ansicht kann diese Ausnahmen nicht mit älteren Regelungen anwenden, die eine prozentuale Rückerstattung vorsehen.',
    cancellationCompensation:
      'Eine Nichtleistung des Betreibers kann auch eine gesonderte Entschädigung erfordern. Diese Aktion erstattet nur erhaltene Zahlungen zurück; vereinbaren und erfassen Sie einen zusätzlichen Betrag gesondert.',
    cancellationRefresh: 'Status aktualisieren',
    cancellationRequested: 'Stornierung angefordert',
    cancellationCollectionStopped:
      'Zahlungen gestoppt · Rückerstattungsprüfung läuft',
    cancellationCompleted: 'Stornierung abgeschlossen · Termine freigegeben',
    cancellationQueued: 'Wartet auf Verarbeitung.',
    cancellationProcessing: 'Stornierung wird verarbeitet.',
    cancellationRetrying:
      'Die Verarbeitung wird automatisch wiederholt. Die Termine bleiben reserviert.',
    cancellationRefundPending:
      'Die Bank hat die Rückerstattung noch nicht abgeschlossen; das kann einige Stunden dauern. Bis dahin bleiben die Termine reserviert.',
    cancellationRefundFailed:
      'Eine Rückerstattung über {amount} ist nicht beim Gast angekommen; das Geld liegt beim Zahlungsanbieter. Vereinbaren Sie mit dem Gast einen anderen Weg der Rückzahlung.',
    cancellationRefundFailedReserved:
      'Die Termine bleiben reserviert; wenden Sie sich an den Betreiber der Website.',
    cancellationAttention:
      'Diese Stornierung erfordert die Aufmerksamkeit des Betreibers. Die Termine bleiben reserviert; wenden Sie sich an den Betreiber der Website, um den Vorgang zu prüfen, bevor Sie es erneut versuchen.',
    cancellationStatusError:
      'Der Stornierungsstatus ist vorübergehend nicht verfügbar. Aktualisieren Sie die Seite, bevor Sie eine weitere Aktion ausführen.',
    refundsTitle: 'Zu prüfende Rückerstattungen',
    refundsHint:
      'Der Zahlungsanbieter hat sie seit mehr als einem Tag nicht bestätigt.',
    refundsReadError:
      'Die zu prüfenden Rückerstattungen sind vorübergehend nicht verfügbar. Laden Sie die Seite neu, um es noch einmal zu versuchen.',
    refundTitle: 'Unbestätigte Rückerstattung',
    refundIntro:
      'Die Website hat diese Rückerstattung an den Zahlungsanbieter übermittelt, der sie seitdem nicht bestätigt hat. Sie wird nicht noch einmal gesendet.',
    refundHoldsDates:
      'Die Stornierung wartet darauf und die Termine bleiben reserviert.',
    refundHoldsCancellation:
      'Bis sie geklärt ist, kann die Reservierung nicht storniert werden.',
    refundHoldsMoney: 'Bis sie geklärt ist, bleibt der Betrag zurückgelegt.',
    refundAmount: 'Rückerstattung',
    refundSentAt: 'Gesendet am',
    refundPayment: 'Zahlungsreferenz beim Anbieter',
    refundCheck: 'Zahlungsanbieter erneut abfragen',
    refundAbsent:
      'Der Zahlungsanbieter hat diese Rückerstattung nicht. Suchen Sie die Zahlung im Dashboard des Anbieters mit der obigen Referenz. Ist dort keine solche Rückerstattung zu sehen, markieren Sie sie hier als fehlgeschlagen und zahlen Sie dem Gast das Geld auf anderem Weg.',
    refundUnsent:
      'Weitere {amount} wurden noch nicht gesendet. Die Website sendet sie von selbst, sobald diese Rückerstattung geklärt ist. Zahlen Sie diesen Teil daher nicht auf anderem Weg.',
    refundAttest:
      'Ich habe diese Zahlung im Dashboard des Zahlungsanbieters geprüft und dort keine solche Rückerstattung gefunden.',
    refundSettle: 'Rückerstattung als fehlgeschlagen markieren',
    refundSettled:
      'Die Rückerstattung über {amount} ist als fehlgeschlagen markiert. Vereinbaren Sie mit dem Gast einen anderen Weg der Rückzahlung. Die Buchung wird gleich weiterbearbeitet. Falls die Rückerstattung doch noch auftaucht, erhalten Sie eine E-Mail.',
    refundPaid:
      'Der Zahlungsanbieter hat die Rückerstattung über {amount} ausgezahlt.',
    refundPending:
      'Der Zahlungsanbieter hat die Rückerstattung über {amount}. Die Bank hat sie noch nicht abgeschlossen.',
    refundFailed:
      'Der Zahlungsanbieter hat die Rückerstattung über {amount}, sie ist aber nicht beim Gast angekommen. Vereinbaren Sie mit dem Gast einen anderen Weg der Rückzahlung.',
    refundErrorTooEarly:
      'Diese Rückerstattung wurde vor weniger als einem Tag gesendet. Möglicherweise verarbeitet der Zahlungsanbieter sie noch.',
    refundErrorSettled: 'Diese Rückerstattung ist bereits geklärt.',
    refundErrorRefused:
      'Die Zahlungsdaten ließen das nicht zu und es wurde nichts geändert. Laden Sie die Seite neu und prüfen Sie noch einmal.',
    refundErrorInterrupted:
      'Der Zahlungsanbieter hat geantwortet, aber die Website konnte die Buchung nicht weiterbearbeiten. Hat sich nach einer Stunde nichts geändert, muss ihre Hintergrundaufgabe wiederholt werden.',
    refundErrorUnavailable:
      'Der Zahlungsanbieter konnte nicht abgefragt werden, daher wurde nichts geändert. Versuchen Sie es später noch einmal.',
    communicationTitle: 'Buchungsnachrichten',
    communicationUnavailable:
      'Der Nachrichtenstatus ist vorübergehend nicht verfügbar.',
    communicationEmpty: 'Noch keine Nachrichten.',
    communicationNotice:
      'Die Annahme durch den Server bestätigt keine Zustellung in das Postfach. Prüfen Sie Nachrichten, die eine Prüfung erfordern, im Bericht des Anbieters, bevor Sie sie erneut senden.',
    communicationReservation: 'Buchung',
    communicationKind: 'Nachricht',
    communicationState: 'Status',
    communicationAttempts: 'Versuche',
    communicationNeedsReview: 'Prüfung erforderlich',
    communicationConfirmation: 'Bestätigung',
    communicationCancellation: 'Stornierung',
    communicationReminder: 'Erinnerung',
    communicationTopicConfirmationInternal: 'Bestätigung · Betreibernachricht',
    communicationTopicCancellationInternal: 'Stornierung · Betreibernachricht',
    communicationTopicReminderInternal: 'Erinnerung · Betreibernachricht',
    communicationStateQueued: 'Wartend',
    communicationStateSending: 'Wird gesendet',
    communicationStateAccepted: 'Vom Server angenommen',
    communicationStateFailed: 'Abgelehnt',
    communicationStateUncertain: 'Ergebnis des Versands unbekannt',
    communicationStateSuppressed: 'Versand ausgesetzt'
  }
});
