import type { RequestHandler } from './$types';
import { handleRobotsTxt } from '@carlinacms/sveltekit/server/seo-routes';
import '$lib/site/application';
import { staticTier } from '$lib/site/server/tier';

export const prerender = staticTier;

export const GET: RequestHandler = () => handleRobotsTxt();
