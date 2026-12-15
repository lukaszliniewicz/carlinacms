import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// The admin page save action against a real, freshly migrated schema: its
// hero and social media fields must reach the page writer, where an absent
// field keeps the current image and an empty field removes it. Raw SQL only
// sets up fixtures and reads rows back.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'content:verify:database requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
// imported, so point it at the disposable schema before any engine module
// loads. Every engine import in this file is dynamic for that reason.
process.env.DATABASE_URL = testDatabaseUrl;

async function loadEngine() {
  await import('$lib/site/application');
  const [database, context, baseline, operations, adminPages, siteOperations] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/db'),
      import('@carlinacms/core/application-context'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/api/operations'),
      import('@carlinacms/sveltekit/server/admin/pages'),
      import('$lib/site/server/operations')
    ]);
  return {
    pool: database.pool,
    getConfiguredSiteDefinition: context.getConfiguredSiteDefinition,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    createAdminPageEditorActions: adminPages.createAdminPageEditorActions,
    getOperationRegistry: siteOperations.getOperationRegistry
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminUserId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b';
const adminApiActor: ApiActor = {
  userId: adminUserId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
const heroImage = 'a0000000-0000-4000-8000-00000000000a';
const socialImage = 'b0000000-0000-4000-8000-00000000000b';
const slug = 'admin-media-page';

const openPools: Pool[] = [];
let mediaRoot: string | undefined;
let fixture: Pool;
let engine: Engine;
let pageId: string;
let primaryLocale: string;

async function run(sql: string, values: unknown[] = []): Promise<void> {
  await fixture.query(sql, values);
}

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

async function count(sql: string, values: unknown[] = []): Promise<number> {
  const [row] = await rows<{ total: number | string }>(sql, values);
  return Number(row?.total ?? 0);
}

async function pageMedia(): Promise<{
  heroMediaId: string | null;
  socialMediaId: string | null;
  lockVersion: number;
}> {
  const [page] = await rows<{
    heroMediaId: string | null;
    socialMediaId: string | null;
    lockVersion: number;
  }>(
    'SELECT hero_media_id AS heroMediaId, social_media_id AS socialMediaId, lock_version AS lockVersion FROM pages WHERE id = ?',
    [pageId]
  );
  if (!page) throw new Error('The test page is missing.');
  return page;
}

async function insertImage(id: string, filename: string): Promise<void> {
  await run(
    `INSERT INTO media_assets
       (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height, lock_version)
     VALUES (?, ?, ?, ?, 'image/png', 68, 1, 1, 1)`,
    [
      id,
      createHash('sha256').update(id).digest('hex'),
      filename,
      `originals/${id}.png`
    ]
  );
}

async function adminSave(fields: Record<string, string>): Promise<void> {
  const { lockVersion } = await pageMedia();
  // The editor posts the current body back, stable block ids included.
  const [page] = await rows<{ bodyHtml: string }>(
    'SELECT body_html AS bodyHtml FROM pages WHERE id = ?',
    [pageId]
  );
  if (!page) throw new Error('The test page is missing.');
  const action = engine.createAdminPageEditorActions(
    engine.getOperationRegistry()
  ).save;
  const result = await action({
    request: new Request(
      `https://example.test/admin/edit/${primaryLocale}/${slug}?/save`,
      {
        method: 'POST',
        body: new URLSearchParams({
          h1: 'Admin media page',
          introduction: 'Saved through the admin editor.',
          bodyHtml: page.bodyHtml || '<p>Body copy.</p>',
          lockVersion: String(lockVersion),
          ...fields
        })
      }
    ),
    locals: {
      user: { id: adminUserId, role: 'admin' },
      session: { id: 'admin-session' }
    } as unknown as App.Locals,
    params: { locale: primaryLocale, slug },
    getClientAddress: () => '127.0.0.1'
  });
  expect(result).toMatchObject({ success: true });
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-admin-media-'));
  process.env.MEDIA_ROOT = mediaRoot;

  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z'
  });
  openPools.push(fixture);
  const tables = await count(
    'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (tables !== 0) {
    throw new Error(
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema; the domain matrix provisions one per run.'
    );
  }
  await migrate(drizzle({ client: fixture }), { migrationsFolder });
  await run(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Database test administrator', 'administrator@verify.invalid', TRUE, 'admin')",
    [adminUserId]
  );

  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);

  await engine.ensureSiteBaseline();
  primaryLocale =
    engine.getConfiguredSiteDefinition().localization.primaryLocale;
  const created = await engine.createSourcePage(
    {
      h1: 'Admin media page',
      introduction: 'Saved through the admin editor.',
      slug
    },
    adminApiActor
  );
  expect(created).toMatchObject({ ok: true, status: 201 });
  if (!created.ok) throw new Error(created.message);
  pageId = created.page.id;

  await insertImage(heroImage, 'hero.png');
  await insertImage(socialImage, 'social.png');
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('admin page save media fields', () => {
  it('stores the posted hero and social media ids', async () => {
    await adminSave({ heroMediaId: heroImage, socialMediaId: socialImage });

    const page = await pageMedia();
    expect(page.heroMediaId).toBe(heroImage);
    expect(page.socialMediaId).toBe(socialImage);
  });

  it('keeps both images when the fields are absent from the form', async () => {
    await adminSave({});

    const page = await pageMedia();
    expect(page.heroMediaId).toBe(heroImage);
    expect(page.socialMediaId).toBe(socialImage);
  });

  it('removes the social image when its field is posted empty', async () => {
    await adminSave({ socialMediaId: '' });

    const page = await pageMedia();
    expect(page.socialMediaId).toBeNull();
    expect(page.heroMediaId).toBe(heroImage);
  });
});
