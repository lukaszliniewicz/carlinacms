import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/public';
import { handleRobotsTxt } from '@carlinacms/sveltekit/server/seo-routes';
import '$lib/site/application';
import { staticTier } from '$lib/site/server/tier';

export const prerender = staticTier;

export const GET: RequestHandler = () => handleRobotsTxt(env.PUBLIC_SITE_URL);
