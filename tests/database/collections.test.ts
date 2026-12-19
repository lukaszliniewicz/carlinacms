import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCmsRegistry } from '@carlinacms/core/cms-registry';
import { defineCollection } from '@carlinacms/core/collections';
import { coreCmsModule } from '@carlinacms/core/core-module';
import type { EditableFieldDefinition } from '@carlinacms/core/editable-surfaces';

// Collections against a real, freshly migrated, empty schema: scoped stores
// over the shared tables, per-locale slugs in drafts and publications,
// publication, unpublication, translations, the public loaders and the
// sitemap runtime.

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
    'collections.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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

const field = (
  path: string,
  kind: 'text' | 'rich-text' | 'media',
  options: Record<string, unknown> = {}
) =>
  ({
    path,
    kind,
    label: path,
    localization: 'localized',
    capabilities: {
      value: true,
      visibility: false,
      order: false,
      count: false
    },
    permissions: { read: 'public', write: 'editor' },
    ...options
  }) as EditableFieldDefinition;

const posts = defineCollection({
  id: 'posts',
  moduleId: 'collections-test',
  label: 'Posts',
  itemLabel: 'Post',
  title: 'title',
  ordering: 'newest',
  tags: true,
  fields: [
    field('title', 'text', { required: true, maxLength: 200 }),
    field('summary', 'text', { multiline: true }),
    field('body', 'rich-text'),
    field('cover', 'media', { acceptedKinds: ['image'] }),
    field('excerpt', 'rich-text', { allowedBlocks: ['paragraph'] }),
    field('note', 'text', { permissions: { read: 'admin', write: 'admin' } })
  ],
  route: { segment: 'blog', seo: { description: 'summary', image: 'cover' } }
});

const faqs = defineCollection({
  id: 'faqs',
  moduleId: 'collections-test',
  label: 'FAQs',
  itemLabel: 'Question',
  title: 'question',
  localized: false,
  fields: [
    field('question', 'text', { required: true }),
    field('answer', 'text', { multiline: true, required: true })
  ]
});

const registry = createCmsRegistry({
  engineVersion: coreCmsModule.engineVersion.replace(/^\^/u, ''),
  modules: [
    coreCmsModule,
    {
      id: 'collections-test',
      label: 'Collections test',
      version: '1.0.0',
      engineVersion: coreCmsModule.engineVersion,
      dependencies: [{ id: 'core', version: '^1.0.0' }],
      collections: [posts, faqs]
    }
  ]
});

async function loadEngine() {
  await import('$lib/site/application');
  const [database, baseline, records, operations, publicReads, auth] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/db'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/collections/records'),
      import('@carlinacms/sveltekit/server/collections/operations'),
      import('@carlinacms/sveltekit/server/collections/public'),
      import('@carlinacms/sveltekit/server/api/auth')
    ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    stores: records.createCollectionStores(registry),
    handlers: new Map(
      operations
        .createCollectionOperationRegistrations(registry)
        .map((registration) => [registration.id, registration.handler])
    ),
    loadCollectionList: publicReads.loadCollectionList,
    loadCollectionRecord: publicReads.loadCollectionRecord,
    runtime: publicReads.createCollectionsRuntime(registry),
    runIdempotentOperation: auth.runIdempotentOperation
  };
}

type Engine = Awaited<ReturnType<typeof loadEngine>>;

const adminUserId = '0b6f5c8e-1d2a-4f3b-8c9d-0e1f2a3b4c5d';
const editorUserId = '1c7a6d9f-2e3b-4a4c-9d0e-1f2a3b4c5d6e';
const actor = (role: 'editor' | 'publisher' | 'admin') => ({
  userId: role === 'editor' ? editorUserId : adminUserId,
  isAdmin: role === 'admin',
  canPublish: role !== 'editor',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
});
const staffContext = (role: 'editor' | 'publisher' | 'admin') => ({
  surface: 'admin' as const,
  principal: {
    kind: 'staff' as const,
    userId: role === 'editor' ? editorUserId : adminUserId,
    isAdmin: role === 'admin',
    canPublish: role !== 'editor',
    ipAddress: '127.0.0.1'
  }
});

const openPools: Pool[] = [];
let fixture: Pool;
let engine: Engine;

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

const postStore = () => engine.stores('posts')!.store;
const faqStore = () => engine.stores('faqs')!.store;

function data<T>(result: { ok: boolean } & Record<string, unknown>): T {
  if (!result.ok) throw new Error(String(result.message));
  return result.data as T;
}

type Envelope = { ok: boolean } & Record<string, unknown>;

type Post = {
  id: string;
  slug: string | null;
  lockVersion: number;
  status: string;
  tags: string[];
  translationGroupId: string;
  values: Record<string, unknown>;
};

beforeAll(async () => {
  fixture = createPool({
    uri: testDatabaseUrl,
    connectionLimit: 2,
    timezone: 'Z'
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
  await fixture.query(
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'Collections admin', 'collections-admin@verify.invalid', TRUE, 'admin'), (?, 'Collections editor', 'collections-editor@verify.invalid', TRUE, 'editor')",
    [adminUserId, editorUserId]
  );
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
});

describe('collections', () => {
  let first: Post;

  it('creates a draft with a derived slug and normalised tags', async () => {
    first = data<Post>(
      await postStore().create(
        {
          values: {
            title: 'Hello, World',
            body: '<p>Hi<script>x</script></p>'
          },
          tags: [' News ', 'news', 'Updates']
        },
        actor('editor')
      )
    );
    expect(first).toMatchObject({
      slug: 'hello-world',
      status: 'draft',
      tags: ['news', 'updates']
    });
    const [row] = await rows<{ payload: unknown; collection_id: string }>(
      'SELECT payload, collection_id FROM collection_records WHERE id = ?',
      [first.id]
    );
    expect(row?.collection_id).toBe('posts');
    expect(JSON.stringify(row?.payload)).not.toContain('<script');
  });

  it('refuses a taken slug, a slug for an unrouted collection and missing media', async () => {
    const duplicate = await postStore().create(
      { values: { title: 'Hello world' } },
      actor('editor')
    );
    expect(duplicate).toMatchObject({
      ok: false,
      status: 409,
      details: { field: 'slug' }
    });
    const unrouted = await faqStore().create(
      { values: { question: 'Why?', answer: 'Because.' }, slug: 'why' },
      actor('editor')
    );
    expect(unrouted).toMatchObject({ ok: false, status: 400 });
    const media = await postStore().create(
      {
        values: {
          title: 'With a cover',
          cover: { mediaId: '00000000-0000-4000-8000-000000000000', alt: 'x' }
        }
      },
      actor('editor')
    );
    expect(media).toMatchObject({
      ok: false,
      status: 400,
      details: { code: 'collection.media_invalid' }
    });
  });

  it('keeps one collection’s records out of another’s store', async () => {
    expect(await faqStore().get(first.id)).toMatchObject({
      ok: false,
      status: 404
    });
    expect(
      await faqStore().save(
        first.id,
        { lockVersion: first.lockVersion, values: { question: 'x' } },
        'save',
        actor('admin')
      )
    ).toMatchObject({ ok: false, status: 404 });
    for (const attempt of [
      faqStore().unpublish!(first.id, first.lockVersion, actor('admin')),
      faqStore().remove(first.id, first.lockVersion, actor('admin')),
      faqStore().createTranslation(
        first.id,
        { locale: 'de', sourceLockVersion: first.lockVersion },
        actor('admin')
      )
    ])
      expect(await attempt).toMatchObject({ ok: false, status: 404 });
    expect(
      await faqStore().reorder!(
        'en',
        [{ id: first.id, lockVersion: first.lockVersion }],
        actor('admin')
      )
    ).toMatchObject({ ok: false });
    expect(data<Post>(await postStore().get(first.id)).lockVersion).toBe(
      first.lockVersion
    );
  });

  it('lets publishers, not editors, publish, and projects the publication', async () => {
    expect(
      await postStore().save(
        first.id,
        { lockVersion: first.lockVersion },
        'publish',
        actor('editor')
      )
    ).toMatchObject({ ok: false, status: 403 });
    first = data<Post>(
      await postStore().save(
        first.id,
        { lockVersion: first.lockVersion, values: { summary: 'A summary' } },
        'publish',
        actor('publisher')
      )
    );
    expect(first.status).toBe('published');
    const [publication] = await rows<Record<string, unknown>>(
      'SELECT collection_id, slug, title, tags, first_published_at FROM collection_publications WHERE record_id = ?',
      [first.id]
    );
    expect(publication).toMatchObject({
      collection_id: 'posts',
      slug: 'hello-world',
      title: 'Hello, World'
    });
    expect(publication?.first_published_at).toBeTruthy();
  });

  it('holds a published slug while the draft renames it', async () => {
    first = data<Post>(
      await postStore().save(
        first.id,
        { lockVersion: first.lockVersion, slug: 'hello-again' },
        'save',
        actor('editor')
      )
    );
    expect(
      await postStore().create(
        { values: { title: 'Another' }, slug: 'hello-world' },
        actor('editor')
      )
    ).toMatchObject({ ok: false, status: 409, details: { field: 'slug' } });
  });

  it('settles a concurrent slug race with one record and one conflict', async () => {
    const results = await Promise.all([
      postStore().create(
        { values: { title: 'Race one' }, slug: 'race' },
        actor('editor')
      ),
      postStore().create(
        { values: { title: 'Race two' }, slug: 'race' },
        actor('editor')
      )
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({
      status: 409,
      details: { field: 'slug' }
    });
  });

  it('translates, clearing a copied slug the target language already uses', async () => {
    const source = data<Post>(await postStore().get(first.id));
    const translated = data<{ record: Post; sourceLockVersion: number }>(
      await postStore().createTranslation(
        first.id,
        { locale: 'de', sourceLockVersion: source.lockVersion },
        actor('editor')
      )
    );
    expect(translated.record.slug).toBe('hello-again');
    const other = data<Post>(
      await postStore().create(
        { values: { title: 'Second source' }, slug: 'second' },
        actor('editor')
      )
    );
    const german = translated.record;
    data(
      await postStore().save(
        german.id,
        { lockVersion: german.lockVersion, slug: 'second' },
        'save',
        actor('editor')
      )
    );
    const second = data<{ record: Post }>(
      await postStore().createTranslation(
        other.id,
        { locale: 'de', sourceLockVersion: other.lockVersion },
        actor('editor')
      )
    );
    expect(second.record.slug).toBeNull();
    expect(
      await engine.handlers.get('collection.translate')!(
        {
          collection: 'faqs',
          id: first.id,
          input: { locale: 'de', sourceLockVersion: 1 }
        },
        staffContext('editor')
      )
    ).toMatchObject({ ok: false, status: 400 });
  });

  it('serves published records through the public loaders and the sitemap', async () => {
    const source = data<Post>(await postStore().get(first.id));
    data(
      await postStore().save(
        first.id,
        { lockVersion: source.lockVersion },
        'publish',
        actor('publisher')
      )
    );
    const german = (
      data<Post[]>(
        await postStore().list('de', { includeDrafts: true })
      ) as (Post & {
        translationGroupId: string;
      })[]
    ).find(
      (record) => record.translationGroupId === source.translationGroupId
    )!;
    data(
      await postStore().save(
        german.id,
        {
          lockVersion: german.lockVersion,
          slug: 'hallo',
          markTranslationReviewed: true
        },
        'publish',
        actor('publisher')
      )
    );

    const list = await engine.loadCollectionList('posts', 'en', {}, registry);
    expect(list?.items.map((item) => item.slug)).toEqual(['hello-again']);
    expect(list?.items[0]).not.toHaveProperty('lockVersion');
    expect(list?.items[0]?.href).toBe('/en/blog/hello-again');
    expect(
      (
        await engine.loadCollectionList(
          'posts',
          'en',
          { tag: 'Updates' },
          registry
        )
      )?.total
    ).toBe(1);
    expect(
      (
        await engine.loadCollectionList(
          'posts',
          'en',
          { tag: 'other' },
          registry
        )
      )?.total
    ).toBe(0);

    const detail = await engine.loadCollectionRecord(
      'posts',
      'en',
      'hello-again',
      registry
    );
    expect(detail?.alternates).toEqual(
      expect.arrayContaining([
        { locale: 'en', href: '/en/blog/hello-again' },
        { locale: 'de', href: '/de/blog/hallo' }
      ])
    );
    expect(
      await engine.loadCollectionRecord('posts', 'en', 'hello-world', registry)
    ).toBeUndefined();

    const sitemap = await engine.runtime.sitemapEntries!();
    expect(sitemap.map((entry) => entry.location).sort()).toEqual([
      '/de/blog/hallo',
      '/en/blog/hello-again'
    ]);
  });

  it('unpublishes for publishers only and drops the record from public reads', async () => {
    const current = data<Post>(await postStore().get(first.id));
    expect(
      await postStore().unpublish!(
        first.id,
        current.lockVersion,
        actor('editor')
      )
    ).toMatchObject({ ok: false, status: 403 });
    const unpublished = data<Post>(
      await postStore().unpublish!(
        first.id,
        current.lockVersion,
        actor('publisher')
      )
    );
    expect(unpublished.status).toBe('draft');
    expect(
      (await engine.loadCollectionList('posts', 'en', {}, registry))?.total
    ).toBe(0);
    expect(
      await postStore().unpublish!(
        first.id,
        unpublished.lockVersion,
        actor('publisher')
      )
    ).toMatchObject({ ok: false, status: 409 });
  });

  it('reorders a manual collection and serves a collection that is not localized in every language', async () => {
    const a = data<Post>(
      await faqStore().create(
        { values: { question: 'First?', answer: 'Yes.' } },
        actor('editor')
      )
    );
    const b = data<Post>(
      await faqStore().create(
        { values: { question: 'Second?', answer: 'Also yes.' } },
        actor('editor')
      )
    );
    const reordered = await engine.handlers.get('collection.reorder')!(
      {
        collection: 'faqs',
        locale: 'en',
        items: [
          { id: b.id, lockVersion: b.lockVersion },
          { id: a.id, lockVersion: a.lockVersion }
        ]
      },
      staffContext('editor')
    );
    expect(reordered).toMatchObject({ ok: true });
    for (const record of data<Post[]>(
      await faqStore().list('en', { includeDrafts: true })
    )) {
      data(
        await faqStore().save(
          record.id,
          { lockVersion: record.lockVersion },
          'publish',
          actor('publisher')
        )
      );
    }
    const german = await engine.loadCollectionList('faqs', 'de', {}, registry);
    expect(german?.items.map((item) => item.title)).toEqual([
      'Second?',
      'First?'
    ]);
    expect(
      await engine.handlers.get('collection.reorder')!(
        { collection: 'posts', locale: 'en', items: [] },
        staffContext('editor')
      )
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await engine.handlers.get('collection.read')!(
        { collection: 'missing', id: a.id },
        staffContext('editor')
      )
    ).toMatchObject({ ok: false, status: 404 });
  });

  it('lets only administrators remove, and never a source with translations', async () => {
    const source = data<Post>(await postStore().get(first.id));
    expect(
      await postStore().remove(first.id, source.lockVersion, actor('publisher'))
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await postStore().remove(first.id, source.lockVersion, actor('admin'))
    ).toMatchObject({ ok: false, status: 409 });
    const [audit] = await rows<{ total: number | string }>(
      "SELECT COUNT(*) AS total FROM audit_events WHERE entity_type = 'collection_record' AND JSON_EXTRACT(payload, '$.collection') = 'posts'"
    );
    expect(Number(audit?.total)).toBeGreaterThan(0);
  });

  it('answers only the values the reader may read and holds rich text to its blocks', async () => {
    const created = data<Post>(
      (await engine.handlers.get('collection.create')!(
        {
          collection: 'posts',
          input: { values: { title: 'Internal note', note: 'Admins only' } }
        },
        staffContext('admin')
      )) as Envelope
    );
    expect(created.values.note).toBe('Admins only');
    const read = async (role: 'editor' | 'admin') =>
      (await engine.handlers.get('collection.read')!(
        { collection: 'posts', id: created.id },
        staffContext(role)
      )) as Envelope;
    expect(data<Post>(await read('editor')).values).not.toHaveProperty('note');
    expect(data<Post>(await read('admin')).values.note).toBe('Admins only');
    expect(
      await postStore().save(
        created.id,
        {
          lockVersion: created.lockVersion,
          values: { excerpt: '<h2>Not a paragraph</h2>' }
        },
        'save',
        actor('admin')
      )
    ).toMatchObject({
      ok: false,
      status: 400,
      details: {
        issues: [
          expect.objectContaining({
            code: 'block_not_allowed',
            path: 'excerpt'
          })
        ]
      }
    });
  });

  it('refuses a new record once a manual list holds its most in a language', async () => {
    const [{ held }] = await rows<{ held: number | string }>(
      "SELECT COUNT(*) AS held FROM collection_records WHERE collection_id = 'faqs' AND locale = 'en'"
    );
    // Fill the list to its limit directly; the store's own writes stop there.
    await fixture.query(
      `INSERT INTO collection_records
         (id, collection_id, locale, translation_group_id, title, sort_key, tags, payload)
       SELECT CONCAT('cap-', n), 'faqs', 'en', CONCAT('cap-', n),
              CONCAT('Question ', n), 10000 + n, '[]', '{}'
         FROM (
           SELECT a.d + 10 * b.d + 100 * c.d + 1000 * e.d AS n
             FROM (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a
             CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
             CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c
             CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2) e
         ) numbers
        WHERE n < ?`,
      [2000 - Number(held) - 1]
    );
    try {
      // Two writers race for the last place: the locking count lets one in.
      const raced = await Promise.all(
        ['Last place?', 'Also the last place?'].map((question) =>
          faqStore().create(
            { values: { question, answer: 'Yes.' } },
            actor('editor')
          )
        )
      );
      expect(raced.map((result) => result.status).sort()).toEqual([201, 409]);
      expect(
        await faqStore().create(
          { values: { question: 'One too many?', answer: 'Yes.' } },
          actor('editor')
        )
      ).toMatchObject({ ok: false, status: 409 });
    } finally {
      await fixture.query(
        "DELETE FROM collection_records WHERE id LIKE 'cap-%'"
      );
    }
    expect(
      await faqStore().create(
        { values: { question: 'Room again?', answer: 'Yes.' } },
        actor('editor')
      )
    ).toMatchObject({ ok: true, status: 201 });
  });

  it('drops a published value whose field has since changed kind', async () => {
    const created = data<Post>(
      await postStore().create(
        { values: { title: 'Changed kind', summary: 'Kept.' } },
        actor('admin')
      )
    );
    const published = data<Post>(
      await postStore().save(
        created.id,
        { lockVersion: created.lockVersion, values: {} },
        'publish',
        actor('admin')
      )
    );
    // An array stored where the field is now text, as after a kind change.
    const [stored] = await rows<{ snapshot: unknown }>(
      'SELECT snapshot FROM collection_publications WHERE record_id = ?',
      [published.id]
    );
    const parse = (value: unknown) =>
      (typeof value === 'string' ? JSON.parse(value) : value) as Record<
        string,
        any
      >;
    const snapshot = parse(stored?.snapshot);
    const payload = parse(snapshot.payload);
    payload.values.summary = [{ secret: 'x' }];
    // A link stored where the field is now media.
    payload.values.cover = { href: '/private', label: 'Admins only' };
    await fixture.query(
      'UPDATE collection_publications SET snapshot = ? WHERE record_id = ?',
      [JSON.stringify({ ...snapshot, payload }), published.id]
    );
    const list = await engine.loadCollectionList(
      'posts',
      'en',
      { pageSize: 100 },
      registry
    );
    const listed = list?.items.find((item) => item.id === published.id);
    expect(listed?.title).toBe('Changed kind');
    const detail = await engine.loadCollectionRecord(
      'posts',
      'en',
      published.slug ?? '',
      registry
    );
    expect(detail?.record.title).toBe('Changed kind');
    for (const values of [listed?.values, detail?.record.values]) {
      expect(values).not.toHaveProperty('summary');
      expect(values).not.toHaveProperty('cover');
    }
  });

  it('answers busy or a conflict, never a server error, when an API save meets a record changed since the request began', async () => {
    const record = data<Post>(
      await faqStore().create(
        { values: { question: 'Why?', answer: 'Because.' } },
        actor('admin')
      )
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    // The envelope's first read (its idempotency lookup) fixes its snapshot;
    // the direct save then commits a newer version of the same record before
    // the envelope's save reaches it.
    const enveloped = engine.runIdempotentOperation(
      { id: 'collections-envelope-credential' } as never,
      'collections-envelope-0001',
      'PATCH\n/faqs',
      async () => {
        entered();
        await gate;
        const result = await faqStore().save(
          record.id,
          {
            lockVersion: record.lockVersion,
            values: { question: 'Through the API', answer: 'x' }
          },
          'save',
          actor('admin')
        );
        return {
          status: result.ok ? 200 : Number(result.status),
          body: result
        };
      }
    );
    await inside;
    try {
      expect(
        await faqStore().save(
          record.id,
          {
            lockVersion: record.lockVersion,
            values: { question: 'Direct', answer: 'y' }
          },
          'save',
          actor('admin')
        )
      ).toMatchObject({ ok: true });
    } finally {
      // Let the envelope finish even when the direct save failed.
      release();
    }
    // MariaDB refuses the envelope's write as a changed record and the
    // envelope answers busy; MySQL's locking read sees the new version and
    // the store answers its own conflict.
    const outcome = await enveloped;
    if (outcome.ok) expect(outcome.status).toBe(409);
    else expect(outcome).toMatchObject({ status: 503, code: 'busy' });
    expect(
      data<Post & { values: { question: string } }>(
        await faqStore().get(record.id)
      ).values.question
    ).toBe('Direct');
  });
});
