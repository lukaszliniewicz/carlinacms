import { createBookingPaymentReturnPage } from '@carlinacms/module-booking/server/public-routes';
import { bookingPaymentPresentation } from '#lib/site/booking-payment-presentation.ts';
import { siteComposition } from '#lib/site/server/composition.ts';
import { booking } from '#lib/site/server/selected-contributions.ts';
import type { PageServerLoad } from './$types';

export const load = createBookingPaymentReturnPage({
  composition: siteComposition,
  contribution: booking,
  presentation: bookingPaymentPresentation,
  resumeLabel: (locale) =>
    locale === 'pl' ? 'Kontynuuj płatność' : 'Continue payment'
}) satisfies PageServerLoad;
