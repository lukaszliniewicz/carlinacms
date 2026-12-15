import type { AdminScreenComponents } from '@carlinacms/sveltekit/admin/screens';
import { bookingAdminScreenComponents } from '@carlinacms/module-booking/admin-screens';
import { calendarAdminScreenComponents } from '@carlinacms/module-calendar/admin-screens';
import { consentAdminScreenComponents } from '@carlinacms/module-consent/admin-screens';
import { crmAdminScreenComponents } from '@carlinacms/module-crm/admin-screens';

/**
 * The components of the screens the selected contributions mount. This file
 * reaches the browser: each component loads only when its screen opens.
 */
export const selectedAdminScreenComponents: AdminScreenComponents = {
  ...bookingAdminScreenComponents,
  ...calendarAdminScreenComponents,
  ...consentAdminScreenComponents,
  ...crmAdminScreenComponents
};
