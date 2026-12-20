import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

// Navigation, language, redirect and media services against a real, freshly
// migrated schema. The operation layer is covered by the unit tests; this file
// proves the services those operations bind to keep their transactions,
// locks and cleanup on MariaDB.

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
process.env.DATABASE_URL = testDatabaseUrl;

async function loadEngine() {
  await import('$lib/site/application');
  const [navigation, locales, redirects, media, baseline, database] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/navigation-service'),
      import('@carlinacms/sveltekit/server/locale-admin-service'),
      import('@carlinacms/sveltekit/server/redirect-service'),
      import('@carlinacms/sveltekit/server/media'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/db')
    ]);
  const [pageAdmin, operations, apiOperations, siteRegistry] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/admin/pages'),
      import('@carlinacms/sveltekit/server/operations'),
      import('@carlinacms/sveltekit/server/api/operations'),
      import('$lib/site/registry')
    ]);
  const registry = operations.createServerOperationRegistry(
    siteRegistry.northstarCmsRegistry,
    operations.createPageOperationRegistrations(
      undefined,
      undefined,
      undefined,
      siteRegistry.northstarCmsRegistry
    )
  );
  return {
    registry,
    createSourcePage: apiOperations.createSourcePage,
    loadAdminRevisions: pageAdmin.loadAdminRevisions,
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createNavigationItem: navigation.createNavigationItem,
    listNavigation: navigation.listNavigation,
    updateNavigationItem: navigation.updateNavigationItem,
    reorderNavigation: navigation.reorderNavigation,
    deleteNavigationItem: navigation.deleteNavigationItem,
    createLocale: locales.createLocale,
    updateLocale: locales.updateLocale,
    updateLocaleMessages: locales.updateLocaleMessages,
    listLocaleAdministration: locales.listLocaleAdministration,
    createRedirect: redirects.createRedirect,
    updateRedirect: redirects.updateRedirect,
    deleteRedirect: redirects.deleteRedirect,
    listRedirects: redirects.listRedirects,
    importUpload: media.importUpload,
    deleteMediaAsset: (
      await import('@carlinacms/sveltekit/server/media-admin-service')
    ).deleteMediaAsset
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminId = '8c2e4f6a-1b3d-4e5f-9a7c-2d8e0b1f3a5c';
const adminActor: SiteActor = {
  userId: adminId,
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

beforeAll(async () => {
  mediaRoot = await mkdtemp(path.join(tmpdir(), 'carlina-ops-verify-'));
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
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Ops test administrator', 'administrator@ops.invalid', TRUE, 'admin')",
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

describe('navigation service', () => {
  it('creates, updates, reorders and removes links', async () => {
    const first = await engine.createNavigationItem(
      {
        locale: 'en',
        area: 'primary',
        label: 'First',
        href: '/en/first'
      },
      adminActor
    );
    expect(first).toMatchObject({ ok: true, status: 201 });
    if (!first.ok) throw new Error(first.message);
    const second = await engine.createNavigationItem(
      {
        locale: 'en',
        area: 'primary',
        label: 'Second',
        href: '/en/second'
      },
      adminActor
    );
    if (!second.ok) throw new Error(second.message);

    const updated = await engine.updateNavigationItem(
      first.data.id,
      { label: 'First edited', lockVersion: first.data.lockVersion },
      adminActor
    );
    expect(updated).toMatchObject({
      ok: true,
      data: { label: 'First edited' }
    });

    const reordered = await engine.reorderNavigation(
      'en',
      'primary',
      [
        { id: second.data.id, lockVersion: second.data.lockVersion },
        { id: first.data.id, lockVersion: first.data.lockVersion + 1 }
      ],
      adminActor
    );
    expect(reordered.ok).toBe(true);
    const listed = await engine.listNavigation('en', 'primary');
    if (!listed.ok) throw new Error(listed.message);
    expect(listed.data.map((item) => item.label)).toEqual([
      'Second',
      'First edited'
    ]);

    const removed = await engine.deleteNavigationItem(
      second.data.id,
      listed.data.find((item) => item.id === second.data.id)!.lockVersion,
      adminActor
    );
    expect(removed).toMatchObject({ ok: true, data: { label: 'Second' } });
    expect(
      await engine.deleteNavigationItem(
        first.data.id,
        listed.data.find((item) => item.id === first.data.id)!.lockVersion,
        adminActor
      )
    ).toMatchObject({ ok: true, data: { label: 'First edited' } });
  });

  it('refuses a stale version instead of overwriting it', async () => {
    const created = await engine.createNavigationItem(
      {
        locale: 'en',
        area: 'footer',
        label: 'Footer',
        href: '/en'
      },
      adminActor
    );
    if (!created.ok) throw new Error(created.message);
    const stale = await engine.updateNavigationItem(
      created.data.id,
      { label: 'Stale', lockVersion: created.data.lockVersion + 1 },
      adminActor
    );
    expect(stale).toMatchObject({
      ok: false,
      status: 409,
      code: 'menus.changed_elsewhere'
    });
    await engine.deleteNavigationItem(
      created.data.id,
      created.data.lockVersion,
      adminActor
    );
  });
});

describe('language service', () => {
  it('creates a draft language and updates its messages', async () => {
    const created = await engine.createLocale(
      {
        code: 'es',
        englishName: 'Spanish',
        nativeName: 'Espanol',
        direction: 'ltr',
        ogLocale: 'es_ES',
        configurationLockVersion: 1
      },
      adminActor
    );
    expect(created).toMatchObject({ ok: true, status: 201 });

    const updated = await engine.updateLocale(
      'es',
      {
        englishName: 'Spanish',
        nativeName: 'Espanol',
        direction: 'ltr',
        ogLocale: 'es_ES',
        status: 'draft',
        lockVersion: 1
      },
      adminActor
    );
    expect(updated.ok).toBe(true);

    const messages = await engine.updateLocaleMessages(
      'es',
      { messages: { language: 'Idioma' }, lockVersion: 1 },
      adminActor
    );
    expect(messages).toMatchObject({ ok: true });
    const catalog = await engine.listLocaleAdministration();
    expect(catalog).toMatchObject({ ok: true });
  });
});

describe('redirect service', () => {
  it('creates, toggles and removes a redirect', async () => {
    const created = await engine.createRedirect(
      { fromPath: '/ops-old', toPath: '/en', statusCode: 301, active: true },
      adminActor
    );
    expect(created).toMatchObject({ ok: true, status: 201 });
    if (!created.ok) throw new Error(created.message);
    const updated = await engine.updateRedirect(
      created.data.id,
      { active: false, lockVersion: created.data.lockVersion },
      adminActor
    );
    expect(updated).toMatchObject({ ok: true, data: { active: false } });
    expect(await engine.listRedirects()).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ fromPath: '/ops-old' })]
    });
    const removed = await engine.deleteRedirect(
      created.data.id,
      created.data.lockVersion + 1,
      adminActor
    );
    expect(removed).toMatchObject({ ok: true });
  });

  it('refuses a redirect that points to itself', async () => {
    expect(
      await engine.createRedirect(
        { fromPath: '/ops-loop', toPath: '/ops-loop' },
        adminActor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'redirects.self' });
  });
});

describe('media deletion', () => {
  it('deletes an unused caption file and its stored bytes', async () => {
    const uploaded = await engine.importUpload(
      new File(
        ['WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello\n'],
        'ops.vtt',
        {
          type: 'text/vtt'
        }
      ),
      adminId,
      true
    );
    const removed = await engine.deleteMediaAsset(
      uploaded.asset.id,
      uploaded.asset.lockVersion,
      adminActor
    );
    expect(removed).toMatchObject({
      ok: true,
      data: { id: uploaded.asset.id, deleted: true }
    });
    const remaining = await rows<{ total: number }>(
      'SELECT COUNT(*) AS total FROM media_assets WHERE id = ?',
      [uploaded.asset.id]
    );
    expect(Number(remaining[0]?.total)).toBe(0);
  });

  it('refuses a media deletion with a stale lock version', async () => {
    const uploaded = await engine.importUpload(
      new File(
        ['WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nStale\n'],
        'ops-stale.vtt',
        {
          type: 'text/vtt'
        }
      ),
      adminId,
      true
    );
    expect(
      await engine.deleteMediaAsset(
        uploaded.asset.id,
        uploaded.asset.lockVersion + 1,
        adminActor
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      code: 'media.changed_elsewhere'
    });
    await engine.deleteMediaAsset(
      uploaded.asset.id,
      uploaded.asset.lockVersion,
      adminActor
    );
  });
});

describe('revisions screen', () => {
  it('offers restore only to an administrator', async () => {
    const created = await engine.createSourcePage(
      {
        h1: 'Ops revisions',
        introduction: 'Created by the ops database test.',
        slug: 'ops-revisions'
      },
      {
        userId: adminId,
        apiKeyId: 'admin-session',
        canPublish: true,
        isAdmin: true,
        ipAddress: '127.0.0.1',
        surface: 'admin'
      }
    );
    if (!created.ok) throw new Error(created.message);
    const pageId = String(created.page.id);
    const load = (locals: unknown) =>
      engine.loadAdminRevisions(
        {
          locals: locals as never,
          params: { pageId },
          getClientAddress: () => '127.0.0.1'
        },
        engine.registry
      );
    const editor = await load({
      user: { id: 'ops-editor', role: 'editor' },
      session: { id: 'ops-editor-session' }
    });
    const admin = await load({
      user: { id: adminId, role: 'admin' },
      session: { id: 'ops-admin-session' }
    });
    expect(editor.canRestore).toBe(false);
    expect(admin.canRestore).toBe(true);
  });
});
