import { routeState } from './state';

/**
 * Stand-ins for the site modules a recipe route imports: `composition`,
 * `selected-contributions`, `site-database`, `operations` and the locale
 * lookups. A test file mocks each of those specifiers with this module.
 */

export const booking = 'booking';
export const consent = 'consent';
export const stripeCheckout = 'stripeCheckout';

export const siteComposition = Object.freeze({
  services(contribution: unknown): unknown {
    const state = routeState();
    if (state.servicesFailure) throw state.servicesFailure;
    if (contribution === booking) return state.bookingServices;
    if (contribution === consent) return state.consentServices;
    if (contribution === stripeCheckout) return state.stripeServices;
    throw new Error(`Unknown contribution ${String(contribution)}.`);
  },
  container: Object.freeze({
    resolve(capability: unknown): unknown {
      const state = routeState();
      state.resolvedCapabilities.push(capability);
      return state.collection;
    }
  })
});

export function getSiteDatabase(): unknown {
  const state = routeState();
  if (state.databaseFailure) throw state.databaseFailure;
  return state.database;
}

export function getOperationRegistry(): unknown {
  return routeState().registry;
}

export async function getSiteLocale(
  code: string
): Promise<{ readonly code: string } | undefined> {
  const state = routeState();
  if (state.localeFailure) throw state.localeFailure;
  return state.locales.includes(code) ? Object.freeze({ code }) : undefined;
}

export async function getSiteLocales(): Promise<
  readonly { readonly code: string }[]
> {
  const state = routeState();
  if (state.localeFailure) throw state.localeFailure;
  return state.locales.map((code) => Object.freeze({ code }));
}

/** Booking's public availability read, which would query the database. */
export function createBookingPublicAvailabilityPageService(options: {
  readonly database: unknown;
  readonly includeNightlyRates?: boolean;
  readonly horizonDays?: number;
}) {
  const state = routeState();
  state.availabilityOptions.push(options);
  if (options.database !== state.database)
    throw new Error('Availability must read the site database.');
  return state.availability;
}
