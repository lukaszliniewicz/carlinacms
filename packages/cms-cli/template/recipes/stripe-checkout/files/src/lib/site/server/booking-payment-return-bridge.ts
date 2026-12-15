import { error, isHttpError, isRedirect, redirect } from '@sveltejs/kit';
import { readUniquePublicProtocolCookie } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { getSiteLocales } from '@carlinacms/sveltekit/server/locale';
import {
  bookingPaymentRepository,
  bookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from './composition';
import { booking } from './selected-contributions';
import { uniqueBookingPaymentReturnLocale } from './booking-payment-return-locale';

/**
 * Stripe has one configured return URL, while the public routes are localized.
 * Resolve only the protected HttpOnly bearer against server-owned locales; the
 * provider URL and its query string are never an authority for locale or
 * payment state.
 */
export async function redirectBookingPaymentReturn(
  request: Request,
  setHeaders: (headers: Record<string, string>) => void,
  terminal: 'complete' | 'cancel'
): Promise<never> {
  setHeaders({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow'
  });
  try {
    const services = siteComposition.services(booking);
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
}
