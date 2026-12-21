import type { RequestHandler } from './$types';
import { protectedResourceDiscoveryResponse } from '@carlinacms/agent/discovery';
import { siteDefinition } from '#lib/site/definition.ts';

export const GET: RequestHandler = () =>
  protectedResourceDiscoveryResponse(siteDefinition);
