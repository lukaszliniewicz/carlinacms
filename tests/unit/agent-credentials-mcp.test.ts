import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

const fixture = vi.hoisted(() => {
  const tables = new Map<unknown, Row[]>();
  const wheres: Array<{
    readonly table: unknown;
    readonly condition: unknown;
  }> = [];
  const rowsOf = (table: unknown): Row[] => {
    let rows = tables.get(table);
    if (!rows) {
      rows = [];
      tables.set(table, rows);
    }
    return rows;
  };
  const whenResolved = (run: () => unknown) => ({
    then(
      resolve: (value: unknown) => void,
      reject: (error: unknown) => void = () => undefined
    ) {
      try {
        resolve(run());
      } catch (error) {
        reject(error);
      }
    }
  });
  const selectBuilder = () => {
    let table: unknown;
    let limit: number | undefined;
    const builder = {
      from(nextTable: unknown) {
        table = nextTable;
        return builder;
      },
      leftJoin() {
        return builder;
      },
      where(condition: unknown) {
        wheres.push({ table, condition });
        return builder;
      },
      orderBy() {
        return builder;
      },
      limit(nextLimit: number) {
        limit = nextLimit;
        return builder;
      },
      then(
        resolve: (rows: Row[]) => void,
        reject: (error: unknown) => void = () => undefined
      ) {
        try {
          const rows = rowsOf(table);
          resolve(limit === undefined ? [...rows] : rows.slice(0, limit));
        } catch (error) {
          reject(error);
        }
      }
    };
    return builder;
  };
  type Resolved = {
    then(
      resolve: (value: unknown) => void,
      reject?: (error: unknown) => void
    ): void;
  };
  interface FakeDatabase {
    select(): ReturnType<typeof selectBuilder>;
    insert(table: unknown): { values(value: Row): Resolved };
    update(table: unknown): {
      set(value: Row): { where(): Resolved };
    };
    delete(table: unknown): { where(): Resolved };
    execute(): Promise<unknown>;
    transaction(run: (tx: FakeDatabase) => Promise<unknown>): Promise<unknown>;
  }
  // Transactions opened on the pool, as opposed to nested in another.
  let rootTransactions = 0;
  const methods = {
    select: () => selectBuilder(),
    insert: (table: unknown) => ({
      values(value: Row) {
        rowsOf(table).push({ ...value });
        return whenResolved(() => undefined);
      }
    }),
    update: (table: unknown) => ({
      set(value: Row) {
        return {
          where() {
            return whenResolved(() => {
              for (const row of rowsOf(table)) Object.assign(row, value);
              return undefined;
            });
          }
        };
      }
    }),
    delete: (table: unknown) => ({
      where() {
        return whenResolved(() => {
          rowsOf(table).length = 0;
          return undefined;
        });
      }
    }),
    execute: async () => [[{ acquired: 1 }]]
  };
  const nested: FakeDatabase = {
    ...methods,
    transaction: async (run: (tx: FakeDatabase) => Promise<unknown>) =>
      run(nested)
  };
  const database: FakeDatabase = {
    ...methods,
    transaction: async (run: (tx: FakeDatabase) => Promise<unknown>) => {
      rootTransactions += 1;
      return run(nested);
    }
  };
  return {
    database,
    rootTransactionCount() {
      return rootTransactions;
    },
    wheres,
    seed(table: unknown, rows: readonly Row[]) {
      rowsOf(table).push(...rows.map((row) => ({ ...row })));
    },
    tableRows(table: unknown): Row[] {
      return rowsOf(table);
    },
    clearWheres() {
      wheres.length = 0;
    },
    clear() {
      tables.clear();
      wheres.length = 0;
      rootTransactions = 0;
    }
  };
});

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: fixture.database }));
vi.mock(
  '@carlinacms/sveltekit/server/db/named-lock',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('@carlinacms/sveltekit/server/db/named-lock')
    >()),
    // The named lock needs a pooled connection; run the guarded work in this
    // test's transaction double instead.
    withNamedLockTransaction: (
      _name: string,
      work: (tx: unknown) => Promise<unknown>
    ) => fixture.database.transaction(work)
  })
);

import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { hashApiToken } from '@carlinacms/sveltekit/server/api/auth';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import {
  createAgentAccessActions,
  loadAgentAccess
} from '@carlinacms/agent/admin/agent-access';
import {
  apiIdempotencyKeys,
  apiKeys,
  auditEvents,
  mediaAssetLocalizations,
  mediaAssets,
  mediaVariants
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  oauthAccessToken,
  oauthConsent,
  oauthRefreshToken
} from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { createAppPassword } from '@carlinacms/sveltekit/server/operations';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';

const toolPrefix = northstarSiteDefinition.agent.toolPrefix;
const listCredentialsTool = `${toolPrefix}_list_agent_credentials`;
const createCredentialTool = `${toolPrefix}_create_app_password`;
const revokeCredentialTool = `${toolPrefix}_revoke_app_password`;
const revokeOAuthGrantTool = `${toolPrefix}_revoke_oauth_grant`;
const listMediaTool = `${toolPrefix}_list_media`;
const credentialTools = [
  listCredentialsTool,
  createCredentialTool,
  revokeCredentialTool,
  revokeOAuthGrantTool
];

const connections: Array<{
  client: Client;
  server: ReturnType<typeof createCmsMcpServer>;
}> = [];

function credentialFixture(options: {
  readonly scopes: readonly ApiScope[];
  readonly id?: string;
  readonly userId?: string;
  readonly isAdmin?: boolean;
}): ApiCredential {
  const isAdmin = options.isAdmin ?? true;
  return {
    id: options.id ?? 'caller-credential',
    kind: 'app-password',
    userId: options.userId ?? 'admin-user-1',
    clientId: options.id ?? 'caller-credential',
    name: 'Credential MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...options.scopes],
    ipAddress: '203.0.113.9',
    token: 'credential-mcp-test-token'
  };
}

async function openClient(apiCredential: ApiCredential) {
  const server = createCmsMcpServer(
    apiCredential,
    northstarSiteDefinition,
    northstarMcpApplication
  );
  const client = new Client({
    name: 'Agent credentials MCP test',
    version: '1'
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  connections.push({ client, server });
  return client;
}

beforeEach(() => {
  fixture.clear();
});

afterEach(async () => {
  await Promise.all(
    connections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

const keyRow = (overrides: Row = {}): Row => ({
  id: 'key-1',
  name: 'Existing key',
  tokenPrefix: 'northstar_live_x',
  tokenHash: 'secret-hash-marker',
  scopes: ['content:read'],
  createdBy: 'admin-user-1',
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
  lastUsedIp: null,
  rateLimitPerMinute: 60,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides
});

const consentRow = (overrides: Row = {}): Row => ({
  id: 'consent-1',
  clientId: 'oauth-client-1',
  userId: 'admin-user-1',
  scopes: ['content:read'],
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  clientName: 'OAuth client',
  clientUri: 'https://client.example.test',
  userName: 'Admin User',
  userEmail: 'admin@example.test',
  ...overrides
});

const structured = (result: {
  readonly structuredContent?: unknown;
}): Record<string, unknown> =>
  (result.structuredContent ?? {}) as Record<string, unknown>;

describe('agent credential MCP operations', () => {
  it('shows the tools only to an administrator credential holding credentials:manage', async () => {
    const admin = await openClient(
      credentialFixture({ scopes: ['credentials:manage'] })
    );
    const names = (await admin.listTools()).tools.map(({ name }) => name);
    for (const tool of credentialTools) expect(names).toContain(tool);

    const withoutScope = await openClient(
      credentialFixture({ scopes: ['content:read'] })
    );
    const scopedOut = (await withoutScope.listTools()).tools.map(
      ({ name }) => name
    );
    for (const tool of credentialTools) expect(scopedOut).not.toContain(tool);

    const nonAdmin = await openClient(
      credentialFixture({ scopes: ['credentials:manage'], isAdmin: false })
    );
    const nonAdminNames = (await nonAdmin.listTools()).tools.map(
      ({ name }) => name
    );
    for (const tool of credentialTools)
      expect(nonAdminNames).not.toContain(tool);
  });

  it('lists credentials and grants without token material', async () => {
    fixture.seed(apiKeys, [keyRow()]);
    fixture.seed(oauthConsent, [consentRow()]);
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage'] })
    );

    const result = await client.callTool({
      name: listCredentialsTool,
      arguments: {}
    });

    expect(structured(result)).toMatchObject({
      ok: true,
      data: {
        keys: [
          {
            id: 'key-1',
            name: 'Existing key',
            tokenPrefix: 'northstar_live_x',
            scopes: ['content:read']
          }
        ],
        oauthConsents: [{ id: 'consent-1', clientId: 'oauth-client-1' }]
      }
    });
    const serialized = JSON.stringify(structured(result));
    expect(serialized).not.toContain('secret-hash-marker');
    expect(serialized).not.toContain('tokenHash');
  });

  it('refuses credential creation without the operator attestation', async () => {
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage', 'content:read'] })
    );
    const base = {
      name: 'Agent phone',
      scopes: ['content:read'],
      expiresInDays: 30,
      rateLimitPerMinute: 60,
      idempotencyKey: 'create-key-0001'
    };

    const missing = await client.callTool({
      name: createCredentialTool,
      arguments: base
    });
    const refused = await client.callTool({
      name: createCredentialTool,
      arguments: { ...base, operatorAttested: false }
    });

    expect(missing.isError).toBe(true);
    expect(refused.isError).toBe(true);
    expect(fixture.tableRows(apiKeys)).toHaveLength(0);
    expect(fixture.tableRows(auditEvents)).toHaveLength(0);
  });

  it('creates an app password once, returns the token once, and stores only its hash', async () => {
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage', 'content:read', 'content:write'],
        id: 'caller-1'
      })
    );
    const arguments_ = {
      name: 'Agent phone',
      scopes: ['content:read'],
      expiresInDays: 30,
      rateLimitPerMinute: 60,
      idempotencyKey: 'create-key-0002',
      operatorAttested: true
    };

    const result = await client.callTool({
      name: createCredentialTool,
      arguments: arguments_
    });

    expect(result.isError).toBeFalsy();
    const envelope = structured(result);
    expect(envelope).toMatchObject({ ok: true });
    const token = (envelope.data as { appPassword: string }).appPassword;
    expect(token).toMatch(new RegExp(`^${toolPrefix}_live_`));
    expect(JSON.stringify(envelope).split(token)).toHaveLength(2);
    expect(fixture.tableRows(apiKeys)).toHaveLength(1);
    expect(fixture.tableRows(apiKeys)[0]).toMatchObject({
      name: 'Agent phone',
      tokenPrefix: token.slice(0, 17),
      tokenHash: hashApiToken(token),
      scopes: ['content:read'],
      createdBy: 'admin-user-1'
    });
    expect(fixture.tableRows(auditEvents)).toHaveLength(1);
    const audit = fixture.tableRows(auditEvents)[0]!;
    expect(audit).toMatchObject({
      action: 'api-key.create',
      entityType: 'api_key',
      payload: { scopes: ['content:read'], surface: 'mcp' }
    });
    expect(JSON.stringify(audit)).not.toContain(token);

    expect(fixture.tableRows(apiIdempotencyKeys)).toHaveLength(1);
    // The idempotency record never holds the token.
    expect(JSON.stringify(fixture.tableRows(apiIdempotencyKeys))).not.toContain(
      token
    );

    const replay = await client.callTool({
      name: createCredentialTool,
      arguments: arguments_
    });
    expect(structured(replay)).toMatchObject({
      ok: true,
      data: {
        appPassword: null,
        appPasswordNotice: expect.stringContaining('never stored')
      },
      meta: { replayed: true }
    });
    expect(JSON.stringify(structured(replay))).not.toContain(token);
    expect(fixture.tableRows(apiKeys)).toHaveLength(1);
  });

  it('issues and revokes inside the idempotency transaction, on one connection', async () => {
    fixture.seed(apiKeys, [keyRow({ id: 'key-other', name: 'Other key' })]);
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage', 'content:read'],
        id: 'caller-1'
      })
    );

    await client.callTool({
      name: createCredentialTool,
      arguments: {
        name: 'Agent phone',
        scopes: ['content:read'],
        expiresInDays: 30,
        rateLimitPerMinute: 60,
        idempotencyKey: 'create-key-0010',
        operatorAttested: true
      }
    });
    // Only the envelope opened a transaction on the pool: the credential, its
    // audit event and the stored result commit together.
    expect(fixture.rootTransactionCount()).toBe(1);

    // The fake database ignores conditions, so forget the first receipt.
    fixture.tableRows(apiIdempotencyKeys).length = 0;
    await client.callTool({
      name: revokeCredentialTool,
      arguments: { id: 'key-other', idempotencyKey: 'revoke-key-0010' }
    });
    expect(fixture.rootTransactionCount()).toBe(2);
    const revoke = fixture
      .tableRows(auditEvents)
      .find((row) => row.action === 'api-key.revoke');
    expect(revoke?.payload).toMatchObject({
      surface: 'mcp',
      revokedByCredentialId: 'caller-1'
    });
  });

  it('refuses to mint a credential holding credentials:manage through MCP', async () => {
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage', 'content:read'] })
    );

    const result = await client.callTool({
      name: createCredentialTool,
      arguments: {
        name: 'Agent phone',
        scopes: ['credentials:manage'],
        expiresInDays: 30,
        rateLimitPerMinute: 60,
        idempotencyKey: 'create-key-0003',
        operatorAttested: true
      }
    });

    expect(structured(result)).toMatchObject({
      ok: false,
      error: { code: 'agent.credentials_manage_not_mintable', status: 403 }
    });
    expect(fixture.tableRows(apiKeys)).toHaveLength(0);
  });

  it('refuses to mint a short-lived scope into a long-lived app password', async () => {
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage', 'payments:refund', 'content:read']
      })
    );

    const result = await client.callTool({
      name: createCredentialTool,
      arguments: {
        name: 'Refund helper',
        scopes: ['payments:refund'],
        expiresInDays: 365,
        rateLimitPerMinute: 60,
        idempotencyKey: 'create-key-0010',
        operatorAttested: true
      }
    });

    expect(structured(result)).toMatchObject({
      ok: false,
      error: { code: 'agent.short_lived_scope_not_mintable', status: 403 }
    });
    expect(fixture.tableRows(apiKeys)).toHaveLength(0);
  });

  it('refuses an app password that would outlive or outpace its creator', async () => {
    fixture.seed(apiKeys, [
      {
        id: 'caller-short',
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        rateLimitPerMinute: 30
      }
    ]);
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage', 'content:read'],
        id: 'caller-short'
      })
    );
    // The fake database ignores conditions, so each attempt starts with an
    // empty idempotency table.
    const attempt = (key: string, days: number, rate: number) => {
      fixture.tableRows(apiIdempotencyKeys).length = 0;
      return client.callTool({
        name: createCredentialTool,
        arguments: {
          name: 'Child',
          scopes: ['content:read'],
          expiresInDays: days,
          rateLimitPerMinute: rate,
          idempotencyKey: key,
          operatorAttested: true
        }
      });
    };

    for (const [key, days, rate] of [
      ['create-key-0011', 30, 30],
      ['create-key-0012', 5, 60]
    ] as const) {
      expect(structured(await attempt(key, days, rate))).toMatchObject({
        ok: false,
        error: { code: 'agent.exceeds_calling_credential', status: 403 }
      });
    }
    expect(fixture.tableRows(apiKeys)).toHaveLength(1);

    expect(structured(await attempt('create-key-0013', 5, 30))).toMatchObject({
      ok: true
    });
    const audit = fixture
      .tableRows(auditEvents)
      .find((row) => row.action === 'api-key.create');
    expect(audit?.payload).toMatchObject({
      surface: 'mcp',
      createdByCredentialId: 'caller-short',
      operatorAttested: true
    });
  });

  it('refuses scopes beyond the calling credential', async () => {
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage', 'content:read'] })
    );

    const result = await client.callTool({
      name: createCredentialTool,
      arguments: {
        name: 'Agent phone',
        scopes: ['media:read'],
        expiresInDays: 30,
        rateLimitPerMinute: 60,
        idempotencyKey: 'create-key-0004',
        operatorAttested: true
      }
    });

    expect(structured(result)).toMatchObject({
      ok: false,
      error: { code: 'agent.scopes_exceed_caller', status: 403 }
    });
    expect(fixture.tableRows(apiKeys)).toHaveLength(0);
  });

  it('rejects a non-administrator actor at the service boundary', async () => {
    const result = await createAppPassword(
      {
        name: 'Agent phone',
        scopes: ['users:write'],
        expiresInDays: 30,
        rateLimitPerMinute: 60
      },
      {
        userId: 'editor-user-1',
        isAdmin: false,
        canPublish: false,
        ipAddress: '203.0.113.9',
        surface: 'admin'
      },
      toolPrefix
    );

    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: 'agent.admin_required'
    });
    expect(fixture.tableRows(apiKeys)).toHaveLength(0);
  });

  it('revokes another app password and reports that it was not the calling credential', async () => {
    fixture.seed(apiKeys, [keyRow({ id: 'key-other', name: 'Other key' })]);
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage'],
        id: 'caller-credential'
      })
    );

    const result = await client.callTool({
      name: revokeCredentialTool,
      arguments: { id: 'key-other', idempotencyKey: 'revoke-key-0001' }
    });

    expect(structured(result)).toMatchObject({
      ok: true,
      data: {
        id: 'key-other',
        name: 'Other key',
        revokedCurrentCredential: false
      }
    });
    expect(fixture.tableRows(apiKeys)[0]?.revokedAt).toBeInstanceOf(Date);
  });

  it('revokes the calling credential and says so in the result', async () => {
    fixture.seed(apiKeys, [keyRow({ id: 'caller-credential' })]);
    const client = await openClient(
      credentialFixture({
        scopes: ['credentials:manage'],
        id: 'caller-credential'
      })
    );

    const result = await client.callTool({
      name: revokeCredentialTool,
      arguments: {
        id: 'caller-credential',
        idempotencyKey: 'revoke-key-0002'
      }
    });

    expect(structured(result)).toMatchObject({
      ok: true,
      data: { id: 'caller-credential', revokedCurrentCredential: true }
    });
  });

  it('reports a missing app password', async () => {
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage'] })
    );

    const result = await client.callTool({
      name: revokeCredentialTool,
      arguments: { id: 'missing-key', idempotencyKey: 'revoke-key-0003' }
    });

    expect(structured(result)).toMatchObject({
      ok: false,
      error: { code: 'agent.not_found', status: 404 }
    });
  });

  it('revokes an OAuth grant together with its tokens', async () => {
    fixture.seed(oauthConsent, [consentRow()]);
    fixture.seed(oauthAccessToken, [
      { clientId: 'oauth-client-1', userId: 'admin-user-1' }
    ]);
    fixture.seed(oauthRefreshToken, [
      { clientId: 'oauth-client-1', userId: 'admin-user-1' }
    ]);
    const client = await openClient(
      credentialFixture({ scopes: ['credentials:manage'] })
    );

    const result = await client.callTool({
      name: revokeOAuthGrantTool,
      arguments: { id: 'consent-1', idempotencyKey: 'revoke-grant-001' }
    });

    expect(structured(result)).toMatchObject({
      ok: true,
      data: { id: 'consent-1', clientId: 'oauth-client-1' }
    });
    expect(fixture.tableRows(oauthConsent)).toHaveLength(0);
    expect(fixture.tableRows(oauthAccessToken)).toHaveLength(0);
    expect(fixture.tableRows(oauthRefreshToken)).toHaveLength(0);
    expect(fixture.tableRows(auditEvents)[0]).toMatchObject({
      action: 'oauth-consent.revoke',
      payload: { surface: 'mcp' }
    });
  });

  it('keeps the administration screen working through the registry', async () => {
    const actions = createAgentAccessActions(
      northstarMcpApplication.operationRegistry
    );
    const formEvent = (fields: Record<string, string>, scopes: string[]) => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      for (const scope of scopes) data.append('scopes', scope);
      return {
        locals: {
          user: { id: 'admin-user-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        request: new Request('http://example.test/admin', {
          method: 'POST',
          body: data
        }),
        getClientAddress: () => '203.0.113.9'
      } as never;
    };

    const created = (await actions.create(
      formEvent({ name: 'Screen key', expiresInDays: '30', rateLimit: '60' }, [
        'content:read',
        'credentials:manage'
      ])
    )) as { success?: boolean; code?: string; appPassword?: string };
    expect(created).toMatchObject({ success: true, code: 'agent.created' });
    expect(created.appPassword).toMatch(new RegExp(`^${toolPrefix}_live_`));
    expect(fixture.tableRows(apiKeys)).toHaveLength(1);
    expect(fixture.tableRows(auditEvents)[0]).toMatchObject({
      payload: {
        surface: 'admin',
        scopes: ['content:read', 'credentials:manage']
      }
    });

    const loaded = await loadAgentAccess(
      formEvent({}, []),
      northstarSiteDefinition,
      northstarMcpApplication.operationRegistry
    );
    expect(loaded.keys).toHaveLength(1);
    expect(JSON.stringify(loaded.keys)).not.toContain(created.appPassword);

    const revoked = (await actions.revoke(
      formEvent({ id: String(fixture.tableRows(apiKeys)[0]?.id ?? '') }, [])
    )) as { success?: boolean; code?: string };
    expect(revoked).toMatchObject({ success: true, code: 'agent.revoked' });
    expect(fixture.tableRows(apiKeys)[0]?.revokedAt).toBeInstanceOf(Date);
  });

  it('advertises and applies the media filename and MIME filters', async () => {
    fixture.seed(mediaAssets, [
      {
        id: 'media-1',
        originalFilename: 'hero-banner.png',
        mimeType: 'image/png',
        altEn: '',
        altDe: '',
        width: 800,
        height: 400,
        lockVersion: 1,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z')
      }
    ]);
    fixture.seed(mediaVariants, []);
    fixture.seed(mediaAssetLocalizations, []);
    const client = await openClient(
      credentialFixture({ scopes: ['media:read'], isAdmin: false })
    );
    const tools = (await client.listTools()).tools;
    const listMedia = tools.find((tool) => tool.name === listMediaTool);
    expect(listMedia).toBeDefined();
    expect(listMedia?.inputSchema.properties).toMatchObject({
      query: expect.any(Object),
      mimeTypes: expect.any(Object)
    });

    const filtered = await client.callTool({
      name: listMediaTool,
      arguments: { query: 'hero', mimeTypes: ['image/png'], limit: 10 }
    });
    expect(structured(filtered)).toMatchObject({ ok: true });
    expect(structured(filtered).data).toHaveLength(1);
    const filteredConditions = fixture.wheres
      .filter((entry) => entry.table === mediaAssets)
      .map((entry) => entry.condition);
    expect(filteredConditions).toHaveLength(1);
    expect(filteredConditions[0]).toBeDefined();

    fixture.clearWheres();
    const unfiltered = await client.callTool({
      name: listMediaTool,
      arguments: { limit: 10 }
    });
    expect(structured(unfiltered)).toMatchObject({ ok: true });
    const unfilteredConditions = fixture.wheres
      .filter((entry) => entry.table === mediaAssets)
      .map((entry) => entry.condition);
    expect(unfilteredConditions).toEqual([undefined]);

    const invalid = await client.callTool({
      name: listMediaTool,
      arguments: { mimeTypes: ['bogus'] }
    });
    expect(invalid.isError).toBe(true);
  });
});
