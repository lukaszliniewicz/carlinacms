import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';

// Page history against a real, freshly migrated, empty schema: revision
// summaries name their author and changed fields, and reverting rebuilds
// the draft from the live publication without touching that publication.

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
    'page-history.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
  const [database, baseline, operations, writer, pair, history, repository] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/db'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/api/operations'),
      import('@carlinacms/sveltekit/server/content/page-writer'),
      import('@carlinacms/sveltekit/server/content/page-pair-writer'),
      import('@carlinacms/sveltekit/server/content/revision-service'),
      import('@carlinacms/sveltekit/server/content/repository')
    ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    createSourcePage: operations.createSourcePage,
    createPageTranslation: operations.createPageTranslation,
    savePageMutation: writer.savePageMutation,
    savePagePairMutation: pair.savePagePairMutation,
    getPage: repository.getPage,
    listPageRevisions: history.listPageRevisions,
    getPageRevision: history.getPageRevision,
    restorePageRevision: history.restorePageRevision,
    revertPageToPublished: history.revertPageToPublished
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminUserId = '6f1d2c3b-4a59-4e8d-9c7b-2a1e0f9d8c7b';
const editorUserId = '7a2d3c4b-5e6f-4a8d-9c7b-3b2a1f0e9d8c';
const adminName = 'History test administrator';
const adminActor = {
  userId: adminUserId,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const editorActor = {
  userId: editorUserId,
  isAdmin: false,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const adminApiActor: ApiActor = {
  userId: adminUserId,
  apiKeyId: 'admin-session',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};

const openPools: Pool[] = [];
let fixture: Pool;
let engine: Engine;
let pageId: string;
let firstRevisionId: string;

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

async function pageLockVersion(id = pageId): Promise<number> {
  const [page] = await rows<{ lockVersion: number }>(
    'SELECT lock_version AS lockVersion FROM pages WHERE id = ?',
    [id]
  );
  if (!page) throw new Error('The test page is missing.');
  return page.lockVersion;
}

async function pageRow(id = pageId): Promise<Record<string, unknown>> {
  const [page] = await rows<Record<string, unknown>>(
    'SELECT * FROM pages WHERE id = ?',
    [id]
  );
  if (!page) throw new Error('The test page is missing.');
  return page;
}

async function publicationRow(id = pageId): Promise<Record<string, unknown>> {
  const [row] = await rows<Record<string, unknown>>(
    'SELECT * FROM page_publications WHERE page_id = ?',
    [id]
  );
  if (!row) throw new Error('The test page has no publication.');
  return row;
}

/** A complete page-writer input: the writer resets any field a save omits. */
function pageInput(
  lockVersion: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    h1: 'History page',
    introduction: 'Created by the page history database test.',
    bodyHtml: '<p>Body copy.</p>',
    heroAlt: 'A test image',
    seoTitle: 'Stable search title',
    lockVersion,
    ...overrides
  };
}

async function writeCurrent(
  intent: 'save' | 'publish',
  overrides: Record<string, unknown>,
  actor: typeof adminActor | typeof editorActor
): Promise<void> {
  const result = await engine.savePageMutation({
    pageId,
    input: pageInput(await pageLockVersion(), overrides),
    intent,
    access: { user: { id: actor.userId }, isAdmin: actor.isAdmin },
    ipAddress: actor.ipAddress,
    surface: 'admin'
  });
  expect(result).toMatchObject({ ok: true, status: 200 });
}

beforeAll(async () => {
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
      'Refusing to migrate a schema that already has tables. Use a fresh, empty test/verify schema.'
    );
  }
  await migrate(drizzle({ client: fixture }), { migrationsFolder });
  await run(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, ?, 'history-admin@verify.invalid', TRUE, 'admin'), (?, ?, 'history-editor@verify.invalid', TRUE, 'editor')",
    [adminUserId, adminName, editorUserId, 'History test editor']
  );

  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
});

describe('page history', () => {
  it('summarises two publications with their author and changed fields', async () => {
    expect(await engine.ensureSiteBaseline()).toMatchObject({
      changed: true
    });
    const created = await engine.createSourcePage(
      {
        h1: 'History page',
        introduction: 'Created by the page history database test.',
        slug: 'history-page'
      },
      adminApiActor
    );
    expect(created).toMatchObject({ ok: true, status: 201 });
    if (!created.ok) throw new Error(created.message);
    pageId = created.page.id;

    await writeCurrent(
      'publish',
      { h1: 'First heading', bodyHtml: '<p>First body.</p>' },
      adminActor
    );
    await writeCurrent(
      'publish',
      { h1: 'Second heading', bodyHtml: '<p>Second body.</p>' },
      adminActor
    );

    const listed = await engine.listPageRevisions(pageId);
    expect(listed).toMatchObject({ ok: true, status: 200 });
    if (!listed.ok) throw new Error(listed.message);
    expect(listed.data).toHaveLength(2);
    const [second, first] = listed.data as Array<Record<string, unknown>>;
    firstRevisionId = String(first?.id);

    expect(second).toMatchObject({
      revisionNumber: 2,
      heading: 'Second heading',
      createdBy: adminUserId,
      createdByName: adminName
    });
    expect(second?.changes).toEqual([
      { key: 'heading', label: 'Heading' },
      { key: 'body', label: 'Body' }
    ]);
    expect(first).toMatchObject({
      revisionNumber: 1,
      heading: 'First heading',
      createdByName: adminName
    });
    expect(first?.changes).toEqual([{ key: 'first', label: 'First version' }]);

    const revision = await engine.getPageRevision(pageId, firstRevisionId);
    expect(revision).toMatchObject({
      ok: true,
      data: { createdByName: adminName }
    });
    if (!revision.ok) throw new Error(revision.message);
    expect((revision.data.snapshot as Record<string, unknown>).h1).toBe(
      'First heading'
    );
  });

  it('reverts an edited draft to the published page as an editor', async () => {
    await writeCurrent(
      'save',
      { h1: 'Draft heading', bodyHtml: '<p>Draft body.</p>' },
      editorActor
    );
    const publicationBefore = await publicationRow();
    const snapshot = publicationBefore.snapshot as Record<string, unknown>;
    const lockBefore = await pageLockVersion();

    const reverted = await engine.revertPageToPublished(
      pageId,
      lockBefore,
      editorActor
    );

    expect(reverted).toMatchObject({
      ok: true,
      status: 200,
      data: {
        message: 'The draft now matches the published page.',
        page: { h1: 'Second heading' }
      }
    });
    const draft = await pageRow();
    expect(draft).toMatchObject({
      h1: snapshot.h1,
      body_html: snapshot.bodyHtml,
      introduction: snapshot.introduction,
      lock_version: lockBefore + 1,
      status: 'published'
    });
    expect(await publicationRow()).toEqual(publicationBefore);

    // Through the read the editor uses, the reverted page no longer
    // counts as carrying unpublished changes.
    const readBack = await engine.getPage(
      String(draft.locale),
      { slug: String(draft.slug) },
      true
    );
    expect(readBack).toMatchObject({
      h1: 'Second heading',
      status: 'published',
      isLive: true,
      hasUnpublishedChanges: false
    });

    await writeCurrent('save', { h1: 'Edited again' }, editorActor);
    const edited = await engine.getPage(
      String(draft.locale),
      { slug: String(draft.slug) },
      true
    );
    expect(edited).toMatchObject({
      h1: 'Edited again',
      status: 'draft',
      hasUnpublishedChanges: true
    });
  });

  it('refuses to revert a page that was never published', async () => {
    const created = await engine.createSourcePage(
      {
        h1: 'Unpublished page',
        introduction: 'Created by the page history database test.',
        slug: 'history-draft-only'
      },
      adminApiActor
    );
    expect(created).toMatchObject({ ok: true, status: 201 });
    if (!created.ok) throw new Error(created.message);

    expect(
      await engine.revertPageToPublished(
        created.page.id,
        await pageLockVersion(created.page.id),
        editorActor
      )
    ).toMatchObject({
      ok: false,
      status: 409,
      message:
        'This page has never been published, so there is no published version to go back to.',
      details: { code: 'not_published' }
    });
  });

  it('refuses a revert that names a stale lock version', async () => {
    const before = await pageRow();
    const staleLock = Number(before.lock_version) - 1;

    expect(
      await engine.revertPageToPublished(pageId, staleLock, editorActor)
    ).toMatchObject({
      ok: false,
      status: 409,
      message: expect.stringContaining('changed in another session')
    });
    expect(await pageRow()).toEqual(before);
  });

  it('still refuses a revision restore for an editor and allows an administrator', async () => {
    expect(
      await engine.restorePageRevision(
        pageId,
        firstRevisionId,
        await pageLockVersion(),
        editorActor
      )
    ).toMatchObject({
      ok: false,
      status: 403,
      message: 'Administrator access is required to restore a revision.'
    });

    const restored = await engine.restorePageRevision(
      pageId,
      firstRevisionId,
      await pageLockVersion(),
      adminActor
    );
    expect(restored).toMatchObject({
      ok: true,
      status: 200,
      data: { page: { h1: 'First heading' } }
    });
  });

  it('names no author for a revision whose user no longer exists', async () => {
    await run('UPDATE revisions SET created_by = ? WHERE id = ?', [
      'missing-user',
      firstRevisionId
    ]);
    const listed = await engine.listPageRevisions(pageId);
    if (!listed.ok) throw new Error(listed.message);
    const first = (listed.data as Array<Record<string, unknown>>).find(
      (row) => row.id === firstRevisionId
    );
    expect(first).toMatchObject({ createdBy: 'missing-user' });
    expect(first?.createdByName).toBeNull();
  });
});

describe('a source page and its translations', () => {
  const pageLine = {
    formatVersion: 1,
    surfaces: {
      'northstar.page-intro': {
        schemaVersion: 1,
        values: {
          eyebrow: 'A line below the introduction.',
          'call-to-action': { label: 'Read more', href: '/en/history-page' }
        }
      }
    }
  };

  async function publishedWithTranslation(
    slug: string,
    structuredContent?: Record<string, unknown>
  ): Promise<{ source: string; translation: string }> {
    const created = await engine.createSourcePage(
      {
        h1: 'Translated page',
        introduction: 'Created by the page history database test.',
        slug
      },
      adminApiActor
    );
    if (!created.ok) throw new Error(created.message);
    const source = created.page.id;
    const published = await engine.savePageMutation({
      pageId: source,
      input: pageInput(await pageLockVersion(source), { structuredContent }),
      intent: 'publish',
      access: { user: { id: adminUserId }, isAdmin: true },
      ipAddress: '127.0.0.1',
      surface: 'admin'
    });
    expect(published).toMatchObject({ ok: true, status: 200 });
    expect(
      await engine.createPageTranslation(
        source,
        { locale: 'de', slug },
        adminApiActor
      )
    ).toMatchObject({ ok: true });
    const [translation] = await rows<{ id: string }>(
      'SELECT id FROM pages WHERE source_page_id = ?',
      [source]
    );
    if (!translation) throw new Error('The test translation is missing.');
    return { source, translation: translation.id };
  }

  /** The fields the server filled in, as the editor posts them back. */
  const storedCopy = (page: Record<string, unknown>) => ({
    h1: page.h1,
    bodyHtml: page.body_html,
    metaDescription: page.meta_description,
    socialImageAlt: page.social_image_alt
  });

  // MySQL returns JSON object keys in its own order and MariaDB as written,
  // so a page with sections is a case of its own.
  it.each([
    ['without sections', 'history-plain', undefined],
    ['with sections', 'history-sections', pageLine]
  ])(
    'leaves the translation alone when a page %s reverts to the same content',
    async (_case, slug, structuredContent) => {
      const { source, translation } = await publishedWithTranslation(
        slug,
        structuredContent
      );
      const before = await pageRow(translation);

      expect(
        await engine.revertPageToPublished(
          source,
          await pageLockVersion(source),
          adminActor
        )
      ).toMatchObject({ ok: true });

      expect(await pageRow(translation)).toEqual(before);
    }
  );

  it('publishes only the translation while the source is unchanged', async () => {
    const { source, translation } = await publishedWithTranslation(
      'history-pair',
      pageLine
    );
    const sourceRow = await pageRow(source);
    expect(
      await engine.savePagePairMutation({
        pageGroupId: String(sourceRow.page_group_id),
        sourcePageId: source,
        targetPageId: translation,
        sourceInput: pageInput(await pageLockVersion(source), {
          ...storedCopy(sourceRow),
          structuredContent: pageLine
        }),
        targetInput: pageInput(await pageLockVersion(translation), {
          ...storedCopy(await pageRow(translation)),
          structuredContent: pageLine
        }),
        intent: 'publish-target',
        reviewDecision: 'publish_anyway',
        access: { user: { id: adminUserId }, isAdmin: true },
        ipAddress: '127.0.0.1'
      })
    ).toMatchObject({ ok: true });
    expect(await pageRow(source)).toEqual(sourceRow);
  });

  it('still marks the translation outdated when the sections change', async () => {
    const { source, translation } = await publishedWithTranslation(
      'history-changed',
      pageLine
    );
    const changed = structuredClone(pageLine);
    changed.surfaces['northstar.page-intro'].values.eyebrow = 'Another line.';
    expect(
      await engine.savePageMutation({
        pageId: source,
        input: pageInput(await pageLockVersion(source), {
          structuredContent: changed
        }),
        intent: 'save',
        access: { user: { id: adminUserId }, isAdmin: true },
        ipAddress: '127.0.0.1',
        surface: 'admin'
      })
    ).toMatchObject({ ok: true });
    expect(await pageRow(translation)).toMatchObject({
      translation_status: 'outdated'
    });
  });
});
