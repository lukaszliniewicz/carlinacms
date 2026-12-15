import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';
import {
  consentPreferencePolicy,
  consentPreferencePresentation,
  consentProviderGateBindings
} from '../consent-preference-policy';
import { consentContribution } from '@carlinacms/module-consent/server/contribution';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import { dataSubjectRetentionContribution } from '@carlinacms/sveltekit/server/data-subject-retention-contribution';

/** The public privacy routes read this contribution's services. */
export const consent = consentContribution({
  preferencePolicy: consentPreferencePolicy,
  presentation: consentPreferencePresentation,
  providerGateBindings: consentProviderGateBindings
});

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). Data subject retention participants run
 * in list order and CRM finalizes the identity family, so it comes last.
 */
export const selectedContributions = [
  dataSubjectRetentionContribution(),
  consent,
  crmContribution()
] as const satisfies readonly SiteContribution<unknown, unknown>[];
