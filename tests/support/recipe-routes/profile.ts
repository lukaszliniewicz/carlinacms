import { fileURLToPath } from 'node:url';

/**
 * The Stripe Checkout profile (`crm-consent-booking-payments-stripe-checkout`)
 * as `renderRecipeSet` assembles it: each served path and the recipe file that
 * supplies it. `recipe-route-profile.test.ts` proves every entry is
 * byte-identical to the rendered profile, so the route tests execute exactly
 * the files a new site receives.
 */

const recipes = fileURLToPath(
  new URL('../../../packages/cms-cli/template/recipes/', import.meta.url)
);

export const STRIPE_CHECKOUT_PROFILE =
  'crm-consent-booking-payments-stripe-checkout';

export const PROFILE_ROUTE_SOURCES = Object.freeze({
  'src/routes/[locale]/booking/+page.server.ts':
    'stripe-checkout/files/src/routes/[locale]/booking/+page.server.ts',
  'src/routes/[locale]/booking/abuse-challenge/+server.ts':
    'booking/with/consent/files/src/routes/[locale]/booking/abuse-challenge/+server.ts',
  'src/routes/[locale]/booking/payment/+page.server.ts':
    'stripe-checkout/files/src/routes/[locale]/booking/payment/+page.server.ts',
  'src/routes/[locale]/booking/payment/start/+server.ts':
    'stripe-checkout/files/src/routes/[locale]/booking/payment/start/+server.ts',
  'src/routes/[locale]/booking/payment/complete/+page.server.ts':
    'stripe-checkout/files/src/routes/[locale]/booking/payment/complete/+page.server.ts',
  'src/routes/[locale]/booking/payment/cancel/+page.server.ts':
    'stripe-checkout/files/src/routes/[locale]/booking/payment/cancel/+page.server.ts',
  'src/routes/booking/payment/complete/+page.server.ts':
    'stripe-checkout/files/src/routes/booking/payment/complete/+page.server.ts',
  'src/routes/booking/payment/cancel/+page.server.ts':
    'stripe-checkout/files/src/routes/booking/payment/cancel/+page.server.ts',
  'src/routes/api/stripe/webhook/+server.ts':
    'stripe-checkout/files/src/routes/api/stripe/webhook/+server.ts',
  'src/routes/[locale]/privacy-settings/+page.server.ts':
    'consent/files/src/routes/[locale]/privacy-settings/+page.server.ts',
  'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts':
    'consent/files/src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts',
  'src/routes/[locale]/privacy-settings/submit/+server.ts':
    'consent/files/src/routes/[locale]/privacy-settings/submit/+server.ts',
  'src/lib/site/booking-payment-presentation.ts':
    'stripe-checkout/files/src/lib/site/booking-payment-presentation.ts',
  'src/lib/site/server/booking-payment-return-bridge.ts':
    'stripe-checkout/files/src/lib/site/server/booking-payment-return-bridge.ts',
  'src/lib/site/consent-preference-policy.ts':
    'consent/files/src/lib/site/consent-preference-policy.ts'
} as const);

export type ProfileRoute = keyof typeof PROFILE_ROUTE_SOURCES;

/** Absolute path of the recipe file that serves `target` in the profile. */
export function profileSource(target: ProfileRoute): string {
  return `${recipes}${PROFILE_ROUTE_SOURCES[target]}`;
}

/** Absolute path of a file in one recipe, for the earlier profiles. */
function recipeSource(relative: string): string {
  return `${recipes}${relative}`;
}

/**
 * Import a recipe module in place. The path is computed so that TypeScript
 * does not follow it: route files import SvelteKit's generated `./$types`,
 * which only exists inside a created site.
 */
export async function importProfileModule<T>(target: ProfileRoute): Promise<T> {
  return (await import(/* @vite-ignore */ profileSource(target))) as T;
}

export async function importRecipeModule<T>(relative: string): Promise<T> {
  return (await import(/* @vite-ignore */ recipeSource(relative))) as T;
}
