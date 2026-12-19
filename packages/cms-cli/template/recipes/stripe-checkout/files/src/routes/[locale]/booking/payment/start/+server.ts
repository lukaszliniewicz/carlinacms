import { createBookingPaymentStart } from '@carlinacms/module-booking/server/public-routes';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import { getOperationRegistry } from '$lib/site/server/operations';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = createBookingPaymentStart({
  composition: siteComposition,
  contribution: booking,
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry
});
