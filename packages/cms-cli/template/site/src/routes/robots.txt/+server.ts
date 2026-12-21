import type { RequestHandler } from './$types';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { handleRobotsTxt } from '@carlinacms/sveltekit/server/seo-routes';
import '#lib/site/application.ts';
import { staticTier } from '#lib/site/server/tier.ts';

export const prerender = staticTier;

export const GET: RequestHandler = () => handleRobotsTxt(PUBLIC_SITE_URL);
