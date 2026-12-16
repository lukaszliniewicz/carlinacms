import { randomUUID } from 'node:crypto';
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

// Structured references against a real, freshly migrated, empty schema:
// write-path target checks on collection records and published resolution of
// pages and collection records in the reading locale.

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
    'references.test requires MIGRATION_TEST_DATABASE_URL: a loopback mysql:// or mariadb:// URL with a username, naming a disposable test/verify database.'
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
  kind: EditableFieldDefinition['kind'],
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

const referenceTargets = [
  { type: 'page' },
  { type: 'record', collection: 'posts' },
  { type: 'record', collection: 'faqs' }
] as const;

const posts = defineCollection({
  id: 'posts',
  moduleId: 'references-test',
  label: 'Posts',
  itemLabel: 'Post',
  title: 'title',
  ordering: 'newest',
  route: { segment: 'blog' },
  fields: [
    field('title', 'text', { required: true }),
    field('summary', 'text', { multiline: true })
  ]
});

const faqs = defineCollection({
  id: 'faqs',
  moduleId: 'references-test',
  label: 'FAQs',
  itemLabel: 'Question',
  title: 'question',
  localized: false,
  route: { segment: 'faqs' },
  fields: [
    field('question', 'text', { required: true }),
    field('answer', 'text', { multiline: true, required: true })
  ]
});

const articles = defineCollection({
  id: 'articles',
  moduleId: 'references-test',
  label: 'Articles',
  itemLabel: 'Article',
  title: 'title',
  route: { segment: 'news' },
  fields: [
    field('title', 'text', { required: true }),
    field('page', 'reference', {
      localization: 'shared',
      targets: referenceTargets
    }),
    field('post', 'reference', {
      localization: 'shared',
      targets: referenceTargets
    }),
    field('faq', 'reference', {
      localization: 'shared',
      targets: referenceTargets
    })
  ]
});

const registry = createCmsRegistry({
  engineVersion: coreCmsModule.engineVersion.replace(/^\^/u, ''),
  modules: [
    coreCmsModule,
    {
      id: 'references-test',
      label: 'References test',
      version: '1.0.0',
      engineVersion: coreCmsModule.engineVersion,
      dependencies: [{ id: 'core', version: '^1.0.0' }],
      collections: [posts, faqs, articles]
    }
  ]
});

async function loadEngine() {
  await import('$lib/site/application');
  const [database, baseline, records, publicReads, references] =
    await Promise.all([
      import('@carlinacms/sveltekit/server/db'),
      import('@carlinacms/sveltekit/server/site-baseline'),
      import('@carlinacms/sveltekit/server/collections/records'),
      import('@carlinacms/sveltekit/server/collections/public'),
      import('@carlinacms/sveltekit/server/references')
    ]);
  return {
    pool: database.pool,
    ensureSiteBaseline: baseline.ensureSiteBaseline,
    stores: records.createCollectionStores(registry),
    collectionRecordReferenceValues: records.collectionRecordReferenceValues,
    loadCollectionList: publicReads.loadCollectionList,
    loadCollectionRecord: publicReads.loadCollectionRecord,
    resolveReferences: references.resolveReferences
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

const openPools: Pool[] = [];
let fixture: Pool;
let engine: Engine;

async function rows<T>(sql: string, values: unknown[] = []): Promise<T[]> {
  const [result] = await fixture.query<RowDataPacket[]>(sql, values);
  return result as T[];
}

const articleStore = () => engine.stores('articles')!.store;
const postStore = () => engine.stores('posts')!.store;
const faqStore = () => engine.stores('faqs')!.store;

function data<T>(result: { ok: boolean } & Record<string, unknown>): T {
  if (!result.ok) throw new Error(String(result.message));
  return result.data as T;
}

type StoredRecord = {
  id: string;
  slug: string | null;
  lockVersion: number;
  status: string;
  translationGroupId: string;
  schemaVersion: number;
  values: Record<string, unknown>;
};

async function insertPublishedPage(options: {
  groupId: string;
  pageId: string;
  locale: string;
  slug: string;
  title: string;
  insertGroup?: boolean;
}) {
  if (options.insertGroup !== false) {
    await rows('INSERT INTO page_groups (id, default_locale) VALUES (?, ?)', [
      options.groupId,
      options.locale
    ]);
  }
  await rows(
    `INSERT INTO pages (id, page_group_id, locale, slug, kind, status, h1, introduction, body_html, seo_title, meta_description, social_image_alt)
     VALUES (?, ?, ?, ?, 'standard', 'published', ?, '', '', ?, '', ?)`,
    [
      options.pageId,
      options.groupId,
      options.locale,
      options.slug,
      options.title,
      options.title,
      options.title
    ]
  );
  const snapshot = {
    id: options.pageId,
    seedKey: `page:custom:${options.groupId}`,
    pageGroupId: options.groupId,
    locale: options.locale,
    slug: options.slug,
    kind: 'standard',
    status: 'published',
    translationStatus: 'current',
    h1: options.title,
    introduction: '',
    bodyHtml: '',
    seo: {
      title: options.title,
      description: '',
      socialImageAlt: options.title
    },
    updatedAt: new Date().toISOString(),
    lockVersion: 1
  };
  await rows(
    `INSERT INTO page_publications (id, page_id, page_group_id, locale, slug, kind, snapshot)
     VALUES (?, ?, ?, ?, ?, 'standard', ?)`,
    [
      randomUUID(),
      options.pageId,
      options.groupId,
      options.locale,
      options.slug,
      JSON.stringify(snapshot)
    ]
  );
}

async function insertDraftPage(options: {
  groupId: string;
  pageId: string;
  locale: string;
  slug: string;
  title: string;
}) {
  await rows('INSERT INTO page_groups (id, default_locale) VALUES (?, ?)', [
    options.groupId,
    options.locale
  ]);
  await rows(
    `INSERT INTO pages (id, page_group_id, locale, slug, kind, status, h1, introduction, body_html, seo_title, meta_description, social_image_alt)
     VALUES (?, ?, ?, ?, 'standard', 'draft', ?, '', '', ?, '', ?)`,
    [
      options.pageId,
      options.groupId,
      options.locale,
      options.slug,
      options.title,
      options.title,
      options.title
    ]
  );
}

async function deletePageGroup(groupId: string) {
  await rows('DELETE FROM page_publications WHERE page_group_id = ?', [
    groupId
  ]);
  await rows('DELETE FROM pages WHERE page_group_id = ?', [groupId]);
  await rows('DELETE FROM page_groups WHERE id = ?', [groupId]);
}

async function publishPost(values: Record<string, unknown>) {
  const created = data<StoredRecord>(
    await postStore().create({ values }, actor('editor'))
  );
  return data<StoredRecord>(
    await postStore().save(
      created.id,
      { lockVersion: created.lockVersion },
      'publish',
      actor('publisher')
    )
  );
}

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
    "INSERT INTO `user` (id, name, email, email_verified, role) VALUES (?, 'References admin', 'references-admin@verify.invalid', TRUE, 'admin'), (?, 'References editor', 'references-editor@verify.invalid', TRUE, 'editor')",
    [adminUserId, editorUserId]
  );
  engine = await loadEngine();
  if (engine.pool) openPools.push(engine.pool);
  await engine.ensureSiteBaseline();
});

afterAll(async () => {
  await Promise.all(openPools.map((pool) => pool.end()));
});

describe('structured references', () => {
  const publishedPageGroup = '11111111-1111-4111-8111-111111111111';
  const publishedPageId = '11111111-1111-4111-8111-111111111112';
  const draftPageGroup = '22222222-2222-4222-8222-222222222221';
  const draftPageId = '22222222-2222-4222-8222-222222222222';
  const deletedPageGroup = '33333333-3333-4333-8333-333333333331';
  const deletedPageId = '33333333-3333-4333-8333-333333333332';
  let publishedPost: StoredRecord;
  let draftPost: StoredRecord;
  let publishedFaq: StoredRecord;
  let deletedPost: StoredRecord;

  it('refuses a missing page and a missing record on collection create with reference_not_found', async () => {
    const missingPage = await articleStore().create(
      {
        values: {
          title: 'Missing page',
          page: {
            type: 'page',
            id: '00000000-0000-4000-8000-000000000000'
          }
        }
      },
      actor('editor')
    );
    expect(missingPage).toMatchObject({
      ok: false,
      status: 400,
      details: { code: 'reference_not_found', field: 'page' }
    });
    const missingRecord = await articleStore().create(
      {
        values: {
          title: 'Missing record',
          post: {
            type: 'record',
            collection: 'posts',
            id: '00000000-0000-4000-8000-000000000001'
          }
        }
      },
      actor('editor')
    );
    expect(missingRecord).toMatchObject({
      ok: false,
      status: 400,
      details: { code: 'reference_not_found', field: 'post' }
    });
  });

  it('accepts existing page and record targets and reports a helper’s reference values', async () => {
    await insertPublishedPage({
      groupId: publishedPageGroup,
      pageId: publishedPageId,
      locale: 'en',
      slug: 'about',
      title: 'About page'
    });
    await insertPublishedPage({
      groupId: publishedPageGroup,
      pageId: '11111111-1111-4111-8111-111111111113',
      locale: 'de',
      slug: 'ueber-uns',
      title: 'Über uns',
      insertGroup: false
    });
    await insertDraftPage({
      groupId: draftPageGroup,
      pageId: draftPageId,
      locale: 'en',
      slug: 'draft-page',
      title: 'Draft page'
    });
    await insertPublishedPage({
      groupId: deletedPageGroup,
      pageId: deletedPageId,
      locale: 'en',
      slug: 'gone',
      title: 'Gone page'
    });
    publishedPost = await publishPost({
      title: 'Published post',
      summary: 'Summary'
    });
    draftPost = data<StoredRecord>(
      await postStore().create(
        { values: { title: 'Draft post', summary: 'Draft' } },
        actor('editor')
      )
    );
    const faq = data<StoredRecord>(
      await faqStore().create(
        { values: { question: 'Why?', answer: 'Because.' } },
        actor('editor')
      )
    );
    publishedFaq = data<StoredRecord>(
      await faqStore().save(
        faq.id,
        { lockVersion: faq.lockVersion },
        'publish',
        actor('publisher')
      )
    );
    deletedPost = await publishPost({
      title: 'Deleted post',
      summary: 'Soon gone'
    });

    const article = data<StoredRecord>(
      await articleStore().create(
        {
          values: {
            title: 'All targets',
            page: { type: 'page', id: publishedPageGroup },
            post: {
              type: 'record',
              collection: 'posts',
              id: publishedPost.translationGroupId
            },
            faq: {
              type: 'record',
              collection: 'faqs',
              id: publishedFaq.translationGroupId
            }
          }
        },
        actor('editor')
      )
    );
    expect(article.values).toMatchObject({
      page: { type: 'page', id: publishedPageGroup },
      post: {
        type: 'record',
        collection: 'posts',
        id: publishedPost.translationGroupId
      }
    });
    expect(
      engine
        .collectionRecordReferenceValues(articles, article)
        .map((entry) => [entry.path, entry.value])
    ).toEqual([
      ['collection.articles.page', { type: 'page', id: publishedPageGroup }],
      [
        'collection.articles.post',
        {
          type: 'record',
          collection: 'posts',
          id: publishedPost.translationGroupId
        }
      ],
      [
        'collection.articles.faq',
        {
          type: 'record',
          collection: 'faqs',
          id: publishedFaq.translationGroupId
        }
      ]
    ]);
  });

  it('resolves published targets with title and href in the reading locale', async () => {
    const pageRef = { type: 'page' as const, id: publishedPageGroup };
    const postRef = {
      type: 'record' as const,
      collection: 'posts',
      id: publishedPost.translationGroupId
    };
    const faqRef = {
      type: 'record' as const,
      collection: 'faqs',
      id: publishedFaq.translationGroupId
    };
    expect(
      await engine.resolveReferences([pageRef, postRef, faqRef], 'en', registry)
    ).toEqual({
      [`page:${publishedPageGroup}`]: {
        type: 'page',
        title: 'About page',
        href: '/en/about'
      },
      [`record:posts:${publishedPost.translationGroupId}`]: {
        type: 'record',
        title: 'Published post',
        href: '/en/blog/published-post'
      },
      [`record:faqs:${publishedFaq.translationGroupId}`]: {
        type: 'record',
        title: 'Why?',
        href: '/en/faqs/why'
      }
    });
    expect(await engine.resolveReferences([pageRef], 'de', registry)).toEqual({
      [`page:${publishedPageGroup}`]: {
        type: 'page',
        title: 'Über uns',
        href: '/de/ueber-uns'
      }
    });
    const germanFaq = await engine.resolveReferences([faqRef], 'de', registry);
    expect(germanFaq[`record:faqs:${publishedFaq.translationGroupId}`]).toEqual(
      {
        type: 'record',
        title: 'Why?',
        href: '/de/faqs/why'
      }
    );
  });

  it('resolves draft-only and deleted targets to null and refuses deleted targets on write', async () => {
    await deletePageGroup(deletedPageGroup);
    const currentDeleted = data<StoredRecord>(
      await postStore().get(deletedPost.id)
    );
    expect(
      await postStore().remove(
        deletedPost.id,
        currentDeleted.lockVersion,
        actor('admin')
      )
    ).toMatchObject({ ok: true });

    const draftPageRef = { type: 'page' as const, id: draftPageGroup };
    const draftPostRef = {
      type: 'record' as const,
      collection: 'posts',
      id: draftPost.translationGroupId
    };
    const deletedPageRef = { type: 'page' as const, id: deletedPageGroup };
    const deletedPostRef = {
      type: 'record' as const,
      collection: 'posts',
      id: deletedPost.translationGroupId
    };
    expect(
      await engine.resolveReferences(
        [draftPageRef, draftPostRef, deletedPageRef, deletedPostRef],
        'en',
        registry
      )
    ).toEqual({
      [`page:${draftPageGroup}`]: null,
      [`record:posts:${draftPost.translationGroupId}`]: null,
      [`page:${deletedPageGroup}`]: null,
      [`record:posts:${deletedPost.translationGroupId}`]: null
    });
    expect(
      await articleStore().create(
        {
          values: {
            title: 'Deleted target',
            post: deletedPostRef
          }
        },
        actor('editor')
      )
    ).toMatchObject({
      ok: false,
      status: 400,
      details: { code: 'reference_not_found', field: 'post' }
    });
  });

  it('keeps saving a record whose reference target was removed since', async () => {
    const target = await publishPost({ title: 'Removed later' });
    const reference = {
      type: 'record' as const,
      collection: 'posts',
      id: target.translationGroupId
    };
    const article = data<StoredRecord>(
      await articleStore().create(
        { values: { title: 'Points at a later removal', post: reference } },
        actor('editor')
      )
    );
    const stored = data<StoredRecord>(await postStore().get(target.id));
    expect(
      await postStore().remove(target.id, stored.lockVersion, actor('admin'))
    ).toMatchObject({ ok: true });
    // An edit that leaves the reference alone saves; the reference now
    // resolves to null.
    expect(
      await articleStore().save(
        article.id,
        {
          lockVersion: article.lockVersion,
          values: { title: 'Edited after the removal' }
        },
        'save',
        actor('editor')
      )
    ).toMatchObject({ ok: true });
  });

  it('serves references on public collection list and detail reads', async () => {
    const article = data<StoredRecord>(
      await articleStore().create(
        {
          values: {
            title: 'Public references',
            page: { type: 'page', id: publishedPageGroup },
            post: {
              type: 'record',
              collection: 'posts',
              id: publishedPost.translationGroupId
            },
            faq: {
              type: 'record',
              collection: 'faqs',
              id: publishedFaq.translationGroupId
            }
          }
        },
        actor('editor')
      )
    );
    data(
      await articleStore().save(
        article.id,
        { lockVersion: article.lockVersion },
        'publish',
        actor('publisher')
      )
    );
    const list = await engine.loadCollectionList(
      'articles',
      'en',
      {},
      registry
    );
    expect(list?.items).toHaveLength(1);
    expect(list?.items[0]?.references).toEqual({
      [`page:${publishedPageGroup}`]: {
        type: 'page',
        title: 'About page',
        href: '/en/about'
      },
      [`record:posts:${publishedPost.translationGroupId}`]: {
        type: 'record',
        title: 'Published post',
        href: '/en/blog/published-post'
      },
      [`record:faqs:${publishedFaq.translationGroupId}`]: {
        type: 'record',
        title: 'Why?',
        href: '/en/faqs/why'
      }
    });
    const detail = await engine.loadCollectionRecord(
      'articles',
      'en',
      'public-references',
      registry
    );
    expect(detail?.record.references).toEqual(list?.items[0]?.references);
  });
});
