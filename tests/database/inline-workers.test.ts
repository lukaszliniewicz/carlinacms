import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// Small-site runtime (P4.3): one process runs the web handle and every
// queue. The site registers its queues in inline mode, createSiteHandle
// starts them, and an uploaded image gets its derivatives and a scheduled
// page is published without any worker process. Shutdown then drains the
// workers before the pool closes.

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
// The engine's database and media singletons read their environment when
// first imported, so every engine import below is dynamic.
process.env.DATABASE_URL = testDatabaseUrl;
process.env.PUBLICATION_POLL_MS = '1000';

const adminId = '7a2e3d4c-5b6a-4f9e-8d7c-3b2f1e0a9d8c';
const adminApiActor: ApiActor = {
  userId: adminId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
const publisher = {
  userId: adminId,
  isAdmin: false,
  canPublish: true,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};

let fixture: Pool;
let mediaRoot: string;

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

async function until<T>(
  read: () => Promise<T | undefined>,
  what: string,
  timeoutMs = 60_000
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-inline-workers-'));
  process.env.MEDIA_ROOT = mediaRoot;
  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z'
  });
  const [tables] = await rows<{ total: number }>(
    'SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (Number(tables?.total) !== 0)
    throw new Error(
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
    );
  await migrate(drizzle({ client: fixture }), { migrationsFolder });
  await fixture.query(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Inline worker administrator', 'inline@verify.invalid', TRUE, 'admin')",
    [adminId]
  );
});

afterAll(async () => {
  await fixture?.end();
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('inline workers in one process', () => {
  it('produce derivatives and scheduled publications, then drain on shutdown', async () => {
    // The site's application module registers its queues; inline mode is
    // what the card preset writes and what this environment selects.
    process.env.CARLINACMS_WORKERS = 'inline';
    await import('$lib/site/application');
    const [baseline, operations, schedules, handle, workers, database] =
      await Promise.all([
        import('@carlinacms/sveltekit/server/site-baseline'),
        import('@carlinacms/sveltekit/server/api/operations'),
        import('@carlinacms/sveltekit/server/content/page-schedule-service'),
        import('@carlinacms/sveltekit/server/site-handle'),
        import('@carlinacms/sveltekit/server/site-workers'),
        import('@carlinacms/sveltekit/server/db')
      ]);
    await baseline.ensureSiteBaseline();
    expect(workers.configuredSiteWorkers()?.mode).toBe('separate');

    // An uploaded original and its queued derivative job.
    const mediaId = randomUUID();
    const original = await sharp({
      create: {
        width: 640,
        height: 400,
        channels: 3,
        background: { r: 40, g: 90, b: 80 }
      }
    })
      .png()
      .toBuffer();
    await mkdir(path.join(mediaRoot, 'originals'), { recursive: true });
    await sharp(original).toFile(
      path.join(mediaRoot, 'originals', `${mediaId}.png`)
    );
    await fixture.query(
      `INSERT INTO media_assets
         (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height, lock_version)
       VALUES (?, ?, 'inline.png', ?, 'image/png', ?, 640, 400, 1)`,
      [
        mediaId,
        createHash('sha256').update(original).digest('hex'),
        `originals/${mediaId}.png`,
        original.byteLength
      ]
    );
    await fixture.query(
      "INSERT INTO media_jobs (id, media_id, status) VALUES (?, ?, 'queued')",
      [randomUUID(), mediaId]
    );

    // A page scheduled for publication, made due as time passing would.
    const created = await operations.createSourcePage(
      {
        h1: 'Published by the web process',
        introduction: 'Scheduled with inline workers.',
        slug: 'inline-scheduled'
      },
      adminApiActor
    );
    if (!created.ok) throw new Error('The scheduled page was not created.');
    const pageId = String(created.page.id);
    const [page] = await rows<{ lockVersion: number }>(
      'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
      [pageId]
    );
    expect(
      await schedules.schedulePage(
        pageId,
        {
          publishAt: new Date(Date.now() + 10 * 60_000).toISOString(),
          lockVersion: page!.lockVersion,
          scheduleVersion: 0
        },
        publisher
      )
    ).toMatchObject({ ok: true });
    await fixture.query(
      'UPDATE page_publication_schedules SET publish_at = ? WHERE page_id = ?',
      [new Date(Date.now() - 1_000), pageId]
    );

    // The web process starts the registered queues; nothing else runs.
    const auth = {
      handler: async () => new Response(null),
      options: {},
      api: { getSession: async () => null }
    } as unknown as Parameters<typeof handle.createSiteHandle>[0]['auth'];
    handle.createSiteHandle({ auth, building: false });

    const variants = await until(async () => {
      const [job] = await rows<{ status: string }>(
        'SELECT status FROM media_jobs WHERE media_id = ?',
        [mediaId]
      );
      if (job?.status !== 'completed') return undefined;
      return rows<{ format: string; width: number }>(
        'SELECT format, width FROM media_variants WHERE media_id = ?',
        [mediaId]
      );
    }, 'the derivative job');
    expect(variants.length).toBeGreaterThan(0);
    expect(variants.every((variant) => variant.width <= 640)).toBe(true);

    const publication = await until(async () => {
      const [row] = await rows<{ slug: string }>(
        'SELECT slug FROM page_publications WHERE page_id = ?',
        [pageId]
      );
      return row;
    }, 'the scheduled publication');
    expect(publication.slug).toBe('inline-scheduled');
    const [completed] = await rows<{ completedAt: Date | null }>(
      'SELECT completed_at AS completedAt FROM page_publication_schedules WHERE page_id = ?',
      [pageId]
    );
    expect(completed?.completedAt).toBeInstanceOf(Date);

    // Shutdown drains the workers and then closes the engine's pool.
    let closed = false;
    const enginePool = database.pool!;
    const end = enginePool.end.bind(enginePool);
    enginePool.end = async () => {
      closed = true;
      return end();
    };
    process.emit('sveltekit:shutdown' as never);
    await until(async () => (closed ? true : undefined), 'the pool to close');
    expect(workers.stopInlineWorkers()).toBeUndefined();
  });
});
