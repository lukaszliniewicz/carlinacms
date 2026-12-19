import { createBookingPublicPage } from '@carlinacms/module-booking/server/public-routes';
import type { BookingPublicPageOptions } from '@carlinacms/module-booking/server/public-routes';
import * as site from './site';
import { bookingFormBody, offerFields } from './requests';

/**
 * The booking page factory as a site mounts it, on the harness's composition.
 * A contract test names only the option it exercises; everything else is the
 * recipe's wiring.
 */

/** The route surface as a test drives it: one event in, one outcome out. */
export interface BookingPageContract {
  load(event: unknown): Promise<unknown>;
  actions: Record<string, (event: unknown) => Promise<unknown>>;
}

export function bookingPublicPage(
  overrides: Partial<BookingPublicPageOptions> = {}
): BookingPageContract {
  return createBookingPublicPage({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    flow: 'payment',
    legalDocuments: async (document) => document,
    ...overrides
  }) as unknown as BookingPageContract;
}

/** The offer form's body, with the harness's transport tokens. */
export function offerBody(
  fields: readonly (readonly [string, string])[] = offerFields('en'),
  options: { readonly csrfToken: string; readonly idempotencyKey: string }
): string {
  return bookingFormBody({
    csrfToken: options.csrfToken,
    idempotencyKey: options.idempotencyKey,
    fields
  });
}
