import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topLevelElements } from '@carlinacms/core/block-markup';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// A seeded layout no registered block declares, against a real, freshly
// migrated schema: a save, a revert and the MCP tools may not lose it in
// silence. Raw SQL stands in for the seed; engine code does the rest.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'removed-markup.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
// imported, so every engine import below is dynamic.
process.env.DATABASE_URL = testDatabaseUrl;

async function loadEngine() {
  await import('$lib/site/application');
  const [database, baseline, operations, writer, pairs, history] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/db'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/api/operations'),
      import('@carlinacms/sveltekit/server/content/page-writer'),
      import('@carlinacms/sveltekit/server/content/page-pair-writer'),
      import('@carlinacms/sveltekit/server/content/revision-service')
    ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    createPageTranslation: operations.createPageTranslation,
    savePageMutation: writer.savePageMutation,
    savePagePairMutation: pairs.savePagePairMutation,
    revertPageToPublished: history.revertPageToPublished
  };
}

const adminId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7c';
const actor = {
  userId: adminId,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const apiActor: ApiActor = {
  ...actor,
  apiKeyId: 'admin-session',
  canPublish: true
};

const intro = '<p data-block-id="intro">Opening words.</p>';
const layout = `<div class="cards" data-block-id="x">${[1, 2, 3, 4, 5, 6]
  .map(
    (index) =>
      `<section class="card"><h2>Card ${index}</h2><p>Text ${index}.</p></section>`
  )
  .join('')}</div>`;
const seededBody = intro + layout;
const editedBody = seededBody.replace('Text 2.', 'New text.');

const openPools: Pool[] = [];
let fixture: Pool;
let engine: Awaited<ReturnType<typeof loadEngine>>;

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

async function draftOf(id: string) {
  const [row] = await rows<{
    bodyHtml: string;
    lockVersion: number;
    status: string;
  }>(
    'SELECT body_html AS bodyHtml, lock_version AS lockVersion, status FROM pages WHERE id = ?',
    [id]
  );
  return row;
}

async function publishedBody(id: string): Promise<string> {
  const [row] = await rows<{ snapshot: { bodyHtml: string } | string }>(
    'SELECT snapshot FROM page_publications WHERE page_id = ?',
    [id]
  );
  const { snapshot } = row;
  return (typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot)
    .bodyHtml;
}

const blockIds = (html: string) =>
  topLevelElements(html).map(({ attributes }) => attributes['data-block-id']);

async function save(
  id: string,
  bodyHtml: string,
  options: {
    intent?: 'save' | 'publish';
    acknowledgeRemovedMarkup?: boolean;
  } = {}
) {
  const { intent = 'save', ...choices } = options;
  return engine.savePageMutation({
    pageId: id,
    input: {
      h1: 'Seeded page',
      introduction: 'Written by a seed.',
      bodyHtml,
      heroAlt: 'A test image',
      lockVersion: (await draftOf(id)).lockVersion,
      ...choices
    },
    intent,
    access: { user: { id: adminId }, isAdmin: true },
    ipAddress: '127.0.0.1',
    surface: 'admin'
  });
}

/** A published page whose body a seed wrote without the clean-up. */
async function seededPage(slug: string, body = seededBody): Promise<string> {
  const created = await engine.createSourcePage(
    { h1: 'Seeded page', introduction: 'Written by a seed.', slug },
    apiActor
  );
  if (!created.ok) throw new Error(created.message);
  const { id } = created.page;
  expect(await save(id, intro, { intent: 'publish' })).toMatchObject({
    ok: true
  });
  await fixture.query('UPDATE pages SET body_html = ? WHERE id = ?', [
    body,
    id
  ]);
  await fixture.query(
    "UPDATE page_publications SET snapshot = JSON_SET(snapshot, '$.bodyHtml', ?) WHERE page_id = ?",
    [body, id]
  );
  return id;
}

beforeAll(async () => {
  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z'
  });
  openPools.push(fixture);
  const [{ total }] = await rows<{ total: number | string }>(
    'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (Number(total) !== 0)
    throw new Error(
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
    );
  await migrate(drizzle({ client: fixture }), {
    migrationsFolder: path.join(repositoryRoot, 'apps/reference-site/drizzle')
  });
  await fixture.query(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Markup test', 'markup@verify.invalid', TRUE, 'admin')",
    [adminId]
  );
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
});

describe('saving a page with an undeclared layout', () => {
  it('leaves the layout alone while other blocks change, and publishes it', async () => {
    const id = await seededPage('markup-kept');
    const body = seededBody.replace('Opening', 'Changed');
    const saved = await save(id, body, { intent: 'publish' });
    expect(saved).toMatchObject({ ok: true, body: { code: 'page.published' } });
    expect(saved.body).not.toHaveProperty('removedMarkup');
    expect((await draftOf(id)).bodyHtml).toBe(body);
    expect(await publishedBody(id)).toBe(body);
  });

  it('refuses to take the block apart, then does it once acknowledged', async () => {
    const id = await seededPage('markup-refused');
    const before = await draftOf(id);
    expect(await save(id, editedBody)).toMatchObject({
      ok: false,
      status: 422,
      body: {
        code: 'page.markup_removal_unacknowledged',
        lockVersion: before.lockVersion,
        removedMarkup: [
          {
            code: 'page.block_taken_apart',
            blockId: 'x',
            needsAcknowledgement: true
          }
        ]
      }
    });
    expect(await draftOf(id)).toEqual(before);

    const saved = await save(id, editedBody, {
      acknowledgeRemovedMarkup: true
    });
    expect(saved).toMatchObject({
      ok: true,
      body: {
        code: 'page.draft_saved_markup_removed',
        removedMarkup: [{ blockId: 'x' }]
      }
    });
    const ids = blockIds((await draftOf(id)).bodyHtml);
    expect(ids).toHaveLength(7);
    expect(ids).not.toContain('x');
    expect(await publishedBody(id)).toBe(seededBody);
  });
});

describe('a page and its translation', () => {
  it('keeps the layout in the translation and refuses a pair save per side', async () => {
    const sourceId = await seededPage('markup-pair');
    expect(
      await engine.createPageTranslation(
        sourceId,
        { locale: 'de', slug: 'markup-paar' },
        apiActor
      )
    ).toMatchObject({ ok: true });
    const [target] = await rows<{ id: string; pageGroupId: string }>(
      "SELECT id, page_group_id AS pageGroupId FROM pages WHERE slug = 'markup-paar'"
    );
    // The copy has block ids of its own and the layout of its source.
    const copied = (await draftOf(target.id)).bodyHtml;
    const [, copiedId] = blockIds(copied);
    expect(copied).toContain(layout.replace('"x"', `"${copiedId}"`));

    const input = async (id: string, bodyHtml: string) => ({
      h1: 'Seeded page',
      introduction: 'Written by a seed.',
      bodyHtml,
      lockVersion: (await draftOf(id)).lockVersion
    });
    const savePair = async (extra: { acknowledgeRemovedMarkup?: boolean }) =>
      engine.savePagePairMutation({
        pageGroupId: target.pageGroupId,
        sourcePageId: sourceId,
        targetPageId: target.id,
        sourceInput: await input(sourceId, seededBody),
        targetInput: await input(
          target.id,
          copied.replace('Text 2.', 'New text.')
        ),
        intent: 'save',
        access: { user: { id: adminId }, isAdmin: true },
        ipAddress: '127.0.0.1',
        ...extra
      });
    expect(await savePair({})).toMatchObject({
      ok: false,
      status: 422,
      body: {
        code: 'page.markup_removal_unacknowledged',
        removedMarkup: { source: [], target: [{ blockId: copiedId }] }
      }
    });
    expect(await savePair({ acknowledgeRemovedMarkup: true })).toMatchObject({
      ok: true,
      body: {
        code: 'page.pair_saved_markup_removed',
        removedMarkup: { source: [], target: [{ blockId: copiedId }] }
      }
    });
    expect((await draftOf(sourceId)).bodyHtml).toBe(seededBody);
  });
});

describe('reverting to the published page', () => {
  it('brings back exactly the published blocks, and later saves keep them', async () => {
    const id = await seededPage('markup-revert');
    await save(id, editedBody, { acknowledgeRemovedMarkup: true });
    const reverted = await engine.revertPageToPublished(
      id,
      (await draftOf(id)).lockVersion,
      actor
    );
    expect(reverted).toMatchObject({
      ok: true,
      data: { code: 'page.draft_matches_published' }
    });
    expect(await draftOf(id)).toMatchObject({
      bodyHtml: seededBody,
      status: 'published'
    });

    expect(await save(id, seededBody, { intent: 'publish' })).toMatchObject({
      ok: true,
      body: { code: 'page.published' }
    });
    expect(await publishedBody(id)).toBe(seededBody);
  });

  it('says what it could not bring back instead of claiming a match', async () => {
    const unsafe = seededBody.replace(
      '<h2>Card 1</h2>',
      '<h2 onclick="run()">Card 1</h2><script>run()</script>'
    );
    const id = await seededPage('markup-revert-unsafe', unsafe);
    const reverted = await engine.revertPageToPublished(
      id,
      (await draftOf(id)).lockVersion,
      actor
    );
    expect(reverted).toMatchObject({
      ok: true,
      data: {
        code: 'page.version_restored_without_markup',
        removedMarkup: [
          {
            blockId: 'x',
            code: 'page.markup_removed',
            markup: expect.arrayContaining(['<script>', 'onclick'])
          }
        ]
      }
    });
    // The rest of the layout is back; the draft still differs from the page.
    expect(await draftOf(id)).toMatchObject({
      bodyHtml: seededBody,
      status: 'draft'
    });
  });
});

describe('a page kind that restricts its blocks', () => {
  it('still gets back a block it had, whatever a script beside it says', async () => {
    const heading = '<h3 data-block-id="old">An older heading</h3>';
    const id = await seededPage(
      'markup-revert-restricted',
      `<script>const template = "<div>";</script>${heading}`
    );
    await fixture.query(
      "UPDATE pages SET kind = 'feature-overview' WHERE id = ?",
      [id]
    );
    expect(
      await engine.revertPageToPublished(
        id,
        (await draftOf(id)).lockVersion,
        actor
      )
    ).toMatchObject({
      ok: true,
      data: { code: 'page.version_restored_without_markup' }
    });
    expect((await draftOf(id)).bodyHtml).toBe(heading);
  });
});

describe('the MCP tools', () => {
  type Envelope = {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; status: number; details?: Record<string, unknown> };
  };
  let callTool: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<Envelope>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const [
      { Client, InMemoryTransport },
      { createCmsMcpServer },
      { agentToolName },
      { filterApiScopesForRole, API_SCOPES },
      { northstarSiteDefinition },
      { northstarMcpApplication }
    ] = await Promise.all([
      import('@modelcontextprotocol/client'),
      import('@carlinacms/agent/mcp-server'),
      import('@carlinacms/core/site-definition'),
      import('@carlinacms/sveltekit/server/api/scopes'),
      import('$lib/site/definition'),
      import('$lib/site/server/mcp')
    ]);
    const role = { isAdmin: true, canPublish: true };
    const server = createCmsMcpServer(
      {
        id: 'removed-markup-key',
        kind: 'app-password',
        userId: adminId,
        clientId: 'removed-markup',
        name: 'Removed markup',
        roles: ['admin'],
        ...role,
        scopes: filterApiScopesForRole([...API_SCOPES], role),
        ipAddress: '127.0.0.1',
        token: 'removed-markup-token'
      } as never,
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Removed markup', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    close = async () => {
      await client.close();
      await server.close();
    };
    let key = 0;
    callTool = async (name, args) => {
      key += 1;
      const result = await client.callTool({
        name: agentToolName(northstarSiteDefinition.agent, name),
        arguments: { ...args, idempotencyKey: `removed-markup-${key}` }
      });
      if (!result.structuredContent)
        throw new Error(JSON.stringify(result.content));
      return result.structuredContent as Envelope;
    };
  });

  afterAll(() => close());

  it('names the block when update_page refuses, and when it goes ahead', async () => {
    const id = await seededPage('markup-mcp');
    const update = async (extra: Record<string, unknown> = {}) =>
      callTool('update_page', {
        id,
        h1: 'Seeded page',
        introduction: 'Written by a seed.',
        bodyHtml: editedBody,
        lockVersion: (await draftOf(id)).lockVersion,
        ...extra
      });
    expect(await update()).toMatchObject({
      ok: false,
      error: {
        code: 'page.markup_removal_unacknowledged',
        status: 422,
        details: { removedMarkup: [{ blockId: 'x' }] }
      }
    });
    expect((await draftOf(id)).bodyHtml).toBe(seededBody);

    expect(await update({ acknowledgeRemovedMarkup: true })).toMatchObject({
      ok: true,
      data: {
        code: 'page.draft_saved_markup_removed',
        removedMarkup: [
          {
            blockId: 'x',
            code: 'page.block_taken_apart',
            message: expect.stringContaining('Card 1')
          }
        ]
      }
    });
  });

  it('reports the loss when a new page is created', async () => {
    expect(
      await callTool('create_source_page', {
        locale: 'en',
        slug: 'markup-mcp-new',
        h1: 'New page',
        introduction: 'Written by an agent.',
        bodyHtml: layout
      })
    ).toMatchObject({
      ok: true,
      data: {
        slug: 'markup-mcp-new',
        removedMarkup: [{ blockId: 'x', needsAcknowledgement: false }]
      }
    });
  });
});
