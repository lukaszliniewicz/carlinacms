import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// Page correctness against a real, freshly migrated, empty schema: the site
// baseline guard, the stale-lock refusal and media protection for the live
// publication. Engine functions do everything under test; raw SQL only sets
// up fixtures and reads rows back.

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
  // The reference site bootstrap configures the CMS application context and
  // the server application runtime that the engine services read.
  await import('$lib/site/application');
  const [
    database,
    context,
    baseline,
    maintenance,
    operations,
    writer,
    lifecycle,
    repair,
    media,
    redirects,
    locales
  ] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/core/application-context'),
    import('@carlinacms/sveltekit/server/site-baseline'),
    import('@carlinacms/sveltekit/server/maintenance-service'),
    import('@carlinacms/sveltekit/server/api/operations'),
    import('@carlinacms/sveltekit/server/content/page-writer'),
    import('@carlinacms/sveltekit/server/content/page-lifecycle-service'),
    import('@carlinacms/sveltekit/server/content/page-media-usage-repair'),
    import('@carlinacms/sveltekit/server/media-admin-service'),
    import('@carlinacms/sveltekit/server/redirect-service'),
    import('@carlinacms/sveltekit/server/locale-admin-service')
  ]);
  return {
    pool: database.pool,
    getConfiguredCmsRegistry: context.getConfiguredCmsRegistry,
    getConfiguredSiteDefinition: context.getConfiguredSiteDefinition,
    getSiteBaselineStatus: baseline.getSiteBaselineStatus,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    siteBaselineHealthRuntime: baseline.siteBaselineHealthRuntime,
    getMaintenanceStatus: maintenance.getMaintenanceStatus,
    createSourcePage: operations.createSourcePage,
    mutateApiPage: operations.mutateApiPage,
    savePageMutation: writer.savePageMutation,
    unpublishPage: lifecycle.unpublishPage,
    repairPageMediaUsages: repair.repairPageMediaUsages,
    deleteMediaAsset: media.deleteMediaAsset,
    createPageTranslation: operations.createPageTranslation,
    createRedirect: redirects.createRedirect,
    createLocale: locales.createLocale
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminActor: SiteActor = {
  userId: '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b',
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
// The operation layer gives a signed-in administrator this API actor.
const adminApiActor: ApiActor = {
  userId: adminActor.userId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: adminActor.ipAddress,
  surface: 'admin'
};
const sourcePage = {
  h1: 'Database page',
  introduction: 'Created by the database integration test.',
  slug: 'database-page'
};
// Fixed identifiers keep usage rows in a readable A-before-B order.
const imageA = 'a0000000-0000-4000-8000-00000000000a';
const imageB = 'b0000000-0000-4000-8000-00000000000b';
const repairAction = 'maintenance.page-media-usages.repair';

const openPools: Pool[] = [];
let mediaRoot: string | undefined;
let fixture: Pool;
let engine: Engine;
let pageId: string;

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

async function pageRow(): Promise<Record<string, unknown> | undefined> {
  const [page] = await rows<Record<string, unknown>>(
    'SELECT * FROM pages WHERE id = ?',
    [pageId]
  );
  return page;
}

async function pageLockVersion(): Promise<number> {
  const [page] = await rows<{ lockVersion: number }>(
    'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
    [pageId]
  );
  if (!page) throw new Error('The test page is missing.');
  return page.lockVersion;
}

function pageUsages() {
  return rows<{ mediaId: string; field: string }>(
    "SELECT media_id AS mediaId, field FROM media_usages WHERE owner_type = 'page' AND owner_id = ? ORDER BY media_id, field",
    [pageId]
  );
}

const usage = (mediaId: string, field: string) => ({ mediaId, field });

async function mediaExists(id: string): Promise<boolean> {
  return (
    (await count('SELECT COUNT(*) AS total FROM media_assets WHERE id = ?', [
      id
    ])) === 1
  );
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

/** A complete page-writer input: the writer resets any field a save omits. */
function pageInput(
  lockVersion: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    h1: sourcePage.h1,
    introduction: sourcePage.introduction,
    bodyHtml: '<p>Body copy.</p>',
    heroAlt: 'A test image',
    lockVersion,
    ...overrides
  };
}

function writePage(intent: 'save' | 'publish', input: Record<string, unknown>) {
  return engine.savePageMutation({
    pageId,
    input,
    intent,
    access: { user: { id: adminActor.userId }, isAdmin: true },
    ipAddress: adminActor.ipAddress,
    surface: 'admin'
  });
}

/** Saves or publishes against the page's current lock version. */
async function writeCurrentPage(
  intent: 'save' | 'publish',
  overrides: Record<string, unknown>
): Promise<void> {
  const result = await writePage(
    intent,
    pageInput(await pageLockVersion(), overrides)
  );
  expect(result).toMatchObject({ ok: true, status: 200 });
}

/** Readiness contributions of the site baseline runtime. */
async function baselineHealth() {
  const runtime = engine.siteBaselineHealthRuntime;
  if (!runtime.health)
    throw new Error('The site baseline runtime declares no health check.');
  return runtime.health();
}

beforeAll(async () => {
  // Deleting media also deletes its stored files; keep that in scratch space.
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-content-verify-'));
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
  // No page writer requires a user row, but audit rows should name a real
  // administrator rather than a dangling identifier.
  await run(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Database test administrator', 'administrator@verify.invalid', TRUE, 'admin')",
    [adminActor.userId]
  );

  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('P0.1 site baseline', () => {
  it('reports a freshly migrated database as not set up', async () => {
    expect(await engine.getSiteBaselineStatus()).toMatchObject({
      ready: false,
      configuration: false,
      command: 'pnpm db:seed'
    });
  });

  it('fails readiness with the seed command as the remedy', async () => {
    const health = await baselineHealth();
    expect(health).toHaveLength(1);
    expect(health[0]).toMatchObject({
      status: 'error',
      summary: expect.stringContaining('pnpm db:seed')
    });
  });

  it('shows the dashboard as unavailable until the site is seeded', async () => {
    expect(await engine.getMaintenanceStatus()).toMatchObject({
      ok: true,
      data: {
        status: 'unavailable',
        issues: expect.arrayContaining([
          expect.stringContaining('pnpm db:seed')
        ])
      }
    });
  });

  it('refuses to create a page while the baseline is missing', async () => {
    expect(
      await engine.createSourcePage(sourcePage, adminApiActor)
    ).toMatchObject({ ok: false, status: 409, code: 'site_baseline_missing' });
    expect(await count('SELECT COUNT(*) AS total FROM pages')).toBe(0);
    expect(await count('SELECT COUNT(*) AS total FROM page_groups')).toBe(0);
  });

  it('creates the baseline once, then changes nothing', async () => {
    const site = engine.getConfiguredSiteDefinition();
    const declaredLocales = site.localization.locales.map(
      (locale) => locale.code
    );
    expect(declaredLocales).toContain(site.localization.primaryLocale);

    expect(await engine.ensureSiteBaseline()).toMatchObject({
      changed: true,
      configurationCreated: true,
      localesCreated: declaredLocales
    });
    expect(await engine.ensureSiteBaseline()).toMatchObject({
      changed: false,
      configurationCreated: false,
      localesCreated: []
    });
  });

  it('reports the seeded site as ready and creates pages', async () => {
    expect(await engine.getSiteBaselineStatus()).toMatchObject({
      ready: true
    });
    const [health] = await baselineHealth();
    expect(['ok', 'warning']).toContain(health?.status);

    const created = await engine.createSourcePage(sourcePage, adminApiActor);
    expect(created).toMatchObject({ ok: true, status: 201 });
    if (!created.ok) throw new Error(created.message);
    pageId = created.page.id;
  });
});

describe('P0.2 no lock adoption', () => {
  it('refuses a stale lock version and leaves the page unchanged', async () => {
    const createdLock = await pageLockVersion();
    expect(
      await writePage('save', pageInput(createdLock, { h1: 'Saved once' }))
    ).toMatchObject({
      ok: true,
      status: 200,
      body: { lockVersion: createdLock + 1 }
    });

    const before = await pageRow();
    const auditEvents = await count(
      'SELECT COUNT(*) AS total FROM audit_events'
    );
    expect(
      await writePage('save', pageInput(createdLock, { h1: 'Stale overwrite' }))
    ).toMatchObject({
      ok: false,
      status: 409,
      body: { success: false, conflict: true, lockVersion: createdLock + 1 }
    });
    expect(before).toMatchObject({
      lock_version: createdLock + 1,
      h1: 'Saved once'
    });
    expect(await pageRow()).toEqual(before);
    expect(await count('SELECT COUNT(*) AS total FROM audit_events')).toBe(
      auditEvents
    );
  });

  it('refuses an operation save that names no lock version', async () => {
    const before = await pageRow();
    // Every field the operation layer receives is optional except the lock,
    // so a client that drops it must be refused, not given the stored one.
    expect(
      await engine.mutateApiPage(
        pageId,
        { h1: 'Unlocked overwrite' },
        'save',
        adminApiActor
      )
    ).toMatchObject({
      ok: false,
      status: 400,
      body: { success: false, fieldErrors: { lockVersion: expect.any(Array) } }
    });
    expect(await pageRow()).toEqual(before);

    // The same save naming the current version goes through.
    expect(
      await engine.mutateApiPage(
        pageId,
        { h1: 'Locked save', lockVersion: await pageLockVersion() },
        'save',
        adminApiActor
      )
    ).toMatchObject({ ok: true, status: 200 });
    expect(await pageRow()).toMatchObject({
      h1: 'Locked save',
      lock_version: Number(before?.lock_version) + 1
    });
  });
});

describe('P0.3 media usages cover the live publication', () => {
  beforeAll(async () => {
    await insertImage(imageA, 'image-a.png');
    await insertImage(imageB, 'image-b.png');
  });

  it('uses a page whose editor profile allows a hero', async () => {
    const [page] = await rows<{ kind: string }>(
      'SELECT kind FROM pages WHERE id = ?',
      [pageId]
    );
    expect(
      engine.getConfiguredCmsRegistry().getPageEditorProfile('page', page?.kind)
        .fields.hero
    ).toEqual({ admin: true, frontend: true });
  });

  it('records the hero of the publication', async () => {
    await writeCurrentPage('publish', { heroMediaId: imageA });
    expect(await pageUsages()).toEqual([usage(imageA, 'hero')]);
  });

  it('keeps the live hero protected while a draft replaces it', async () => {
    await writeCurrentPage('save', { heroMediaId: imageB });
    expect(await pageUsages()).toEqual([
      usage(imageA, 'hero'),
      usage(imageB, 'hero')
    ]);

    // No draft column names A any more, so only the usage row recorded for
    // the live publication stands between A and deletion.
    expect(await engine.deleteMediaAsset(imageA, 1, adminActor)).toMatchObject({
      ok: false,
      status: 409,
      details: {
        pageUse: [],
        usages: [expect.objectContaining({ mediaId: imageA, ownerId: pageId })]
      }
    });
    expect(await mediaExists(imageA)).toBe(true);
  });

  it('releases the old hero once the draft is published', async () => {
    await writeCurrentPage('publish', { heroMediaId: imageB });
    expect(await pageUsages()).toEqual([usage(imageB, 'hero')]);

    expect(await engine.deleteMediaAsset(imageA, 1, adminActor)).toMatchObject({
      ok: true,
      status: 200,
      data: { deleted: true }
    });
    expect(await mediaExists(imageA)).toBe(false);
  });

  it('keeps live media protected when a draft drops it', async () => {
    await writeCurrentPage('save', { heroMediaId: null });
    expect(await pageUsages()).toEqual([usage(imageB, 'hero')]);
  });

  it('recomputes usages from the draft alone on unpublish', async () => {
    expect(
      await engine.unpublishPage(pageId, await pageLockVersion(), adminActor)
    ).toMatchObject({ ok: true, status: 200 });
    expect(
      await count(
        'SELECT COUNT(*) AS total FROM page_publications WHERE page_id = ?',
        [pageId]
      )
    ).toBe(0);
    // The draft names no media, and B was shown only by the removed
    // publication, so nothing is protected any more.
    expect(await pageUsages()).toEqual([]);
  });

  it('repairs missing usage rows, counting the live publication', async () => {
    // Publish B again, then drop it from the draft: from here on only the
    // live publication references B, which the repair must recognise.
    await writeCurrentPage('publish', { heroMediaId: imageB });
    await writeCurrentPage('save', { heroMediaId: null });
    expect(await pageUsages()).toEqual([usage(imageB, 'hero')]);
    await run(
      "DELETE FROM media_usages WHERE owner_type = 'page' AND owner_id = ?",
      [pageId]
    );
    const auditEvents = await count(
      'SELECT COUNT(*) AS total FROM audit_events'
    );

    expect(
      await engine.repairPageMediaUsages({ dryRun: true }, adminActor)
    ).toMatchObject({
      ok: true,
      data: {
        dryRun: true,
        pagesScanned: 1,
        pagesChanged: 1,
        usagesAdded: 1,
        usagesRemoved: 0,
        missingMediaTotal: 0
      }
    });
    expect(await pageUsages()).toEqual([]);
    expect(await count('SELECT COUNT(*) AS total FROM audit_events')).toBe(
      auditEvents
    );

    expect(
      await engine.repairPageMediaUsages({ dryRun: false }, adminActor)
    ).toMatchObject({
      ok: true,
      data: { dryRun: false, pagesChanged: 1, usagesAdded: 1, usagesRemoved: 0 }
    });
    expect(await pageUsages()).toEqual([usage(imageB, 'hero')]);
    expect(await count('SELECT COUNT(*) AS total FROM audit_events')).toBe(
      auditEvents + 1
    );
    expect(
      await rows(
        'SELECT actor_id AS actorId, entity_type AS entityType FROM audit_events WHERE action = ?',
        [repairAction]
      )
    ).toEqual([{ actorId: adminActor.userId, entityType: 'site' }]);

    expect(
      await engine.repairPageMediaUsages({ dryRun: false }, adminActor)
    ).toMatchObject({
      ok: true,
      data: { pagesChanged: 0, usagesAdded: 0, usagesRemoved: 0 }
    });
  });
});

describe('duplicate-key races', () => {
  // A concurrent writer wins the unique key between a service's own check and
  // its insert. The trigger makes the server raise the same ER_DUP_ENTRY
  // (errno 1062) that the lost race would, so the driver and Drizzle wrap it
  // exactly as they do in production. Drizzle 0.45 hides the driver code on
  // `.cause`, which used to turn these conflicts into unhandled errors.
  async function raceOn<T>(
    table: string,
    condition: string,
    attempt: () => Promise<T>
  ): Promise<T> {
    const trigger = `duplicate_key_race_${table}`;
    await run(`
      CREATE TRIGGER ${trigger} BEFORE INSERT ON ${table}
      FOR EACH ROW
      BEGIN
        IF ${condition} THEN
          SIGNAL SQLSTATE '23000' SET MYSQL_ERRNO = 1062,
            MESSAGE_TEXT = 'duplicate key race fixture';
        END IF;
      END
    `);
    try {
      return await attempt();
    } finally {
      await run(`DROP TRIGGER ${trigger}`);
    }
  }

  it('answers a redirect created concurrently with 409', async () => {
    const result = await raceOn('redirects', "NEW.from_path = '/race'", () =>
      engine.createRedirect(
        { fromPath: '/race', toPath: '/target' },
        adminActor
      )
    );
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      message: 'That source path already has a redirect.'
    });
    expect(
      await count(
        "SELECT COUNT(*) AS total FROM redirects WHERE from_path = '/race'"
      )
    ).toBe(0);
  });

  it('answers a locale created concurrently with 409', async () => {
    const [configuration] = await rows<{ lockVersion: number }>(
      "SELECT lock_version AS lockVersion FROM site_configuration WHERE id = 'site'"
    );
    const result = await raceOn('site_locales', "NEW.code = 'fr'", () =>
      engine.createLocale(
        {
          code: 'fr',
          englishName: 'French',
          nativeName: 'Français',
          ogLocale: 'fr_FR',
          configurationLockVersion: configuration?.lockVersion
        },
        adminActor
      )
    );
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      message: 'That locale code was created concurrently.'
    });
    expect(
      await count(
        "SELECT COUNT(*) AS total FROM site_locales WHERE code = 'fr'"
      )
    ).toBe(0);
  });

  it('answers a page translation created concurrently with 409', async () => {
    const result = await raceOn(
      'pages',
      "NEW.source_page_id IS NOT NULL AND NEW.locale = 'de'",
      () =>
        engine.createPageTranslation(
          pageId,
          { locale: 'de', slug: 'datenbank-seite' },
          adminApiActor
        )
    );
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      message: 'This translation or localized slug was created concurrently.'
    });
    expect(
      await count("SELECT COUNT(*) AS total FROM pages WHERE locale = 'de'")
    ).toBe(0);
  });

  it('does not turn another database failure into a conflict', async () => {
    await expect(
      raceOn('redirects', "NEW.from_path = '/failure'", async () => {
        await run('DROP TRIGGER duplicate_key_race_redirects');
        await run(`
          CREATE TRIGGER duplicate_key_race_redirects BEFORE INSERT ON redirects
          FOR EACH ROW SIGNAL SQLSTATE '40001' SET MYSQL_ERRNO = 1213,
            MESSAGE_TEXT = 'deadlock fixture'
        `);
        return engine.createRedirect(
          { fromPath: '/failure', toPath: '/target' },
          adminActor
        );
      })
    ).rejects.toThrow();
  });
});
