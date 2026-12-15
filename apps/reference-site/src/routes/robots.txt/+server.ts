import type { RequestHandler } from './$types';
import { handleRobotsTxt } from '@carlinacms/sveltekit/server/seo-routes';
import '$lib/site/application';

export const GET: RequestHandler = () => handleRobotsTxt();
