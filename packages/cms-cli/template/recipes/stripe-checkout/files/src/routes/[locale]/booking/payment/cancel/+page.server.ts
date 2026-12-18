import { createBookingPaymentReturnPage } from '@carlinacms/module-booking/server/public-routes';
import { bookingPaymentPresentation } from '$lib/site/booking-payment-presentation';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';
import type { PageServerLoad } from './$types';

export const load = createBookingPaymentReturnPage({
  composition: siteComposition,
  contribution: booking,
  presentation: bookingPaymentPresentation,
  resumeLabel: (locale) =>
    locale === 'pl' ? 'Kontynuuj płatność' : 'Continue payment'
}) satisfies PageServerLoad;
