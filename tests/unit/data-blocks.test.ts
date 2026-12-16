import { describe, expect, it } from 'vitest';
import {
  DATA_BLOCK_EDITOR_ADAPTER,
  dataBlockMediaReferences,
  dataBlocksIn,
  defineDataBlock,
  initialDataBlockValues,
  readDataBlockAttributes,
  serializeDataBlock,
  splitDataBlocks,
  validateDataBlockValues
} from '@carlinacms/core/data-blocks';
import { topLevelElements } from '@carlinacms/core/block-markup';
import { builtInBlockKit } from '@carlinacms/core/block-kit';
import {
  blockKindsIn,
  classifyTopLevelBlock
} from '@carlinacms/core/block-classification';
import { paletteBlockTemplate } from '@carlinacms/sveltekit/editor/block-catalog';
import { peopleDirectoryBlock } from '@carlinacms/module-people/blocks';
import type { EditableFieldCapabilities } from '@carlinacms/core/editable-surfaces';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};

const editorField = {
  capabilities: valueOnly,
  permissions: { read: 'public', write: 'editor' }
} as const;

const noteBlock = defineDataBlock({
  id: 'fixture.note',
  moduleId: 'fixture',
  kind: 'note-card',
  schemaVersion: 2,
  label: 'Note card',
  description: 'A short note with an optional image.',
  renderer: 'fixture.note',
  agentGuidance: 'Keep notes short.',
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      required: true,
      maxLength: 40,
      localization: 'localized',
      ...editorField
    },
    {
      path: 'items',
      kind: 'collection',
      label: 'Items',
      itemLabel: 'Item',
      localization: 'localized',
      ...editorField,
      fields: [
        {
          path: 'title',
          kind: 'text',
          label: 'Title',
          localization: 'localized',
          ...editorField
        },
        {
          path: 'image',
          kind: 'media',
          label: 'Image',
          acceptedKinds: ['image'],
          localization: 'localized',
          ...editorField
        }
      ]
    },
    {
      path: 'tone',
      kind: 'enum',
      label: 'Tone',
      options: [
        { value: 'calm', label: 'Calm' },
        { value: 'bright', label: 'Bright' }
      ],
      localization: 'shared',
      ...editorField
    }
  ]
});

describe('data blocks', () => {
  it('serialises and reads values without losing special characters', () => {
    const values = {
      heading: 'Café "quotes" & <brackets> – Łódź',
      items: [
        {
          id: 'item-1',
          title: 'Smile 😀',
          image: { mediaId: 'media-1', alt: 'A & B' }
        }
      ],
      tone: 'calm'
    };
    const html = serializeDataBlock({
      kind: 'note-card',
      schemaVersion: 2,
      values,
      blockId: 'note-1'
    });

    expect(html).toMatch(
      /^<section class="data-content-block content-block-note-card"/
    );
    expect(html).toContain('data-content-block="note-card"');
    expect(html).toContain('data-block-schema="2"');
    expect(html).toContain('data-block-id="note-1"');
    expect(html.endsWith('></section>')).toBe(true);
    expect(html).not.toContain('<brackets>');

    const [element] = topLevelElements(html);
    expect(element).toBeDefined();
    expect(readDataBlockAttributes(element!.attributes)).toEqual({
      kind: 'note-card',
      schemaVersion: 2,
      values,
      blockId: 'note-1'
    });
  });

  it('rejects an invalid persisted kind when serialising', () => {
    expect(() =>
      serializeDataBlock({ kind: 'Bad_Kind', schemaVersion: 1, values: {} })
    ).toThrow(/Invalid data block kind/);
  });

  it('reports unreadable schema versions and values as missing', () => {
    expect(
      readDataBlockAttributes({
        'data-content-block': 'note-card',
        'data-block-schema': '0',
        'data-block-data': '{not json'
      })
    ).toEqual({
      kind: 'note-card',
      schemaVersion: undefined,
      values: undefined
    });
    expect(
      readDataBlockAttributes({
        'data-content-block': 'note-card',
        'data-block-schema': '2',
        'data-block-data': '[1,2]'
      })
    ).toEqual({
      kind: 'note-card',
      schemaVersion: 2,
      values: [1, 2]
    });
  });

  it('splits blocks out of ordinary HTML and ignores nested blocks', () => {
    const first = serializeDataBlock({
      kind: 'note-card',
      schemaVersion: 2,
      values: { heading: 'One' },
      blockId: 'one'
    });
    const second = serializeDataBlock({
      kind: 'note-card',
      schemaVersion: 2,
      values: { heading: 'Two' },
      blockId: 'two'
    });
    const html = `<p>Intro</p>${first}<p>Between</p>${second}`;
    const segments = splitDataBlocks(html);

    expect(segments.map((segment) => segment.type)).toEqual([
      'html',
      'block',
      'html',
      'block'
    ]);
    expect(
      segments
        .filter((segment) => segment.type === 'block')
        .map((segment) => segment.block.blockId)
    ).toEqual(['one', 'two']);
    expect(dataBlocksIn(html).map((block) => block.values)).toEqual([
      { heading: 'One' },
      { heading: 'Two' }
    ]);

    const nested = `<section class="content-gallery" aria-label="Gallery">${first}</section>`;
    expect(dataBlocksIn(nested)).toEqual([]);
    expect(splitDataBlocks(nested)).toEqual([{ type: 'html', html: nested }]);
  });

  it('derives localized fields and media roles from the field schema', () => {
    expect(noteBlock.palette).toEqual({
      kind: 'noteCard',
      category: 'Feature'
    });
    expect(noteBlock.managed).toBe(false);
    expect(noteBlock.adapters.editor).toBe(DATA_BLOCK_EDITOR_ADAPTER);
    expect(noteBlock.localizedFields).toEqual([
      'heading',
      'items.*.title',
      'items.*.image'
    ]);
    expect(noteBlock.mediaRoles).toEqual([
      {
        path: 'items.*.image.mediaId',
        role: 'content',
        acceptedKinds: ['image'],
        altPath: 'items.*.image.alt',
        focalPoint: true
      }
    ]);
    expect(noteBlock.structuralCapabilities.children).toBe('collection');
    expect(noteBlock.authoring.constraints[0]).toContain('data-block-data');
  });

  it('validates values and reports field paths inside the block', () => {
    const valid = validateDataBlockValues(
      noteBlock,
      {
        heading: 'Hello',
        items: [{ id: 'item-1', title: 'First', image: { mediaId: 'img-1' } }],
        tone: 'calm'
      },
      { mode: 'publish', actorRole: 'editor' }
    );
    expect(valid).toEqual({ valid: true, issues: [] });

    const invalid = validateDataBlockValues(
      noteBlock,
      {
        heading: 'x'.repeat(41),
        items: [
          { id: 'same', title: 'First' },
          { id: 'same', title: 'Second' }
        ],
        tone: 'unknown'
      },
      { mode: 'publish', actorRole: 'editor' }
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'field_too_long', path: 'heading' }),
        expect.objectContaining({
          code: 'duplicate_collection_item_id',
          path: 'items[1].id'
        }),
        expect.objectContaining({
          code: 'invalid_enum_value',
          path: 'tone'
        })
      ])
    );

    const missing = validateDataBlockValues(noteBlock, {}, { mode: 'publish' });
    expect(missing.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'required_field_missing',
          path: 'heading'
        })
      ])
    );
    const draft = validateDataBlockValues(noteBlock, {}, { mode: 'draft' });
    expect(draft).toEqual({ valid: true, issues: [] });
    const emptyHeading = validateDataBlockValues(
      noteBlock,
      { heading: '', items: [], tone: 'calm' },
      { mode: 'publish' }
    );
    expect(emptyHeading.issues).toEqual([
      expect.objectContaining({
        code: 'required_field_missing',
        path: 'heading',
        params: { label: 'Heading' }
      })
    ]);
    const draftEmptyHeading = validateDataBlockValues(
      noteBlock,
      { heading: '', items: [], tone: 'calm' },
      { mode: 'draft' }
    );
    expect(draftEmptyHeading).toEqual({ valid: true, issues: [] });
    const notAnObject = validateDataBlockValues(noteBlock, [], {});
    expect(notAnObject.valid).toBe(false);
    expect(notAnObject.issues[0]).toMatchObject({
      code: 'invalid_data_block_values'
    });
  });

  it('requires a shared field in the block values on publish even when the source has it', () => {
    const sharedBlock = defineDataBlock({
      id: 'fixture.shared',
      moduleId: 'fixture',
      kind: 'shared-card',
      schemaVersion: 1,
      label: 'Shared card',
      description: 'A block with a required shared field.',
      renderer: 'fixture.shared',
      agentGuidance: 'Fill the field.',
      fields: [
        {
          path: 'kicker',
          kind: 'text',
          label: 'Kicker',
          required: true,
          localization: 'shared',
          ...editorField
        }
      ]
    });
    const source = { kicker: 'From source' };
    const missing = validateDataBlockValues(
      sharedBlock,
      {},
      { mode: 'publish', source: source as Record<string, unknown> }
    );
    expect(missing.valid).toBe(false);
    expect(missing.issues).toEqual([
      expect.objectContaining({
        code: 'required_field_missing',
        path: 'kicker',
        params: { label: 'Kicker' }
      })
    ]);
    const empty = validateDataBlockValues(
      sharedBlock,
      { kicker: '' },
      { mode: 'publish', source: source as Record<string, unknown> }
    );
    expect(empty.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'required_field_missing',
          path: 'kicker'
        })
      ])
    );
    const draft = validateDataBlockValues(
      sharedBlock,
      {},
      { mode: 'draft', source: source as Record<string, unknown> }
    );
    expect(draft).toEqual({ valid: true, issues: [] });
  });

  it('checks shared fields and collection alignment against the source', () => {
    const source = {
      heading: 'Hello',
      items: [{ id: 'item-1', title: 'First' }],
      tone: 'calm'
    };
    const result = validateDataBlockValues(
      noteBlock,
      {
        heading: 'Bonjour',
        items: [{ id: 'item-2', title: 'Premier' }],
        tone: 'bright'
      },
      { mode: 'publish', source: source as Record<string, unknown> }
    );
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'shared_field_diverged',
        'translation_collection_misaligned'
      ])
    );
  });

  it('creates initial values for editable field kinds', () => {
    expect(initialDataBlockValues(noteBlock)).toEqual({
      heading: '',
      items: [],
      tone: 'calm'
    });
    const noOptions = defineDataBlock({
      ...{
        id: 'fixture.plain',
        moduleId: 'fixture',
        kind: 'plain-panel',
        schemaVersion: 1,
        label: 'Plain panel',
        description: 'Minimal block.',
        renderer: 'fixture.plain',
        agentGuidance: 'Keep it plain.'
      },
      fields: [
        {
          path: 'body',
          kind: 'text',
          label: 'Body',
          localization: 'localized',
          ...editorField
        },
        {
          path: 'open',
          kind: 'boolean',
          label: 'Open',
          localization: 'shared',
          ...editorField
        },
        {
          path: 'image',
          kind: 'media',
          label: 'Image',
          localization: 'localized',
          ...editorField
        },
        {
          path: 'fixed',
          kind: 'text',
          label: 'Fixed',
          localization: 'code-owned',
          capabilities: {
            value: false,
            visibility: false,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'code' }
        }
      ]
    });
    expect(initialDataBlockValues(noOptions)).toEqual({
      body: '',
      open: false
    });
  });

  it('skips fields whose value capability is false when creating initial values', () => {
    const block = defineDataBlock({
      id: 'fixture.readonly',
      moduleId: 'fixture',
      kind: 'readonly-card',
      schemaVersion: 1,
      label: 'Readonly card',
      description: 'A block with non-editable fields.',
      renderer: 'fixture.readonly',
      agentGuidance: 'Keep it read only.',
      fields: [
        {
          path: 'body',
          kind: 'text',
          label: 'Body',
          localization: 'localized',
          ...editorField
        },
        {
          path: 'computed',
          kind: 'text',
          label: 'Computed',
          localization: 'shared',
          ...editorField,
          capabilities: { ...valueOnly, value: false }
        },
        {
          path: 'fixed',
          kind: 'text',
          label: 'Fixed',
          localization: 'code-owned',
          capabilities: { ...valueOnly, value: false },
          permissions: { read: 'public', write: 'code' }
        }
      ]
    });
    expect(initialDataBlockValues(block)).toEqual({ body: '' });
  });

  it('lists media references from values and keeps their accepted kinds', () => {
    expect(
      dataBlockMediaReferences(noteBlock, {
        heading: 'Hello',
        items: [
          { id: 'a', image: { mediaId: 'media-a' } },
          { id: 'b', image: { mediaId: 'media-b', alt: 'B' } },
          { id: 'c', image: {} }
        ]
      })
    ).toEqual([
      {
        mediaId: 'media-a',
        path: 'items.0.image',
        acceptedKinds: ['image']
      },
      {
        mediaId: 'media-b',
        path: 'items.1.image',
        acceptedKinds: ['image']
      }
    ]);
    expect(dataBlockMediaReferences(noteBlock, 'not values')).toEqual([]);
  });

  it('defaults omitted or empty media accepted kinds to images', () => {
    const block = defineDataBlock({
      id: 'fixture.media-defaults',
      moduleId: 'fixture',
      kind: 'media-defaults',
      schemaVersion: 1,
      label: 'Media defaults',
      description: 'A block with media fields that omit accepted kinds.',
      renderer: 'fixture.media-defaults',
      agentGuidance: 'Choose media.',
      fields: [
        {
          path: 'cover',
          kind: 'media',
          label: 'Cover',
          localization: 'localized',
          ...editorField
        },
        {
          path: 'gallery',
          kind: 'media',
          label: 'Gallery',
          acceptedKinds: [],
          localization: 'localized',
          ...editorField
        },
        {
          path: 'items',
          kind: 'collection',
          label: 'Items',
          itemLabel: 'Item',
          localization: 'localized',
          ...editorField,
          fields: [
            {
              path: 'image',
              kind: 'media',
              label: 'Image',
              localization: 'localized',
              ...editorField
            },
            {
              path: 'video',
              kind: 'media',
              label: 'Video',
              acceptedKinds: ['image', 'video'],
              localization: 'localized',
              ...editorField
            }
          ]
        }
      ]
    });
    expect(
      dataBlockMediaReferences(block, {
        cover: { mediaId: 'cover-1' },
        gallery: { mediaId: 'gallery-1' },
        items: [
          {
            id: 'item-1',
            image: { mediaId: 'item-image' },
            video: { mediaId: 'item-video' }
          }
        ]
      })
    ).toEqual([
      { mediaId: 'cover-1', path: 'cover', acceptedKinds: ['image'] },
      { mediaId: 'gallery-1', path: 'gallery', acceptedKinds: ['image'] },
      {
        mediaId: 'item-image',
        path: 'items.0.image',
        acceptedKinds: ['image']
      },
      {
        mediaId: 'item-video',
        path: 'items.0.video',
        acceptedKinds: ['image', 'video']
      }
    ]);
  });

  it('classifies every built-in block from the HTML the palette writes', () => {
    const blocks =
      builtInBlockKit as readonly (typeof builtInBlockKit)[number][];
    expect(blocks).toHaveLength(14);
    for (const block of blocks) {
      const template = paletteBlockTemplate(
        block.palette.kind,
        'en',
        'Example',
        `block-${block.kind}`
      );
      const [element] = topLevelElements(template.html);
      expect(element, block.kind).toBeDefined();
      expect(classifyTopLevelBlock(element!, blocks), block.kind).toBe(
        block.kind
      );
    }
  });

  it('classifies data blocks, managed placeholders and unknown elements', () => {
    const dataHtml = serializeDataBlock({
      kind: 'note-card',
      schemaVersion: 2,
      values: {},
      blockId: 'note-1'
    });
    const managedHtml =
      '<section class="dynamic-content-block content-block-team" data-content-block="team" data-label="Team"><strong>Team</strong></section>';
    const blocks = [...builtInBlockKit, noteBlock, peopleDirectoryBlock];

    expect(classifyTopLevelBlock(topLevelElements(dataHtml)[0]!, blocks)).toBe(
      'note-card'
    );
    expect(
      classifyTopLevelBlock(topLevelElements(managedHtml)[0]!, blocks)
    ).toBe('team');
    expect(
      classifyTopLevelBlock(
        topLevelElements('<div class="x">One</div>')[0]!,
        blocks
      )
    ).toBeUndefined();
    expect(
      classifyTopLevelBlock(
        topLevelElements(
          '<figure class="quote-card accent-yellow"><blockquote><p>Quote</p></blockquote></figure>'
        )[0]!,
        blocks
      )
    ).toBe('quote');
    expect(
      blockKindsIn(
        `${paletteBlockTemplate('paragraph', 'en', 'Intro', 'p-1').html}${dataHtml}<div>Ignore</div>`,
        blocks
      )
    ).toEqual(['paragraph', 'note-card']);
  });

  it('classifies a managed section only for a registered managed block', () => {
    const blocks = [...builtInBlockKit, noteBlock, peopleDirectoryBlock];
    const classify = (kind: string) => {
      const html = `<section class="dynamic-content-block content-block-${kind}" data-content-block="${kind}" data-label="${kind}"></section>`;
      return classifyTopLevelBlock(topLevelElements(html)[0]!, blocks);
    };
    expect(classify('team')).toBe('team');
    expect(classify('paragraph')).toBeUndefined();
    expect(classify('note-card')).toBeUndefined();
    expect(classify('unregistered')).toBeUndefined();
  });
});
