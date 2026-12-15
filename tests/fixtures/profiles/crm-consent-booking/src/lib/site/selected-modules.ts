import type { CmsModule } from '@carlinacms/core/cms-registry';
import { altchaCmsModule } from '@carlinacms/integration-altcha/definition';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). This list reaches the browser.
 */
export const selectedCmsModules = [
  altchaCmsModule,
  bookingCmsModule,
  consentCmsModule,
  crmCmsModule
] as const satisfies readonly CmsModule[];
