import type { SiteContribution } from '@carlinacms/sveltekit/server/composition';

/**
 * Creation overlays list the server-only contributions the site composes
 * here. Order matters where contributions add to one collection: data subject
 * retention participants, for example, run in list order.
 */
export const selectedContributions =
  [] as const satisfies readonly SiteContribution<unknown, unknown>[];
