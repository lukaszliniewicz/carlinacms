import { createBookingPublicPage } from '@carlinacms/module-booking/server/public-routes';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';
import type { Actions, PageServerLoad } from './$types';
import { siteComposition } from '#lib/site/server/composition.ts';
import { booking, consent } from '#lib/site/server/selected-contributions.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';
import { getSiteDatabase } from '#lib/site/server/site-database.ts';

/**
 * The guest booking page. Booking owns the request, the offer, the review and
 * the redirects; this file names the site's composition and where one
 * published legal document is read.
 */
const page = createBookingPublicPage({
  composition: siteComposition,
  contribution: booking,
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry,
  flow: 'payment',
  legalDocuments: async (document) => {
    const evidence = siteComposition.services(consent).evidence;
    const published = await evidence.readPublishedDocumentVersion({
      documentCode: document.documentCode as ConsentCatalogueCode,
      versionLabel: document.versionLabel,
      locale: document.locale
    });
    return published.ok ? published.data : undefined;
  }
});

export const load = page.load satisfies PageServerLoad;
export const actions = page.actions satisfies Actions;
