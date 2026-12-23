import { error, isHttpError, isRedirect, redirect } from '@sveltejs/kit';
import {
  getSiteLocale,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { readUniquePublicProtocolCookie } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import type {
  SiteComposition,
  SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingServices
} from './contribution';
import { bookingPublicServices } from './public-route-options';
import type { BookingPublicReservationPaymentStatus } from './public-reservation-resume';

/**
 * Route factories for Booking's small public routes. A site mounts one by
 * calling it from its route file and re-exporting the handler; a site that
 * wants its own handler simply does not call it. Pages, copy and layout stay
 * in the site. The status codes, headers and redirects below are the protocol
 * and change only through a package upgrade.
 */

/** What every Booking route factory needs from the site. */
export interface BookingRouteSite {
  readonly composition: Pick<SiteComposition, 'services'>;
  /** The site's selected Booking contribution. */
  readonly contribution: SiteContribution<unknown, BookingServices>;
}

const noStoreHeaders = Object.freeze({
  'cache-control': 'no-store, max-age=0',
  'x-content-type-options': 'nosniff'
});

function rejected(
  status: 400 | 403 | 404 | 429 | 503,
  retryAfterSeconds?: number
): Response {
  return new Response(null, {
    status,
    headers: {
      ...noStoreHeaders,
      ...(retryAfterSeconds === undefined
        ? {}
        : { 'retry-after': String(retryAfterSeconds) })
    }
  });
}

export interface BookingAbuseChallengeEvent {
  readonly params: { readonly locale?: string };
  readonly request: Request;
  readonly url: URL;
  getClientAddress(): string;
}

/**
 * `GET /[locale]/booking/abuse-challenge?protocol=<id>`: issues the
 * configured provider's challenge for one public protocol. Every answer
 * except the challenge itself is an empty, uncacheable response.
 */
export function createBookingAbuseChallenge(options: BookingRouteSite) {
  return async function GET({
    getClientAddress,
    params,
    request,
    url
  }: BookingAbuseChallengeEvent): Promise<Response> {
    try {
      const locale = params.locale;
      if (!locale || !(await getSiteLocale(locale))) return rejected(404);
      const abuse = bookingAbuseProtection(
        bookingPublicServices(options, 'Booking is temporarily unavailable.')
      );
      if (!abuse.isChallengeRequest(request)) return rejected(403);
      const protocols = url.searchParams.getAll('protocol');
      const protocolId = protocols[0];
      if (protocols.length !== 1 || !abuse.isProtocolId(protocolId))
        return rejected(400);
      const issued = await abuse.issueChallenge({
        protocolId,
        partition: `ip:${getClientAddress()}`
      });
      if (issued.kind === 'rate-limited')
        return rejected(429, issued.retryAfterSeconds);
      return issued.response;
    } catch {
      return rejected(503);
    }
  };
}

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;

/** The state of a payment as the return pages know it, or the fallback. */
export type BookingPaymentReturnStatus =
  BookingPublicReservationPaymentStatus['state'];

export interface BookingPaymentReturnPageOptions<
  TPresentation
> extends BookingRouteSite {
  /** The site's copy for a status. */
  readonly presentation: (
    locale: string,
    status: BookingPaymentReturnStatus
  ) => TPresentation;
  /** The label of the link back to the payment page, shown while payment is awaited. */
  readonly resumeLabel: (locale: string) => string;
}

export interface BookingPaymentReturnPageEvent {
  readonly params: { readonly locale: string };
  readonly request: Request;
  readonly setHeaders: (headers: Record<string, string>) => void;
}

/**
 * `GET /[locale]/booking/payment/complete` and `.../cancel`: the page a
 * guest returns to from the provider. It is a local, cookie-authorized read.
 * Query parameters, including the provider's session placeholders, are neither
 * read nor trusted, and the route has no mutation capability.
 */
export function createBookingPaymentReturnPage<TPresentation>(
  options: BookingPaymentReturnPageOptions<TPresentation>
) {
  return async function load({
    params,
    request,
    setHeaders
  }: BookingPaymentReturnPageEvent) {
    setHeaders({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
    if (!LOCALE.test(params.locale)) throw error(404, 'Not found.');
    let installed: boolean;
    try {
      installed = Boolean(await getSiteLocale(params.locale));
    } catch {
      throw error(503, 'Payment status is temporarily unavailable.');
    }
    if (!installed) throw error(404, 'Not found.');
    const needsAssistance = () => {
      const status = 'needs-assistance' as const;
      return {
        status,
        paymentPresentation: options.presentation(params.locale, status),
        resumeHref: null,
        resumeLabel: null
      };
    };
    try {
      const services = bookingPublicServices(
        options,
        'Payment status is temporarily unavailable.'
      );
      const runtime = bookingPublicReservationRuntime(services);
      const cookie = readUniquePublicProtocolCookie(
        request.headers.get('cookie'),
        runtime.configuration.publicResume.cookie.name
      );
      if (cookie.kind !== 'present') return needsAssistance();
      const token = runtime.configuration.publicResume.protect(cookie.value);
      if (!token) return needsAssistance();
      const paymentRepository = bookingPaymentRepository(services);
      const resolved = await paymentRepository.resolvePublicPaymentResumeToken(
        token,
        params.locale
      );
      if (!resolved) return needsAssistance();
      const status = resolved.status.state;
      return {
        status,
        paymentPresentation: options.presentation(params.locale, status),
        resumeHref:
          status === 'awaiting-payment'
            ? `/${encodeURIComponent(params.locale)}/booking/payment`
            : null,
        resumeLabel:
          status === 'awaiting-payment'
            ? options.resumeLabel(params.locale)
            : null
      };
    } catch {
      throw error(503, 'Payment status is temporarily unavailable.');
    }
  };
}

/** Rejects no match and ambiguity instead of picking a browser-visible locale. */
export function uniqueBookingPaymentReturnLocale(
  resolutions: readonly Readonly<{
    locale: string;
    resolution: unknown | null;
  }>[]
): string | undefined {
  const matches = resolutions.filter((item) => item.resolution !== null);
  return matches.length === 1 ? matches[0]!.locale : undefined;
}

export interface BookingPaymentReturnRedirectOptions extends BookingRouteSite {
  /**
   * Runs first, inside the redirect's error handling, so a site may answer a
   * return that is not a reservation payment: throw `redirect(...)` or
   * `error(...)` to answer it. Returning continues with the reservation
   * payment lookup. Any other error becomes the 503.
   */
  readonly beforeReturn?: (input: {
    readonly request: Request;
    readonly terminal: BookingPaymentReturnTerminal;
  }) => void | Promise<void>;
}

export type BookingPaymentReturnTerminal = 'complete' | 'cancel';

/**
 * The provider has one configured return URL, while the public routes are
 * localized. This resolves only the protected HttpOnly bearer against the
 * site's locales and redirects (303) to the localized return page; the
 * provider URL and its query string are never an authority for locale or
 * payment state. Always throws: a redirect, a 404 or a 503.
 */
export function createBookingPaymentReturnRedirect(
  options: BookingPaymentReturnRedirectOptions
) {
  return async function redirectBookingPaymentReturn(
    request: Request,
    setHeaders: (headers: Record<string, string>) => void,
    terminal: BookingPaymentReturnTerminal
  ): Promise<never> {
    setHeaders({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
    try {
      await options.beforeReturn?.({ request, terminal });
      const services = bookingPublicServices(
        options,
        'Payment is temporarily unavailable.'
      );
      const runtime = bookingPublicReservationRuntime(services);
      const cookie = readUniquePublicProtocolCookie(
        request.headers.get('cookie'),
        runtime.configuration.publicResume.cookie.name
      );
      if (cookie.kind !== 'present') throw error(404, 'Not found.');
      const token = runtime.configuration.publicResume.protect(cookie.value);
      if (!token) throw error(404, 'Not found.');
      const locales = await getSiteLocales();
      const repository = bookingPaymentRepository(services);
      const matches = await Promise.all(
        locales.map(async ({ code: locale }) => ({
          locale,
          resolution: await repository.resolvePublicPaymentResumeToken(
            token,
            locale
          )
        }))
      );
      const locale = uniqueBookingPaymentReturnLocale(matches);
      if (!locale) throw error(404, 'Not found.');
      redirect(303, `/${locale}/booking/payment/${terminal}`);
    } catch (cause) {
      if (isHttpError(cause) || isRedirect(cause)) throw cause;
      throw error(503, 'Payment is temporarily unavailable.');
    }
  };
}

export {
  createBookingPaymentPage,
  createBookingPaymentStart,
  type BookingPaymentPageFactoryOptions,
  type BookingPaymentPagePresentationStatus
} from './public-payment-routes';
export { createBookingPublicPage } from './public-booking-page';
export type {
  BookingPaymentPageBranch,
  BookingPaymentPageNotice,
  BookingPaymentPageOptions,
  BookingPaymentStartOptions,
  BookingPublicActionName,
  BookingPublicExtraField,
  BookingPublicExtraFieldValues,
  BookingPublicFlowSite,
  BookingPublicPageOptions,
  BookingPublicPageStage,
  BookingPublicRouteContext
} from './public-route-options';
