import { createStripeWebhookRoute } from '@carlinacms/integration-stripe-checkout/server';
import { bookingPublicReservationRuntime } from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '#lib/site/server/composition.ts';
import {
  booking,
  stripeCheckout
} from '#lib/site/server/selected-contributions.ts';
import { getSiteDatabase } from '#lib/site/server/site-database.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = createStripeWebhookRoute({
  composition: siteComposition,
  contribution: stripeCheckout,
  protocol: () => {
    const { configuration } = bookingPublicReservationRuntime(
      siteComposition.services(booking)
    );
    return {
      canonicalOrigin: configuration.publicCanonicalOrigin,
      allowLoopbackHttpDevelopment:
        configuration.publicAllowsLoopbackHttpDevelopment,
      keyedProtector: configuration.publicProtocolKeyedProtector
    };
  },
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry
});
