import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  mcpResource,
  protectedResourceMetadata
} from '@carlinacms/sveltekit/server/api/mcp-config';

const publicDiscoveryHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=300'
};

export function createAuthorizationServerMetadataHandler(auth: unknown) {
  const metadata = oauthProviderAuthServerMetadata(
    auth as Parameters<typeof oauthProviderAuthServerMetadata>[0],
    { headers: publicDiscoveryHeaders }
  );
  return (request: Request) => metadata(request);
}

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
          url: mcpResource(),
          enabled: true
        }
      }
    },
    { headers: publicDiscoveryHeaders }
  );
}
