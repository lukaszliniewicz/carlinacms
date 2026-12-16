import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import {
  collectionReferenceValues,
  defineCollection,
  validateCollectionValues,
  type CollectionDefinitionInput
} from '@carlinacms/core/collections';
import { coreCmsModule } from '@carlinacms/core/core-module';
import {
  dataBlockReferenceValues,
  defineDataBlock,
  initialDataBlockValues,
  serializeDataBlock,
  validateDataBlockValues
} from '@carlinacms/core/data-blocks';
import { structuredTranslationFieldValues } from '@carlinacms/core/editable-field-paths';
import {
  cloneStructuredContentForTranslation,
  isStructuredReferenceValue,
  normalizeReferenceValue,
  projectStructuredContent,
  referenceKey,
  structuredReferenceValues,
  validateEditableSurfaceDefinition,
  validateStructuredContent,
  type EditableCollectionItemFieldDefinition,
  type EditableFieldCapabilities,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';
import { normalizeStructuredContent } from '@carlinacms/sveltekit/server/content/structured-content';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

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
    capabilities: valueOnly,
    permissions: editorWritable,
    ...options
  }) as unknown as EditableFieldDefinition;

const reference = (
  path = 'target',
  targets: readonly {
    readonly type: 'page' | 'record';
    readonly collection?: string;
  }[] = [{ type: 'page' }, { type: 'record', collection: 'posts' }],
  options: Record<string, unknown> = {}
) =>
  field(path, 'reference', {
    localization: 'shared',
    targets,
    ...options
  });

const surface = (
  fields: readonly EditableFieldDefinition[] = [
    reference('page-target', [{ type: 'page' }]),
    reference('record-target', [{ type: 'record', collection: 'posts' }], {
      required: true
    }),
    field('items', 'collection', {
      itemLabel: 'Item',
      fields: [reference('link', [{ type: 'page' }])]
    })
  ]
): EditableSurfaceDefinition => ({
  id: 'fixture.references',
  moduleId: 'site',
  schemaVersion: 1,
  label: 'References',
  description: 'Reference fixture surface.',
  appliesTo: { contentTypeId: 'page' },
  fields
});

const siteModule = (overrides: Partial<CmsModule> = {}): CmsModule => ({
  id: 'site',
  label: 'Site',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  ...overrides
});

const registryWith = (module: CmsModule) =>
  createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, module]
  });

const collectionBase: CollectionDefinitionInput = {
  id: 'articles',
  moduleId: 'site',
  label: 'Articles',
  itemLabel: 'Article',
  title: 'title',
  fields: [
    field('title', 'text', { required: true }),
    reference('target', [{ type: 'page' }])
  ]
};

const postsCollection = defineCollection({
  id: 'posts',
  moduleId: 'site',
  label: 'Posts',
  itemLabel: 'Post',
  title: 'title',
  fields: [field('title', 'text', { required: true })]
});

describe('reference field definitions', () => {
  it('accepts a valid reference field and defaults its localization to shared', () => {
    const definition = defineCollection({
      ...collectionBase,
      fields: [
        field('title', 'text', { required: true }),
        {
          path: 'target',
          kind: 'reference',
          label: 'Target',
          targets: [{ type: 'page' }, { type: 'record', collection: 'posts' }],
          capabilities: valueOnly,
          permissions: editorWritable
        } as unknown as EditableFieldDefinition
      ]
    });
    expect(definition.fields[1]?.localization).toBe('shared');
    expect(() =>
      registryWith({
        ...siteModule(),
        collections: [definition, postsCollection]
      })
    ).not.toThrow();
  });

  it.each([
    ['empty targets', [], /at least one reference target/],
    [
      'duplicate targets',
      [{ type: 'page' }, { type: 'page' }],
      /duplicate reference target/
    ],
    [
      'a bad record collection id',
      [{ type: 'record', collection: 'Posts!' }],
      /invalid reference target collection/
    ]
  ])('refuses %s', (_name, targets, message) => {
    expect(() =>
      validateEditableSurfaceDefinition(
        surface([
          {
            path: 'target',
            kind: 'reference',
            targets,
            localization: 'shared',
            capabilities: valueOnly,
            permissions: editorWritable,
            label: 'Target'
          } as unknown as EditableFieldDefinition
        ])
      )
    ).toThrow(message);
  });

  it('refuses a reference to an undeclared collection at registry level in surfaces, blocks and collections', () => {
    const missing = reference('target', [
      { type: 'record', collection: 'missing' }
    ]);
    expect(() =>
      registryWith({ ...siteModule(), editableSurfaces: [surface([missing])] })
    ).toThrow(/unknown collection "missing"/);
    expect(() =>
      registryWith({
        ...siteModule(),
        blocks: [
          defineDataBlock({
            id: 'fixture.block',
            moduleId: 'site',
            kind: 'reference-card',
            schemaVersion: 1,
            label: 'Reference card',
            description: 'A card with a reference.',
            renderer: 'fixture.block',
            agentGuidance: 'Choose a target.',
            fields: [missing]
          })
        ]
      })
    ).toThrow(/unknown collection "missing"/);
    expect(() =>
      registryWith({
        ...siteModule(),
        collections: [
          defineCollection({
            ...collectionBase,
            fields: [field('title', 'text', { required: true }), missing]
          })
        ]
      })
    ).toThrow(/unknown collection "missing"/);
    expect(() =>
      registryWith({
        ...siteModule(),
        editableSurfaces: [
          surface([
            field('items', 'collection', {
              itemLabel: 'Item',
              fields: [missing]
            })
          ])
        ]
      })
    ).toThrow(/unknown collection "missing"/);
  });
});

describe('reference values', () => {
  const fixture = surface();

  it('validates page and record values, required fields and declared targets', () => {
    const valid = validateStructuredContent(
      {
        formatVersion: 1,
        surfaces: {
          'fixture.references': {
            schemaVersion: 1,
            values: {
              'page-target': { type: 'page', id: 'page-1' },
              'record-target': {
                type: 'record',
                collection: 'posts',
                id: 'post-1'
              }
            }
          }
        }
      },
      [fixture],
      { contentTypeId: 'page', mode: 'draft' }
    );
    expect(valid).toEqual({ valid: true, issues: [] });

    const content = (values: Record<string, unknown>) => ({
      formatVersion: 1,
      surfaces: {
        'fixture.references': { schemaVersion: 1, values }
      }
    });
    const invalid = validateStructuredContent(
      content({
        'page-target': { type: 'page', id: 'bad_id' },
        'record-target': { type: 'record', collection: 'other', id: 'post-1' }
      }),
      [fixture],
      { contentTypeId: 'page', mode: 'publish' }
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'invalid_reference',
          path: 'structuredContent.surfaces.fixture.references.values.page-target'
        }),
        expect.objectContaining({
          code: 'invalid_reference',
          path: 'structuredContent.surfaces.fixture.references.values.record-target'
        })
      ])
    );

    const missingRequired = validateStructuredContent(
      content({ 'page-target': null }),
      [fixture],
      { contentTypeId: 'page', mode: 'draft' }
    );
    expect(missingRequired.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'required_field_missing',
          path: 'structuredContent.surfaces.fixture.references.values.record-target'
        })
      ])
    );

    const optional = validateStructuredContent(
      content({ 'record-target': { type: 'page', id: 'page-1' } }),
      [surface([reference('record-target', [{ type: 'page' }])])],
      { contentTypeId: 'page', mode: 'publish' }
    );
    expect(optional.valid).toBe(true);

    const extraKeys = validateStructuredContent(
      content({
        'record-target': {
          type: 'record',
          collection: 'posts',
          id: 'post-1',
          extra: true
        }
      }),
      [fixture],
      { contentTypeId: 'page', mode: 'draft' }
    );
    expect(extraKeys.valid).toBe(false);
    expect(extraKeys.issues.map((issue) => issue.code)).toContain(
      'invalid_reference'
    );
  });

  it('normalizes reference values to their canonical keys and projects them unchanged', () => {
    expect(
      normalizeReferenceValue({
        type: 'record',
        collection: 'posts',
        id: 'post-1',
        label: 'Ignore me'
      })
    ).toEqual({ type: 'record', collection: 'posts', id: 'post-1' });
    expect(
      normalizeReferenceValue({ type: 'page', id: 'page-1', x: 1 })
    ).toEqual({
      type: 'page',
      id: 'page-1'
    });
    expect(
      normalizeReferenceValue({ type: 'record', collection: 'posts' })
    ).toBeUndefined();
    expect(isStructuredReferenceValue({ type: 'page', id: 'page-1' })).toBe(
      true
    );
    expect(isStructuredReferenceValue({ type: 'page', id: 'bad_id' })).toBe(
      false
    );
    expect(
      isStructuredReferenceValue({
        type: 'record',
        collection: 'Posts!',
        id: 'x'
      })
    ).toBe(false);

    const payload: StructuredContentPayload = {
      formatVersion: 1,
      surfaces: {
        'fixture.references': {
          schemaVersion: 1,
          values: {
            'record-target': {
              type: 'record',
              collection: 'posts',
              id: 'post-1'
            }
          }
        }
      }
    };
    const normalized = normalizeStructuredContent(
      {
        formatVersion: 1,
        surfaces: {
          'fixture.references': {
            schemaVersion: 1,
            values: {
              'record-target': {
                type: 'record',
                collection: 'posts',
                id: 'post-1',
                extra: true
              }
            }
          }
        }
      },
      [fixture]
    );
    expect(
      normalized?.surfaces['fixture.references']?.values['record-target']
    ).toEqual({ type: 'record', collection: 'posts', id: 'post-1' });
    expect(
      projectStructuredContent(payload, [fixture], 'public')?.surfaces[
        'fixture.references'
      ]?.values['record-target']
    ).toEqual({ type: 'record', collection: 'posts', id: 'post-1' });
  });

  it('keys references and collects paths including nested collection items', () => {
    expect(referenceKey({ type: 'page', id: 'page-1' })).toBe('page:page-1');
    expect(
      referenceKey({ type: 'record', collection: 'posts', id: 'post-1' })
    ).toBe('record:posts:post-1');

    const payload: StructuredContentPayload = {
      formatVersion: 1,
      surfaces: {
        'fixture.references': {
          schemaVersion: 1,
          values: {
            'page-target': { type: 'page', id: 'page-1' },
            'record-target': {
              type: 'record',
              collection: 'posts',
              id: 'post-1'
            },
            items: [
              { id: 'first', link: { type: 'page', id: 'page-2' } },
              { id: 'second', link: null }
            ]
          }
        }
      }
    };
    expect(structuredReferenceValues(payload, [fixture])).toEqual([
      {
        path: 'fixture.references.page-target',
        value: { type: 'page', id: 'page-1' }
      },
      {
        path: 'fixture.references.record-target',
        value: { type: 'record', collection: 'posts', id: 'post-1' }
      },
      {
        path: 'fixture.references.items[first].link',
        value: { type: 'page', id: 'page-2' }
      }
    ]);
    expect(
      structuredTranslationFieldValues(payload, [
        surface([
          reference('page-target', [{ type: 'page' }]),
          field('title', 'text', { localization: 'localized' })
        ])
      ])
    ).toEqual({
      '/structured/surfaces/fixture.references/values/title': ''
    });
    expect(
      structuredReferenceValues(
        cloneStructuredContentForTranslation(payload, [fixture]),
        [fixture]
      )
    ).toEqual(structuredReferenceValues(payload, [fixture]));
  });
});

describe('reference fields in data blocks and collections', () => {
  const block = defineDataBlock({
    id: 'fixture.reference-card',
    moduleId: 'site',
    kind: 'reference-card',
    schemaVersion: 1,
    label: 'Reference card',
    description: 'A card with reference fields.',
    renderer: 'fixture.reference-card',
    agentGuidance: 'Choose a target.',
    fields: [
      {
        path: 'heading',
        kind: 'text',
        label: 'Heading',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      },
      {
        path: 'target',
        kind: 'reference',
        label: 'Target',
        targets: [{ type: 'page' }, { type: 'record', collection: 'posts' }],
        capabilities: valueOnly,
        permissions: editorWritable
      } as unknown as EditableFieldDefinition,
      {
        path: 'items',
        kind: 'collection',
        label: 'Items',
        itemLabel: 'Item',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable,
        fields: [
          {
            path: 'related',
            kind: 'reference',
            label: 'Related',
            targets: [{ type: 'page' }],
            capabilities: valueOnly,
            permissions: editorWritable
          } as unknown as EditableCollectionItemFieldDefinition
        ]
      }
    ]
  });

  it('defaults reference localization and values in data blocks', () => {
    expect(block.fields[1]?.localization).toBe('shared');
    const items = block.fields[2];
    expect(items?.kind).toBe('collection');
    if (items?.kind === 'collection') {
      expect(items.fields[0]?.localization).toBe('shared');
    }
    expect(initialDataBlockValues(block)).toEqual({
      heading: '',
      target: null,
      items: []
    });
  });

  it('validates data block reference values and collects their paths', () => {
    const registry = registryWith({
      ...siteModule(),
      blocks: [block],
      collections: [postsCollection]
    });
    const values = {
      heading: 'Read more',
      target: { type: 'page', id: 'page-1' },
      items: [
        { id: 'one', related: { type: 'page', id: 'page-2' } },
        { id: 'two', related: null }
      ]
    };
    expect(
      validateDataBlockValues(block, values, {
        mode: 'publish',
        actorRole: 'editor'
      })
    ).toEqual({ valid: true, issues: [] });
    const invalid = validateDataBlockValues(
      block,
      {
        heading: 'Read more',
        target: { type: 'record', collection: 'other', id: 'x' }
      },
      { mode: 'draft' }
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual([
      expect.objectContaining({
        code: 'invalid_reference',
        path: 'target'
      })
    ]);
    expect(dataBlockReferenceValues(block, values)).toEqual([
      { path: 'target', value: { type: 'page', id: 'page-1' } },
      {
        path: 'items.0.related',
        value: { type: 'page', id: 'page-2' }
      }
    ]);
    const html = serializeDataBlock({
      kind: 'reference-card',
      schemaVersion: 1,
      values,
      blockId: 'card-1'
    });
    expect(dataBlockReferenceValues(html, registry)).toEqual([
      {
        path: 'card-1.target',
        value: { type: 'page', id: 'page-1' },
        blockId: 'card-1',
        kind: 'reference-card'
      },
      {
        path: 'card-1.items.0.related',
        value: { type: 'page', id: 'page-2' },
        blockId: 'card-1',
        kind: 'reference-card'
      }
    ]);
  });

  it('validates reference fields in collections and reports their values', () => {
    const collection = defineCollection(collectionBase);
    expect(
      validateCollectionValues(collection, {
        title: 'An article',
        target: { type: 'page', id: 'page-1' }
      }).valid
    ).toBe(true);
    const invalid = validateCollectionValues(collection, {
      title: 'An article',
      target: { type: 'record', collection: 'posts', id: 'post-1' }
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual([
      expect.objectContaining({ code: 'invalid_reference', path: 'target' })
    ]);
    expect(
      collectionReferenceValues(collection, {
        title: 'An article',
        target: { type: 'page', id: 'page-1' }
      })
    ).toEqual([
      {
        path: 'collection.articles.target',
        value: { type: 'page', id: 'page-1' }
      }
    ]);
  });
});
