import { describe, expect, it, vi } from 'vitest';

const { metadata } = vi.hoisted(() => ({
  metadata: vi.fn(async (_request: Request) => new Response('metadata'))
}));
vi.mock('@carlinacms/sveltekit/server/discovery', () => ({
  createAuthorizationServerMetadataHandler: () => metadata
}));
vi.mock('$lib/site/server/auth', () => ({ auth: {} }));

import { GET as rootMetadata } from '../../apps/reference-site/src/routes/.well-known/oauth-authorization-server/+server';
import { GET as nestedMetadata } from '../../apps/reference-site/src/routes/.well-known/oauth-authorization-server/api/auth/+server';

describe('OAuth discovery route mounts', () => {
  const mounts = [
    (request: Request) =>
      rootMetadata({ request } as Parameters<typeof rootMetadata>[0]),
    (request: Request) =>
      nestedMetadata({ request } as Parameters<typeof nestedMetadata>[0])
  ];
  it.each(mounts)('passes the Request to the provider', async (handler) => {
    const request = new Request(
      'https://example.test/.well-known/oauth-authorization-server'
    );
    // Only the request field is consumed by this thin SvelteKit mount.
    expect(await (await handler(request)).text()).toBe('metadata');
    expect(metadata).toHaveBeenLastCalledWith(request);
  });
});
