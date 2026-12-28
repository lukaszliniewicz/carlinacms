import { describe, expect, it } from 'vitest';
import { createMcpEndpoint } from '@carlinacms/agent/mcp-endpoint';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { configuredOrigin } from '@carlinacms/sveltekit/server/oauth-resource-config';

const appPasswordHeader = 'X-Northstar-App-Password';

type PreflightEvent = Parameters<
  ReturnType<typeof createMcpEndpoint>['OPTIONS']
>[0];

function preflight(origin: string | null) {
  const headers = new Headers();
  if (origin) headers.set('origin', origin);
  const event = {
    request: new Request('https://example.test/api/mcp', {
      method: 'OPTIONS',
      headers
    }),
    getClientAddress: () => '127.0.0.1'
  } as unknown as PreflightEvent;
  return createMcpEndpoint({
    handler: { fetch: async () => new Response(null) },
    appPasswordHeader
  }).OPTIONS(event);
}

describe('the MCP endpoint CORS preflight', () => {
  it('allows every header a browser client sends, the routing headers included', () => {
    const origin = configuredOrigin();
    const response = preflight(origin);
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    expect(response.headers.get('access-control-allow-methods')).toBe(
      'GET, POST, DELETE, OPTIONS'
    );
    // A wildcard in this header does not cover a browser's request, so every
    // header the SDK sends is named.
    expect(response.headers.get('access-control-allow-headers')).toBe(
      [
        'Authorization',
        'Content-Type',
        'Accept',
        'MCP-Protocol-Version',
        'MCP-Session-Id',
        'Last-Event-ID',
        'Mcp-Method',
        'Mcp-Name',
        appPasswordHeader
      ].join(', ')
    );
  });

  it('refuses a preflight from an origin that is not allowed', async () => {
    const response = preflight('https://not-allowed.example.test');
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'forbidden_origin' }
    });
  });
});

describe('the MCP endpoint sign-in challenge', () => {
  it('asks for every scope, because consent can only grant what was asked for', async () => {
    const event = {
      request: new Request('https://example.test/api/mcp', { method: 'POST' }),
      getClientAddress: () => '127.0.0.1'
    } as unknown as Parameters<ReturnType<typeof createMcpEndpoint>['POST']>[0];
    const response = await createMcpEndpoint({
      handler: { fetch: async () => new Response(null) },
      appPasswordHeader
    }).POST(event);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      `scope="${API_SCOPES.join(' ')}"`
    );
  });
});
