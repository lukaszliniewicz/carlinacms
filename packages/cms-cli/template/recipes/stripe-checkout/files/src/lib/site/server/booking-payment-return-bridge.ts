import { createBookingPaymentReturnRedirect } from '@carlinacms/module-booking/server/public-routes';
import { siteComposition } from './composition';
import { booking } from './selected-contributions';

/**
 * Stripe has one configured return URL, while the public routes are localized.
 * Add a `beforeReturn` here to answer a return that is not a reservation
 * payment.
 */
export const redirectBookingPaymentReturn = createBookingPaymentReturnRedirect({
  composition: siteComposition,
  contribution: booking
});
