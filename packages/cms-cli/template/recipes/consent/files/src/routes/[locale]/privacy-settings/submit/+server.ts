import { createConsentPreferenceSubmit } from '@carlinacms/module-consent/server/public-routes';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '#lib/site/consent-preference-policy.ts';
import { siteComposition } from '#lib/site/server/composition.ts';
import { getOperationRegistry } from '#lib/site/server/operations.ts';
import { consent } from '#lib/site/server/selected-contributions.ts';
import { getSiteDatabase } from '#lib/site/server/site-database.ts';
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
