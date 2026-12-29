import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { defineDataBlock } from '@carlinacms/core/data-blocks';
import type {
  EditableFieldCapabilities,
  EditableFieldDefinition,
  EditableSurfaceDefinition
} from '@carlinacms/core/editable-surfaces';
import {
  resolvePageEditorProfile,
  type PageEditorProfileDefinition
} from '@carlinacms/core/page-editor-profile';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

const fixtureBlock = defineDataBlock({
  id: 'fixture.callout',
  moduleId: 'fixture',
  kind: 'callout-card',
  schemaVersion: 1,
  label: 'Callout',
  description: 'A short callout.',
  renderer: 'fixture.callout',
  agentGuidance: 'Keep callouts short.',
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
      path: 'image',
      kind: 'media',
      label: 'Image',
      localization: 'localized',
      acceptedKinds: ['image'],
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
});

const moduleDefinition = (
  id: string,
  overrides: Partial<CmsModule> = {}
): CmsModule => ({
  id,
  label: id,
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  ...overrides
});

const blocksRegistry = (blocks: CmsModule['blocks']) =>
  createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, moduleDefinition('fixture', { blocks })]
  });

const richTextSurface = (
  allowedBlocks?: readonly string[]
): EditableSurfaceDefinition => ({
  id: 'fixture.promo',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Promo',
  description: 'Promo section.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
    {
      path: 'copy',
      kind: 'rich-text',
      label: 'Copy',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable,
      ...(allowedBlocks ? { allowedBlocks } : {})
    }
  ]
});

describe('registry validation of data blocks', () => {
  it('refuses a block that declares markup a page may not hold', () => {
    const paragraph = coreCmsModule.blocks?.[0];
    if (!paragraph) throw new Error('The core module registers no blocks.');
    const declaring = (tags: Record<string, { attributes?: string[] }>) => () =>
      blocksRegistry([
        {
          ...paragraph,
          id: 'fixture.cards',
          moduleId: 'fixture',
          kind: 'cards',
          palette: { kind: 'cards', category: 'Text' },
          markup: { tag: 'div', classes: ['cards'], tags }
        }
      ]);
    expect(declaring({ div: {}, section: {} })).not.toThrow();
    expect(declaring({ script: {} })).toThrow('<script>');
    expect(declaring({ iframe: {} })).toThrow('<iframe>');
    expect(declaring({ div: { attributes: ['onclick'] } })).toThrow('onclick');
    expect(declaring({ div: { attributes: ['style'] } })).toThrow('style');
  });

  it('accepts a data block whose metadata matches its fields', () => {
    const registry = blocksRegistry([fixtureBlock]);

    expect(registry.getBlockByKind('callout-card')).toEqual(
      expect.objectContaining({
        id: 'fixture.callout',
        fields: fixtureBlock.fields,
        localizedFields: ['heading', 'image'],
        mediaRoles: [
          {
            path: 'image.mediaId',
            role: 'content',
            acceptedKinds: ['image'],
            altPath: 'image.alt',
            focalPoint: true
          }
        ]
      })
    );
  });

  it('rejects data blocks that drift from the defineDataBlock derivations', () => {
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, localizedFields: ['heading'] }])
    ).toThrow(/localizedFields must match/);
    expect(() => blocksRegistry([{ ...fixtureBlock, mediaRoles: [] }])).toThrow(
      /mediaRoles must match/
    );
  });

  it('rejects invalid kinds, managed status, palette category and editor adapter', () => {
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, kind: 'callout.card' }])
    ).toThrow(/must use lower-case words joined by hyphens/);
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, kind: 'CalloutCard' }])
    ).toThrow(/must use lowercase/);
    expect(() =>
      blocksRegistry([
        {
          ...fixtureBlock,
          managed: true,
          palette: { kind: 'calloutCard', category: 'Managed' }
        }
      ])
    ).toThrow(/cannot be managed/);
    expect(() =>
      blocksRegistry([
        {
          ...fixtureBlock,
          palette: { kind: 'calloutCard', category: 'Managed' }
        }
      ])
    ).toThrow();
    expect(() =>
      blocksRegistry([
        {
          ...fixtureBlock,
          adapters: { ...fixtureBlock.adapters, editor: 'rich-text.inline' }
        }
      ])
    ).toThrow(/data-block\.form/);
  });

  it('rejects rich text, dotted paths and visibility-capable fields', () => {
    const richTextField = {
      path: 'copy',
      kind: 'rich-text',
      label: 'Copy',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    } as EditableFieldDefinition;
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, fields: [richTextField] }])
    ).toThrow(
      /rich text inside data blocks is not supported yet; use a multiline text field/
    );

    const nestedRichText = {
      path: 'items',
      kind: 'collection',
      label: 'Items',
      itemLabel: 'Item',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable,
      fields: [{ ...richTextField, path: 'copy' }]
    } as EditableFieldDefinition;
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, fields: [nestedRichText] }])
    ).toThrow(
      /rich text inside data blocks is not supported yet; use a multiline text field/
    );

    const dotted = {
      path: 'card.heading',
      kind: 'text',
      label: 'Heading',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    } as EditableFieldDefinition;
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, fields: [dotted] }])
    ).toThrow(/dotted field path/);

    const visible = {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      localization: 'localized',
      capabilities: { ...valueOnly, visibility: true },
      permissions: editorWritable
    } as EditableFieldDefinition;
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, fields: [visible] }])
    ).toThrow(/visibility/);
  });

  it('requires data block fields to be publicly readable and editor writable or code-owned', () => {
    const fieldsWith = (field: EditableFieldDefinition) =>
      blocksRegistry([
        { ...fixtureBlock, fields: [...fixtureBlock.fields, field] }
      ]);

    const notPublic = {
      path: 'extra',
      kind: 'text',
      label: 'Extra',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: { read: 'editor', write: 'editor' }
    } as EditableFieldDefinition;
    expect(() => fieldsWith(notPublic)).toThrow(
      /must be readable publicly; data block values are published in the page HTML\./
    );

    const capabilitiesDisabled = {
      path: 'extra',
      kind: 'text',
      label: 'Extra',
      localization: 'localized',
      capabilities: { ...valueOnly, value: false },
      permissions: editorWritable
    } as EditableFieldDefinition;
    expect(() => fieldsWith(capabilitiesDisabled)).toThrow(
      /must be writable by editors\./
    );

    const adminOnly = {
      path: 'extra',
      kind: 'text',
      label: 'Extra',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: { read: 'public', write: 'admin' }
    } as EditableFieldDefinition;
    expect(() => fieldsWith(adminOnly)).toThrow(
      /must be writable by editors\./
    );

    const codeNotOwned = {
      path: 'extra',
      kind: 'text',
      label: 'Extra',
      localization: 'shared',
      capabilities: {
        value: false,
        visibility: false,
        order: false,
        count: false
      },
      permissions: { read: 'public', write: 'code' }
    } as EditableFieldDefinition;
    expect(() => fieldsWith(codeNotOwned)).toThrow(
      /must be writable by editors\./
    );

    const nestedNotPublic = {
      path: 'items',
      kind: 'collection',
      label: 'Items',
      itemLabel: 'Item',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable,
      fields: [
        {
          path: 'copy',
          kind: 'text',
          label: 'Copy',
          localization: 'localized',
          capabilities: valueOnly,
          permissions: { read: 'editor', write: 'editor' }
        }
      ]
    } as EditableFieldDefinition;
    expect(() => fieldsWith(nestedNotPublic)).toThrow(
      /item field "copy" must be readable publicly/
    );

    const nestedNotWritable = {
      path: 'items',
      kind: 'collection',
      label: 'Items',
      itemLabel: 'Item',
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable,
      fields: [
        {
          path: 'copy',
          kind: 'text',
          label: 'Copy',
          localization: 'localized',
          capabilities: { ...valueOnly, value: false },
          permissions: editorWritable
        }
      ]
    } as EditableFieldDefinition;
    expect(() => fieldsWith(nestedNotWritable)).toThrow(
      /item field "copy" must be writable by editors\./
    );

    const codeOwned = {
      path: 'internal',
      kind: 'text',
      label: 'Internal',
      localization: 'code-owned',
      capabilities: {
        value: false,
        visibility: false,
        order: false,
        count: false
      },
      permissions: { read: 'public', write: 'code' }
    } as EditableFieldDefinition;
    const registry = fieldsWith(codeOwned);
    expect(
      registry
        .getBlockByKind('callout-card')
        ?.fields?.map((field) => field.path)
    ).toEqual(['heading', 'image', 'internal']);
  });

  it('validates field schemas with the editable-surface field rules', () => {
    const duplicatePath = [
      {
        path: 'heading',
        kind: 'text',
        label: 'Heading',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      },
      {
        path: 'heading',
        kind: 'text',
        label: 'Again',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      }
    ] as EditableFieldDefinition[];
    expect(() =>
      blocksRegistry([{ ...fixtureBlock, fields: duplicatePath }])
    ).toThrow(/declared more than once/);
  });
});

describe('page-editor profile allowed blocks', () => {
  const profile = (
    allowedBlocks?: readonly string[]
  ): PageEditorProfileDefinition => ({
    id: 'fixture.card-pages',
    moduleId: 'fixture',
    label: 'Card pages',
    description: 'Page kind with restricted blocks.',
    appliesTo: { contentTypeId: 'page', pageKinds: ['card-page'] },
    ...(allowedBlocks ? { allowedBlocks } : {})
  });

  it('resolves allowed blocks frozen and leaves the default unrestricted', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        moduleDefinition('fixture', {
          blocks: [fixtureBlock],
          pageEditorProfiles: [
            profile(['paragraph', 'heading-2', 'callout-card'])
          ]
        })
      ]
    });
    const resolved = registry.getPageEditorProfile('page', 'card-page');
    expect(resolved.allowedBlocks).toEqual([
      'paragraph',
      'heading-2',
      'callout-card'
    ]);
    expect(Object.isFrozen(resolved.allowedBlocks)).toBe(true);
    expect(
      registry.getPageEditorProfile('page', 'standard').allowedBlocks
    ).toBeUndefined();
    expect(
      resolvePageEditorProfile(profile(['paragraph'])).allowedBlocks
    ).toEqual(['paragraph']);
  });

  it('rejects unknown, duplicate, empty or paragraph-less profile lists', () => {
    const make = (allowedBlocks: readonly string[]) =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          coreCmsModule,
          moduleDefinition('fixture', {
            pageEditorProfiles: [profile(allowedBlocks)]
          })
        ]
      });
    expect(() => make(['paragraph', 'not-a-block'])).toThrow(
      /allows unknown block kind "not-a-block"/
    );
    expect(() => make(['paragraph', 'paragraph'])).toThrow(
      /invalid allowed blocks/
    );
    expect(() => make([])).toThrow(/invalid allowed blocks/);
    expect(() => make(['heading-2'])).toThrow(
      /allowed blocks must include paragraph/
    );
  });

  it('rejects profile definitions directly when they are malformed', () => {
    expect(() =>
      resolvePageEditorProfile({
        ...profile(),
        allowedBlocks: ['Paragraph']
      })
    ).toThrow(/invalid allowed blocks/);
  });

  it('validates rich-text surface allowed blocks against registered kinds', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        moduleDefinition('fixture', {
          blocks: [fixtureBlock],
          editableSurfaces: [richTextSurface(['paragraph', 'heading-2'])]
        })
      ]
    });
    expect(registry.getEditableSurface('fixture.promo')).toBeDefined();

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          coreCmsModule,
          moduleDefinition('fixture', {
            blocks: [fixtureBlock],
            editableSurfaces: [richTextSurface(['paragraph', 'callout-card'])]
          })
        ]
      })
    ).toThrow(/allows data block "callout-card"/);

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          coreCmsModule,
          moduleDefinition('fixture', {
            editableSurfaces: [richTextSurface(['paragraph', 'missing-block'])]
          })
        ]
      })
    ).toThrow(/allows unknown block kind "missing-block"/);
  });
});
