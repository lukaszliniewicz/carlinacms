import { createAuthClient } from 'better-auth/client';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { getConfiguredCmsAuth } from '@carlinacms/sveltekit/server/auth-context';
import { agentResource, configuredOrigin } from '../oauth-resource-config';

function createResourceClient() {
  return createAuthClient({
    baseURL: configuredOrigin(),
    plugins: [oauthProviderResourceClient(getConfiguredCmsAuth())]
  });
}

let resourceClient: ReturnType<typeof createResourceClient> | undefined;

function getResourceClient() {
  resourceClient ??= createResourceClient();
  return resourceClient;
}

export async function verifyAgentAccessToken(token: string) {
  return getResourceClient().verifyAccessToken(token, {
    verifyOptions: { audience: agentResource() }
  });
}
