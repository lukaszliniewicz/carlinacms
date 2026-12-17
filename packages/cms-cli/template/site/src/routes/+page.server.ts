import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { preferredLocale } from '@carlinacms/sveltekit/server/locale';
import '$lib/site/application';
import { siteDefinition } from '$lib/site/definition';
import { localeCookieName } from '$lib/site/locale-cookie';
import { staticTier } from '$lib/site/server/tier';

// The static tier writes `/` as a page that chooses the language in the
// browser; the full tier redirects on the server.
export const prerender = staticTier;
export const csr = false;

export const load: PageServerLoad = async ({ request, cookies }) => {
  if (staticTier) {
    return {
      siteName: siteDefinition.name,
      primaryLocale: siteDefinition.localization.primaryLocale,
      locales: [...siteDefinition.localization.locales]
        .filter((locale) => locale.status === 'active')
        .sort((left, right) => left.sortOrder - right.sortOrder)
        .map(({ code, nativeName, englishName }) => ({
          code,
          nativeName,
          englishName
        })),
      cookieName: localeCookieName
    };
  }
  const locale = preferredLocale(
    cookies.get(localeCookieName),
    request.headers.get('accept-language')
  );
  redirect(307, `/${locale}`);
};
