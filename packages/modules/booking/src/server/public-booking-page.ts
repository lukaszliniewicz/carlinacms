import { randomUUID } from 'node:crypto';
import {
  error,
  isHttpError,
  isRedirect,
  redirect,
  type RequestEvent
} from '@sveltejs/kit';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '../public';
import { bookingPublicReservationMessageKeys } from '../messages';
import { createBookingPublicAvailabilityPageService } from './public-availability';
import {
  bookingAbuseProtection,
  bookingPublicReservationRuntime
} from './contribution';
import type { BookingDatabase } from './database';
import {
  bookingConfirmAction,
  bookingOfferAction,
  bookingPreparePaymentDetailsAction,
  bookingSubmitAction
} from './public-booking-actions';
import { plainObject } from './public-booking-form';
import {
  bookingLookupUnavailable,
  clearResumeCookie,
  paymentPath,
  publishedBookingLegalDocuments,
  resumeTokenFromRequest,
  successfulBookingResult,
  validLocale
} from './public-booking-guard';
import { projectBookingPublicReservationResumeReview } from './public-reservation-coordinator';
import {
  assertBookingPublicExtraFields,
  bookingPublicServices,
  mergeBookingPublicData,
  type BookingPublicFlow,
  type BookingPublicMergedData,
  type BookingPublicPageOptions,
  type BookingPublicPageStage
} from './public-route-options';

/** The action table of the hosted-payment flow. */
type BookingPaymentPageActions = {
  readonly offer: ReturnType<typeof bookingOfferAction>;
  readonly 'prepare-payment-details': ReturnType<
    typeof bookingPreparePaymentDetailsAction
  >;
  readonly confirm: ReturnType<typeof bookingConfirmAction>;
};

/** The action table of the request flow. */
type BookingRequestPageActions = {
  readonly offer: ReturnType<typeof bookingOfferAction>;
  readonly submit: ReturnType<typeof bookingSubmitAction>;
  readonly confirm: ReturnType<typeof bookingConfirmAction>;
};

/** Exactly the action table of the flow the site mounted. */
type BookingPublicPageActionTable<TFlow extends BookingPublicFlow> =
  TFlow extends 'payment'
    ? BookingPaymentPageActions
    : BookingRequestPageActions;

/**
 * `GET /[locale]/booking`: the offer form or the review of the flow the guest
 * already holds, with the action table of the site's flow. The guards, the
 * cookies, the statuses and the redirects are the protocol and change only
 * through a package upgrade.
 *
 * GET is a read-only resume projection; it never materializes or changes a
 * flow.
 */
export function createBookingPublicPage<
  TFlow extends BookingPublicFlow,
  TDecorate extends Record<string, unknown> = Record<never, never>
>(options: BookingPublicPageOptions<TFlow, TDecorate>) {
  assertBookingPublicExtraFields(options.extraFields ?? []);

  const load = async (event: RequestEvent) => {
    const { cookies, params, request, setHeaders, url } = event;
    setHeaders({ 'cache-control': 'no-store' });
    const locale = params.locale;
    if (!validLocale(locale)) throw error(404, 'Not found.');
    let siteLocale;
    try {
      siteLocale = await getSiteLocale(locale);
    } catch {
      throw error(503, 'Booking is temporarily unavailable.');
    }
    if (!siteLocale) throw error(404, 'Not found.');

    try {
      const runtime = bookingPublicReservationRuntime(
        bookingPublicServices(options, 'Booking is temporarily unavailable.'),
        locale
      );
      const abuse = bookingAbuseProtection(
        bookingPublicServices(options, 'Booking is temporarily unavailable.')
      );
      const legal = await publishedBookingLegalDocuments(
        locale,
        runtime,
        options.legalDocuments
      );
      const resourceId =
        await runtime.configuration.resourceResolver.resolveResourceId();
      const publicAvailability =
        await createBookingPublicAvailabilityPageService({
          database: options.database() as unknown as BookingDatabase,
          includeNightlyRates: true,
          ...(options.availabilityHorizonDays === undefined
            ? {}
            : { horizonDays: options.availabilityHorizonDays })
        }).read(resourceId);
      if (!publicAvailability.ok) {
        throw new Error('Public Booking availability is unavailable.');
      }
      const csrfCookie =
        runtime.configuration.publicCsrfProtector.cookieOptions();
      const csrfToken = runtime.configuration.publicCsrfProtector.issue();
      cookies.set(csrfCookie.name, csrfToken, csrfCookie);

      let review:
        | NonNullable<
            ReturnType<typeof projectBookingPublicReservationResumeReview>
          >
        | undefined;
      const token = resumeTokenFromRequest(request, runtime);
      if (token === null) clearResumeCookie(cookies, runtime);
      if (token !== undefined && token !== null) {
        const resolved = await runtime.resume.resolvePublicReservationResume(
          token,
          locale
        );
        if (bookingLookupUnavailable(resolved))
          throw error(503, 'Booking is temporarily unavailable.');
        const projected =
          successfulBookingResult(resolved) && plainObject(resolved.data)
            ? projectBookingPublicReservationResumeReview(resolved.data.review)
            : undefined;
        if (projected) {
          // Deliberately destructure only this safe projection. Carrier and intake
          // preparation stay server-only even though the resolver has them.
          review = projected;
        } else {
          clearResumeCookie(cookies, runtime);
        }
      }
      if (
        options.flow === 'payment' &&
        review?.nextAction === 'begin-payment'
      ) {
        redirect(303, paymentPath(locale));
      }
      const providePaymentDetails =
        options.flow === 'payment' &&
        review !== undefined &&
        review.nextAction === 'provide-payment-details';
      const stage: BookingPublicPageStage =
        review === undefined ? 'offer' : 'review';
      const data =
        review === undefined
          ? {
              submitted: url.searchParams.get('submitted') === '1',
              stage: 'offer' as const,
              action: '?/offer',
              locale,
              csrfToken,
              idempotencyKey: randomUUID(),
              legal,
              messageKeys: bookingPublicReservationMessageKeys,
              fields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
              today: publicAvailability.data.today,
              availability: publicAvailability.data.availability,
              transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
              bounds: BOOKING_PUBLIC_RESERVATION_BOUNDS,
              operationId: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
              abuseChallengeUrl: abuse.challengeUrl(
                locale,
                BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
              ),
              abuseFallbackHref: abuse.fallbackHref(locale)
            }
          : {
              submitted: false,
              stage: 'review' as const,
              action: providePaymentDetails
                ? '?/prepare-payment-details'
                : '?/confirm',
              offerAction: '?/offer',
              locale,
              csrfToken,
              idempotencyKey: randomUUID(),
              offerIdempotencyKey: randomUUID(),
              legal,
              serverNow: new Date().toISOString(),
              messageKeys: bookingPublicReservationMessageKeys,
              fields: BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
              offerFields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
              today: publicAvailability.data.today,
              availability: publicAvailability.data.availability,
              transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
              bounds: BOOKING_PUBLIC_RESERVATION_BOUNDS,
              operationId: providePaymentDetails
                ? BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
                : BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
              abuseChallengeUrl: abuse.challengeUrl(
                locale,
                providePaymentDetails
                  ? BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
                  : BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
              ),
              offerAbuseChallengeUrl: abuse.challengeUrl(
                locale,
                BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
              ),
              abuseFallbackHref: abuse.fallbackHref(locale),
              review
            };
      const decorated =
        options.decorate === undefined
          ? undefined
          : await options.decorate({
              event,
              runtime,
              locale,
              stage,
              data
            });
      // The site's hook may add view fields or replace one; the returned type
      // is the page data with the hook's fields merged over it. A hook that has
      // fields always returns them, so the merge is the answer; with no fields
      // the data type is unchanged.
      return (
        decorated === undefined ? data : mergeBookingPublicData(data, decorated)
      ) as BookingPublicMergedData<typeof data, NoInfer<TDecorate>>;
    } catch (cause) {
      // The page's own redirect, and SvelteKit's `redirect` or `error` from a
      // site hook, pass through as from any `load`; anything else is a 503.
      if (isRedirect(cause) || isHttpError(cause)) throw cause;
      throw error(503, 'Booking is temporarily unavailable.');
    }
  };

  // Named action tables, not fresh literal unions: `Actions` is a record, and
  // the absent action of the other flow must not appear as `undefined`.
  const actions = (
    options.flow === 'payment'
      ? {
          offer: bookingOfferAction(options),
          'prepare-payment-details':
            bookingPreparePaymentDetailsAction(options),
          confirm: bookingConfirmAction(options)
        }
      : {
          offer: bookingOfferAction(options),
          submit: bookingSubmitAction(options),
          confirm: bookingConfirmAction(options)
        }
  ) as BookingPublicPageActionTable<TFlow>;
  return { load, actions };
}
