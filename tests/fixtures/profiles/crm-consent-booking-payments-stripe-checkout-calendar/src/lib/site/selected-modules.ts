import type { CmsModule } from '@carlinacms/core/cms-registry';
import { altchaCmsModule } from '@carlinacms/integration-altcha/definition';
import { googleCalendarCmsModule } from '@carlinacms/integration-google-calendar/definition';
import { iCalendarAvailabilityCmsModule } from '@carlinacms/integration-icalendar/definition';
import { stripeCheckoutCmsModule } from '@carlinacms/integration-stripe-checkout/definition';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { calendarCmsModule } from '@carlinacms/module-calendar/definition';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import { paymentsCmsModule } from '@carlinacms/module-payments/definition';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). This list reaches the browser.
 */
export const selectedCmsModules = [
  altchaCmsModule,
  bookingCmsModule,
  calendarCmsModule,
  consentCmsModule,
  crmCmsModule,
  paymentsCmsModule,
  stripeCheckoutCmsModule,
  googleCalendarCmsModule,
  iCalendarAvailabilityCmsModule
] as const satisfies readonly CmsModule[];
