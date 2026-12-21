import type { RequestHandler } from './$types';
import { serveSocialImage } from '@carlinacms/media/server/routes';
import '#lib/site/application.ts';

export const GET: RequestHandler = serveSocialImage;
