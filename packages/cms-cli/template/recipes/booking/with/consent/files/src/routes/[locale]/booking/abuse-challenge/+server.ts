import { createBookingAbuseChallenge } from '@carlinacms/module-booking/server/public-routes';
import { siteComposition } from '#lib/site/server/composition.ts';
import { booking } from '#lib/site/server/selected-contributions.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = createBookingAbuseChallenge({
  composition: siteComposition,
  contribution: booking
});
