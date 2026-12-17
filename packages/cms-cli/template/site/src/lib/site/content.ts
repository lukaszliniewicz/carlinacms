import { creatablePageKinds } from '@carlinacms/sveltekit/server/content/page-kinds';
import {
  parseSiteContent,
  siteContentLookups
} from '@carlinacms/sveltekit/server/content/site-content';
import media from '../../../content/media.json' with { type: 'json' };
import navigation from '../../../content/navigation.json' with { type: 'json' };
import pages from '../../../content/pages.json' with { type: 'json' };
import redirects from '../../../content/redirects.json' with { type: 'json' };
import settings from '../../../content/settings.json' with { type: 'json' };
import { siteDefinition } from './definition';
import { siteCmsRegistry } from './registry';

/**
 * The site's content lives in `content/*.json` (see `docs/content.md`). It is
 * the static build's source, the development fallback and the full tier's
 * seed. Invalid content fails the build and `pnpm content:verify` with the
 * file, path and reason of every problem.
 */
export const siteContent = parseSiteContent(
  { pages, navigation, settings, redirects, media },
  {
    idPrefix: '__SITE_SEED_PREFIX__',
    locales: siteDefinition.localization.locales.map((locale) => locale.code),
    primaryLocale: siteDefinition.localization.primaryLocale,
    pageKinds: creatablePageKinds(siteCmsRegistry).map((entry) => entry.kind),
    siteName: siteDefinition.name,
    defaultSocialImage: '/mark.svg'
  }
);

export const { pageByKind, pageBySlug } = siteContentLookups(siteContent);
