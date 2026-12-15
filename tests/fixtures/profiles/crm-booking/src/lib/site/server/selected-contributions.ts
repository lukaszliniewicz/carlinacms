import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';
import { bookingContribution } from '@carlinacms/module-booking/server/contribution';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import { dataSubjectRetentionContribution } from '@carlinacms/sveltekit/server/data-subject-retention-contribution';

/**
 * Written by `carlinacms create` and `carlinacms add` from the recipes in
 * package.json (carlinacms.recipes). Data subject retention participants run
 * in list order and CRM finalizes the identity family, so it comes last.
 */
export const selectedContributions = [
  dataSubjectRetentionContribution(),
  bookingContribution(),
  crmContribution()
] as const satisfies readonly SiteContribution<unknown, unknown>[];
