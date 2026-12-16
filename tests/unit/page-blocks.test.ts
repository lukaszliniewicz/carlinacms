import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import {
  defineDataBlock,
  serializeDataBlock
} from '@carlinacms/core/data-blocks';
import type { EditableFieldCapabilities } from '@carlinacms/core/editable-surfaces';
import { northstarCmsRegistry } from '../../apps/reference-site/src/lib/site/registry';
import {
  dataBlockMediaReferences,
  validatePageBlocks
} from '@carlinacms/sveltekit/server/content/page-blocks';
import { validatePageStructuredContent } from '@carlinacms/sveltekit/server/content/structured-content';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

const callToActionValues = (heading = 'Ready?') => ({
  heading,
  text: 'Start today.',
  link: { href: '/en/features', label: 'Explore' }
});

const ctaHtml = (
  values: Record<string, unknown> = callToActionValues(),
  overrides: { schemaVersion?: number; blockId?: string } = {}
) =>
  serializeDataBlock({
    kind: 'call-to-action',
    schemaVersion: overrides.schemaVersion ?? 1,
    values,
    blockId: overrides.blockId ?? 'cta-1'
  });

const validationBlock = defineDataBlock({
  id: 'fixture.validation',
  moduleId: 'fixture',
  kind: 'validation-card',
  schemaVersion: 1,
  label: 'Validation card',
  description: 'Fixture block for server validation.',
  renderer: 'fixture.validation',
  agentGuidance: 'Fill the fields.',
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      required: true,
      maxLength: 20,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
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
      capabilities: valueOnly,
      permissions: editorWritable
    },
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
          path: 'text',
          kind: 'text',
          label: 'Text',
          localization: 'localized',
          capabilities: valueOnly,
          permissions: editorWritable
        }
      ]
    }
  ]
});

const requiredMediaBlock = defineDataBlock({
  id: 'fixture.required-media',
  moduleId: 'fixture',
  kind: 'required-media',
  schemaVersion: 1,
  label: 'Required media',
  description: 'Fixture block whose media field is required.',
  renderer: 'fixture.required-media',
  agentGuidance: 'Choose media.',
  fields: [
    {
      path: 'image',
      kind: 'media',
      label: 'Image',
      required: true,
      acceptedKinds: ['image'],
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
});

const richTextSurface = {
  id: 'fixture.copy',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Copy',
  description: 'Rich text with restricted blocks.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
    {
      path: 'copy',
      kind: 'rich-text' as const,
      label: 'Copy',
      localization: 'localized' as const,
      allowedBlocks: ['paragraph', 'heading-2'],
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
};

const emptyAllowedRichTextSurface = {
  id: 'fixture.empty-copy',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Empty copy',
  description: 'Rich text with no allowed blocks.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
    {
      path: 'copy',
      kind: 'rich-text' as const,
      label: 'Copy',
      localization: 'localized' as const,
      allowedBlocks: [],
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
};

const dottedRichTextSurface = {
  id: 'fixture.dotted-copy',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Dotted copy',
  description: 'Rich text at dotted and collection paths.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
    {
      path: 'intro.copy',
      kind: 'rich-text' as const,
      label: 'Intro copy',
      localization: 'localized' as const,
      allowedBlocks: ['paragraph'],
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'panels.list',
      kind: 'collection' as const,
      label: 'Panels',
      itemLabel: 'Panel',
      localization: 'localized' as const,
      capabilities: valueOnly,
      permissions: editorWritable,
      fields: [
        {
          path: 'card.copy',
          kind: 'rich-text' as const,
          label: 'Card copy',
          localization: 'localized' as const,
          allowedBlocks: ['paragraph'],
          capabilities: valueOnly,
          permissions: editorWritable
        }
      ]
    }
  ]
};

const fixtureRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [
    coreCmsModule,
    {
      id: 'fixture',
      label: 'Fixture',
      version: '1.0.0',
      engineVersion: `^${CMS_ENGINE_VERSION}`,
      blocks: [validationBlock, requiredMediaBlock],
      editableSurfaces: [
        richTextSurface,
        emptyAllowedRichTextSurface,
        dottedRichTextSurface
      ]
    }
  ]
});

describe('page block validation', () => {
  it('accepts allowed blocks whose data values are valid for publication', () => {
    const result = validatePageBlocks({
      bodyHtml: `<p data-block-id="intro">Intro</p><h2 data-block-id="section">Section</h2>${ctaHtml()}`,
      registry: northstarCmsRegistry,
      pageKind: 'feature-overview',
      mode: 'publish',
      actorRole: 'editor'
    });
    expect(result).toEqual({ valid: true, issues: [] });
  });

  it('rejects blocks the page kind does not allow, including unclassifiable elements', () => {
    const result = validatePageBlocks({
      bodyHtml: `<h3 data-block-id="deep">Too deep</h3><section data-block-id="loose">Loose</section><p data-block-id="ok">Fine</p>`,
      registry: northstarCmsRegistry,
      pageKind: 'feature-overview',
      mode: 'draft'
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'block_not_allowed',
        kind: 'heading-3',
        blockId: 'deep',
        path: 'deep'
      }),
      expect.objectContaining({
        code: 'block_not_allowed',
        blockId: 'loose',
        path: 'loose'
      })
    ]);
  });

  it('keeps disallowed blocks a page already had before its kind was restricted', () => {
    const current = `<p data-block-id="intro">Intro</p><h3 data-block-id="old">Old heading</h3><section class="dynamic-content-block" data-content-block="feature-grid" data-block-id="grid"></section>`;
    const kept = validatePageBlocks({
      bodyHtml: current,
      registry: northstarCmsRegistry,
      pageKind: 'feature-overview',
      current
    });
    expect(kept).toEqual({ valid: true, issues: [] });

    const added = validatePageBlocks({
      bodyHtml: `${current}<h3 data-block-id="new">Another</h3>`,
      registry: northstarCmsRegistry,
      pageKind: 'feature-overview',
      current
    });
    expect(added.valid).toBe(false);
    expect(added.issues).toEqual([
      expect.objectContaining({
        code: 'block_not_allowed',
        kind: 'heading-3',
        blockId: 'new'
      })
    ]);
  });

  it('rejects nested data blocks even when the outer block is valid', () => {
    const gallery = `<section class="content-gallery" data-block-id="gallery-1" data-content-block="gallery" aria-label="Photos">${ctaHtml()}</section>`;
    const result = validatePageBlocks({
      bodyHtml: gallery,
      registry: northstarCmsRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'data_block_nested',
          blockId: 'cta-1',
          kind: 'call-to-action',
          path: 'cta-1'
        })
      ])
    );
  });

  it('rejects unknown data block kinds', () => {
    const html =
      '<section class="data-content-block content-block-mystery" data-content-block="mystery" data-block-schema="1" data-block-data="{}" data-block-id="mystery-1"></section>';
    const result = validatePageBlocks({
      bodyHtml: html,
      registry: northstarCmsRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(result.valid).toBe(false);
    expect(result.issues[0]).toMatchObject({
      code: 'data_block_unknown',
      kind: 'mystery',
      blockId: 'mystery-1',
      path: 'mystery-1'
    });
  });

  it('rejects schema version mismatches and invalid stored values', () => {
    const mismatch = validatePageBlocks({
      bodyHtml: ctaHtml(callToActionValues(), {
        schemaVersion: 2,
        blockId: 'cta-v2'
      }),
      registry: northstarCmsRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(mismatch.issues).toEqual([
      expect.objectContaining({
        code: 'data_block_schema_mismatch',
        kind: 'call-to-action',
        blockId: 'cta-v2',
        path: 'cta-v2',
        params: expect.objectContaining({ expected: 1, actual: 2 })
      })
    ]);

    const invalidJson = validatePageBlocks({
      bodyHtml:
        '<section class="data-content-block content-block-call-to-action" data-content-block="call-to-action" data-block-schema="1" data-block-data="{not-json" data-block-id="cta-bad-json"></section>',
      registry: northstarCmsRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(invalidJson.issues).toEqual([
      expect.objectContaining({
        code: 'data_block_invalid_json',
        kind: 'call-to-action',
        blockId: 'cta-bad-json',
        path: 'cta-bad-json'
      })
    ]);
  });

  it('relays value issues with their codes and block-id-prefixed paths', () => {
    const result = validatePageBlocks({
      bodyHtml: ctaHtml(
        {
          heading: 'x'.repeat(91),
          link: { href: '/en/features', label: 'Explore' }
        },
        { blockId: 'cta-bad' }
      ),
      registry: northstarCmsRegistry,
      pageKind: 'standard',
      mode: 'publish'
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'field_too_long',
        kind: 'call-to-action',
        blockId: 'cta-bad',
        path: 'cta-bad.heading',
        params: { label: 'Heading', maximum: 90 }
      })
    ]);
  });

  it('matches current stored values by block ID for capability checks', () => {
    const values = {
      heading: 'Hello',
      tone: 'calm',
      items: [
        { id: 'one', text: 'One' },
        { id: 'two', text: 'Two' }
      ]
    };
    const unchanged = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values,
      blockId: 'card-1'
    });
    const changed = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { ...values, items: [...values.items].reverse() },
      blockId: 'card-1'
    });
    const base = {
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft' as const,
      actorRole: 'editor' as const
    };

    expect(
      validatePageBlocks({ ...base, bodyHtml: unchanged, current: unchanged })
        .valid
    ).toBe(true);
    const result = validatePageBlocks({
      ...base,
      bodyHtml: changed,
      current: unchanged
    });
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'collection_order_not_editable',
        blockId: 'card-1',
        path: 'card-1.items'
      })
    ]);
  });

  it('checks shared fields against the source block the translation metadata names', () => {
    const source = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { heading: 'Hello', tone: 'calm' },
      blockId: 'source-card'
    });
    const target = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { heading: 'Bonjour', tone: 'bright' },
      blockId: 'target-card'
    });
    const result = validatePageBlocks({
      bodyHtml: target,
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'publish',
      actorRole: 'editor',
      current: target,
      source,
      translationBlockState: { 'target-card': { sourceBlockId: 'source-card' } }
    });
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'shared_field_diverged',
        blockId: 'target-card',
        path: 'target-card.tone'
      })
    ]);
  });

  it('does not align a translation block with a source block by position', () => {
    const source = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { heading: 'Hello', tone: 'calm' },
      blockId: 'source-card'
    });
    const target = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { heading: 'Bonjour', tone: 'bright' },
      blockId: 'target-card'
    });
    const result = validatePageBlocks({
      bodyHtml: target,
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'publish',
      actorRole: 'editor',
      current: target,
      source
    });
    expect(result.valid).toBe(true);
  });

  it('lets drafts hold missing required fields but rejects them on publish', () => {
    const html = serializeDataBlock({
      kind: 'required-media',
      schemaVersion: 1,
      values: {},
      blockId: 'req-1'
    });
    const draft = validatePageBlocks({
      bodyHtml: html,
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(draft).toEqual({ valid: true, issues: [] });

    const publish = validatePageBlocks({
      bodyHtml: html,
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'publish'
    });
    expect(publish.valid).toBe(false);
    expect(publish.issues).toEqual([
      expect.objectContaining({
        code: 'required_field_missing',
        blockId: 'req-1',
        path: 'req-1.image'
      })
    ]);
  });

  it('collects media references from valid data block values only', () => {
    const html = `${ctaHtml(
      {
        heading: 'With image',
        link: { href: '/en/features', label: 'Explore' },
        image: { mediaId: 'media-1', alt: 'Chart' }
      },
      { blockId: 'cta-image' }
    )}${ctaHtml(callToActionValues(), { schemaVersion: 2, blockId: 'cta-v2' })}`;
    expect(dataBlockMediaReferences(html, northstarCmsRegistry)).toEqual([
      {
        mediaId: 'media-1',
        blockId: 'cta-image',
        kind: 'call-to-action',
        path: 'cta-image.image',
        acceptedKinds: ['image']
      }
    ]);
  });
});

describe('rich-text field allowed blocks', () => {
  const payload = (copy: string) => ({
    formatVersion: 1 as const,
    surfaces: {
      'fixture.copy': {
        schemaVersion: 1,
        values: { copy }
      }
    }
  });

  it('accepts only top-level blocks the field declares', () => {
    const allowed = validatePageStructuredContent({
      raw: payload(
        '<p data-block-id="p">Hello</p><h2 data-block-id="h">Title</h2>'
      ),
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(allowed.valid).toBe(true);
    expect(allowed.issues).toEqual([]);

    const disallowed = validatePageStructuredContent({
      raw: payload(
        '<p data-block-id="p">Hello</p><h3 data-block-id="h">Too deep</h3>'
      ),
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(disallowed.valid).toBe(false);
    expect(disallowed.issues).toEqual([
      expect.objectContaining({
        code: 'block_not_allowed',
        path: 'structuredContent.surfaces.fixture.copy.values.copy',
        message: expect.stringContaining('heading-3')
      })
    ]);

    const unclassified = validatePageStructuredContent({
      raw: payload('<section>Loose</section>'),
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(unclassified.valid).toBe(false);
    expect(unclassified.issues[0]).toMatchObject({
      code: 'block_not_allowed'
    });
  });

  it('rejects data blocks in rich-text fields at any depth', () => {
    const block = serializeDataBlock({
      kind: 'validation-card',
      schemaVersion: 1,
      values: { heading: 'Hi' },
      blockId: 'card'
    });
    for (const copy of [
      `<p data-block-id="p">Hello</p>${block}`,
      `<blockquote data-block-id="q">${block}</blockquote>`
    ]) {
      const result = validatePageStructuredContent({
        raw: payload(copy),
        registry: fixtureRegistry,
        pageKind: 'standard',
        mode: 'draft'
      });
      expect(result.valid).toBe(false);
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          code: 'data_block_not_supported',
          path: 'structuredContent.surfaces.fixture.copy.values.copy'
        })
      );
    }
  });

  it('treats an explicit empty allowed blocks list as allowing nothing', () => {
    const result = validatePageStructuredContent({
      raw: {
        formatVersion: 1,
        surfaces: {
          'fixture.empty-copy': {
            schemaVersion: 1,
            values: { copy: '<p data-block-id="p">Hello</p>' }
          }
        }
      },
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'block_not_allowed',
        path: 'structuredContent.surfaces.fixture.empty-copy.values.copy',
        message: expect.stringContaining('paragraph')
      })
    ]);
  });

  it('checks rich text at dotted top-level, collection and item paths', () => {
    const raw = (introCopy: string, cardCopy: string) => ({
      formatVersion: 1 as const,
      surfaces: {
        'fixture.dotted-copy': {
          schemaVersion: 1,
          values: {
            intro: { copy: introCopy },
            panels: {
              list: [{ id: 'panel-1', card: { copy: cardCopy } }]
            }
          }
        }
      }
    });
    const allowed = validatePageStructuredContent({
      raw: raw(
        '<p data-block-id="intro">Hello</p>',
        '<p data-block-id="card">Hello</p>'
      ),
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(allowed.valid).toBe(true);
    expect(allowed.issues).toEqual([]);

    const disallowed = validatePageStructuredContent({
      raw: raw(
        '<p data-block-id="intro">Hello</p><h3 data-block-id="deep">Deep</h3>',
        '<p data-block-id="card">Hello</p><h3 data-block-id="deeper">Deeper</h3>'
      ),
      registry: fixtureRegistry,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(disallowed.valid).toBe(false);
    expect(disallowed.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'block_not_allowed',
          path: 'structuredContent.surfaces.fixture.dotted-copy.values.intro.copy',
          message: expect.stringContaining('heading-3')
        }),
        expect.objectContaining({
          code: 'block_not_allowed',
          path: 'structuredContent.surfaces.fixture.dotted-copy.values.panels.list[panel-1].card.copy',
          message: expect.stringContaining('heading-3')
        })
      ])
    );
  });
});
