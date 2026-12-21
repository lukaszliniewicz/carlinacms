import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createConnection,
  type Connection,
  type RowDataPacket
} from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// @carlinacms/sveltekit:0010 drops the legacy News columns that the News
// module replaced with news_configuration. This suite starts from the
// 0.13.1 reference-site history, installs the News configuration, drifts the
// legacy columns away from the News row the way 0.13.0 leaves them, and then
// applies, rolls back and re-applies the migration.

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
const engineMigrationsFolder = path.join(
  repositoryRoot,
  'packages/cms-sveltekit/migrations'
);
const migrationPrefix = '0010-drop-legacy-news-columns';

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'news-legacy-columns-migration.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
// imported, so the engine modules below are imported dynamically.
process.env.DATABASE_URL = testDatabaseUrl;

function statements(file: string) {
  return readFileSync(file, 'utf8')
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

function journalEntries() {
  const journal = JSON.parse(
    readFileSync(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; tag: string }> };
  return journal.entries;
}

async function applyThrough(connection: Connection, lastTag: string) {
  const entries = journalEntries();
  const target = entries.find((entry) => entry.tag === lastTag);
  if (!target) throw new Error(`Migration ${lastTag} is not in the journal`);
  for (const entry of entries) {
    if (entry.idx > target.idx) break;
    await applyFile(
      connection,
      path.join(migrationsFolder, `${entry.tag}.sql`)
    );
  }
}

async function applyNewsMigration(connection: Connection, name: string) {
  await connection.query(
    readFileSync(path.join(newsMigrationsFolder, name), 'utf8')
  );
}

async function applyEngineMigration(connection: Connection, suffix: string) {
  await connection.query(
    readFileSync(
      path.join(engineMigrationsFolder, `${migrationPrefix}.${suffix}.sql`),
      'utf8'
    )
  );
}

async function check(connection: Connection, sql: string) {
  const [rows] = await connection.query<RowDataPacket[]>(sql);
  const rowSets = Array.isArray(rows) ? rows.flat() : rows;
  const row = [...(rowSets as RowDataPacket[])]
    .reverse()
    .find(
      (candidate) =>
        candidate && typeof candidate === 'object' && 'ok' in candidate
    );
  if (!row) throw new Error('The check returned no ok row.');
  return { ok: Number(row.ok) === 1, message: String(row.message ?? '') };
}

let connection: Connection;
let enginePool: { end: () => Promise<void> } | null = null;
let engine: {
  getCoreSiteOverview: () => Promise<unknown>;
  getNewsConfiguration: () => Promise<unknown>;
};

beforeAll(async () => {
  const target = new URL(testDatabaseUrl);
  connection = await createConnection({
    // URL keeps an IPv6 literal in brackets; the socket wants it bare.
    host: target.hostname.replace(/^\[|\]$/gu, ''),
    port: Number(target.port || 3306),
    user: decodeURIComponent(target.username),
    password: decodeURIComponent(target.password),
    database: decodeURIComponent(target.pathname.replace(/^\/+/u, '')),
    multipleStatements: true
  });

  const [tables] = await connection.query<RowDataPacket[]>(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (tables.length > 0) {
    throw new Error(
      'news-legacy-columns-migration.test requires a fresh empty schema; it refuses one that has tables.'
    );
  }

  await applyThrough(connection, '0011_dapper_captain_cross');
  // The News migrations copy the legacy columns, which this schema still has.
  await applyNewsMigration(connection, '0002-news-configuration.sql');
  await applyNewsMigration(connection, '0003-news-configuration-resync.sql');
  await import('$lib/site/application');
  const [database, service, configuration] = await Promise.all([
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/sveltekit/server/site-configuration-service'),
    import('@carlinacms/module-news/server/configuration')
  ]);
  enginePool = database.pool;
  engine = {
    getCoreSiteOverview: service.getCoreSiteOverview,
    getNewsConfiguration: configuration.getNewsConfiguration
  };
});

afterAll(async () => {
  await enginePool?.end();
  await connection.end();
});

describe('the 0.14.0 legacy News column migration', () => {
  it('accepts stale legacy values, drops both columns and leaves the engine reading the row', async () => {
    await connection.query(`
      INSERT INTO site_configuration (id, primary_locale, news_enabled, news_slug)
      VALUES ('site', 'en', 1, 'news')
    `);
    // 0.13.0 writes only the News row, so the legacy columns stay behind.
    await connection.query(`
      INSERT INTO news_configuration (id, enabled, slug) VALUES ('site', 0, 'journal')
    `);

    const preflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.preflight.sql`),
        'utf8'
      )
    );
    expect(preflight).toEqual({ ok: true, message: 'ready' });

    await connection.query(
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.sql`),
        'utf8'
      )
    );
    const postflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.postflight.sql`),
        'utf8'
      )
    );
    expect(postflight).toEqual({ ok: true, message: 'ready' });

    const [columns] = await connection.query<RowDataPacket[]>(`
      SELECT column_name AS name
        FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'site_configuration'
       ORDER BY ordinal_position
    `);
    expect(columns.map((column) => column.name)).toEqual([
      'id',
      'primary_locale',
      'translation_review_policy',
      'lock_version',
      'created_at',
      'updated_at'
    ]);

    // The engine's full-row configuration read no longer names the columns.
    await expect(engine.getCoreSiteOverview()).resolves.toMatchObject({
      ok: true,
      data: { configuration: { primaryLocale: 'en' } }
    });
    await expect(engine.getNewsConfiguration()).resolves.toEqual({
      enabled: false,
      slug: 'journal',
      lockVersion: 1
    });
  });

  it('restores the columns and their values from the News row on rollback', async () => {
    await applyEngineMigration(connection, 'rollback');
    const postRollback = await check(
      connection,
      readFileSync(
        path.join(
          engineMigrationsFolder,
          `${migrationPrefix}.post-rollback.sql`
        ),
        'utf8'
      )
    );
    expect(postRollback).toEqual({ ok: true, message: 'ready' });

    const [rows] = await connection.query<RowDataPacket[]>(`
      SELECT news_enabled, news_slug
        FROM site_configuration
       WHERE id = 'site'
    `);
    expect(Number(rows[0]?.news_enabled)).toBe(0);
    expect(rows[0]?.news_slug).toBe('journal');

    await connection.query(
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.sql`),
        'utf8'
      )
    );
    const postflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.postflight.sql`),
        'utf8'
      )
    );
    expect(postflight).toEqual({ ok: true, message: 'ready' });
  });

  it('drops the columns beside a site row that has no News row and holds the defaults', async () => {
    await applyEngineMigration(connection, 'rollback');
    await connection.query(`
      INSERT INTO site_configuration (id, primary_locale, news_enabled, news_slug)
      VALUES ('other', 'en', 1, 'news')
    `);

    const preflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.preflight.sql`),
        'utf8'
      )
    );
    expect(preflight).toEqual({ ok: true, message: 'ready' });

    await connection.query(
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.sql`),
        'utf8'
      )
    );
    const postflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.postflight.sql`),
        'utf8'
      )
    );
    expect(postflight).toEqual({ ok: true, message: 'ready' });
  });

  it('refuses non-default values that never reached the News row', async () => {
    await applyEngineMigration(connection, 'rollback');
    await connection.query(`
      UPDATE site_configuration
         SET news_enabled = 0, news_slug = 'updates'
       WHERE id = 'other'
    `);

    const preflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.preflight.sql`),
        'utf8'
      )
    );
    expect(preflight.ok).toBe(false);
    expect(preflight.message).toContain('never reached news_configuration');
    expect(preflight.message).toContain('@carlinacms/module-news:0003');
    expect(preflight.message).toContain(
      "copy the row's news_enabled and news_slug into news_configuration"
    );

    const [columns] = await connection.query<RowDataPacket[]>(`
      SELECT COUNT(*) AS total
        FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'site_configuration'
         AND column_name IN ('news_enabled', 'news_slug')
    `);
    expect(Number(columns[0]?.total)).toBe(2);

    await connection.query("DELETE FROM site_configuration WHERE id = 'other'");
    await connection.query(
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.sql`),
        'utf8'
      )
    );
    const postflight = await check(
      connection,
      readFileSync(
        path.join(engineMigrationsFolder, `${migrationPrefix}.postflight.sql`),
        'utf8'
      )
    );
    expect(postflight).toEqual({ ok: true, message: 'ready' });
  });
});
