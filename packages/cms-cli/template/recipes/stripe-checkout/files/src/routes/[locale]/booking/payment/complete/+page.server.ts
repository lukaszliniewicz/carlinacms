import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { readUniquePublicProtocolCookie } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  bookingPaymentPresentation,
  type BookingPaymentPresentationStatus
} from '$lib/site/booking-payment-presentation';
import {
  bookingPaymentRepository,
  bookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;

/**
 * Browser return is intentionally a local, cookie-authorized Booking read.
 * Query parameters, including Stripe's conventional session placeholders, are
 * neither read nor trusted, and this route has no mutation capability.
 */
export const load = (async ({ params, request, setHeaders }) => {
  setHeaders({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow'
  });
  if (!LOCALE.test(params.locale) || !(await getSiteLocale(params.locale))) {
    throw error(404, 'Not found.');
  }
  try {
    const services = siteComposition.services(booking);
    const runtime = bookingPublicReservationRuntime(services);
    const cookie = readUniquePublicProtocolCookie(
      request.headers.get('cookie'),
      runtime.configuration.publicResume.cookie.name
    );
    if (cookie.kind !== 'present') {
      const status = 'needs-assistance' as const;
      return {
        status,
        presentation: bookingPaymentPresentation(params.locale, status),
        resumeHref: null,
        resumeLabel: null
      };
    }
    const token = runtime.configuration.publicResume.protect(cookie.value);
    if (!token) {
      const status = 'needs-assistance' as const;
      return {
        status,
        presentation: bookingPaymentPresentation(params.locale, status),
        resumeHref: null,
        resumeLabel: null
      };
    }
    const paymentRepository = bookingPaymentRepository(services);
    const resolved = await paymentRepository.resolvePublicPaymentResumeToken(
      token,
      params.locale
    );
    if (!resolved) {
      const status = 'needs-assistance' as const;
      return {
        status,
        presentation: bookingPaymentPresentation(params.locale, status),
        resumeHref: null,
        resumeLabel: null
      };
    }
    const status = resolved.status.state as BookingPaymentPresentationStatus;
    return {
      status,
      presentation: bookingPaymentPresentation(params.locale, status),
      resumeHref:
        status === 'awaiting-payment'
          ? `/${encodeURIComponent(params.locale)}/booking/payment`
          : null,
      resumeLabel:
        status === 'awaiting-payment'
          ? params.locale === 'pl'
            ? 'Kontynuuj płatność'
            : 'Continue payment'
          : null
    };
  } catch {
    throw error(503, 'Payment status is temporarily unavailable.');
  }
}) satisfies PageServerLoad;
