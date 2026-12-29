import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: undefined as Row | undefined,
  grant: undefined as Row | undefined,
  token: {} as Row
}));

vi.mock('@carlinacms/sveltekit/server/api/oauth-resource', () => ({
  verifyAgentAccessToken: async () => state.token
}));

vi.mock('@carlinacms/sveltekit/server/db', async () => {
  const schema =
    await import('@carlinacms/sveltekit/server/db/auth-schema.generated');
  const select = () => {
    let row: Row | undefined;
    const builder = {
      from(table: unknown) {
        row = table === schema.user ? state.user : state.grant;
        return builder;
      },
      leftJoin: () => builder,
      where: () => builder,
      limit: async () => (row ? [row] : [])
    };
    return builder;
  };
  // No app password matches the bearer token, so OAuth is tried next.
  const noAppPassword = {
    select: () => {
      const builder = {
        from: () => builder,
        where: () => builder,
        limit: () => builder,
        for: async () => []
      };
      return builder;
    }
  };
  return {
    db: {
      select,
      transaction: (run: (tx: typeof noAppPassword) => unknown) =>
        run(noAppPassword)
    }
  };
});

import { authenticateApiRequest } from '@carlinacms/sveltekit/server/api/auth';

const request = () =>
  new Request('https://example.test/api/mcp', {
    headers: { authorization: 'Bearer header.payload.signature' }
  });

describe('OAuth access after a grant is revoked', () => {
  const now = Math.floor(Date.now() / 1000);
  const consentedAt = new Date((now - 600) * 1000);

  beforeEach(() => {
    state.token = {
      sub: 'admin-user-1',
      azp: 'client-1',
      scope: 'content:read content:write',
      iat: now - 60,
      exp: now + 900
    };
    state.user = {
      id: 'admin-user-1',
      name: 'Admin',
      role: 'admin',
      banned: false,
      banExpires: null
    };
    state.grant = {
      disabled: false,
      skipConsent: null,
      consentId: 'consent-1',
      consentScopes: ['openid', 'content:read', 'content:write'],
      consentCreatedAt: consentedAt
    };
  });

  it('accepts a token while the consent stands', async () => {
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(true);
  });

  it('refuses a still-valid token once the consent is revoked', async () => {
    state.grant = { disabled: false, skipConsent: null, consentId: null };
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it('refuses a token whose client is disabled or gone', async () => {
    state.grant = { disabled: true, skipConsent: null, consentId: 'consent-1' };
    expect((await authenticateApiRequest(request(), '203.0.113.9')).ok).toBe(
      false
    );
    state.grant = undefined;
    expect((await authenticateApiRequest(request(), '203.0.113.9')).ok).toBe(
      false
    );
  });

  it('refuses a token from a revoked grant after the person authorises again', async () => {
    // The new consent was created after this token was issued.
    state.grant = {
      ...state.grant,
      consentId: 'consent-2',
      consentCreatedAt: new Date((now - 10) * 1000)
    };
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(false);
  });

  it('honours only the scopes the consent still grants', async () => {
    state.grant = {
      ...state.grant,
      consentScopes: '["openid","content:read"]'
    };
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.credential.scopes).toEqual(['content:read']);
  });

  it('has the client renew a token issued before permissions were added', async () => {
    state.grant = {
      ...state.grant,
      consentScopes: ['content:read', 'content:write', 'booking:read'],
      consentUpdatedAt: new Date((now - 10) * 1000)
    };
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);

    // The renewed token stands, even when the client asked for less of it.
    state.token.iat = now - 5;
    const renewed = await authenticateApiRequest(request(), '203.0.113.9');
    expect(renewed.ok).toBe(true);
    if (renewed.ok)
      expect(renewed.credential.scopes).toEqual([
        'content:read',
        'content:write'
      ]);
  });

  it('keeps a token when the added permission is beyond the person', async () => {
    state.user = { ...state.user, role: 'editor' };
    state.grant = {
      ...state.grant,
      consentScopes: ['content:read', 'content:write', 'booking:read'],
      consentUpdatedAt: new Date((now - 10) * 1000)
    };
    expect((await authenticateApiRequest(request(), '203.0.113.9')).ok).toBe(
      true
    );
  });

  it('refuses a consent-bound token that carries no issue time', async () => {
    delete state.token.iat;
    expect((await authenticateApiRequest(request(), '203.0.113.9')).ok).toBe(
      false
    );
  });

  it('accepts a trusted client that skips consent', async () => {
    state.grant = { disabled: false, skipConsent: true, consentId: null };
    const result = await authenticateApiRequest(request(), '203.0.113.9');
    expect(result.ok).toBe(true);
  });
});
