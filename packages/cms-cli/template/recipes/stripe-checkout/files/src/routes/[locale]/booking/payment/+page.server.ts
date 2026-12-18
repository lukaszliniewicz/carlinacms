import { randomUUID } from 'node:crypto';
import { error, isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { readUniquePublicProtocolCookie } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { bookingPaymentPresentation } from '$lib/site/booking-payment-presentation';
import { isBookingPublicReservationResumeCarrier } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '@carlinacms/module-booking/public';
import { projectBookingPublicReservationResumeReview } from '@carlinacms/module-booking/server/public-reservation-coordinator';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;
const PAYMENT_CLAIM_COOKIE = 'carlinacms_booking_payment_claim';
const IDEMPOTENCY_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/**
 * A fresh SSR boundary prevents an old details submission from becoming a
 * payment command. Only standard CSRF/idempotency transport reaches start.
 */
export const load = (async ({ params, request, cookies, setHeaders }) => {
  setHeaders({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow'
  });
  const locale = params.locale;
  if (!LOCALE.test(locale)) throw error(404, 'Not found.');
  let runtime: BookingPublicReservationRuntime;
  try {
    if (!(await getSiteLocale(locale))) throw error(404, 'Not found.');
    const services = siteComposition.services(booking);
    runtime = bookingPublicReservationRuntime(services);
    const abuse = bookingAbuseProtection(services);
    const cookie = readUniquePublicProtocolCookie(
      request.headers.get('cookie'),
      runtime.configuration.publicResume.cookie.name
    );
    if (cookie.kind !== 'present') throw error(404, 'Not found.');
    const token = runtime.configuration.publicResume.protect(cookie.value);
    if (!token) throw error(404, 'Not found.');
    const paymentRepository = bookingPaymentRepository(services);
    const payment = await paymentRepository.resolvePublicPaymentResumeToken(
      token,
      locale
    );
    if (payment) {
      const status = payment.status.state;
      const idempotencyKey = cookies.get(PAYMENT_CLAIM_COOKIE);
      if (
        status !== 'awaiting-payment' ||
        !payment.carrier ||
        typeof idempotencyKey !== 'string' ||
        !IDEMPOTENCY_KEY.test(idempotencyKey)
      ) {
        return Object.freeze({
          locale,
          action: null,
          csrfToken: null,
          idempotencyKey: null,
          transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
          presentation: bookingPaymentPresentation(
            locale,
            status === 'awaiting-payment' ? 'needs-assistance' : status
          )
        });
      }
      const csrfCookie =
        runtime.configuration.publicCsrfProtector.cookieOptions();
      const csrfToken = runtime.configuration.publicCsrfProtector.issue();
      cookies.set(csrfCookie.name, csrfToken, csrfCookie);
      return Object.freeze({
        locale,
        action: `/${encodeURIComponent(locale)}/booking/payment/start`,
        csrfToken,
        idempotencyKey,
        transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
        abuseChallengeUrl: abuse.challengeUrl(
          locale,
          BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
        ),
        abuseFallbackHref: abuse.fallbackHref(locale),
        presentation: bookingPaymentPresentation(locale, 'awaiting-payment')
      });
    }
    const resolved = await runtime.resume.resolvePublicReservationResume(
      token,
      locale
    );
    const review =
      resolved.ok && typeof resolved.data === 'object' && resolved.data !== null
        ? projectBookingPublicReservationResumeReview(
            (resolved.data as { review?: unknown }).review
          )
        : undefined;
    const preparation =
      resolved.ok && typeof resolved.data === 'object' && resolved.data !== null
        ? (resolved.data as { preparation?: unknown }).preparation
        : undefined;
    const carrier =
      resolved.ok && typeof resolved.data === 'object' && resolved.data !== null
        ? (resolved.data as { carrier?: unknown }).carrier
        : undefined;
    if (
      !review ||
      review.nextAction !== 'begin-payment' ||
      !preparation ||
      typeof preparation !== 'object' ||
      (preparation as { state?: unknown }).state !== 'prepared' ||
      !isBookingPublicReservationResumeCarrier(carrier)
    )
      throw error(404, 'Not found.');
    const csrfCookie =
      runtime.configuration.publicCsrfProtector.cookieOptions();
    const csrfToken = runtime.configuration.publicCsrfProtector.issue();
    cookies.set(csrfCookie.name, csrfToken, csrfCookie);
    const idempotencyKey = randomUUID();
    cookies.set(PAYMENT_CLAIM_COOKIE, idempotencyKey, {
      path: '/',
      secure: runtime.configuration.publicResume.cookie.secure,
      httpOnly: true,
      sameSite: 'lax',
      maxAge: runtime.configuration.publicResume.ttlSeconds
    });
    return Object.freeze({
      locale,
      action: `/${encodeURIComponent(locale)}/booking/payment/start`,
      csrfToken,
      idempotencyKey,
      transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
      abuseChallengeUrl: abuse.challengeUrl(
        locale,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
      ),
      abuseFallbackHref: abuse.fallbackHref(locale),
      presentation: bookingPaymentPresentation(locale, 'ready')
    });
  } catch (cause) {
    if (isHttpError(cause)) throw cause;
    throw error(503, 'Payment is temporarily unavailable.');
  }
}) satisfies PageServerLoad;
