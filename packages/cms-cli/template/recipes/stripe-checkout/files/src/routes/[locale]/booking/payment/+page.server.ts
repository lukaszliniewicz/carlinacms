import { createBookingPaymentPage } from '@carlinacms/module-booking/server/public-routes';
import { bookingPaymentPresentation } from '#lib/site/booking-payment-presentation.ts';
import { siteComposition } from '#lib/site/server/composition.ts';
import { booking } from '#lib/site/server/selected-contributions.ts';
import { getSiteDatabase } from '#lib/site/server/site-database.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';
import type { PageServerLoad } from './$types';

export const load = createBookingPaymentPage({
  composition: siteComposition,
  contribution: booking,
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry,
  presentation: bookingPaymentPresentation
}) satisfies PageServerLoad;
