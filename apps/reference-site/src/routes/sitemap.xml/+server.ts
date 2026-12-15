import type { RequestHandler } from './$types';
import { handleSitemapXml } from '@carlinacms/sveltekit/server/seo-routes';
import '$lib/site/application';

export const GET: RequestHandler = () => handleSitemapXml();
