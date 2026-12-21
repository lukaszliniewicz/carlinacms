import { createBookingPaymentStart } from '@carlinacms/module-booking/server/public-routes';
import { siteComposition } from '#lib/site/server/composition.ts';
import { booking } from '#lib/site/server/selected-contributions.ts';
import { getSiteDatabase } from '#lib/site/server/site-database.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = createBookingPaymentStart({
  composition: siteComposition,
  contribution: booking,
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry
});
