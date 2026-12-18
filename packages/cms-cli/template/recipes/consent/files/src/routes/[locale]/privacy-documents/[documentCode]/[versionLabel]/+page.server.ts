import { createConsentDocumentPage } from '@carlinacms/module-consent/server/public-routes';
import { siteComposition } from '$lib/site/server/composition';
import { consent } from '$lib/site/server/selected-contributions';
import type { PageServerLoad } from './$types';

export const load = createConsentDocumentPage({
  composition: siteComposition,
  contribution: consent
}) satisfies PageServerLoad;
