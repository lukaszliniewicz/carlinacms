import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

// The News configuration against a real, freshly migrated schema: the
// defaults before a News row exists, the read from the News row, the write
// under the shared site lock, the stale refusal, the single-row upsert, the
// rollback of the write when the shared transaction fails after it, and the
// default fallback while the News table is absent. The schema is the
// reference site's journal, so the engine's legacy News columns are already
// gone and nothing here can read or write them.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);
const newsMigrationsFolder = path.join(
  repositoryRoot,
  'packages/modules/news/migrations'
);

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'news-configuration.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
  const [database, baseline, configuration, cache] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/sveltekit/server/site-baseline'),
    import('@carlinacms/module-news/server/configuration'),
    import('@carlinacms/sveltekit/server/server-cache')
  ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    getNewsConfiguration: configuration.getNewsConfiguration,
    updateNewsConfiguration: configuration.updateNewsConfiguration,
    invalidateNewsCache: () => cache.invalidateServerCache('news:configuration')
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b';
const admin: SiteActor = {
  userId: adminId,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};

const openPools: Pool[] = [];
let fixture: Pool;
let engine: Engine;

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

async function applyNewsMigration(name: string): Promise<void> {
  await fixture.query(
    await readFile(path.join(newsMigrationsFolder, name), 'utf8')
  );
}

type StoredNews = { id: string; enabled: boolean; slug: string };

/** MySQL and MariaDB both return the boolean column as 0 or 1. */
async function newsRows(): Promise<StoredNews[]> {
  const stored = await rows<{
    id: string;
    enabled: number | string;
    slug: string;
  }>('SELECT id, enabled, slug FROM news_configuration ORDER BY id');
  return stored.map((row) => ({
    id: row.id,
    enabled: Number(row.enabled) === 1,
    slug: row.slug
  }));
}

async function siteLockVersion(): Promise<number> {
  const [row] = await rows<{ lockVersion: number }>(
    "SELECT lock_version AS lockVersion FROM site_configuration WHERE id = 'site'"
  );
  if (!row) throw new Error('The site configuration row is missing.');
  return Number(row.lockVersion);
}

beforeAll(async () => {
  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z',
    // The News migrations are applied as their real multi-statement SQL files.
    multipleStatements: true
  });
  openPools.push(fixture);
  const [tables] = await rows<{ total: number | string }>(
    'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (Number(tables?.total ?? 0) !== 0) {
    throw new Error(
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
    );
  }
  await migrate(drizzle({ client: fixture }), { migrationsFolder });
  // The reference journal carries the same drop as the engine's 0010, so the
  // legacy columns are already gone. No site configuration row exists yet, so
  // the module's own migrations create the table and copy nothing.
  await applyNewsMigration('0002-news-configuration.sql');
  await applyNewsMigration('0003-news-configuration-resync.sql');
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
});

describe('News configuration', () => {
  it('keeps the legacy News columns out of the migrated schema', async () => {
    const columns = await rows<{ name: string }>(
      "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'site_configuration' ORDER BY ordinal_position"
    );
    expect(columns.map((column) => column.name)).toEqual([
      'id',
      'primary_locale',
      'translation_review_policy',
      'lock_version',
      'created_at',
      'updated_at'
    ]);
  });

  it('reads the defaults when the site has no News configuration row', async () => {
    expect(await newsRows()).toEqual([]);
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: true,
      slug: 'news',
      lockVersion: 1
    });
  });

  it('reads the stored settings from the News row', async () => {
    await fixture.query(
      "INSERT INTO news_configuration (id, enabled, slug) VALUES ('site', 0, 'journal')"
    );
    engine.invalidateNewsCache();
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: false,
      slug: 'journal',
      lockVersion: 1
    });
  });

  it('keeps the stored settings when a save changes only the review policy', async () => {
    const before = await engine.getNewsConfiguration();
    const updated = await engine.updateNewsConfiguration(
      {
        lockVersion: before.lockVersion,
        translationReviewPolicy: 'required'
      },
      admin
    );
    expect(updated).toMatchObject({
      ok: true,
      status: 200,
      data: {
        newsEnabled: false,
        newsSlug: 'journal',
        translationReviewPolicy: 'required',
        lockVersion: before.lockVersion + 1
      }
    });
    expect(await newsRows()).toEqual([
      { id: 'site', enabled: false, slug: 'journal' }
    ]);
    expect(await siteLockVersion()).toBe(before.lockVersion + 1);
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: false,
      slug: 'journal',
      lockVersion: before.lockVersion + 1
    });
    const [audit] = await rows<{ total: number | string }>(
      "SELECT COUNT(*) AS total FROM audit_events WHERE action = 'site.modules.update' AND entity_type = 'site_configuration' AND entity_id = 'site'"
    );
    expect(Number(audit?.total)).toBe(1);
  });

  it('refuses a stale lock version and leaves both rows unchanged', async () => {
    const current = await engine.getNewsConfiguration();
    const refused = await engine.updateNewsConfiguration(
      {
        lockVersion: current.lockVersion - 1,
        newsEnabled: true,
        newsSlug: 'stale-write'
      },
      admin
    );
    expect(refused).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.configuration_changed_elsewhere',
      message:
        'Site configuration changed elsewhere. Read it again before saving.',
      details: {
        code: 'news.configuration_changed_elsewhere',
        currentLockVersion: current.lockVersion
      }
    });
    expect(await newsRows()).toEqual([
      { id: 'site', enabled: false, slug: 'journal' }
    ]);
    expect(await siteLockVersion()).toBe(current.lockVersion);
    await expect(engine.getNewsConfiguration()).resolves.toEqual(current);
  });

  it('upserts the same News row on the next update', async () => {
    const current = await engine.getNewsConfiguration();
    const updated = await engine.updateNewsConfiguration(
      {
        lockVersion: current.lockVersion,
        newsEnabled: true,
        newsSlug: 'updates'
      },
      admin
    );
    expect(updated).toMatchObject({
      ok: true,
      status: 200,
      data: {
        newsEnabled: true,
        newsSlug: 'updates',
        lockVersion: current.lockVersion + 1
      }
    });
    expect(await newsRows()).toEqual([
      { id: 'site', enabled: true, slug: 'updates' }
    ]);
    expect(await siteLockVersion()).toBe(current.lockVersion + 1);
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: true,
      slug: 'updates',
      lockVersion: current.lockVersion + 1
    });
  });

  it('rolls the News write back when the shared transaction fails after it', async () => {
    const before = await engine.getNewsConfiguration();
    await fixture.query(
      "CREATE TRIGGER audit_events_unavailable BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_events unavailable in the database test'"
    );
    try {
      const failure = await engine
        .updateNewsConfiguration(
          {
            lockVersion: before.lockVersion,
            newsEnabled: false,
            newsSlug: 'rolled-back'
          },
          admin
        )
        .then(
          () => null,
          (cause: unknown) => cause
        );
      // Drizzle wraps the driver error; the cause is the trigger's refusal.
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).cause).toBeInstanceOf(Error);
      expect(((failure as Error).cause as Error).message).toMatch(
        /audit_events unavailable in the database test/u
      );
    } finally {
      await fixture.query('DROP TRIGGER IF EXISTS audit_events_unavailable');
    }
    expect(await siteLockVersion()).toBe(before.lockVersion);
    expect(await newsRows()).toEqual([
      { id: 'site', enabled: true, slug: 'updates' }
    ]);
    await expect(engine.getNewsConfiguration()).resolves.toEqual(before);
  });

  it('falls back to the defaults while the News table is absent', async () => {
    const before = await engine.getNewsConfiguration();
    // A code-first deploy serves before the migration runs, and a rollback can
    // drop the table before the previous release's code is back. The
    // development content fallback answers the defaults, never another source.
    await fixture.query('DROP TABLE news_configuration');
    engine.invalidateNewsCache();
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: true,
      slug: 'news',
      lockVersion: 1
    });
    // Restore the table the way the migrations create it, so the suite leaves
    // a complete schema behind. The legacy columns it copied from on an older
    // schema are gone, so the restored table stays empty.
    await applyNewsMigration('0002-news-configuration.sql');
    await applyNewsMigration('0003-news-configuration-resync.sql');
    engine.invalidateNewsCache();
    expect(await newsRows()).toEqual([]);
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: true,
      slug: 'news',
      lockVersion: before.lockVersion
    });
  });
});
