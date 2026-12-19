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
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';

// Publishing a page and adding a redirect from its address decide on what the
// other has committed. Each takes the redirect guard, but a guarded service
// called inside the idempotency envelope must run in a transaction of its own:
// joined to the envelope's transaction, it reads with the snapshot the
// envelope took before it waited for the guard, which misses a publication
// that committed meanwhile. This file drives both directions through the real
// envelope, with a trigger that holds one side open.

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
    'idempotency-redirect-races.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
  const [baseline, operations, redirects, auth, database] = await Promise.all([
    import('@carlinacms/sveltekit/server/site-baseline'),
    import('@carlinacms/sveltekit/server/api/operations'),
    import('@carlinacms/sveltekit/server/redirect-service'),
    import('@carlinacms/sveltekit/server/api/auth'),
    import('@carlinacms/sveltekit/server/db')
  ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    mutateApiPage: operations.mutateApiPage,
    createRedirect: redirects.createRedirect,
    runIdempotentOperation: auth.runIdempotentOperation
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
const credential = { id: 'redirect-race-credential' } as ApiCredential;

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
      introduction: 'Created by the redirect race test.',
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
 * Holds a statement open inside the trigger that stalls it. The publication
 * stalls on the update of the page row, after it has read the redirect table;
 * the redirect stalls on its insert, after it holds the guard.
 */
async function stall(statement: string, name: string): Promise<string> {
  await run(`DROP TRIGGER IF EXISTS ${name}`);
  await run(statement);
  return name;
}

async function dropTrigger(name: string): Promise<void> {
  // The stalled statement holds the table's metadata lock, so the drop waits
  // for it, but not forever if the assertion has already failed.
  await run('SET SESSION lock_wait_timeout = 10');
  await run(`DROP TRIGGER IF EXISTS ${name}`).catch(() => undefined);
}

/**
 * Waits until the database is running a stalled statement: the trigger's
 * `SLEEP` reports the session as "User sleep", which an idle pooled
 * connection ("Sleep") does not.
 */
async function untilAStatementIsStalled(): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [stalled] = await rows(
      `SELECT id FROM information_schema.processlist
       WHERE id <> CONNECTION_ID() AND state = 'User sleep'`
    );
    if (stalled) return;
    await sleep(50);
  }
  throw new Error('The statement never reached its stall.');
}

/** Returns the settled publication, so a failure is reported not thrown. */
async function settle<T>(
  work: Promise<T>
): Promise<{ value?: T; error?: string }> {
  return work.then(
    (value) => ({ value }),
    (error: unknown) => ({
      error: String((error as Error)?.message ?? error).slice(0, 300)
    })
  );
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-redirect-race-'));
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
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Race administrator', 'race@verify.invalid', TRUE, 'admin')",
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

describe('a redirect added through the envelope while a page publishes', () => {
  it('is refused, and no redirect is left behind a live page', async () => {
    const pageId = await createPage('snapshot-race');
    const trigger = await stall(
      `CREATE TRIGGER stall_snapshot_pub BEFORE UPDATE ON pages FOR EACH ROW
       BEGIN
         IF NEW.id = '${pageId}' AND NEW.status = 'published' AND OLD.status <> 'published' THEN
           DO SLEEP(3);
         END IF;
       END`,
      'stall_snapshot_pub'
    );
    try {
      const publishing = engine.mutateApiPage(
        pageId,
        { lockVersion: await lockOf(pageId) },
        'publish',
        adminApiActor
      );
      await untilAStatementIsStalled();
      // The publication holds the guard and has not committed. The redirect
      // starts inside the envelope now: it must wait for the guard and then
      // read the publication.
      const redirecting = await settle(
        engine.runIdempotentOperation(
          credential,
          'snapshot-race-0001',
          'POST\n/redirects',
          async () => {
            const result = await engine.createRedirect(
              { fromPath: '/en/snapshot-race', toPath: '/en/elsewhere' },
              adminActor
            );
            return { status: result.status, body: result };
          }
        )
      );
      const published = await settle(publishing);
      expect(published.error).toBeUndefined();
      expect(published.value).toMatchObject({ ok: true });
      expect(redirecting.error).toBeUndefined();
      const stored = redirecting.value as {
        ok: boolean;
        status: number;
        body?: { ok: boolean; code?: string };
      };
      expect(stored.ok).toBe(true);
      expect(stored.body).toMatchObject({
        ok: false,
        code: 'redirects.source_live_page'
      });
      // The page is live and nothing hides it.
      expect(await statusOf(pageId)).toBe('published');
      expect(await activeRedirects('/en/snapshot-race')).toBe(0);
    } finally {
      await dropTrigger(trigger);
    }
  }, 90_000);
});

describe('a page published through the envelope behind a stalled redirect', () => {
  it('ends in a clean refusal or success, never a server error', async () => {
    const pageId = await createPage('reverse-race');
    const trigger = await stall(
      `CREATE TRIGGER stall_reverse_red BEFORE INSERT ON redirects FOR EACH ROW
       BEGIN
         IF NEW.from_path = '/en/reverse-race' THEN
           DO SLEEP(3);
         END IF;
       END`,
      'stall_reverse_red'
    );
    try {
      const redirecting = engine.createRedirect(
        { fromPath: '/en/reverse-race', toPath: '/en/elsewhere' },
        adminActor
      );
      await untilAStatementIsStalled();
      const publishing = await settle(
        engine.runIdempotentOperation(
          credential,
          'reverse-race-0001',
          'POST\n/pages/reverse-race/publish',
          async () => {
            const published = await engine.mutateApiPage(
              pageId,
              { lockVersion: await lockOf(pageId) },
              'publish',
              adminApiActor
            );
            return { status: published.status, body: published };
          }
        )
      );
      const redirected = await settle(redirecting);
      expect(publishing.error).toBeUndefined();
      expect(redirected.error).toBeUndefined();
      const stored = publishing.value as {
        ok: boolean;
        status: number;
        code?: string;
        body?: { ok: boolean; status: number; body?: { code?: string } };
      };
      // A busy answer is a clean refusal too: nothing was stored.
      if (!stored.ok) expect(stored.code).toBe('busy');
      else {
        expect([200, 422]).toContain(stored.status);
        if (stored.status === 422)
          expect(stored.body?.body?.code).toBe('page.publish_blocked');
      }
      // Whatever happened, the two did not both win.
      const live = (await statusOf(pageId)) === 'published';
      const redirect = (await activeRedirects('/en/reverse-race')) > 0;
      expect(live && redirect).toBe(false);
      expect(redirected.value).toMatchObject({ ok: true });
    } finally {
      await dropTrigger(trigger);
    }
  }, 90_000);
});
