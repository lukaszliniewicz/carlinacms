import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The person decides what a connected app may do, not the app's request. This
// suite signs a client in through the real provider: the client registers and
// asks for little, the person grants more, an administrator changes the grant
// later, and the client keeps working on renewed tokens throughout.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const origin = 'http://127.0.0.1:5173';
const resource = `${origin}/api/mcp`;
const redirectUri = 'http://127.0.0.1:7777/callback';
const ownerPassword = 'owner-test-password-000001';

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'oauth-permissions.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
  );
  const configured = value?.trim();
  if (!configured) throw refusal;
  try {
    const target = new URL(configured);
    const host = target.hostname.replace(/^\[|\]$/gu, '');
    const databaseName = decodeURIComponent(
      target.pathname.replace(/^\/+/u, '')
    );
    if (
      ['mysql:', 'mariadb:'].includes(target.protocol) &&
      ['127.0.0.1', 'localhost', '::1'].includes(host) &&
      target.username !== '' &&
      /^[A-Za-z0-9_]+$/u.test(databaseName) &&
      /(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
    )
      return configured;
  } catch {
    // Refuse an unparsable URL without echoing it: it carries the password.
  }
  throw refusal;
}

const testDatabaseUrl = disposableDatabaseUrl(
  process.env.MIGRATION_TEST_DATABASE_URL
);
process.env.DATABASE_URL = testDatabaseUrl;
process.env.ORIGIN = origin;
process.env.BETTER_AUTH_SECRET =
  'oauth-permissions-test-secret-0123456789abcdef';

type Auth = ReturnType<
  (typeof import('@carlinacms/sveltekit/server/auth'))['createCmsAuth']
>;
type Tokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
};

let pool: Pool;
let auth: Auth;
let cookie = '';

const form = (route: string, body: Record<string, string>) =>
  auth.handler(
    new Request(`${origin}/api/auth${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin
      },
      body: new URLSearchParams(body)
    })
  );

const json = (route: string, body: unknown, headers = {}) =>
  auth.handler(
    new Request(`${origin}/api/auth${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, ...headers },
      body: JSON.stringify(body)
    })
  );

/** Registers a client the way an agent app does, without signing in. */
async function registerClient(scope?: string): Promise<string> {
  const response = await json('/oauth2/register', {
    client_name: 'Test agent',
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...(scope ? { scope } : {})
  });
  const client = (await response.json()) as { client_id: string };
  expect(client.client_id, JSON.stringify(client)).toBeTruthy();
  return client.client_id;
}

/** Opens the authorisation address in the signed-in person's browser. */
async function authorise(
  clientId: string,
  scope: string | undefined,
  extra: Record<string, string> = {}
) {
  const verifier = randomBytes(32).toString('base64url');
  const response = await auth.handler(
    new Request(
      `${origin}/api/auth/oauth2/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        state: 'state-1',
        code_challenge: createHash('sha256')
          .update(verifier)
          .digest('base64url'),
        code_challenge_method: 'S256',
        resource,
        ...(scope === undefined ? {} : { scope }),
        ...extra
      })}`,
      { headers: { cookie, accept: 'text/html' } }
    )
  );
  return {
    verifier,
    location: new URL(response.headers.get('location') ?? '', origin)
  };
}

/** Answers the consent screen; `own` is a site's own, unaware screen. */
async function consent(
  page: URL,
  scopes: readonly string[],
  screen: 'platform' | 'own' = 'platform'
): Promise<URL> {
  const response = await json(
    '/oauth2/consent',
    {
      accept: true,
      scope: scopes.join(' '),
      oauth_query: page.search.slice(1)
    },
    {
      cookie,
      ...(screen === 'platform' ? { 'x-carlina-person-chose-scopes': '1' } : {})
    }
  );
  const body = (await response.json()) as { url?: string };
  expect(body.url, JSON.stringify(body)).toBeTruthy();
  return new URL(body.url!);
}

async function exchange(
  clientId: string,
  callback: URL,
  verifier: string
): Promise<Tokens> {
  const response = await form('/oauth2/token', {
    grant_type: 'authorization_code',
    client_id: clientId,
    code: callback.searchParams.get('code') ?? '',
    redirect_uri: redirectUri,
    code_verifier: verifier,
    resource
  });
  const tokens = (await response.json()) as Tokens;
  expect(response.status, JSON.stringify(tokens)).toBe(200);
  return tokens;
}

async function renew(clientId: string, tokens: Tokens): Promise<Tokens> {
  const response = await form('/oauth2/token', {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: tokens.refresh_token,
    // As some apps do, name the scopes the last token had.
    scope: tokens.scope,
    resource
  });
  const renewed = (await response.json()) as Tokens;
  expect(response.status, JSON.stringify(renewed)).toBe(200);
  return renewed;
}

async function access(tokens: Tokens): Promise<string[] | number> {
  const { authenticateApiRequest } =
    await import('@carlinacms/sveltekit/server/api/auth');
  const result = await authenticateApiRequest(
    new Request(resource, {
      headers: { authorization: `Bearer ${tokens.access_token}` }
    }),
    '203.0.113.9'
  );
  return result.ok
    ? [...result.credential.scopes].sort()
    : result.response.status;
}

async function changePermissions(
  clientId: string,
  scopes: readonly string[],
  userId = 'owner'
) {
  const { updateOAuthGrant } =
    await import('@carlinacms/sveltekit/server/operations');
  const [rows] = await pool.query(
    'SELECT id FROM oauth_consent WHERE client_id = ?',
    [clientId]
  );
  // Token times count whole seconds, so let the one the token was issued in end.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  return updateOAuthGrant(
    { id: (rows as Array<{ id: string }>)[0]!.id, scopes },
    {
      userId,
      isAdmin: true,
      canPublish: true,
      ipAddress: '203.0.113.9',
      surface: 'admin'
    }
  );
}

/** As if the permissions had last changed in the second the token was issued. */
async function changedInSecondOf(clientId: string, tokens: Tokens) {
  const { iat } = JSON.parse(
    Buffer.from(tokens.access_token.split('.')[1]!, 'base64url').toString()
  ) as { iat: number };
  await pool.query(
    `UPDATE oauth_consent
     SET updated_at = TIMESTAMPADD(SECOND, ?, '1970-01-01 00:00:00')
     WHERE client_id = ?`,
    [iat, clientId]
  );
}

beforeAll(async () => {
  const target = new URL(testDatabaseUrl);
  pool = createPool({
    host: target.hostname.replace(/^\[|\]$/gu, ''),
    port: Number(target.port || 3306),
    user: decodeURIComponent(target.username),
    password: decodeURIComponent(target.password),
    database: decodeURIComponent(target.pathname.replace(/^\/+/u, ''))
  });
  const [tables] = await pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if ((tables as unknown[]).length > 0)
    throw new Error(
      'oauth-permissions.test requires a fresh empty schema; it refuses one that has tables.'
    );
  await migrate(drizzle({ client: pool }), {
    migrationsFolder: path.join(repositoryRoot, 'apps/reference-site/drizzle')
  });

  const { createCmsAuth } = await import('@carlinacms/sveltekit/server/auth');
  const { configureCmsAuth } =
    await import('@carlinacms/sveltekit/server/auth-context');
  const { northstarCmsApplication } =
    await import('../../apps/reference-site/src/lib/site/application');
  auth = createCmsAuth(northstarCmsApplication.site);
  configureCmsAuth(auth);

  const { password } = await auth.$context;
  for (const id of ['owner', 'colleague'])
    await pool.query(
      `INSERT INTO user (id, name, email, email_verified, role, created_at, updated_at)
       VALUES (?, ?, ?, 1, 'admin', NOW(3), NOW(3))`,
      [id, id, `${id}@example.test`]
    );
  await pool.query(
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ('account-1', 'owner', 'credential', 'owner', ?, NOW(3), NOW(3))`,
    [await password.hash(ownerPassword)]
  );
  const signIn = await json('/sign-in/email', {
    email: 'owner@example.test',
    password: ownerPassword
  });
  expect(signIn.status).toBe(200);
  cookie = signIn.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .join('; ');
});

afterAll(async () => {
  await pool?.end();
});

describe('permissions of a connected app', () => {
  it('lets the person grant what the app did not ask for, and change it later', async () => {
    // As an app with a fixed scope list does: it registers for it too.
    const pinned = 'content:read content:write booking:read offline_access';
    const clientId = await registerClient(pinned);
    const first = await authorise(clientId, pinned);
    expect(first.location.pathname).toBe('/admin/oauth/consent');
    const offered = first.location.searchParams.get('scope')!.split(' ');
    expect(offered).toContain('content:publish');
    expect(offered).toContain('payments:refund');
    expect(first.location.searchParams.get('carlina_asked_scope')).toBe(pinned);

    const chosen = ['content:read', 'content:write', 'offline_access'];
    const issued = await exchange(
      clientId,
      await consent(first.location, chosen),
      first.verifier
    );
    expect(issued.scope.split(' ').sort()).toEqual([...chosen].sort());
    expect(issued.expires_in).toBe(3600);
    expect(await access(issued)).toEqual(['content:read', 'content:write']);

    // Adding a permission: the token from before is refused, so the app renews
    // it, and the new one is short-lived because it can publish.
    const added = await changePermissions(clientId, [
      'content:read',
      'content:write',
      'content:publish'
    ]);
    expect(added).toMatchObject({ ok: true, code: 'agent.consent_updated' });
    expect(await access(issued)).toBe(401);
    await changedInSecondOf(clientId, issued);
    expect(await access(issued)).toBe(401);
    const publishing = await renew(clientId, issued);
    expect(publishing.scope.split(' ')).toContain('content:publish');
    expect(publishing.expires_in).toBe(900);
    await changedInSecondOf(clientId, publishing);
    expect(await access(publishing)).toEqual([
      'content:publish',
      'content:read',
      'content:write'
    ]);

    // Taking one away needs no new token and works on the next request.
    await changePermissions(clientId, ['content:read']);
    expect(await access(publishing)).toEqual(['content:read']);
    const reading = await renew(clientId, publishing);
    expect(reading.expires_in).toBe(3600);
    expect(await access(reading)).toEqual(['content:read']);

    const [events] = await pool.query(
      `SELECT payload FROM audit_events WHERE action = 'oauth-consent.update' ORDER BY created_at`
    );
    const payloads = (events as Array<{ payload: unknown }>).map((event) =>
      typeof event.payload === 'string'
        ? JSON.parse(event.payload)
        : event.payload
    );
    expect(payloads).toMatchObject([
      { added: ['content:publish'], removed: [] },
      { added: [], removed: ['content:write', 'content:publish'] }
    ]);
  });

  it('keeps what the person chose when the app signs in again for no more', async () => {
    const clientId = await registerClient();
    const first = await authorise(clientId, 'content:read');
    const chosen = ['content:read', 'site:read', 'offline_access'];
    await consent(first.location, chosen);

    const again = await authorise(clientId, 'content:read');
    expect(again.location.origin).toBe('http://127.0.0.1:7777');
    const tokens = await exchange(clientId, again.location, again.verifier);
    expect(tokens.scope.split(' ').sort()).toEqual([...chosen].sort());

    // Asking for more, or insisting on it, opens the screen again.
    for (const next of [
      await authorise(clientId, 'content:read crm:read'),
      await authorise(clientId, 'content:read', { prompt: 'consent' })
    ])
      expect(next.location.pathname).toBe('/admin/oauth/consent');
  });

  it('lets only the person who connected an app add permissions to it', async () => {
    const clientId = await registerClient();
    const { location } = await authorise(clientId, 'content:read site:read');
    await consent(location, ['content:read', 'site:read']);
    expect(
      await changePermissions(
        clientId,
        ['content:read', 'site:read', 'crm:read'],
        'colleague'
      )
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await changePermissions(clientId, ['content:read'], 'colleague')
    ).toMatchObject({ ok: true, data: { scopes: ['content:read'] } });
    expect(await changePermissions(clientId, [])).toMatchObject({
      ok: false,
      status: 400
    });
  });

  it("holds a site's own screen to what the app asked for", async () => {
    const clientId = await registerClient();
    const { location, verifier } = await authorise(clientId, 'content:read');
    // The screen ticks everything the request lists, as one did before.
    const everything = location.searchParams.get('scope')!.split(' ');
    const tokens = await exchange(
      clientId,
      await consent(location, everything, 'own'),
      verifier
    );
    expect(tokens.scope).toBe('content:read');
  });

  it('never brings back a permission from a second consent row', async () => {
    const clientId = await registerClient();
    const { location } = await authorise(clientId, 'content:read');
    await consent(location, ['content:read']);
    // What two approvals at the same moment leave, one of them narrowed since.
    await pool.query(
      `INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
       SELECT 'stale-row', client_id, user_id, '["content:read","crm:read"]',
              created_at, updated_at
       FROM oauth_consent WHERE client_id = ?`,
      [clientId]
    );
    const { listAgentCredentials, updateOAuthGrant } =
      await import('@carlinacms/sveltekit/server/operations');
    // The screen starts from what both rows grant, so saving adds nothing.
    const listed = await listAgentCredentials();
    expect(
      listed.ok &&
        listed.data.oauthConsents
          .filter((grant) => grant.clientId === clientId)
          .map((grant) => grant.scopes)
    ).toEqual([['content:read'], ['content:read']]);
    const colleague = {
      userId: 'colleague',
      isAdmin: true,
      canPublish: true,
      ipAddress: '203.0.113.9',
      surface: 'admin'
    } as const;
    expect(
      await updateOAuthGrant(
        { id: 'stale-row', scopes: ['content:read', 'crm:read'] },
        colleague
      )
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await updateOAuthGrant(
        { id: 'stale-row', scopes: ['content:read'] },
        colleague
      )
    ).toMatchObject({ ok: true, data: { scopes: ['content:read'] } });
    const [rows] = await pool.query(
      'SELECT CAST(scopes AS CHAR) AS scopes FROM oauth_consent WHERE client_id = ?',
      [clientId]
    );
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('crm:read');
  });

  it('leaves an app that skips consent alone', async () => {
    const clientId = await registerClient();
    const { location } = await authorise(clientId, 'content:read');
    await consent(location, ['content:read']);
    await pool.query(
      'UPDATE oauth_client SET skip_consent = 1 WHERE client_id = ?',
      [clientId]
    );
    expect(
      await changePermissions(clientId, ['content:read', 'crm:read'])
    ).toMatchObject({ ok: false, code: 'agent.trusted_app_fixed' });
  });

  it('still refuses a scope the site does not know', async () => {
    const clientId = await registerClient();
    const { location } = await authorise(clientId, 'content:read openid');
    expect(location.searchParams.get('error')).toBe('invalid_scope');
  });
});
