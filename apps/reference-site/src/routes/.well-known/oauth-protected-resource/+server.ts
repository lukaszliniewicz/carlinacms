import type { RequestHandler } from './$types';
import { protectedResourceDiscoveryResponse } from '@carlinacms/sveltekit/server/discovery';
import { northstarSiteDefinition } from '$lib/site/definition';

export const GET: RequestHandler = () =>
  protectedResourceDiscoveryResponse(northstarSiteDefinition);
