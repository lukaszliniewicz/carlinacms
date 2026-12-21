import type { RequestHandler } from './$types';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { handleSitemapXml } from '@carlinacms/sveltekit/server/seo-routes';
import '#lib/site/application.ts';
import { staticTier } from '#lib/site/server/tier.ts';

export const prerender = staticTier;

export const GET: RequestHandler = () =>
  handleSitemapXml(undefined, { siteUrl: PUBLIC_SITE_URL });
