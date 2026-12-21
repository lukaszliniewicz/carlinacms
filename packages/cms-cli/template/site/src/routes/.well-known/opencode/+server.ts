import type { RequestHandler } from './$types';
import { openCodeDiscoveryResponse } from '@carlinacms/agent/discovery';
import { siteDefinition } from '#lib/site/definition.ts';

export const GET: RequestHandler = () =>
  openCodeDiscoveryResponse(siteDefinition);
