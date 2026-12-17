import { describe, expect, it } from 'vitest';
import {
  dataBlockDefinitions,
  localizeManagedBlock,
  managedKindFromBlockHtml,
  paletteBlockAuthoringGuide,
  paletteBlockTemplate,
  paletteElements
} from '@carlinacms/sveltekit/editor/block-catalog';
import { blockCatalog } from '@carlinacms/sveltekit/server/api/mcp/runtime';
import { builtInBlockKit } from '@carlinacms/core/block-kit';
import { classifyTopLevelBlock } from '@carlinacms/core/block-classification';
import {
  isDataBlock,
  readDataBlockAttributes
} from '@carlinacms/core/data-blocks';
import { topLevelElements } from '@carlinacms/core/block-markup';
import { peopleDirectoryBlockDescriptor } from '@carlinacms/module-people/blocks';
import { northstarCmsRegistry } from '../../apps/reference-site/src/lib/site/registry';

describe('shared element palette catalog', () => {
  it('offers every standard block and appends managed widgets', () => {
    const elements = paletteElements([
      { kind: 'team', label: 'Team directory' }
    ]);
    expect(elements.map((element) => element.kind)).toEqual(
      expect.arrayContaining([
        'paragraph',
        'heading2',
        'heading3',
        'bulletList',
        'orderedList',
        'blockquote',
        'code',
        'mermaid',
        'table',
        'address',
        'highlight',
        'quoteCard',
        'figure',
        'gallery',
        'managed:team'
      ])
    );
  });

  it('derives the standard palette from presentation-neutral registry metadata', () => {
    expect(paletteElements().map((element) => element.kind)).toEqual(
      builtInBlockKit.map((block) => block.palette.kind)
    );
    expect(
      paletteElements().find((element) => element.kind === 'gallery')?.contract
    ).toMatchObject({
      schemaVersion: 3,
      localizedFields: [
        'label',
        'items.*.alt',
        'items.*.caption',
        'items.*.captionsSrc',
        'items.*.captionsLocale',
        'items.*.captionsLabel'
      ],
      adapters: {
        renderer: 'rich-text.gallery',
        editor: 'rich-text.gallery'
      }
    });
    expect(
      builtInBlockKit.find((block) => block.palette.kind === 'figure')
    ).toMatchObject({
      localizedFields: [
        'alt',
        'caption',
        'captionsSrc',
        'captionsLocale',
        'captionsLabel'
      ],
      mediaRoles: [
        {
          path: 'mediaId',
          acceptedKinds: ['image', 'video']
        }
      ],
      structuralCapabilities: {
        reorder: true,
        children: 'none'
      },
      adapters: {
        renderer: 'rich-text.figure',
        editor: 'rich-text.figure'
      }
    });
  });

  it('resolves agent tool names from registered authoring guidance', () => {
    const guide = paletteBlockAuthoringGuide(
      'figure',
      (operation) => `site_${operation}`
    );

    expect(guide.constraints.join(' ')).toContain('site_list_media');
    expect(guide.workflow).toContain('Validate the page before saving.');
  });

  it('creates translation blocks with the requested stable identity', () => {
    const paragraph = paletteBlockTemplate(
      'paragraph',
      'en',
      'New source',
      'source-block'
    );
    const list = paletteBlockTemplate(
      'bulletList',
      'de',
      'Neue Quelle',
      'list-block'
    );
    expect(paragraph.html).toBe(
      '<p data-block-id="source-block">New source paragraph</p>'
    );
    expect(list.html).toContain('<ul data-block-id="list-block">');
  });

  it('creates a native editable table with a header row', () => {
    const table = paletteBlockTemplate(
      'table',
      'en',
      'New source',
      'table-block'
    );
    expect(table.type).toBe('table');
    expect(table.html).toContain('<table data-block-id="table-block">');
    expect(table.html.match(/<th>/g)).toHaveLength(3);
    expect(table.html.match(/<td>/g)).toHaveLength(3);
  });

  it('creates source-first localized Mermaid blocks', () => {
    const diagram = paletteBlockTemplate(
      'mermaid',
      'en',
      'Publishing',
      'diagram-block'
    );
    expect(diagram.type).toBe('figure');
    expect(diagram.html).toContain('data-content-block="mermaid"');
    expect(diagram.html).toContain('data-block-id="diagram-block"');
    expect(diagram.html).toContain('data-diagram-title="Publishing workflow"');
    expect(diagram.html).toContain('flowchart LR');
    expect(diagram.html).not.toContain('<svg');
    expect(paletteBlockAuthoringGuide('mermaid').constraints.join(' ')).toMatch(
      /frontmatter configuration/i
    );
  });

  it('recognizes only managed widget markers, not reusable feature blocks', () => {
    expect(
      managedKindFromBlockHtml('<section data-content-block="team"></section>')
    ).toBe('team');
    expect(
      managedKindFromBlockHtml('<aside data-content-block="highlight"></aside>')
    ).toBeUndefined();
    expect(
      managedKindFromBlockHtml(
        '<section data-content-block="gallery"></section>'
      )
    ).toBeUndefined();
    expect(
      managedKindFromBlockHtml(
        '<section class="content-block-data-content-block-team" data-content-block="team"></section>'
      )
    ).toBe('team');
    expect(
      managedKindFromBlockHtml(
        '<section class="data-content-block content-block-team" data-content-block="team" data-block-schema="1" data-block-data="{}"></section>'
      )
    ).toBeUndefined();
  });

  it('localizes a managed counterpart while preserving the supplied target ID', () => {
    const source = paletteBlockTemplate(
      'managed:team',
      'en',
      'New source',
      'source-team',
      [peopleDirectoryBlockDescriptor('Team directory')]
    );
    const target = localizeManagedBlock(source, 'de', 'target-team', [
      peopleDirectoryBlockDescriptor('Teamverzeichnis')
    ]);
    expect(target.html).toContain('data-block-id="target-team"');
    expect(target.html).toContain('Teamverzeichnis');
    expect(target.html).not.toContain('Team directory');
  });

  it('offers registered data blocks with their fields and filters by block kind', () => {
    const blocks = northstarCmsRegistry.blocks;
    const dataBlocks = dataBlockDefinitions(blocks);
    expect(dataBlocks.map((block) => block.kind)).toEqual(['call-to-action']);

    const elements = paletteElements(blocks as never);
    expect(
      elements.every((element) => typeof element.blockKind === 'string')
    ).toBe(true);
    expect(
      elements.find((element) => element.kind === 'paragraph')?.blockKind
    ).toBe('paragraph');
    expect(
      elements.find((element) => element.kind === 'heading2')?.blockKind
    ).toBe('heading-2');
    const data = elements.find(
      (element) => element.kind === 'data:call-to-action'
    );
    expect(data).toMatchObject({
      kind: 'data:call-to-action',
      blockKind: 'call-to-action',
      label: 'Call to action',
      // The palette shows the label in the interface language.
      labels: { de: 'Handlungsaufruf', pl: 'Wezwanie do działania' },
      category: 'Feature',
      contract: {
        schemaVersion: 1,
        localizedFields: ['heading', 'text', 'image', 'link'],
        fields: expect.arrayContaining([
          expect.objectContaining({ path: 'heading', kind: 'text' })
        ])
      }
    });

    const filtered = paletteElements(
      [...blocks, { kind: 'team', label: 'Team directory' }] as never,
      ['paragraph', 'call-to-action', 'team']
    );
    expect(filtered.map((element) => element.kind)).toEqual(
      expect.arrayContaining([
        'paragraph',
        'data:call-to-action',
        'managed:team'
      ])
    );
    expect(filtered.map((element) => element.kind)).not.toContain('heading2');
    expect(filtered.map((element) => element.kind)).not.toContain('figure');
  });

  it('creates a data block template with initial values', () => {
    const blocks = northstarCmsRegistry.blocks;
    const template = paletteBlockTemplate(
      'data:call-to-action',
      'en',
      'Example',
      'cta-template',
      blocks as never
    );
    expect(template.type).toBe('section');
    const [element] = topLevelElements(template.html);
    expect(classifyTopLevelBlock(element!, blocks)).toBe('call-to-action');
    expect(readDataBlockAttributes(element!.attributes)).toEqual({
      kind: 'call-to-action',
      schemaVersion: 1,
      values: { heading: '', text: '', tone: 'accent' },
      blockId: 'cta-template'
    });
    expect(managedKindFromBlockHtml(template.html)).toBeUndefined();
  });

  it('includes data blocks, fields and example HTML in the MCP catalogue', () => {
    const blocks = northstarCmsRegistry.blocks.filter(
      (block) => block.managed || isDataBlock(block)
    );
    const allowedBlocks = northstarCmsRegistry.getPageEditorProfile(
      'page',
      'feature-overview'
    ).allowedBlocks!;
    const catalogue = blockCatalog('en', (operation) => operation, blocks, {
      pageKind: 'feature-overview',
      allowedBlocks
    });

    const data = catalogue.find(
      (entry) => entry.kind === 'data:call-to-action'
    ) as Record<string, any> | undefined;
    expect(data).toBeDefined();
    expect(data!.blockKind).toBe('call-to-action');
    // The catalogue is already in the requested language.
    expect(data!).not.toHaveProperty('labels');
    expect(
      blockCatalog('de', (operation) => operation, blocks).find(
        (entry) => entry.kind === 'data:call-to-action'
      )?.label
    ).toBe('Handlungsaufruf');
    expect(data!.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'heading',
          kind: 'text',
          label: 'Heading',
          required: true,
          localization: 'localized',
          maxLength: 90
        }),
        expect.objectContaining({
          path: 'link',
          kind: 'link',
          required: true,
          allowedSchemes: ['internal', 'https', 'mailto']
        })
      ])
    );
    expect(data!.example.html).toContain('data-content-block="call-to-action"');
    expect(data!.example.html).toContain('data-block-schema="1"');
    expect(data!.allowedForPageKind).toBe(true);
    expect(data!.translationGuidance).toContain('localized fields');
    expect(
      catalogue.find((entry) => entry.kind === 'paragraph')?.allowedForPageKind
    ).toBe(true);
    expect(
      catalogue.find((entry) => entry.kind === 'figure')?.allowedForPageKind
    ).toBe(false);

    const unfiltered = blockCatalog('en', (operation) => operation, blocks);
    expect(
      Object.prototype.hasOwnProperty.call(
        unfiltered.find((entry) => entry.kind === 'data:call-to-action'),
        'allowedForPageKind'
      )
    ).toBe(false);
  });
});
