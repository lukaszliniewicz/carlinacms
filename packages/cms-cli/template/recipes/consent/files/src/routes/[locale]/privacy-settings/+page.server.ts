import { createConsentPreferencePage } from '@carlinacms/module-consent/server/public-routes';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '#lib/site/consent-preference-policy.ts';
import { siteComposition } from '#lib/site/server/composition.ts';
import { consent } from '#lib/site/server/selected-contributions.ts';
import type { PageServerLoad } from './$types';

export const load = createConsentPreferencePage({
  composition: siteComposition,
  contribution: consent,
  preferences: () => ({
    policy: consentPreferencePolicy,
    presentation: consentPreferencePresentation
  })
}) satisfies PageServerLoad;
