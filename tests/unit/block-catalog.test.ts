import { describe, expect, it } from 'vitest';
import {
  localizeManagedBlock,
  managedKindFromBlockHtml,
  paletteBlockAuthoringGuide,
  paletteBlockTemplate,
  paletteElements
} from '@carlinacms/sveltekit/editor/block-catalog';
import { builtInBlockKit } from '@carlinacms/core/block-kit';
import { peopleDirectoryBlockDescriptor } from '@carlinacms/module-people/blocks';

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
});
