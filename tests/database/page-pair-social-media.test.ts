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

// The page-pair writer against a real, freshly migrated schema: a pair save
// must carry each side's socialMediaId with the single-page writer's rule —
// absent keeps the current shared image, null or empty removes it, and an
// id is stored only after the asset checks out as an image. Raw SQL only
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
  const [database, baseline, operations, pairWriter] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/sveltekit/server/site-baseline'),
    import('@carlinacms/sveltekit/server/api/operations'),
    import('@carlinacms/sveltekit/server/content/page-pair-writer')
  ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    createPageTranslation: operations.createPageTranslation,
    savePagePairMutation: pairWriter.savePagePairMutation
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
const sourceImage = 'a0000000-0000-4000-8000-00000000000a';
const targetImage = 'b0000000-0000-4000-8000-00000000000b';
const videoAsset = 'c0000000-0000-4000-8000-00000000000c';

const openPools: Pool[] = [];
let mediaRoot: string | undefined;
let fixture: Pool;
let engine: Engine;
let sourcePageId: string;
let targetPageId: string;
let pageGroupId: string;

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

interface PageRow {
  id: string;
  pageGroupId: string;
  h1: string;
  introduction: string;
  bodyHtml: string;
  heroVariant: string | null;
  heroMediaId: string | null;
  heroAlt: string | null;
  heroDecorative: number;
  heroFocalX: number;
  heroFocalY: number;
  seoTitle: string;
  metaDescription: string;
  socialTitle: string | null;
  socialDescription: string | null;
  socialMediaId: string | null;
  socialImageAlt: string;
  excludeFromSearch: number;
  lockVersion: number;
}

async function pageRow(id: string): Promise<PageRow> {
  const [page] = await rows<PageRow>(
    `SELECT id, page_group_id AS pageGroupId, h1, introduction,
            body_html AS bodyHtml, hero_variant AS heroVariant,
            hero_media_id AS heroMediaId, hero_alt AS heroAlt,
            hero_decorative AS heroDecorative, hero_focal_x AS heroFocalX,
            hero_focal_y AS heroFocalY, seo_title AS seoTitle,
            meta_description AS metaDescription,
            social_title AS socialTitle,
            social_description AS socialDescription,
            social_media_id AS socialMediaId,
            social_image_alt AS socialImageAlt,
            exclude_from_search AS excludeFromSearch,
            lock_version AS lockVersion
       FROM pages WHERE id = ?`,
    [id]
  );
  if (!page) throw new Error('The test page is missing.');
  return page;
}

/**
 * A pair-save input rebuilt from the stored row, as the editor posts it.
 * `socialMediaId` stays absent unless the caller sets it explicitly:
 * undefined omits the key, null and '' are posted as given.
 */
function pairInput(
  page: PageRow,
  socialMediaId: string | null | undefined
): Record<string, unknown> {
  return {
    h1: page.h1,
    introduction: page.introduction,
    bodyHtml: page.bodyHtml || '<p>Body copy.</p>',
    heroVariant: page.heroVariant ?? 'split',
    heroMediaId: page.heroMediaId,
    heroAlt: page.heroAlt ?? '',
    heroDecorative: Boolean(page.heroDecorative),
    heroFocalX: page.heroFocalX,
    heroFocalY: page.heroFocalY,
    seoTitle: page.seoTitle,
    metaDescription: page.metaDescription,
    socialTitle: page.socialTitle ?? '',
    socialDescription: page.socialDescription ?? '',
    ...(socialMediaId === undefined ? {} : { socialMediaId }),
    socialImageAlt: page.socialImageAlt,
    excludeFromSearch: Boolean(page.excludeFromSearch),
    lockVersion: page.lockVersion
  };
}

async function pairSave(social: {
  source?: string | null;
  target?: string | null;
}) {
  const source = await pageRow(sourcePageId);
  const target = await pageRow(targetPageId);
  return engine.savePagePairMutation({
    pageGroupId,
    sourcePageId,
    targetPageId,
    sourceInput: pairInput(source, social.source),
    targetInput: pairInput(target, social.target),
    intent: 'save',
    access: { user: { id: adminUserId }, isAdmin: true },
    ipAddress: '127.0.0.1'
  });
}

async function insertAsset(
  id: string,
  filename: string,
  mimeType: string
): Promise<void> {
  await run(
    `INSERT INTO media_assets
       (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height, lock_version)
     VALUES (?, ?, ?, ?, ?, 68, 1, 1, 1)`,
    [
      id,
      createHash('sha256').update(id).digest('hex'),
      filename,
      `originals/${id}.${filename.split('.').pop()}`,
      mimeType
    ]
  );
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-pair-social-'));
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
  const created = await engine.createSourcePage(
    {
      h1: 'Pair social page',
      introduction: 'Saved as a translation pair.',
      slug: 'pair-social-page'
    },
    adminApiActor
  );
  expect(created).toMatchObject({ ok: true, status: 201 });
  if (!created.ok) throw new Error(created.message);
  sourcePageId = created.page.id;
  pageGroupId = created.page.pageGroupId;

  const translated = await engine.createPageTranslation(
    sourcePageId,
    { locale: 'de', slug: 'paar-social-media-seite' },
    adminApiActor
  );
  expect(translated).toMatchObject({ ok: true });
  const [target] = await rows<{ id: string }>(
    "SELECT id FROM pages WHERE page_group_id = ? AND locale = 'de'",
    [pageGroupId]
  );
  if (!target) throw new Error('The translation page is missing.');
  targetPageId = target.id;

  await insertAsset(sourceImage, 'source.png', 'image/png');
  await insertAsset(targetImage, 'target.png', 'image/png');
  await insertAsset(videoAsset, 'clip.mp4', 'video/mp4');
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('pair save social media', () => {
  it('stores the posted social media ids on both pages', async () => {
    const result = await pairSave({
      source: sourceImage,
      target: targetImage
    });
    expect(result).toMatchObject({ ok: true, status: 200 });

    expect((await pageRow(sourcePageId)).socialMediaId).toBe(sourceImage);
    expect((await pageRow(targetPageId)).socialMediaId).toBe(targetImage);
  });

  it('keeps both social images when the fields are absent', async () => {
    const result = await pairSave({});
    expect(result).toMatchObject({ ok: true, status: 200 });

    expect((await pageRow(sourcePageId)).socialMediaId).toBe(sourceImage);
    expect((await pageRow(targetPageId)).socialMediaId).toBe(targetImage);
  });

  it('removes the target social image when null is posted', async () => {
    const result = await pairSave({ target: null });
    expect(result).toMatchObject({ ok: true, status: 200 });

    expect((await pageRow(targetPageId)).socialMediaId).toBeNull();
    expect((await pageRow(sourcePageId)).socialMediaId).toBe(sourceImage);
  });

  it('removes the source social image when an empty string is posted', async () => {
    const result = await pairSave({ source: '' });
    expect(result).toMatchObject({ ok: true, status: 200 });

    expect((await pageRow(sourcePageId)).socialMediaId).toBeNull();
    expect((await pageRow(targetPageId)).socialMediaId).toBeNull();
  });

  it('refuses a non-image social media id and leaves both pages unchanged', async () => {
    const sourceBefore = await pageRow(sourcePageId);
    const targetBefore = await pageRow(targetPageId);

    const result = await pairSave({ target: videoAsset });

    expect(result).toMatchObject({
      ok: false,
      status: 400,
      body: {
        success: false,
        message: expect.stringContaining('social image')
      }
    });
    expect(await pageRow(sourcePageId)).toEqual(sourceBefore);
    expect(await pageRow(targetPageId)).toEqual(targetBefore);
  });
});
