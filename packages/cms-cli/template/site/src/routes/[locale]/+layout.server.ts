import { PUBLIC_SITE_URL } from '$app/env/public';
import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import {
  getLocaleMessages,
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  getNavigation,
  getPage,
  getSettings
} from '@carlinacms/sveltekit/server/content/repository';
import {
  readPublicSitePresentation,
  readSitePresentation
} from '@carlinacms/sveltekit/server/presentation-service';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';
import '#lib/site/application.ts';
import { staticTier } from '#lib/site/server/tier.ts';

export const prerender = staticTier;

export const load: LayoutServerLoad = async ({ params, locals }) => {
  const [locales, configuration] = await Promise.all([
    getSiteLocales(),
    getSiteConfiguration()
  ]);
  const siteLocale = locales.find(
    (candidate) => candidate.code === params.locale
  );
  if (!siteLocale) error(404, 'Language not found.');
  const locale = siteLocale.code;
  const [navigation, settings, messages, homes, presentation] =
    await Promise.all([
      getNavigation(locale),
      getSettings(locale),
      getLocaleMessages(locale),
      Promise.all(
        locales
          .filter(({ code, status }) => code !== locale && status === 'active')
          .map(async ({ code }) =>
            (await getPage(code, { slug: '' })) ? [code] : []
          )
      ),
      locals.user
        ? readSitePresentation(locale)
        : readPublicSitePresentation(locale)
    ]);
  const data = {
    locale,
    siteLocale,
    locales,
    // The other languages with a published home page, for the header's links.
    homeLocales: homes.flat(),
    primaryLocale: configuration.primaryLocale,
    translationReviewPolicy: configuration.translationReviewPolicy,
    navigation,
    settings,
    messages,
    presentation,
    siteUrl: PUBLIC_SITE_URL,
    // A static site has no editor to sign in to.
    staticTier,
    user: locals.user
  };
  return locals.user ? data : projectAnonymousPublicData(data);
};
