import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import {
  collectionSlug,
  defineCollection,
  normalizeCollectionTags,
  validateCollectionValues,
  type CollectionDefinition,
  type CollectionDefinitionInput
} from '@carlinacms/core/collections';
import { coreCmsModule } from '@carlinacms/core/core-module';
import type { EditableFieldDefinition } from '@carlinacms/core/editable-surfaces';
import { agentToolName } from '@carlinacms/core/site-definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { createOpenApiDocument } from '@carlinacms/agent/operations';
import {
  createPageOperationRegistrations,
  createServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from '@carlinacms/agent/openapi';
import { northstarSiteDefinition } from '$lib/site/definition';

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

const base: CollectionDefinitionInput = {
  id: 'posts',
  moduleId: 'site',
  label: 'Posts',
  itemLabel: 'Post',
  title: 'title',
  fields: [
    field('title', 'text', { required: true }),
    field('summary', 'text', { multiline: true, required: true }),
    field('cover', 'media', { acceptedKinds: ['image'] })
  ]
};

const siteModule = (collections: CmsModule['collections']): CmsModule => ({
  id: 'site',
  label: 'Site',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  collections
});

const registryWith = (...collections: CollectionDefinitionInput[]) =>
  createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, siteModule(collections.map(defineCollection))]
  });

describe('defineCollection', () => {
  it('fills the defaults and freezes the declaration', () => {
    const posts = defineCollection(base);
    expect(posts).toMatchObject({
      schemaVersion: 1,
      localized: true,
      ordering: 'manual',
      tags: false
    });
    expect(Object.isFrozen(posts)).toBe(true);
    expect(Object.isFrozen(posts.fields[0])).toBe(true);
  });

  it.each([
    ['an invalid id', { id: 'Posts!' }, /lower-case words/],
    ['a title that is not a required text field', { title: 'cover' }, /title/],
    [
      'a reserved route segment',
      { route: { segment: 'admin' } },
      /route segment/
    ],
    [
      'an SEO image that is not a media field',
      { route: { segment: 'blog', seo: { image: 'summary' } } },
      /SEO image/
    ],
    [
      'a field that exposes visibility',
      {
        fields: [
          field('title', 'text', { required: true }),
          field('flag', 'boolean', {
            capabilities: {
              value: true,
              visibility: true,
              order: false,
              count: false
            }
          })
        ]
      },
      /visibility/
    ],
    [
      'a title that only administrators may read',
      {
        fields: [
          field('title', 'text', {
            required: true,
            permissions: { read: 'admin', write: 'admin' }
          })
        ]
      },
      /publicly readable/
    ],
    [
      'a dotted field path',
      {
        fields: [
          field('title', 'text', { required: true }),
          field('hero.cover', 'media')
        ]
      },
      /flat path/
    ],
    [
      'a dotted path inside repeated items',
      {
        fields: [
          field('title', 'text', { required: true }),
          field('links', 'collection', {
            itemLabel: 'Link',
            fields: [field('hero.cover', 'media')]
          })
        ]
      },
      /links > hero\.cover/
    ]
  ])('refuses %s', (_name, override, message) => {
    expect(() => registryWith({ ...base, ...(override as object) })).toThrow(
      message
    );
  });

  it('refuses duplicate ids, shared route segments and a foreign module', () => {
    expect(() => registryWith(base, base)).toThrow(/declared twice/);
    expect(() =>
      registryWith(
        { ...base, route: { segment: 'blog' } },
        { ...base, id: 'news', route: { segment: 'blog' } }
      )
    ).toThrow(/same route segment/);
    expect(() => registryWith({ ...base, moduleId: 'other' })).toThrow(
      /must belong to module/
    );
  });

  it('gives a plain declaration the defineCollection defaults', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        siteModule([base as unknown as CollectionDefinition])
      ]
    });
    expect(registry.getCollection('posts')).toMatchObject({
      schemaVersion: 1,
      localized: true,
      ordering: 'manual'
    });
    expect(Object.isFrozen(registry.getCollection('posts'))).toBe(true);
  });

  it('holds a translation to the source reference of a plain declaration', () => {
    const plain = {
      ...base,
      fields: [
        ...base.fields,
        {
          path: 'related',
          kind: 'reference',
          label: 'Related',
          targets: [{ type: 'page' }],
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'editor' }
        }
      ]
    };
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        siteModule([Object.freeze(plain) as unknown as CollectionDefinition])
      ]
    });
    const posts = registry.getCollection('posts')!;
    expect(
      posts.fields.find((item) => item.path === 'related')?.localization
    ).toBe('shared');
    const values = (id: string) => ({
      title: 'Post',
      summary: 'Short.',
      related: { type: 'page', id }
    });
    expect(
      validateCollectionValues(posts, values('page-2'), {
        source: values('page-1')
      }).valid
    ).toBe(false);
    expect(
      validateCollectionValues(posts, values('page-1'), {
        source: values('page-1')
      }).valid
    ).toBe(true);
  });

  it('exposes collections by id and route segment', () => {
    const registry = registryWith({ ...base, route: { segment: 'blog' } });
    expect(registry.getCollection('posts')?.label).toBe('Posts');
    expect(registry.getCollectionBySegment('blog')?.id).toBe('posts');
    expect(registry.getCollectionBySegment('posts')).toBeUndefined();
  });
});

describe('collection values', () => {
  const posts = defineCollection(base);

  it('requires required fields and reports bare field paths', () => {
    expect(
      validateCollectionValues(posts, { title: 'Draft', summary: 'Short.' })
        .valid
    ).toBe(true);
    const missing = validateCollectionValues(posts, { title: 'Draft' });
    expect(missing.valid).toBe(false);
    expect(missing.issues.map((issue) => issue.path)).toContain('summary');
  });

  it('refuses unknown fields and values that are not an object', () => {
    expect(
      validateCollectionValues(posts, { title: 'x', summary: 'y', extra: 1 })
        .valid
    ).toBe(false);
    expect(validateCollectionValues(posts, ['title']).valid).toBe(false);
  });

  it('derives slugs and normalises tags', () => {
    expect(collectionSlug('  Ça va, Monde!  ')).toBe('ca-va-monde');
    expect(collectionSlug('!!!')).toBe('');
    expect(normalizeCollectionTags([' A  b ', 'a b', 'C'])).toEqual([
      'a b',
      'c'
    ]);
    expect(normalizeCollectionTags('a')).toBeUndefined();
    expect(normalizeCollectionTags(['x'.repeat(61)])).toBeUndefined();
  });
});

describe('collection transports', () => {
  const registry = registryWith({ ...base, route: { segment: 'blog' } });
  const operationRegistry = createServerOperationRegistry(
    registry,
    createPageOperationRegistrations(undefined, undefined, undefined, registry)
  );

  it('mounts every collection operation under /api/v1 and in OpenAPI', () => {
    const routes = createEngineApiRoutes({
      registry: operationRegistry,
      siteDefinition: northstarSiteDefinition
    }).map((route) => route.path);
    expect(routes).toEqual(
      expect.arrayContaining([
        'v1/collections',
        'v1/collections/[collection]/records',
        'v1/collections/[collection]/records/[id]',
        'v1/collections/[collection]/records/[id]/translations',
        'v1/collections/[collection]/records/[id]/publish',
        'v1/collections/[collection]/records/[id]/unpublish',
        'v1/collections/[collection]/order'
      ])
    );
    const document = createOpenApiDocument(
      northstarSiteDefinition,
      operationRegistry,
      { mountedOperationIds: DEFAULT_PROFILE_REST_OPERATION_IDS }
    ) as { paths: Record<string, unknown> };
    expect(Object.keys(document.paths)).toContain(
      '/api/v1/collections/{collection}/records/{id}/unpublish'
    );
  });

  it.each([
    ['editor', false, false],
    ['publisher', true, false],
    ['admin', true, true]
  ] as const)(
    'offers a %s credential the collection tools of its role',
    async (role, publishes, removes) => {
      const credential: ApiCredential = {
        id: `collections-${role}`,
        kind: 'app-password',
        userId: `collections-${role}`,
        clientId: `collections-${role}`,
        name: 'Collections test',
        roles: [role],
        isAdmin: role === 'admin',
        canPublish: role !== 'editor',
        scopes: [...API_SCOPES],
        ipAddress: '127.0.0.1',
        token: `collections-${role}`
      };
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      const server = createCmsMcpServer(credential, northstarSiteDefinition, {
        operationRegistry
      });
      const client = new Client({ name: 'Collections test', version: '1' });
      try {
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        const names = new Set(
          (await client.listTools()).tools.map(({ name }) => name)
        );
        const tool = (name: string) =>
          agentToolName(northstarSiteDefinition.agent, name);
        expect(names.has(tool('list_collections'))).toBe(true);
        expect(names.has(tool('update_collection_record'))).toBe(true);
        expect(names.has(tool('publish_collection_record'))).toBe(publishes);
        expect(names.has(tool('unpublish_collection_record'))).toBe(publishes);
        expect(names.has(tool('remove_collection_record'))).toBe(removes);
      } finally {
        await client.close();
        await server.close();
      }
    }
  );

  it('asks the REST caller to attest a permanent removal', async () => {
    const { removeCollectionRecordBodySchema } =
      await import('@carlinacms/sveltekit/server/collections/contracts');
    expect(
      removeCollectionRecordBodySchema.safeParse({ lockVersion: 2 }).success
    ).toBe(false);
    expect(
      removeCollectionRecordBodySchema.safeParse({
        lockVersion: 2,
        operatorAttested: true
      }).success
    ).toBe(true);
  });

  it('registers no collection tool on a site without collections', async () => {
    const plain = createServerOperationRegistry(
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [coreCmsModule]
      }),
      createPageOperationRegistrations()
    );
    const credential: ApiCredential = {
      id: 'collections-none',
      kind: 'app-password',
      userId: 'collections-none',
      clientId: 'collections-none',
      name: 'Collections test',
      roles: ['admin'],
      isAdmin: true,
      canPublish: true,
      scopes: [...API_SCOPES],
      ipAddress: '127.0.0.1',
      token: 'collections-none'
    };
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(credential, northstarSiteDefinition, {
      operationRegistry: plain
    });
    const client = new Client({ name: 'Collections test', version: '1' });
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const names = (await client.listTools()).tools.map(({ name }) => name);
      expect(names.some((name) => name.includes('collection'))).toBe(false);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
