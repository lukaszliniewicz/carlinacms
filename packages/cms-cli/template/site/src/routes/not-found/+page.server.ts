import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { siteDefinition } from '#lib/site/definition.ts';
import { localeChoices } from '#lib/site/server/locale-choices.ts';
import { staticTier } from '#lib/site/server/tier.ts';

// A static host answers an address it has no file for with build/404.html,
// which scripts/static-output.ts writes from this page. A server answers
// such an address with the error page, so on the full tier this route is
// itself not found.
export const prerender = staticTier;
export const csr = false;

export const load: PageServerLoad = () => {
  if (!staticTier) error(404, 'Not Found');
  return { siteName: siteDefinition.name, locales: localeChoices() };
};
