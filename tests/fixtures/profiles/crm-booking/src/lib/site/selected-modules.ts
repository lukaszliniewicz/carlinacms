import type { CmsModule } from '@carlinacms/core/cms-registry';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). This list reaches the browser.
 */
export const selectedCmsModules = [
  bookingCmsModule,
  crmCmsModule
] as const satisfies readonly CmsModule[];
