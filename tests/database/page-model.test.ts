import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// The page model gaps of P3.3 against a real, freshly migrated schema: the
// page kind chosen at creation, a page address change and the redirects it
// records, scheduled publication and its worker, and the language service
// codes the languages screen shows. Redirects may not hide a live page, and
// the MCP tools refuse what the other surfaces refuse. Engine functions do everything under
// test; raw SQL only sets up fixtures and reads rows back.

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
  const [
    baseline,
    operations,
    lifecycle,
    slugs,
    schedules,
    worker,
    redirects,
    locales,
    database,
    maintenance
  ] = await Promise.all([
    import('@carlinacms/sveltekit/server/site-baseline'),
    import('@carlinacms/sveltekit/server/api/operations'),
    import('@carlinacms/sveltekit/server/content/page-lifecycle-service'),
    import('@carlinacms/sveltekit/server/content/page-slug-service'),
    import('@carlinacms/sveltekit/server/content/page-schedule-service'),
    import('@carlinacms/sveltekit/server/page-publication-worker'),
    import('@carlinacms/sveltekit/server/redirect-service'),
    import('@carlinacms/sveltekit/server/locale-admin-service'),
    import('@carlinacms/sveltekit/server/db'),
    import('@carlinacms/sveltekit/server/maintenance-service')
  ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    createPageTranslation: operations.createPageTranslation,
    mutateApiPage: operations.mutateApiPage,
    unpublishPage: lifecycle.unpublishPage,
    deletePageDraft: lifecycle.deletePageDraft,
    changePageSlug: slugs.changePageSlug,
    schedulePage: schedules.schedulePage,
    cancelPageSchedule: schedules.cancelPageSchedule,
    readPageScheduleVersion: schedules.readPageScheduleVersion,
    runPagePublicationCycle: worker.runPagePublicationCycle,
    runPagePublicationWorker: worker.runPagePublicationWorker,
    getMaintenanceStatus: maintenance.getMaintenanceStatus,
    createRedirect: redirects.createRedirect,
    updateRedirect: redirects.updateRedirect,
    deleteRedirect: redirects.deleteRedirect,
    createLocale: locales.createLocale,
    updateLocale: locales.updateLocale,
    updateLocaleMessages: locales.updateLocaleMessages,
    setPrimaryLocale: locales.setPrimaryLocale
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
const publisher = {
  userId: adminId,
  isAdmin: false,
  canPublish: true,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const editor = { ...publisher, canPublish: false };
const imageA = 'a0000000-0000-4000-8000-00000000000a';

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

const sleep = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function lockOf(pageId: string): Promise<number> {
  const [page] = await rows<{ lockVersion: number }>(
    'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
    [pageId]
  );
  if (!page) throw new Error('The test page is missing.');
  return page.lockVersion;
}

async function redirectMap(): Promise<Record<string, string>> {
  const all = await rows<{ fromPath: string; toPath: string }>(
    'SELECT from_path AS fromPath, to_path AS toPath FROM redirects WHERE active = TRUE ORDER BY from_path'
  );
  return Object.fromEntries(all.map((row) => [row.fromPath, row.toPath]));
}

async function createPage(slug: string, kind?: string): Promise<string> {
  const result = await engine.createSourcePage(
    {
      h1: `Page ${slug}`,
      introduction: 'Created by the page model test.',
      slug,
      ...(kind ? { kind } : {})
    },
    adminApiActor
  );
  if (!result.ok) throw new Error(`Page ${slug} was not created.`);
  return String(result.page.id);
}

async function publish(pageId: string): Promise<void> {
  const result = await engine.mutateApiPage(
    pageId,
    { lockVersion: await lockOf(pageId) },
    'publish',
    adminApiActor
  );
  expect(result).toMatchObject({ ok: true, status: 200 });
}

async function save(
  pageId: string,
  input: Record<string, unknown>
): Promise<void> {
  const result = await engine.mutateApiPage(
    pageId,
    { ...input, lockVersion: await lockOf(pageId) },
    'save',
    adminApiActor
  );
  expect(result).toMatchObject({ ok: true, status: 200 });
}

/** MySQL returns a JSON column parsed, MariaDB as text. */
const jsonColumn = (value: unknown): Record<string, unknown> =>
  typeof value === 'string' ? JSON.parse(value) : (value as never);

const inMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString();

async function scheduleOf(pageId: string) {
  const [row] = await rows<{
    completedAt: Date | null;
    cancelledAt: Date | null;
    error: string | null;
  }>(
    'SELECT completed_at AS completedAt, cancelled_at AS cancelledAt, error FROM page_publication_schedules WHERE page_id = ?',
    [pageId]
  );
  return row;
}

async function scheduleInput(pageId: string, publishAt: string) {
  return {
    publishAt,
    lockVersion: await lockOf(pageId),
    scheduleVersion: await engine.readPageScheduleVersion(pageId)
  };
}

async function cancelInput(pageId: string) {
  return {
    lockVersion: await lockOf(pageId),
    scheduleVersion: await engine.readPageScheduleVersion(pageId)
  };
}

/** Makes the page's pending schedule due now, as time passing would. */
async function makeDue(pageId: string): Promise<void> {
  await run(
    'UPDATE page_publication_schedules SET publish_at = ? WHERE page_id = ? AND completed_at IS NULL AND cancelled_at IS NULL',
    [new Date(Date.now() - 1_000), pageId]
  );
}

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-page-model-'));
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
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Page model administrator', 'administrator@verify.invalid', TRUE, 'admin')",
    [adminId]
  );
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
  await run(
    `INSERT INTO media_assets
       (id, checksum, original_filename, stored_filename, mime_type, byte_size, width, height, lock_version)
     VALUES (?, ?, 'image-a.png', ?, 'image/png', 68, 1, 1, 1)`,
    [
      imageA,
      createHash('sha256').update(imageA).digest('hex'),
      `originals/${imageA}.png`
    ]
  );
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
});

describe('page kind at creation', () => {
  it('creates a page of a kind a profile offers', async () => {
    const pageId = await createPage('feature-tour', 'feature-overview');
    const [page] = await rows<{ kind: string }>(
      'SELECT kind FROM pages WHERE id = ?',
      [pageId]
    );
    expect(page?.kind).toBe('feature-overview');
    // The kind's fixed cards, which editors cannot add, are there to edit.
    const [stored] = await rows<{ structuredContent: unknown }>(
      'SELECT structured_content AS structuredContent FROM pages WHERE id = ?',
      [pageId]
    );
    const surfaces = jsonColumn(stored?.structuredContent).surfaces as Record<
      string,
      { values: { cards: unknown[] } }
    >;
    expect(surfaces['northstar.feature-cards']?.values.cards).toHaveLength(3);
  });

  it('refuses the home page and unknown kinds', async () => {
    for (const kind of ['home', 'not-a-kind']) {
      expect(
        await engine.createSourcePage(
          {
            h1: 'Refused',
            introduction: 'Refused kind.',
            slug: `refused-${kind}`,
            kind
          },
          adminApiActor
        )
      ).toMatchObject({
        ok: false,
        status: 400,
        details: { code: 'page.kind_not_creatable' }
      });
    }
  });

  it('lets an administrator delete a draft of a creatable kind', async () => {
    const pageId = await createPage('feature-draft', 'feature-overview');
    expect(
      await engine.deletePageDraft(pageId, await lockOf(pageId), {
        ...adminActor,
        operatorAttested: true
      })
    ).toMatchObject({ ok: true });
  });
});

describe('changing a page address', () => {
  let alpha: string;

  beforeAll(async () => {
    alpha = await createPage('alpha');
    await publish(alpha);
    // An older address already led here, and the menu links to the page.
    expect(
      await engine.createRedirect(
        { fromPath: '/en/older', toPath: '/en/alpha' },
        adminActor
      )
    ).toMatchObject({ ok: true });
    await run(
      "INSERT INTO navigation_items (id, locale, area, label, href, external, sort_order, status) VALUES ('nav-alpha', 'en', 'primary', 'Alpha', '/en/alpha', FALSE, 9, 'published')"
    );
  });

  it('is publisher work', async () => {
    expect(
      await engine.changePageSlug(
        alpha,
        { slug: 'beta', lockVersion: await lockOf(alpha) },
        editor
      )
    ).toMatchObject({
      ok: false,
      status: 403,
      code: 'page.change_slug_not_allowed'
    });
  });

  it('refuses a stale version and an invalid address', async () => {
    const lockVersion = await lockOf(alpha);
    expect(
      await engine.changePageSlug(
        alpha,
        { slug: 'beta', lockVersion: lockVersion - 1 },
        publisher
      )
    ).toMatchObject({ ok: false, status: 409, code: 'page.changed_elsewhere' });
    expect(
      await engine.changePageSlug(
        alpha,
        { slug: 'Not Valid', lockVersion },
        publisher
      )
    ).toMatchObject({ ok: false, status: 400, code: 'page.slug_invalid' });
  });

  it('moves a live page and keeps its old links working in one hop', async () => {
    const result = await engine.changePageSlug(
      alpha,
      { slug: 'beta', lockVersion: await lockOf(alpha) },
      publisher
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        path: '/en/beta',
        previousPath: '/en/alpha',
        redirect: { fromPath: '/en/alpha', toPath: '/en/beta' },
        redirectsRetargeted: 1,
        navigationItemsUpdated: 1
      }
    });
    expect(await redirectMap()).toEqual({
      '/en/alpha': '/en/beta',
      '/en/older': '/en/beta'
    });
    const [publication] = await rows<{ slug: string; snapshot: unknown }>(
      'SELECT slug, snapshot FROM page_publications WHERE page_id = ?',
      [alpha]
    );
    expect(publication?.slug).toBe('beta');
    expect(jsonColumn(publication?.snapshot).slug).toBe('beta');
    const [link] = await rows<{ href: string; edited: number }>(
      "SELECT href, edited_since_seed AS edited FROM navigation_items WHERE id = 'nav-alpha'"
    );
    expect(link).toMatchObject({ href: '/en/beta', edited: 1 });
    // A seed run leaves a moved page where the publisher put it.
    const [moved] = await rows<{ edited: number }>(
      'SELECT edited_since_seed AS edited FROM pages WHERE id = ?',
      [alpha]
    );
    expect(moved?.edited).toBe(1);
  });

  it('undoes a move without leaving a loop', async () => {
    expect(
      await engine.changePageSlug(
        alpha,
        { slug: 'alpha', lockVersion: await lockOf(alpha) },
        publisher
      )
    ).toMatchObject({ ok: true });
    expect(await redirectMap()).toEqual({
      '/en/beta': '/en/alpha',
      '/en/older': '/en/alpha'
    });
  });

  it('will not take an address another page or redirect holds', async () => {
    const other = await createPage('gamma');
    const lockVersion = await lockOf(other);
    expect(
      await engine.changePageSlug(
        other,
        { slug: 'alpha', lockVersion },
        publisher
      )
    ).toMatchObject({ ok: false, status: 409, code: 'page.slug_taken' });
    // /en/beta now redirects to this page's address: taking it would hide
    // the redirect and break the old links.
    expect(
      await engine.changePageSlug(
        other,
        { slug: 'beta', lockVersion },
        publisher
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.slug_redirected',
      params: { path: '/en/beta' }
    });
    expect(
      await engine.createSourcePage(
        { h1: 'Hijack', introduction: 'Refused.', slug: 'older' },
        adminApiActor
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      details: { code: 'page.slug_redirected' }
    });
  });

  it('finds a redirect as routing does, whatever its letter case', async () => {
    await run(
      "INSERT INTO redirects (id, from_path, to_path, status_code, active, lock_version) VALUES ('redirect-case', '/en/Delta', '/en/alpha', 308, TRUE, 1)"
    );
    const page = await createPage('epsilon');
    expect(
      await engine.changePageSlug(
        page,
        { slug: 'delta', lockVersion: await lockOf(page) },
        publisher
      )
    ).toMatchObject({ ok: false, code: 'page.slug_redirected' });
    await run("DELETE FROM redirects WHERE id = 'redirect-case'");
  });

  it('moves a draft without recording a redirect', async () => {
    const draft = await createPage('draft-only');
    expect(
      await engine.changePageSlug(
        draft,
        { slug: 'draft-moved', lockVersion: await lockOf(draft) },
        publisher
      )
    ).toMatchObject({ ok: true, data: { redirect: null } });
    expect(Object.keys(await redirectMap())).not.toContain('/en/draft-only');
  });

  it('leaves the other languages at their own addresses', async () => {
    const translation = await engine.createPageTranslation(
      alpha,
      { locale: 'de', slug: 'alpha' },
      adminApiActor
    );
    expect(translation).toMatchObject({ ok: true });
    expect(
      await engine.changePageSlug(
        alpha,
        { slug: 'alpha-moved', lockVersion: await lockOf(alpha) },
        publisher
      )
    ).toMatchObject({ ok: true });
    const [german] = await rows<{ slug: string }>(
      "SELECT slug FROM pages WHERE source_page_id = ? AND locale = 'de'",
      [alpha]
    );
    expect(german?.slug).toBe('alpha');
  });

  it('keeps the home page address fixed', async () => {
    // The baseline seeds no pages; a home page is a page of the home kind.
    const home = await createPage('home-fixture');
    await run("UPDATE pages SET kind = 'home' WHERE id = ?", [home]);
    expect(
      await engine.changePageSlug(
        home,
        { slug: 'start', lockVersion: await lockOf(home) },
        publisher
      )
    ).toMatchObject({ ok: false, status: 409, code: 'page.home_slug_fixed' });
  });
});

describe('scheduled publication', () => {
  let pageId: string;

  beforeAll(async () => {
    pageId = await createPage('scheduled');
  });

  it('is publisher work with a sensible time', async () => {
    const lockVersion = await lockOf(pageId);
    expect(
      await engine.schedulePage(
        pageId,
        { publishAt: inMinutes(10), lockVersion, scheduleVersion: 0 },
        editor
      )
    ).toMatchObject({
      ok: false,
      status: 403,
      code: 'page.schedule_not_allowed'
    });
    for (const publishAt of [inMinutes(0), inMinutes(60 * 24 * 365 * 3)]) {
      expect(
        await engine.schedulePage(
          pageId,
          { publishAt, lockVersion, scheduleVersion: 0 },
          publisher
        )
      ).toMatchObject({
        ok: false,
        status: 400,
        code: 'page.schedule_time_invalid'
      });
    }
  });

  it('protects the scheduled media after the draft drops it', async () => {
    await save(pageId, { heroMediaId: imageA, heroAlt: 'A test image' });
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    await save(pageId, { heroMediaId: null });
    const usages = await rows<{ mediaId: string }>(
      "SELECT media_id AS mediaId FROM media_usages WHERE owner_type = 'page' AND owner_id = ?",
      [pageId]
    );
    expect(usages.map((usage) => usage.mediaId)).toContain(imageA);
  });

  it('publishes the scheduled snapshot, keeping a newer draft', async () => {
    const versionBeforeRun = await lockOf(pageId);
    await makeDue(pageId);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(1);
    expect(await scheduleOf(pageId)).toMatchObject({
      completedAt: expect.any(Date),
      cancelledAt: null
    });
    const [publication] = await rows<{ snapshot: unknown }>(
      'SELECT snapshot FROM page_publications WHERE page_id = ?',
      [pageId]
    );
    expect(jsonColumn(publication?.snapshot).hero).toBe(`/media/${imageA}`);
    // The draft saved after scheduling stays an unpublished draft over the
    // live publication, at the version the editor holding it has.
    const [page] = await rows<{
      status: string;
      publishedAt: Date | null;
      lockVersion: number;
    }>(
      'SELECT status, published_at AS publishedAt, lock_version AS lockVersion FROM pages WHERE id = ?',
      [pageId]
    );
    expect(page).toMatchObject({
      status: 'draft',
      publishedAt: expect.any(Date),
      lockVersion: versionBeforeRun
    });
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(0);
  });

  it('is cancelled by publishing by hand', async () => {
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    await publish(pageId);
    expect(await scheduleOf(pageId)).toMatchObject({
      completedAt: null,
      cancelledAt: expect.any(Date)
    });
    // Due, but cancelled: the worker leaves it alone.
    await run(
      'UPDATE page_publication_schedules SET publish_at = ? WHERE page_id = ?',
      [new Date(Date.now() - 1_000), pageId]
    );
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(0);
  });

  it('is cancelled by unpublishing, and cancelling twice is refused', async () => {
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    expect(
      await engine.unpublishPage(pageId, await lockOf(pageId), publisher)
    ).toMatchObject({ ok: true, data: { scheduleCancelled: true } });
    expect(
      await engine.cancelPageSchedule(
        pageId,
        await cancelInput(pageId),
        publisher
      )
    ).toMatchObject({ ok: false, status: 409, code: 'page.not_scheduled' });
  });

  it('publishes at the address the page has when it runs', async () => {
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    expect(
      await engine.changePageSlug(
        pageId,
        { slug: 'scheduled-moved', lockVersion: await lockOf(pageId) },
        publisher
      )
    ).toMatchObject({ ok: true });
    const versionBeforeRun = await lockOf(pageId);
    await makeDue(pageId);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(1);
    const [publication] = await rows<{ slug: string; snapshot: unknown }>(
      'SELECT slug, snapshot FROM page_publications WHERE page_id = ?',
      [pageId]
    );
    expect(publication?.slug).toBe('scheduled-moved');
    expect(jsonColumn(publication?.snapshot).slug).toBe('scheduled-moved');
    // The move is not a newer draft: the scheduled version became the
    // page, which a promotion records with one more version.
    expect(await lockOf(pageId)).toBe(versionBeforeRun + 1);
  });

  it('cancels a pending schedule on request', async () => {
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    expect(
      await engine.cancelPageSchedule(
        pageId,
        await cancelInput(pageId),
        publisher
      )
    ).toMatchObject({ ok: true });
    expect(await scheduleOf(pageId)).toMatchObject({
      cancelledAt: expect.any(Date)
    });
  });
});

describe('schedule versions', () => {
  let pageId: string;

  beforeAll(async () => {
    pageId = await createPage('schedule-version');
  });

  it('refuses a schedule or cancellation made on a stale read', async () => {
    const stale = await scheduleInput(pageId, inMinutes(10));
    expect(await engine.schedulePage(pageId, stale, publisher)).toMatchObject({
      ok: true,
      data: { scheduleVersion: stale.scheduleVersion + 1 }
    });
    // A second publisher read the page before the first scheduled it.
    expect(
      await engine.schedulePage(
        pageId,
        {
          ...stale,
          publishAt: inMinutes(20),
          lockVersion: await lockOf(pageId)
        },
        publisher
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.schedule_changed_elsewhere',
      details: { currentScheduleVersion: stale.scheduleVersion + 1 }
    });
    expect(
      await engine.cancelPageSchedule(
        pageId,
        {
          lockVersion: await lockOf(pageId),
          scheduleVersion: stale.scheduleVersion
        },
        publisher
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.schedule_changed_elsewhere'
    });
    expect(await scheduleOf(pageId)).toMatchObject({ cancelledAt: null });
  });

  it('moves on when the worker publishes or a publisher publishes by hand', async () => {
    const before = await engine.readPageScheduleVersion(pageId);
    await makeDue(pageId);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(1);
    expect(await engine.readPageScheduleVersion(pageId)).toBe(before + 1);

    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });
    const scheduled = await engine.readPageScheduleVersion(pageId);
    await publish(pageId);
    expect(await engine.readPageScheduleVersion(pageId)).toBe(scheduled + 1);
  });
});

describe('scheduled translations', () => {
  let sourceId: string;
  let translationId: string;

  async function setPolicy(policy: 'advisory' | 'required') {
    await run('UPDATE site_configuration SET translation_review_policy = ?', [
      policy
    ]);
  }

  beforeAll(async () => {
    sourceId = await createPage('scheduled-translation');
    await publish(sourceId);
    expect(
      await engine.createPageTranslation(
        sourceId,
        { locale: 'de', slug: 'geplante-uebersetzung' },
        adminApiActor
      )
    ).toMatchObject({ ok: true });
    const [translation] = await rows<{ id: string }>(
      "SELECT id FROM pages WHERE locale = 'de' AND slug = 'geplante-uebersetzung'"
    );
    if (!translation) throw new Error('The test translation is missing.');
    translationId = translation.id;
  });

  afterAll(() => setPolicy('advisory'));

  it('checks translation review again when the schedule comes due', async () => {
    await setPolicy('advisory');
    expect(
      await engine.schedulePage(
        translationId,
        await scheduleInput(translationId, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: false, status: 422 });
    expect(
      await engine.schedulePage(
        translationId,
        {
          ...(await scheduleInput(translationId, inMinutes(10))),
          reviewDecision: 'publish_anyway'
        },
        publisher
      )
    ).toMatchObject({ ok: true });

    // The site tightened its policy after the publisher acknowledged the
    // warnings: the worker refuses instead of publishing unreviewed text.
    await setPolicy('required');
    await makeDue(translationId);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(0);
    expect(await scheduleOf(translationId)).toMatchObject({
      completedAt: null,
      error: expect.stringMatching(
        /^Translation review blocks this publication/u
      )
    });

    // Back to advisory, the acknowledgement stands and the retry publishes.
    await setPolicy('advisory');
    await run(
      'UPDATE page_publication_schedules SET claimed_at = NULL WHERE page_id = ?',
      [translationId]
    );
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(1);
    const [source] = await rows<{ revisionNumber: number }>(
      "SELECT MAX(revision_number) AS revisionNumber FROM revisions WHERE entity_type = 'page' AND entity_id = ?",
      [sourceId]
    );
    const [publication] = await rows<{ snapshot: unknown }>(
      'SELECT snapshot FROM page_publications WHERE page_id = ?',
      [translationId]
    );
    expect(jsonColumn(publication?.snapshot).sourceRevisionNumber).toBe(
      Number(source?.revisionNumber)
    );
  });
});

describe('scheduled translations under required review', () => {
  afterAll(() =>
    run("UPDATE site_configuration SET translation_review_policy = 'advisory'")
  );

  it('refuses a reviewed translation whose source changed after scheduling', async () => {
    const sourceId = await createPage('reviewed-source');
    await publish(sourceId);
    expect(
      await engine.createPageTranslation(
        sourceId,
        { locale: 'de', slug: 'gepruefte-quelle' },
        adminApiActor
      )
    ).toMatchObject({ ok: true });
    const [translation] = await rows<{
      id: string;
      fields: unknown;
      blocks: unknown;
    }>(
      "SELECT id, translation_field_state AS fields, translation_block_state AS blocks FROM pages WHERE locale = 'de' AND slug = 'gepruefte-quelle'"
    );
    if (!translation) throw new Error('The test translation is missing.');
    // Mark every unit reviewed, as a reviewer finishing the work would.
    const reviewed = (value: unknown) =>
      Object.fromEntries(
        Object.entries(value ? jsonColumn(value) : {}).map(([key, state]) => [
          key,
          { ...(state as Record<string, unknown>), status: 'reviewed' }
        ])
      );
    await run(
      'UPDATE pages SET translation_field_state = ?, translation_block_state = ? WHERE id = ?',
      [
        JSON.stringify(reviewed(translation.fields)),
        JSON.stringify(reviewed(translation.blocks)),
        translation.id
      ]
    );
    await run(
      "UPDATE site_configuration SET translation_review_policy = 'required'"
    );
    expect(
      await engine.schedulePage(
        translation.id,
        await scheduleInput(translation.id, inMinutes(10)),
        publisher
      )
    ).toMatchObject({ ok: true });

    await save(sourceId, { h1: 'A changed source heading' });
    await makeDue(translation.id);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(0);
    expect(await scheduleOf(translation.id)).toMatchObject({
      completedAt: null,
      error: expect.stringMatching(
        /^Translation review blocks this publication/u
      )
    });
  });
});

describe('scheduling at the same moment', () => {
  it('schedules pages never scheduled before without deadlocking', async () => {
    const ids = await Promise.all(
      ['first', 'second', 'third', 'fourth'].map((name) =>
        createPage(`concurrent-${name}`)
      )
    );
    const inputs = await Promise.all(
      ids.map((id) => scheduleInput(id, inMinutes(10)))
    );
    const results = await Promise.all(
      ids.map((id, index) => engine.schedulePage(id, inputs[index]!, publisher))
    );
    expect(results).toEqual(
      ids.map(() => expect.objectContaining({ ok: true }))
    );
  });
});

describe('publication worker heartbeat', () => {
  it('reports whether the publication worker is running', async () => {
    const pending = await createPage('heartbeat-pending');
    expect(
      await engine.schedulePage(
        pending,
        await scheduleInput(pending, inMinutes(30)),
        publisher
      )
    ).toMatchObject({ ok: true });
    await run('DELETE FROM worker_heartbeats');
    const silent = await engine.getMaintenanceStatus();
    expect(silent).toMatchObject({
      ok: true,
      data: { workers: { publication: { running: false } } }
    });

    await engine.runPagePublicationWorker({
      once: true,
      closePool: false,
      workerId: 'page-model-heartbeat',
      runtime: 'inline'
    });
    const [heartbeat] = await rows<{ workerId: string; runtime: string }>(
      "SELECT worker_id AS workerId, runtime FROM worker_heartbeats WHERE queue = 'publication'"
    );
    expect(heartbeat).toEqual({
      workerId: 'page-model-heartbeat',
      runtime: 'inline'
    });
    expect(await engine.getMaintenanceStatus()).toMatchObject({
      ok: true,
      data: { workers: { publication: { running: true } } }
    });
  });
});

describe('language service codes', () => {
  it('adds a draft language and refuses to make it live unprepared', async () => {
    const [configuration] = await rows<{ lockVersion: number }>(
      "SELECT lock_version AS lockVersion FROM site_configuration WHERE id = 'site'"
    );
    expect(
      await engine.createLocale(
        {
          code: 'fr',
          englishName: 'French',
          nativeName: 'Français',
          direction: 'ltr',
          ogLocale: 'fr_FR',
          configurationLockVersion: configuration?.lockVersion
        },
        adminActor
      )
    ).toMatchObject({ ok: true });
    const [french] = await rows<{ lockVersion: number }>(
      "SELECT lock_version AS lockVersion FROM site_locales WHERE code = 'fr'"
    );
    expect(
      await engine.updateLocale(
        'fr',
        { status: 'active', lockVersion: french?.lockVersion },
        adminActor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'locales.not_ready' });
    // Renaming keeps the status the form sends.
    expect(
      await engine.updateLocale(
        'fr',
        {
          nativeName: 'Français (France)',
          status: 'draft',
          lockVersion: french?.lockVersion
        },
        adminActor
      )
    ).toMatchObject({ ok: true, data: { status: 'draft' } });
  });

  it('codes the refusals the screen translates', async () => {
    expect(
      await engine.updateLocale(
        'en',
        { status: 'draft', lockVersion: 999 },
        adminActor
      )
    ).toMatchObject({ ok: false, code: 'locales.changed_elsewhere' });
    expect(
      await engine.updateLocaleMessages(
        'fr',
        { messages: { notAMessage: 'x' }, lockVersion: 1 },
        adminActor
      )
    ).toMatchObject({ ok: false, code: 'locales.unknown_message_keys' });
    expect(
      await engine.updateLocale(
        'fr',
        { status: 'draft', lockVersion: 1 },
        { ...adminActor, isAdmin: false }
      )
    ).toMatchObject({ ok: false, status: 403, code: 'locales.admin_required' });
  });
});

describe('a redirect from a live page address', () => {
  let livePage: string;

  beforeAll(async () => {
    livePage = await createPage('live-target');
    await publish(livePage);
  });

  it('is refused, whatever the letter case of the address', async () => {
    for (const fromPath of ['/en/live-target', '/EN/Live-Target']) {
      expect(
        await engine.createRedirect(
          { fromPath, toPath: '/en/elsewhere' },
          adminActor
        )
      ).toMatchObject({
        ok: false,
        status: 409,
        code: 'redirects.source_live_page',
        params: { path: fromPath }
      });
    }
  });

  it('is refused in every spelling that reaches the page', async () => {
    for (const fromPath of [
      '/en/live-target/',
      '/en/%6Cive-target',
      '/%65n/live-target/'
    ]) {
      expect(
        await engine.createRedirect(
          { fromPath, toPath: '/en/elsewhere' },
          adminActor
        ),
        fromPath
      ).toMatchObject({
        ok: false,
        status: 409,
        code: 'redirects.source_live_page'
      });
    }
  });

  it('may exist switched off, but neither turns on nor changes while the page is live', async () => {
    const created = await engine.createRedirect(
      { fromPath: '/en/live-target', toPath: '/en/elsewhere', active: false },
      adminActor
    );
    expect(created).toMatchObject({ ok: true, data: { active: false } });
    if (!created.ok) return;
    const refusal = {
      ok: false,
      status: 409,
      code: 'redirects.source_live_page'
    };
    expect(
      await engine.updateRedirect(
        created.data.id,
        { active: true, lockVersion: created.data.lockVersion },
        adminActor
      )
    ).toMatchObject(refusal);
    // Moving an active redirect onto another live address is refused too.
    const secondLive = await createPage('live-second');
    await publish(secondLive);
    const other = await engine.createRedirect(
      { fromPath: '/en/live-target-old', toPath: '/en/elsewhere' },
      adminActor
    );
    expect(other).toMatchObject({ ok: true });
    if (!other.ok) return;
    expect(
      await engine.updateRedirect(
        other.data.id,
        { fromPath: '/en/live-second', lockVersion: other.data.lockVersion },
        adminActor
      )
    ).toMatchObject({
      ...refusal,
      params: { path: '/en/live-second' }
    });

    // Once the page is no longer live, the redirect may lead elsewhere.
    expect(
      await engine.unpublishPage(livePage, await lockOf(livePage), publisher)
    ).toMatchObject({ ok: true });
    expect(
      await engine.updateRedirect(
        created.data.id,
        { active: true, lockVersion: created.data.lockVersion },
        adminActor
      )
    ).toMatchObject({ ok: true, data: { active: true } });
  });

  it('is allowed from the address of a draft', async () => {
    await createPage('draft-target');
    expect(
      await engine.createRedirect(
        { fromPath: '/en/draft-target', toPath: '/en/elsewhere' },
        adminActor
      )
    ).toMatchObject({ ok: true });
  });
});

describe('a redirect deletion', () => {
  const guard = 'carlinacms:redirects:guard';

  it('refuses a stale lock version and leaves the redirect', async () => {
    const created = await engine.createRedirect(
      { fromPath: '/en/delete-stale', toPath: '/en/elsewhere' },
      adminActor
    );
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) return;
    expect(
      await engine.deleteRedirect(
        created.data.id,
        created.data.lockVersion + 1,
        adminActor
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'redirects.changed_elsewhere',
      details: { currentLockVersion: created.data.lockVersion }
    });
    expect(
      await rows('SELECT id FROM redirects WHERE id = ?', [created.data.id])
    ).toHaveLength(1);
    expect(
      await engine.deleteRedirect(
        created.data.id,
        created.data.lockVersion,
        adminActor
      )
    ).toMatchObject({
      ok: true,
      data: { id: created.data.id, fromPath: '/en/delete-stale' }
    });
  });

  it('waits for the redirect guard, so a rename cannot miss it', async () => {
    const created = await engine.createRedirect(
      { fromPath: '/en/delete-guarded', toPath: '/en/elsewhere' },
      adminActor
    );
    expect(created).toMatchObject({ ok: true });
    if (!created.ok) return;
    const guardConnection = await fixture.getConnection();
    let deleting: ReturnType<typeof engine.deleteRedirect> | undefined;
    try {
      const [held] = await guardConnection.query<RowDataPacket[]>(
        'SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), CHAR(0), ?), 256), 0) AS acquired',
        [guard]
      );
      expect(Number(held[0]?.acquired)).toBe(1);
      deleting = engine.deleteRedirect(
        created.data.id,
        created.data.lockVersion,
        adminActor
      );
      const settled = vi.fn();
      void deleting.then(settled, settled);
      // A deletion that bypassed the guard would finish while it is held.
      await sleep(300);
      expect(settled).not.toHaveBeenCalled();
    } finally {
      await guardConnection.query(
        'SELECT RELEASE_LOCK(SHA2(CONCAT(DATABASE(), CHAR(0), ?), 256))',
        [guard]
      );
      guardConnection.release();
    }
    expect(await deleting).toMatchObject({
      ok: true,
      data: { id: created.data.id, fromPath: '/en/delete-guarded' }
    });
  });
});

describe('primary language codes', () => {
  async function configurationLock(): Promise<number> {
    const [configuration] = await rows<{ lockVersion: number }>(
      "SELECT lock_version AS lockVersion FROM site_configuration WHERE id = 'site'"
    );
    return Number(configuration?.lockVersion);
  }

  it('codes each refusal of a primary language change', async () => {
    const lockVersion = await configurationLock();
    expect(
      await engine.setPrimaryLocale('de', lockVersion, {
        ...adminActor,
        isAdmin: false
      })
    ).toMatchObject({
      ok: false,
      status: 403,
      code: 'locales.primary_admin_required'
    });
    expect(
      await engine.setPrimaryLocale('de', lockVersion - 1, adminActor)
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'locales.configuration_changed'
    });
    expect(
      await engine.setPrimaryLocale('xx', lockVersion, adminActor)
    ).toMatchObject({
      ok: false,
      status: 400,
      code: 'locales.primary_unknown'
    });
    // French was added as a draft above.
    expect(
      await engine.setPrimaryLocale('fr', lockVersion, adminActor)
    ).toMatchObject({
      ok: false,
      status: 400,
      code: 'locales.primary_not_active'
    });
    // German is live, but the site already has pages.
    expect(
      await engine.setPrimaryLocale('de', lockVersion, adminActor)
    ).toMatchObject({ ok: false, status: 400, code: 'locales.primary_locked' });
    expect(await configurationLock()).toBe(lockVersion);
  });
});

describe('a page address a redirect stands in front of', () => {
  async function redirectFrom(fromPath: string) {
    const created = await engine.createRedirect(
      { fromPath, toPath: '/en/elsewhere' },
      adminActor
    );
    expect(created).toMatchObject({ ok: true });
  }

  it('refuses to publish the page, in any spelling of its address', async () => {
    for (const [slug, fromPath] of [
      ['hidden-plain', '/en/hidden-plain'],
      ['hidden-slash', '/en/hidden-slash/'],
      ['hidden-escaped', '/en/%68idden-escaped']
    ]) {
      const pageId = await createPage(slug);
      // A draft's address may take a redirect; publishing then finds it.
      await redirectFrom(fromPath);
      const result = await engine.mutateApiPage(
        pageId,
        { lockVersion: await lockOf(pageId) },
        'publish',
        adminApiActor
      );
      expect(result, slug).toMatchObject({
        ok: false,
        status: 422,
        body: {
          code: 'page.publish_blocked',
          validation: {
            codedErrors: expect.arrayContaining([
              expect.objectContaining({
                code: 'page.slug_redirected',
                params: { path: `/en/${slug}` }
              })
            ])
          }
        }
      });
      const [publication] = await rows(
        'SELECT id FROM page_publications WHERE page_id = ?',
        [pageId]
      );
      expect(publication).toBeUndefined();
    }
  });

  it('refuses to schedule the page', async () => {
    const pageId = await createPage('hidden-scheduled');
    await redirectFrom('/en/hidden-scheduled');
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(30)),
        publisher
      )
    ).toMatchObject({
      ok: false,
      status: 422,
      code: 'page.publish_blocked'
    });
  });

  it('holds a schedule whose address gained a redirect since', async () => {
    const pageId = await createPage('hidden-later');
    expect(
      await engine.schedulePage(
        pageId,
        await scheduleInput(pageId, inMinutes(30)),
        publisher
      )
    ).toMatchObject({ ok: true });
    await redirectFrom('/en/hidden-later/');
    await makeDue(pageId);
    expect(await engine.runPagePublicationCycle('page-model-worker')).toBe(0);
    expect(await scheduleOf(pageId)).toMatchObject({
      completedAt: null,
      cancelledAt: null,
      error: expect.stringContaining('/en/hidden-later')
    });
    const [publication] = await rows(
      'SELECT id FROM page_publications WHERE page_id = ?',
      [pageId]
    );
    expect(publication).toBeUndefined();
    await run('DELETE FROM page_publication_schedules WHERE page_id = ?', [
      pageId
    ]);
  });

  it('refuses a new page at an address a redirect holds in another spelling', async () => {
    await redirectFrom('/en/held-address/');
    expect(
      await engine.createSourcePage(
        {
          h1: 'Held',
          introduction: 'Created by the page model test.',
          slug: 'held-address'
        },
        adminApiActor
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      details: { code: 'page.slug_redirected' }
    });
    const pageId = await createPage('moving-to-held');
    expect(
      await engine.changePageSlug(
        pageId,
        { slug: 'held-address', lockVersion: await lockOf(pageId) },
        publisher
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.slug_redirected'
    });
  });
});

describe('a page address a collection route takes', () => {
  it('is refused on creation, translation and address change', async () => {
    const refusal = {
      ok: false,
      status: 409,
      details: {
        code: 'page.slug_collection_route',
        params: { path: '/en/posts', collection: 'posts' }
      }
    };
    expect(
      await engine.createSourcePage(
        {
          h1: 'Posts',
          introduction: 'Created by the page model test.',
          slug: 'posts'
        },
        adminApiActor
      )
    ).toMatchObject(refusal);
    const pageId = await createPage('not-posts');
    expect(
      await engine.changePageSlug(
        pageId,
        { slug: 'posts', lockVersion: await lockOf(pageId) },
        publisher
      )
    ).toMatchObject({ ...refusal, code: 'page.slug_collection_route' });
    expect(
      await engine.createPageTranslation(
        pageId,
        { locale: 'de', slug: 'posts' },
        adminApiActor
      )
    ).toMatchObject({
      ...refusal,
      details: {
        ...refusal.details,
        params: { path: '/de/posts', collection: 'posts' }
      }
    });
  });
});

describe('a translation outdated by its source', () => {
  it('becomes current again once its own units are brought up to date', async () => {
    const sourceId = await createPage('latch-source');
    expect(
      await engine.createPageTranslation(
        sourceId,
        { locale: 'de', slug: 'latch-quelle' },
        adminApiActor
      )
    ).toMatchObject({ ok: true });
    const [translation] = await rows<{ id: string }>(
      "SELECT id FROM pages WHERE locale = 'de' AND slug = 'latch-quelle'"
    );
    if (!translation) throw new Error('The test translation is missing.');
    const status = async () =>
      (
        await rows<{ translationStatus: string }>(
          'SELECT translation_status AS translationStatus FROM pages WHERE id = ?',
          [translation.id]
        )
      )[0]?.translationStatus;

    await save(sourceId, {
      h1: 'Latch source, revised',
      introduction: 'Created by the page model test.'
    });
    expect(await status()).toBe('outdated');

    // The translator brings the outdated heading up to date and touches
    // nothing structured; the status follows the units.
    await save(translation.id, {
      h1: 'Riegelquelle, überarbeitet',
      introduction: 'Vom Seitenmodelltest erstellt.'
    });
    expect(await status()).not.toBe('outdated');
  });
});

describe('MCP writes', () => {
  type ToolError = {
    code: string;
    status: number;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
  let callTool: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ isError?: boolean; error?: ToolError }>;
  const closers: Array<() => Promise<void>> = [];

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
    const credential = {
      id: 'page-model-mcp-key',
      kind: 'app-password' as const,
      userId: adminId,
      clientId: 'page-model-mcp',
      name: 'Page model MCP',
      roles: ['admin'],
      isAdmin: true,
      canPublish: true,
      scopes: filterApiScopesForRole([...API_SCOPES], {
        isAdmin: true,
        canPublish: true
      }),
      ipAddress: '127.0.0.1',
      token: 'page-model-mcp-token'
    };
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential as never,
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Page model', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    closers.push(async () => {
      await client.close();
      await server.close();
    });
    let key = 0;
    callTool = async (name, args) => {
      key += 1;
      const result = await client.callTool({
        name: agentToolName(northstarSiteDefinition.agent, name),
        arguments: { ...args, idempotencyKey: `page-model-${key}` }
      });
      const envelope = result.structuredContent as
        { error?: ToolError } | undefined;
      return { isError: result.isError === true, error: envelope?.error };
    };
  });

  afterAll(async () => {
    await Promise.all(closers.map((close) => close()));
  });

  it('refuses a fourth block kind on a page kind limited to three', async () => {
    // The feature overview allows paragraphs, second-level headings and the
    // call to action; a third-level heading is a fourth kind.
    const pageId = await createPage('mcp-blocks', 'feature-overview');
    const allowed =
      '<p data-block-id="mcp-p">Allowed paragraph.</p>' +
      '<h2 data-block-id="mcp-h2">Allowed heading</h2>' +
      '<section class="data-content-block content-block-call-to-action" data-content-block="call-to-action" data-block-schema="1" data-block-data="{&quot;heading&quot;:&quot;Join&quot;,&quot;tone&quot;:&quot;accent&quot;}" data-block-id="mcp-cta"></section>';
    const accepted = await callTool('update_page', {
      id: pageId,
      lockVersion: await lockOf(pageId),
      bodyHtml: allowed
    });
    expect(accepted.isError).toBe(false);
    const lockVersion = await lockOf(pageId);
    const refused = await callTool('update_page', {
      id: pageId,
      lockVersion,
      bodyHtml: `${allowed}<h3 data-block-id="mcp-h3">Not allowed here</h3>`
    });
    expect(refused).toMatchObject({
      isError: true,
      error: {
        status: 400,
        details: {
          code: 'page.blocks_invalid',
          blockIssues: expect.arrayContaining([expect.anything()])
        }
      }
    });
    expect(await lockOf(pageId)).toBe(lockVersion);
  });

  it('refuses a redirect from a live page address with its code', async () => {
    const pageId = await createPage('mcp-live');
    await publish(pageId);
    expect(
      await callTool('add_redirect', {
        fromPath: '/en/mcp-live',
        toPath: '/en/elsewhere'
      })
    ).toMatchObject({
      isError: true,
      error: {
        code: 'redirects.source_live_page',
        status: 409,
        details: { params: { path: '/en/mcp-live' } }
      }
    });
  });
  it('marks a refusal as final and a stale write as worth retrying', async () => {
    const pageId = await createPage('mcp-retry');
    await publish(pageId);
    expect(
      await callTool('add_redirect', {
        fromPath: '/en/mcp-retry/',
        toPath: '/en/elsewhere'
      })
    ).toMatchObject({
      isError: true,
      error: { code: 'redirects.source_live_page', retryable: false }
    });
    const created = await engine.createRedirect(
      { fromPath: '/en/mcp-retry-old', toPath: '/en/elsewhere' },
      adminActor
    );
    if (!created.ok) throw new Error('The test redirect was not created.');
    expect(
      await callTool('add_redirect', {
        fromPath: '/en/mcp-retry-old',
        toPath: '/en/elsewhere'
      })
    ).toMatchObject({
      isError: true,
      error: { code: 'redirects.source_exists', retryable: false }
    });
    expect(
      await callTool('update_redirect', {
        id: created.data.id,
        toPath: '/en/somewhere-else',
        lockVersion: created.data.lockVersion + 1
      })
    ).toMatchObject({
      isError: true,
      error: { code: 'redirects.changed_elsewhere', retryable: true }
    });
    const lockVersion = await lockOf(pageId);
    expect(
      await callTool('update_page', {
        id: pageId,
        lockVersion: lockVersion - 1,
        h1: 'Stale heading'
      })
    ).toMatchObject({
      isError: true,
      error: { code: 'page.changed_elsewhere', status: 409, retryable: true }
    });
  });
});
