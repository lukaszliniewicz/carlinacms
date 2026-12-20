import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection, type Connection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Better Auth 1.7 changes the OAuth provider's tables and replaces
// `oauth_client.public` and `oauth_client.type` with `application_type` and
// the registered token-endpoint method. This suite starts from the 0.12.1
// reference-site history with one registered client of each kind, applies the
// 0.13.0 migration, and proves the backfill and that both clients still
// authenticate at the token endpoint.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);
const referenceOrigin = 'http://127.0.0.1:5173';

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'auth-oauth-migration.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
// The engine's database singleton reads DATABASE_URL when it is first
// imported, so the auth instance is imported dynamically below.
process.env.DATABASE_URL = testDatabaseUrl;
process.env.ORIGIN = referenceOrigin;
process.env.BETTER_AUTH_SECRET =
  'auth-oauth-migration-test-secret-0123456789abcdef';

const publicClientId = 'public-agent-client-00000000000001';
const confidentialClientId = 'confidential-client-0000000000001';
const confidentialClientSecret = 'confidential-client-secret-000000000001';

function hashedSecret(secret: string) {
  return createHash('sha256').update(secret).digest('base64url');
}

function statements(file: string) {
  return readFileSync(path.join(migrationsFolder, file), 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => {
      if (!statement) return false;
      return statement
        .split('\n')
        .some((line) => line.trim() && !line.trim().startsWith('--'));
    })
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    );
}

async function applyFile(connection: Connection, file: string) {
  for (const statement of statements(file)) {
    await connection.query(statement);
  }
}

async function selectRows<T>(
  connection: Connection,
  sql: string,
  parameters: unknown[] = []
): Promise<T[]> {
  const [rows] = await connection.query(sql, parameters);
  return rows as unknown as T[];
}

function journalEntries() {
  const journal = JSON.parse(
    readFileSync(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; tag: string }> };
  return journal.entries;
}

async function applyThrough(
  connection: Connection,
  lastTag: string,
  afterTag?: string
) {
  const entries = journalEntries();
  const target = entries.find((entry) => entry.tag === lastTag);
  if (!target) throw new Error(`Migration ${lastTag} is not in the journal`);
  const after = afterTag
    ? entries.find((entry) => entry.tag === afterTag)
    : undefined;
  if (afterTag && !after) {
    throw new Error(`Migration ${afterTag} is not in the journal`);
  }
  for (const entry of entries) {
    if (entry.idx > target.idx) break;
    if (after && entry.idx <= after.idx) continue;
    await applyFile(connection, `${entry.tag}.sql`);
  }
}

let connection: Connection;

beforeAll(async () => {
  const target = new URL(testDatabaseUrl);
  connection = await createConnection({
    // URL keeps an IPv6 literal in brackets; the socket wants it bare.
    host: target.hostname.replace(/^\[|\]$/gu, ''),
    port: Number(target.port || 3306),
    user: decodeURIComponent(target.username),
    password: decodeURIComponent(target.password),
    database: decodeURIComponent(target.pathname.replace(/^\/+/u, ''))
  });

  const tables = await selectRows<{ table_name: string }>(
    connection,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (tables.length > 0) {
    throw new Error(
      'auth-oauth-migration.test requires a fresh empty schema; it refuses one that has tables.'
    );
  }

  await applyThrough(connection, '0010_quick_thaddeus_ross');

  await connection.query(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
     VALUES ('user-1', 'Editor', 'editor@example.test', 1, NOW(3), NOW(3))`
  );
  // Both rows describe 0.12.1 registrations: a public user-agent client whose
  // token-endpoint method was never recorded, and a confidential web client.
  await connection.query(
    `INSERT INTO oauth_client
       (id, client_id, client_secret, disabled, skip_consent, redirect_uris,
        grant_types, response_types, token_endpoint_auth_method, public, type,
        scopes, require_pkce, created_at, updated_at, name)
     VALUES
       ('client-public', ?, NULL, 0, 0,
        '["http://127.0.0.1:7777/callback"]',
        '["authorization_code","refresh_token"]', '["code"]', NULL, 1,
        'user-agent-based', '["content:read","offline_access"]', 1, NOW(3),
        NOW(3), 'Public agent'),
       ('client-confidential', ?, ?, 0, 0,
        '["https://example.test/callback"]',
        '["authorization_code","refresh_token"]', '["code"]',
        'client_secret_basic', 0, 'web', '["content:read","offline_access"]', 1,
        NOW(3), NOW(3), 'Confidential client')`,
    [
      publicClientId,
      confidentialClientId,
      hashedSecret(confidentialClientSecret)
    ]
  );
  await connection.query(
    `INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
     VALUES ('consent-1', ?, 'user-1', '["content:read","offline_access"]', NOW(3), NOW(3))`,
    [publicClientId]
  );
  await connection.query(
    `INSERT INTO oauth_refresh_token
       (id, token, client_id, session_id, user_id, expires_at, created_at, scopes)
     VALUES ('refresh-1', 'stored-refresh-token', ?, NULL, 'user-1',
       NOW(3) + INTERVAL 30 DAY, NOW(3), '["content:read","offline_access"]')`,
    [publicClientId]
  );
  await connection.query(
    `INSERT INTO oauth_access_token
       (id, token, client_id, session_id, user_id, refresh_id, expires_at,
        created_at, scopes)
     VALUES ('access-1', 'stored-access-token', ?, NULL, 'user-1', 'refresh-1',
       NOW(3) + INTERVAL 1 HOUR, NOW(3), '["content:read"]')`,
    [publicClientId]
  );

  // Leftovers the 1.6 columns allowed: a refresh token without an expiry and
  // the access token it issued, an access token without a value, and rows
  // without timestamps. 1.7 makes those columns NOT NULL.
  await connection.query(
    `INSERT INTO oauth_refresh_token
       (id, token, client_id, session_id, user_id, expires_at, created_at, scopes)
     VALUES
       ('refresh-unexpiring', 'stored-unexpiring', ?, NULL, 'user-1', NULL,
        NOW(3), '["content:read"]'),
       ('refresh-undated', 'stored-undated', ?, NULL, 'user-1',
        NOW(3) + INTERVAL 30 DAY, NULL, '["content:read"]')`,
    [publicClientId, publicClientId]
  );
  await connection.query(
    `INSERT INTO oauth_access_token
       (id, token, client_id, session_id, user_id, refresh_id, expires_at,
        created_at, scopes)
     VALUES
       ('access-from-unexpiring', 'stored-from-unexpiring', ?, NULL, 'user-1',
        'refresh-unexpiring', NOW(3) + INTERVAL 1 HOUR, NOW(3), '["content:read"]'),
       ('access-without-value', NULL, ?, NULL, 'user-1', NULL,
        NOW(3) + INTERVAL 1 HOUR, NOW(3), '["content:read"]'),
       ('access-undated', 'stored-undated-access', ?, NULL, 'user-1', NULL,
        NOW(3) + INTERVAL 1 HOUR, NULL, '["content:read"]')`,
    [publicClientId, publicClientId, publicClientId]
  );
  await connection.query(
    `INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
     VALUES ('consent-undated', ?, 'user-1', '["content:read"]', NULL, NULL)`,
    [confidentialClientId]
  );

  await applyThrough(
    connection,
    '0011_dapper_captain_cross',
    '0010_quick_thaddeus_ross'
  );
});

afterAll(async () => {
  await connection?.end();
});

describe('the 0.13.0 auth migration', () => {
  it('backfills application_type from the legacy type', async () => {
    const rows = await selectRows<{
      client_id: string;
      application_type: string | null;
    }>(
      connection,
      'SELECT client_id, application_type FROM oauth_client ORDER BY id'
    );
    expect(rows).toEqual([
      { client_id: confidentialClientId, application_type: 'web' },
      { client_id: publicClientId, application_type: 'native' }
    ]);
  });

  it('gives every client an empty client-credentials scope list', async () => {
    const rows = await selectRows<{
      client_id: string;
      client_credentials_scopes: unknown;
    }>(
      connection,
      'SELECT client_id, client_credentials_scopes FROM oauth_client ORDER BY id'
    );
    expect(rows).toEqual([
      { client_id: confidentialClientId, client_credentials_scopes: [] },
      { client_id: publicClientId, client_credentials_scopes: [] }
    ]);
  });

  it('makes the public client unauthenticated and keeps the confidential one secret-bearing', async () => {
    const rows = await selectRows<{
      client_id: string;
      token_endpoint_auth_method: string | null;
    }>(
      connection,
      'SELECT client_id, token_endpoint_auth_method FROM oauth_client ORDER BY id'
    );
    expect(rows).toEqual([
      {
        client_id: confidentialClientId,
        token_endpoint_auth_method: 'client_secret_basic'
      },
      { client_id: publicClientId, token_endpoint_auth_method: 'none' }
    ]);
  });

  it('drops the legacy columns and keeps the granted rows', async () => {
    const columns = await selectRows<{ Field: string }>(
      connection,
      'SHOW COLUMNS FROM oauth_client'
    );
    const names = columns.map((column) => column.Field);
    expect(names).not.toContain('type');
    expect(names).not.toContain('public');
    expect(names).toContain('application_type');

    const consents = await selectRows<{ count: number }>(
      connection,
      'SELECT COUNT(*) AS count FROM oauth_consent'
    );
    expect(consents[0].count).toBe(2);
    const refreshTokens = await selectRows<{ id: string }>(
      connection,
      'SELECT id FROM oauth_refresh_token ORDER BY id'
    );
    expect(refreshTokens.map((row) => row.id)).toEqual([
      'refresh-1',
      'refresh-undated'
    ]);
  });

  it('removes unusable tokens and dates undated rows before tightening the columns', async () => {
    const accessTokens = await selectRows<{ id: string }>(
      connection,
      'SELECT id FROM oauth_access_token ORDER BY id'
    );
    expect(accessTokens.map((row) => row.id)).toEqual([
      'access-1',
      'access-undated'
    ]);
    for (const [table, columns] of [
      ['oauth_access_token', ['token', 'expires_at', 'created_at']],
      ['oauth_refresh_token', ['expires_at', 'created_at']],
      ['oauth_consent', ['created_at', 'updated_at']]
    ] as const) {
      const described = await selectRows<{ Field: string; Null: string }>(
        connection,
        `SHOW COLUMNS FROM ${table}`
      );
      for (const column of columns) {
        expect(
          described.find((entry) => entry.Field === column)?.Null,
          `${table}.${column}`
        ).toBe('NO');
      }
    }
    const consent = await selectRows<{ created_at: Date; updated_at: Date }>(
      connection,
      "SELECT created_at, updated_at FROM oauth_consent WHERE id = 'consent-undated'"
    );
    expect(consent[0].created_at).toBeInstanceOf(Date);
    expect(consent[0].updated_at).toEqual(consent[0].created_at);
  });

  it('still authenticates both clients at the token endpoint', async () => {
    const { createCmsAuth } = await import('@carlinacms/sveltekit/server/auth');
    const { northstarSiteDefinition } =
      await import('../../apps/reference-site/src/lib/site/definition');
    const auth = createCmsAuth(northstarSiteDefinition);
    const tokenEndpoint = `${referenceOrigin}/api/auth/oauth2/token`;

    const tokenRequest = (body: Record<string, string>, headers = {}) =>
      auth.handler(
        new Request(tokenEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            origin: referenceOrigin,
            ...headers
          },
          body: new URLSearchParams(body)
        })
      );

    // A public client needs no secret; the bogus code fails after the client
    // is accepted, which is the invalid_grant branch.
    const publicResponse = await tokenRequest({
      grant_type: 'authorization_code',
      client_id: publicClientId,
      code: 'not-a-code',
      redirect_uri: 'http://127.0.0.1:7777/callback',
      code_verifier: 'not-a-verifier'
    });
    expect(publicResponse.status).toBe(400);
    await expect(publicResponse.json()).resolves.toMatchObject({
      error: 'invalid_grant'
    });

    // The confidential client's stored secret survived the migration. A
    // wrong secret is rejected before the code is read.
    const wrongSecret = await tokenRequest(
      {
        grant_type: 'authorization_code',
        code: 'not-a-code',
        redirect_uri: 'https://example.test/callback'
      },
      {
        authorization: `Basic ${Buffer.from(
          `${confidentialClientId}:wrong-secret`
        ).toString('base64')}`
      }
    );
    expect(wrongSecret.status).toBe(401);
    await expect(wrongSecret.json()).resolves.toMatchObject({
      error: 'invalid_client'
    });

    const rightSecret = await tokenRequest(
      {
        grant_type: 'authorization_code',
        code: 'not-a-code',
        redirect_uri: 'https://example.test/callback'
      },
      {
        authorization: `Basic ${Buffer.from(
          `${confidentialClientId}:${confidentialClientSecret}`
        ).toString('base64')}`
      }
    );
    expect(rightSecret.status).toBe(400);
    await expect(rightSecret.json()).resolves.toMatchObject({
      error: 'invalid_grant'
    });
  });

  it('registers a local agent that omits its application type', async () => {
    const { createCmsAuth } = await import('@carlinacms/sveltekit/server/auth');
    const { northstarSiteDefinition } =
      await import('../../apps/reference-site/src/lib/site/definition');
    const auth = createCmsAuth(northstarSiteDefinition);
    const register = (metadata: Record<string, unknown>) =>
      auth.handler(
        new Request(`${referenceOrigin}/api/auth/oauth2/register`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: referenceOrigin
          },
          body: JSON.stringify(metadata)
        })
      );

    // What a local MCP client sends: a loopback callback, no secret and no
    // application_type. 1.6 accepted it; 1.7 needs the inferred default.
    const local = await register({
      client_name: 'Local agent',
      redirect_uris: ['http://127.0.0.1:49152/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code']
    });
    expect(local.status).toBeLessThan(300);
    const localClient = (await local.json()) as Record<string, unknown>;
    expect(localClient.application_type).toBe('native');
    expect(localClient.token_endpoint_auth_method).toBe('none');

    // A hosted client with an https callback is still a web client.
    const hosted = await register({
      client_name: 'Hosted agent',
      redirect_uris: ['https://agent.example.test/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code']
    });
    expect(hosted.status).toBeLessThan(300);
    const hostedClient = (await hosted.json()) as Record<string, unknown>;
    expect(hostedClient.application_type).toBe('web');
  });
});
