import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). Data subject retention participants run
 * in list order and CRM finalizes the identity family, so it comes last.
 */
export const selectedContributions = [
  crmContribution()
] as const satisfies readonly SiteContribution<unknown, unknown>[];
