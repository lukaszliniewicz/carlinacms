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

// Publishing a page and adding a redirect from its address, at the same
// moment, with no redirect anywhere yet. Both writers serialise on the rows of
// the redirect table; with no row there is nothing to wait on, so each could
// miss the other and leave a live page behind a redirect nobody can see past.
// This file runs against a schema of its own, whose redirect table stays empty
// until the race under test adds the first one.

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
// imported, so every engine import below is dynamic.
process.env.DATABASE_URL = testDatabaseUrl;

async function loadEngine() {
  await import('$lib/site/application');
  const [baseline, operations, worker, schedules, redirects, database] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/api/operations'),
      import('@carlinacms/sveltekit/server/page-publication-worker'),
      import('@carlinacms/sveltekit/server/content/page-schedule-service'),
      import('@carlinacms/sveltekit/server/redirect-service'),
      import('@carlinacms/sveltekit/server/db')
    ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    mutateApiPage: operations.mutateApiPage,
    runPagePublicationCycle: worker.runPagePublicationCycle,
    schedulePage: schedules.schedulePage,
    readPageScheduleVersion: schedules.readPageScheduleVersion,
    createRedirect: redirects.createRedirect
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b';
const adminActor: SiteActor = {
  userId: adminId,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
const adminApiActor: ApiActor = {
  userId: adminId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};

const openPools: Pool[] = [];
let mediaRoot: string | undefined;
let fixture: Pool;
let engine: Engine;

async function run(sql: string, values: unknown[] = []): Promise<void> {
  await fixture.query(sql, values);
}

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

async function createPage(slug: string): Promise<string> {
  const result = await engine.createSourcePage(
    {
      h1: `Page ${slug}`,
      introduction: 'Created by the first redirect race test.',
      slug
    },
    adminApiActor
  );
  if (!result.ok) throw new Error(`Page ${slug} was not created.`);
  return String(result.page.id);
}

async function lockOf(pageId: string): Promise<number> {
  const [page] = await rows<{ lockVersion: number }>(
    'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
    [pageId]
  );
  return page!.lockVersion;
}

async function statusOf(pageId: string): Promise<string> {
  const [page] = await rows<{ status: string }>(
    'SELECT status FROM pages WHERE id = ?',
    [pageId]
  );
  return page!.status;
}

async function activeRedirects(fromPath: string): Promise<number> {
  const [row] = await rows<{ total: number }>(
    'SELECT COUNT(*) AS total FROM redirects WHERE from_path = ? AND active = TRUE',
    [fromPath]
  );
  return Number(row!.total);
}

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Holds the page's publication open after it has read the redirect table: the
 * trigger runs when the page row is updated to published, which every
 * publication does last of the steps that matter. Returns once the
 * publication is inside it, so the redirect can be added mid-publication.
 */
async function stallPublicationOf(pageId: string): Promise<string> {
  const name = `stall_${pageId.replace(/-/gu, '').slice(0, 12)}`;
  await run(`DROP TRIGGER IF EXISTS ${name}`);
  await run(
    `CREATE TRIGGER ${name} BEFORE UPDATE ON pages FOR EACH ROW
     BEGIN
       IF NEW.id = '${pageId}' AND NEW.status = 'published' AND OLD.status <> 'published' THEN
         DO SLEEP(3);
       END IF;
     END`
  );
  return name;
}

async function untilPublicationIsStalled(
  publishing: Promise<unknown>
): Promise<void> {
  let settled: unknown;
  void publishing.then(
    (value) => (settled = { value }),
    (error) => (settled = { error })
  );
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (settled)
      throw new Error(
        `The publication ended before the stall: ${JSON.stringify(settled)}`
      );
    const [stalled] = await rows(
      // Only this test's database: another suite sleeping on the same server
      // must not count as this publication's stall.
      "SELECT id FROM information_schema.processlist WHERE state = 'User sleep' AND db = DATABASE()"
    );
    if (stalled) return;
    await sleep(50);
  }
  throw new Error('The publication never reached the stall.');
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-first-redirect-'));
  process.env.MEDIA_ROOT = mediaRoot;
  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z'
  });
  openPools.push(fixture);
  const [tables] = await rows<{ total: number }>(
    'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (Number(tables?.total) !== 0)
    throw new Error(
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
    );
  await migrate(drizzle({ client: fixture }), { migrationsFolder });
  await run(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'First redirect administrator', 'administrator@verify.invalid', TRUE, 'admin')",
    [adminId]
  );
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('the first redirect of an installation', () => {
  it('never ends with a published page behind a redirect from its address', async () => {
    expect(await activeRedirects('/en/racing')).toBe(0);
    const [{ total }] = (await rows<{ total: number }>(
      'SELECT COUNT(*) AS total FROM redirects'
    )) as [{ total: number }];
    expect(Number(total)).toBe(0);

    const pageId = await createPage('racing');
    const trigger = await stallPublicationOf(pageId);
    try {
      const publishing = engine.mutateApiPage(
        pageId,
        { lockVersion: await lockOf(pageId) },
        'publish',
        adminApiActor
      );
      await untilPublicationIsStalled(publishing);
      // The publication has read the (empty) redirect table and is held
      // before it commits: the redirect is added now.
      const redirecting = engine.createRedirect(
        { fromPath: '/en/racing', toPath: '/en/elsewhere' },
        adminActor
      );
      const [published, redirected] = await Promise.all([
        publishing,
        redirecting
      ]);

      const live = (await statusOf(pageId)) === 'published';
      const hidden = (await activeRedirects('/en/racing')) > 0;
      expect(
        live && hidden,
        'a live page must not end up behind a redirect from its address'
      ).toBe(false);
      // Whichever writer lost was told why.
      expect([published.ok, redirected.ok].filter(Boolean)).toHaveLength(1);
      if (!redirected.ok)
        expect(redirected).toMatchObject({
          code: 'redirects.source_live_page'
        });
      if (!published.ok)
        expect(published).toMatchObject({
          body: { code: 'page.publish_blocked' }
        });
    } finally {
      await run(`DROP TRIGGER IF EXISTS ${trigger}`);
    }
  }, 60_000);

  it('holds for a scheduled publication as well', async () => {
    await run('DELETE FROM redirects');
    const pageId = await createPage('racing-scheduled');
    const publisher = {
      userId: adminId,
      isAdmin: false,
      canPublish: true,
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    const scheduled = await engine.schedulePage(
      pageId,
      {
        publishAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        lockVersion: await lockOf(pageId),
        scheduleVersion: await engine.readPageScheduleVersion(pageId)
      },
      publisher
    );
    expect(scheduled).toMatchObject({ ok: true });
    await run(
      'UPDATE page_publication_schedules SET publish_at = ? WHERE page_id = ?',
      [new Date(Date.now() - 1_000), pageId]
    );
    const trigger = await stallPublicationOf(pageId);
    try {
      const publishing = engine.runPagePublicationCycle(
        'first-redirect-worker'
      );
      await untilPublicationIsStalled(publishing);
      const redirected = await engine.createRedirect(
        { fromPath: '/en/racing-scheduled', toPath: '/en/elsewhere' },
        adminActor
      );
      await publishing;
      const live = (await statusOf(pageId)) === 'published';
      const hidden = (await activeRedirects('/en/racing-scheduled')) > 0;
      expect(
        live && hidden,
        'a scheduled page must not go live behind a redirect from its address'
      ).toBe(false);
      expect(live || redirected.ok).toBe(true);
    } finally {
      await run(`DROP TRIGGER IF EXISTS ${trigger}`);
    }
  }, 60_000);
});
