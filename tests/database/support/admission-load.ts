import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// The idempotency envelope holds one pooled connection for its whole
// transaction and the guarded publication inside it asks the pool for a second
// one. Without admission control, enough concurrent publishes take every
// connection while each waits for one only another could release: the pool
// hangs, and the publication's own lock wait never starts. These suites drive
// the real envelope, the real publication and a trigger that stalls the
// publication, at two pool sizes, and require every call to settle as ok or
// busy within a bound well under the suite's timeout.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const migrationsFolder = path.join(
  repositoryRoot,
  'apps/reference-site/drizzle'
);

function disposableDatabaseUrl(value: string | undefined): string {
  const refusal = new Error(
    'The admission load suite requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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

export interface AdmissionLoadSuite {
  /** The pool size the engine is started with. */
  readonly poolSize: number;
  /** Publishes started in one burst. */
  readonly simultaneous: number;
  /** Publishes started a few at a time, `spacingMs` apart. */
  readonly staggered: number;
  readonly spacingMs: number;
  /** How long the trigger stalls each publication. */
  readonly stallSeconds: number;
  /** Every call must have settled by then. */
  readonly settleWithinMs: number;
}

type Operations = typeof import('@carlinacms/sveltekit/server/api/operations');
type Auth = typeof import('@carlinacms/sveltekit/server/api/auth');

interface Engine {
  pool: Pool | null;
  ensureSiteBaseline: (typeof import('@carlinacms/sveltekit/server/site-baseline'))['ensureSiteBaseline'];
  createSourcePage: Operations['createSourcePage'];
  mutateApiPage: Operations['mutateApiPage'];
  runIdempotentOperation: Auth['runIdempotentOperation'];
}

const adminId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b';
const adminApiActor: ApiActor = {
  userId: adminId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
const credential = { id: 'admission-load-credential' } as ApiCredential;

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export function describeAdmissionLoad(suite: AdmissionLoadSuite): void {
  const testDatabaseUrl = disposableDatabaseUrl(
    process.env.MIGRATION_TEST_DATABASE_URL
  );
  // Both are read when the engine is first imported, below.
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DB_POOL_SIZE = String(suite.poolSize);

  let fixture: Pool;
  let engine: Engine;
  const openPools: Pool[] = [];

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
        introduction: 'Created by the admission load suite.',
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

  /** Stalls each publication of a page whose slug starts with `label-`. */
  async function stallPublicationsOf(label: string): Promise<string> {
    const name = `stall_${label.replace(/[^A-Za-z0-9_]/gu, '_')}`;
    await run(`DROP TRIGGER IF EXISTS ${name}`);
    await run(
      `CREATE TRIGGER ${name} BEFORE UPDATE ON pages FOR EACH ROW
       BEGIN
         IF NEW.slug LIKE '${label}-%' AND NEW.status = 'published' AND OLD.status <> 'published' THEN
           DO SLEEP(${suite.stallSeconds});
         END IF;
       END`
    );
    return name;
  }

  async function dropTrigger(name: string): Promise<void> {
    // A stalled statement holds the table's metadata lock; the drop waits for
    // it, but not forever when the suite failed with work still in flight.
    await run('SET SESSION lock_wait_timeout = 10');
    await run(`DROP TRIGGER IF EXISTS ${name}`).catch(() => undefined);
  }

  type Outcome = { ok: boolean; code?: string; error?: string };

  async function publishThroughEnvelope(
    pageId: string,
    key: string
  ): Promise<Outcome> {
    const settled = await engine
      .runIdempotentOperation(
        credential,
        key,
        `POST\n/pages/${pageId}/publish`,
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
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
    if ('error' in settled)
      return {
        ok: false,
        error: String((settled.error as Error)?.message ?? settled.error)
      };
    if (!settled.value.ok) return { ok: false, code: settled.value.code };
    // The envelope stores a refused publication as an answer too, so a call
    // counts as published only when the publication itself succeeded.
    const publication = settled.value.body as {
      ok?: boolean;
      status?: number;
      body?: { code?: string };
    };
    return publication.ok === true
      ? { ok: true }
      : {
          ok: false,
          code: `publication ${publication.body?.code ?? publication.status ?? 'refused'}`
        };
  }

  async function load(
    label: string,
    count: number,
    spacingMs: number
  ): Promise<{ seconds: number; pending: number; outcomes: Outcome[] }> {
    const pageIds: string[] = [];
    for (let index = 0; index < count; index += 1)
      pageIds.push(await createPage(`${label}-${index}`));
    const trigger = await stallPublicationsOf(label);
    const started = Date.now();
    let pending = count;
    const outcomes: Outcome[] = [];
    try {
      const calls: Promise<void>[] = [];
      for (let index = 0; index < count; index += 1) {
        const pageId = pageIds[index]!;
        calls.push(
          publishThroughEnvelope(pageId, `${label}-key-${index}`)
            .then((outcome) => {
              outcomes.push(outcome);
            })
            .finally(() => {
              pending -= 1;
            })
        );
        if (spacingMs > 0) await sleep(spacingMs);
      }
      const deadline = Date.now() + suite.settleWithinMs;
      while (pending > 0 && Date.now() < deadline) await sleep(100);
      return {
        seconds: Math.round((Date.now() - started) / 1000),
        pending,
        outcomes
      };
    } finally {
      await dropTrigger(trigger);
    }
  }

  function expectSettled(result: {
    seconds: number;
    pending: number;
    outcomes: Outcome[];
  }): void {
    expect(
      result.pending,
      `every call must settle within ${suite.settleWithinMs / 1_000} s; ${result.pending} were still waiting after ${result.seconds} s`
    ).toBe(0);
    for (const outcome of result.outcomes) {
      if (outcome.ok) continue;
      expect(
        outcome.code,
        `a failed call must answer a busy code, not ${JSON.stringify(outcome)}`
      ).toBe('busy');
    }
    // A slot that never came back would turn every later call into busy.
    expect(
      result.outcomes.some((outcome) => outcome.ok),
      'at least one call under load must succeed'
    ).toBe(true);
  }

  /** Once the load has settled, a single call is admitted and succeeds. */
  async function expectAdmittedAfter(prefix: string): Promise<void> {
    const after = await load(prefix, 1, 0);
    expect(after.pending).toBe(0);
    expect(after.outcomes).toEqual([expect.objectContaining({ ok: true })]);
  }

  describe(`the idempotency envelope under load on a pool of ${suite.poolSize}`, () => {
    beforeAll(async () => {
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
        "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Load administrator', 'load@verify.invalid', TRUE, 'admin')",
        [adminId]
      );
      await import('$lib/site/application');
      const [baseline, operations, auth, database] = await Promise.all([
        import('@carlinacms/sveltekit/server/site-baseline'),
        import('@carlinacms/sveltekit/server/api/operations'),
        import('@carlinacms/sveltekit/server/api/auth'),
        import('@carlinacms/sveltekit/server/db')
      ]);
      engine = {
        pool: database.pool,
        ensureSiteBaseline: baseline.ensureSiteBaseline,
        createSourcePage: operations.createSourcePage,
        mutateApiPage: operations.mutateApiPage,
        runIdempotentOperation: auth.runIdempotentOperation
      };
      if (engine.pool) openPools.push(engine.pool);
      await engine.ensureSiteBaseline();
    }, 120_000);

    afterAll(async () => {
      await Promise.all(openPools.map((pool) => pool.end()));
    });

    it('settles a simultaneous burst of publishes', async () => {
      const result = await load('load-sim', suite.simultaneous, 0);
      expectSettled(result);
      await expectAdmittedAfter('load-sim-after');
    }, 90_000);

    it('settles staggered publishes', async () => {
      const result = await load('load-stag', suite.staggered, suite.spacingMs);
      expectSettled(result);
      await expectAdmittedAfter('load-stag-after');
    }, 90_000);
  });
}
