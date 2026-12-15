import { createAuthClient } from 'better-auth/svelte';
import { adminClient, twoFactorClient } from 'better-auth/client/plugins';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';

export const authClient = createAuthClient({
  plugins: [
    adminClient(),
    twoFactorClient({ twoFactorPage: '/admin/two-factor' }),
    oauthProviderClient()
  ]
});
