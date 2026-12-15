import type { RequestHandler } from './$types';
import { openCodeDiscoveryResponse } from '@carlinacms/sveltekit/server/discovery';
import { northstarSiteDefinition } from '$lib/site/definition';

export const GET: RequestHandler = () =>
  openCodeDiscoveryResponse(northstarSiteDefinition);
