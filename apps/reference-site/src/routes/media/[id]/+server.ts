import type { RequestHandler } from './$types';
import { serveOriginalMedia } from '@carlinacms/media/server/routes';
import '#lib/site/application.ts';

export const GET: RequestHandler = serveOriginalMedia;
