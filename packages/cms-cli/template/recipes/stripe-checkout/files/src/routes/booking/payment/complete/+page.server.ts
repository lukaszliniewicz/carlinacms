import type { PageServerLoad } from './$types';
import { redirectBookingPaymentReturn } from '$lib/site/server/booking-payment-return-bridge';

export const load = (({ request, setHeaders }) =>
  redirectBookingPaymentReturn(
    request,
    setHeaders,
    'complete'
  )) satisfies PageServerLoad;
