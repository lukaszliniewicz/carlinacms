import { createConsentPreferenceSubmit } from '@carlinacms/module-consent/server/public-routes';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '$lib/site/consent-preference-policy';
import { siteComposition } from '$lib/site/server/composition';
import { getOperationRegistry } from '$lib/site/server/operations';
import { consent } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = createConsentPreferenceSubmit({
  composition: siteComposition,
  contribution: consent,
  preferences: () => ({
    policy: consentPreferencePolicy,
    presentation: consentPreferencePresentation
  }),
  database: getSiteDatabase,
  operationRegistry: getOperationRegistry
});
