import { createBookingPaymentPage } from '@carlinacms/module-booking/server/public-routes';
import { bookingPaymentPresentation } from '$lib/site/booking-payment-presentation';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import { getOperationRegistry } from '$lib/site/server/operations';
import type { PageServerLoad } from './$types';

export const load = createBookingPaymentPage({
  composition: siteComposition,
  contribution: booking,
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry,
  presentation: bookingPaymentPresentation
}) satisfies PageServerLoad;
