import type { RequestHandler } from './$types';
import { serveMediaVariant } from '@carlinacms/media/server/routes';
import '$lib/site/application';

export const GET: RequestHandler = serveMediaVariant;
