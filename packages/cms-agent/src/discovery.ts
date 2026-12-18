import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { agentResource } from '@carlinacms/sveltekit/server/oauth-resource-config';
import { protectedResourceMetadata } from '@carlinacms/agent/mcp-config';

const publicDiscoveryHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=300'
};

export function protectedResourceDiscoveryResponse(site: SiteDefinition) {
  return Response.json(protectedResourceMetadata(site.agent), {
    headers: publicDiscoveryHeaders
  });
}

export function openCodeDiscoveryResponse(site: SiteDefinition) {
  return Response.json(
    {
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        [site.agent.toolPrefix]: {
          type: 'remote',
          url: agentResource(),
          enabled: true
        }
      }
    },
    { headers: publicDiscoveryHeaders }
  );
}
