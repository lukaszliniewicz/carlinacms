import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';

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
