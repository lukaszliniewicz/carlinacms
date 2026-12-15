import type { CmsModule } from '@carlinacms/core/cms-registry';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). This list reaches the browser.
 */
export const selectedCmsModules = [
  consentCmsModule,
  crmCmsModule
] as const satisfies readonly CmsModule[];
