import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';
import {
  consentPreferencePolicy,
  consentPreferencePresentation,
  consentProviderGateBindings
} from '../consent-preference-policy';
import { altchaContribution } from '@carlinacms/integration-altcha/server/contribution';
import { stripeCheckoutContribution } from '@carlinacms/integration-stripe-checkout/server';
import { bookingContribution } from '@carlinacms/module-booking/server/contribution';
import { consentContribution } from '@carlinacms/module-consent/server/contribution';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import { paymentsContribution } from '@carlinacms/module-payments/server/contribution';
import { dataSubjectRetentionContribution } from '@carlinacms/sveltekit/server/data-subject-retention-contribution';

/** The public privacy routes read this contribution's services. */
export const consent = consentContribution({
  preferencePolicy: consentPreferencePolicy,
  presentation: consentPreferencePresentation,
  providerGateBindings: consentProviderGateBindings
});

/** The public booking routes read this contribution's services. */
export const booking = bookingContribution({
  publicReservation: true,
  payments: true
});

/** The Stripe webhook route reads this contribution's services. */
export const stripeCheckout = stripeCheckoutContribution();

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). Data subject retention participants run
 * in list order and CRM finalizes the identity family, so it comes last.
 */
export const selectedContributions = [
  dataSubjectRetentionContribution(),
  consent,
  altchaContribution(),
  booking,
  paymentsContribution(),
  stripeCheckout,
  crmContribution()
] as const satisfies readonly SiteContribution<unknown, unknown>[];
