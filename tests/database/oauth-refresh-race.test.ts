import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// GHSA-392p-2q2v-4372: concurrent refreshes of one token could each mint a
// valid replacement. Better Auth 1.7 consumes the presented refresh token
// atomically, so one request rotates it and the other is refused. This suite
// drives the real provider against MariaDB with two simultaneous requests and
// counts the replacement rows.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);
const referenceOrigin = 'http://127.0.0.1:5173';
const agentResource = `${referenceOrigin}/api/mcp`;
const clientId = 'refresh-race-client-000000000001';
const refreshToken = 'refresh-race-token-000000000000001';

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'oauth-refresh-race.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
process.env.ORIGIN = referenceOrigin;
process.env.BETTER_AUTH_SECRET =
  'oauth-refresh-race-test-secret-0123456789abcdef';

const hashedToken = createHash('sha256')
  .update(refreshToken)
  .digest('base64url');

let pool: Pool;

beforeAll(async () => {
  const target = new URL(testDatabaseUrl);
  pool = createPool({
    host: target.hostname.replace(/^\[|\]$/gu, ''),
    port: Number(target.port || 3306),
    user: decodeURIComponent(target.username),
    password: decodeURIComponent(target.password),
    database: decodeURIComponent(target.pathname.replace(/^\/+/u, '')),
    multipleStatements: false
  });

  const [tables] = await pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  const tableRows = tables as unknown as Array<{ table_name: string }>;
  if (tableRows.length > 0) {
    throw new Error(
      'oauth-refresh-race.test requires a fresh empty schema; it refuses one that has tables.'
    );
  }

  await migrate(drizzle({ client: pool }), { migrationsFolder });

  await pool.query(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
     VALUES ('user-1', 'Editor', 'editor@example.test', 1, NOW(3), NOW(3))`
  );
  await pool.query(
    `INSERT INTO oauth_client
       (id, client_id, disabled, skip_consent, redirect_uris, grant_types,
        response_types, token_endpoint_auth_method, application_type, scopes,
        require_pkce, created_at, updated_at, name)
     VALUES ('client-1', ?, 0, 1, '["http://127.0.0.1:7777/callback"]',
       '["authorization_code","refresh_token"]', '["code"]', 'none',
       'native', '["content:read","offline_access"]', 1, NOW(3), NOW(3),
       'Race client')`,
    [clientId]
  );
  await pool.query(
    `INSERT INTO oauth_refresh_token
       (id, token, client_id, session_id, user_id, resources, expires_at,
        created_at, scopes)
     VALUES ('refresh-1', ?, ?, NULL, 'user-1', ?, NOW(3) + INTERVAL 30 DAY,
       NOW(3), '["content:read","offline_access"]')`,
    [hashedToken, clientId, JSON.stringify([agentResource])]
  );
});

afterAll(async () => {
  await pool?.end();
});

describe('the OAuth refresh-token race', () => {
  it('rotates a refresh token at most once under two concurrent requests', async () => {
    const { createCmsAuth } = await import('@carlinacms/sveltekit/server/auth');
    const { northstarSiteDefinition } =
      await import('../../apps/reference-site/src/lib/site/definition');
    const auth = createCmsAuth(northstarSiteDefinition);
    const tokenEndpoint = `${referenceOrigin}/api/auth/oauth2/token`;

    const refresh = () =>
      auth.handler(
        new Request(tokenEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            origin: referenceOrigin
          },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: clientId,
            refresh_token: refreshToken,
            resource: agentResource
          })
        })
      );

    const responses = await Promise.all([refresh(), refresh()]);
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 400]);

    const rejected = responses.find((response) => response.status === 400);
    expect(rejected).toBeDefined();
    await expect(rejected?.json()).resolves.toMatchObject({
      error: 'invalid_grant'
    });

    const issued = responses.find((response) => response.status === 200);
    expect(issued).toBeDefined();
    const tokens = (await issued?.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();
    expect(tokens.refresh_token).not.toBe(refreshToken);

    const [rows] = await pool.query(
      'SELECT COUNT(*) AS count FROM oauth_refresh_token'
    );
    const refreshRows = rows as unknown as Array<{ count: number }>;
    expect(refreshRows[0].count).toBe(2);

    // The replacement is the only valid token the race produced: it can be
    // used once, and doing so rotates it like any other refresh.
    const replay = await auth.handler(
      new Request(tokenEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: referenceOrigin
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: tokens.refresh_token ?? '',
          resource: agentResource
        })
      })
    );
    expect(replay.status).toBe(200);
    const [afterReplay] = await pool.query(
      'SELECT COUNT(*) AS count FROM oauth_refresh_token'
    );
    const afterReplayRows = afterReplay as unknown as Array<{ count: number }>;
    expect(afterReplayRows[0].count).toBe(3);
    const [active] = await pool.query(
      'SELECT COUNT(*) AS count FROM oauth_refresh_token WHERE revoked IS NULL'
    );
    const activeRows = active as unknown as Array<{ count: number }>;
    expect(activeRows[0].count).toBe(1);
  });
});
