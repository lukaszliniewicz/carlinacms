import { describe, expect, it } from 'vitest';
import type {
  EditableSurfaceDefinition,
  StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';
import {
  normalizeStructuredContent,
  structuredLinks,
  structuredMediaReferences,
  structuredPlainText,
  validatePageStructuredContent
} from '@carlinacms/sveltekit/server/content/structured-content';
import { pages } from '../../apps/reference-site/src/lib/site/content';
import { northstarCmsRegistry } from '../../apps/reference-site/src/lib/site/registry';

const source = pages.find(
  (page) => page.locale === 'en' && page.kind === 'feature-overview'
)!;
const target = pages.find(
  (page) => page.locale === 'de' && page.kind === 'feature-overview'
)!;

describe('structured page-content lifecycle', () => {
  it('validates aligned source and translation payloads for publication', () => {
    const sourceResult = validatePageStructuredContent({
      raw: source.structuredContent,
      registry: northstarCmsRegistry,
      pageKind: source.kind,
      mode: 'publish',
      actorRole: 'admin'
    });
    const targetResult = validatePageStructuredContent({
      raw: target.structuredContent,
      source: source.structuredContent,
      registry: northstarCmsRegistry,
      pageKind: target.kind,
      mode: 'publish',
      actorRole: 'admin'
    });

    expect(sourceResult.valid).toBe(true);
    expect(targetResult.valid).toBe(true);
  });

  it('rejects a translation whose stable collection alignment changed', () => {
    const current = structuredClone(target.structuredContent!);
    const surface = current.surfaces['northstar.feature-cards'];
    const changed = {
      ...current,
      surfaces: {
        ...current.surfaces,
        'northstar.feature-cards': {
          ...surface,
          values: {
            ...surface.values,
            cards: [...(surface.values.cards as unknown[])].reverse()
          }
        }
      }
    };

    const result = validatePageStructuredContent({
      raw: changed,
      source: source.structuredContent,
      registry: northstarCmsRegistry,
      pageKind: target.kind,
      mode: 'draft',
      actorRole: 'admin'
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain(
      'translation_collection_misaligned'
    );
  });

  it('compares rich text with the same field of the same surface', () => {
    const richText = (id: string, path: string) => ({
      id,
      moduleId: 'fixture',
      schemaVersion: 1,
      label: id,
      description: 'Two surfaces whose joined paths read the same.',
      appliesTo: { contentTypeId: 'page' },
      fields: [
        {
          path,
          kind: 'rich-text',
          label: `Text of ${id}`,
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: true,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'editor' }
        }
      ]
    });
    const surfaces = [
      richText('fixture.a', 'body'),
      richText('fixture', 'a.body')
    ];
    const layout = '<div class="cards" data-block-id="x"><p>One</p></div>';
    const content = (body: string) => ({
      version: 1,
      surfaces: {
        'fixture.a': { schemaVersion: 1, values: { body } },
        fixture: { schemaVersion: 1, values: { a: { body: layout } } }
      }
    });

    const result = validatePageStructuredContent({
      raw: content(layout),
      current: content('<p data-block-id="p">One</p>'),
      registry: {
        blocks: [],
        getEditableSurfacesFor: () => surfaces
      } as never,
      pageKind: 'standard',
      mode: 'draft'
    });
    expect(result.removedMarkup).toHaveLength(1);
    expect(JSON.stringify(result.payload)).not.toContain(
      'fixture.a":{"schemaVersion":1,"values":{"body":"<div'
    );
  });

  it('sanitizes rich text and discovers media, links, and search text', () => {
    const surface = {
      id: 'fixture.promo',
      moduleId: 'fixture',
      schemaVersion: 1,
      label: 'Promo',
      description: 'Structured-content helper fixture.',
      appliesTo: { contentTypeId: 'page' },
      fields: [
        {
          path: 'copy',
          kind: 'rich-text',
          label: 'Copy',
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: true,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'editor' }
        },
        {
          path: 'cta',
          kind: 'link',
          label: 'CTA',
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'editor' }
        },
        {
          path: 'image',
          kind: 'media',
          label: 'Image',
          localization: 'localized',
          acceptedKinds: ['image'],
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: { read: 'public', write: 'editor' }
        }
      ]
    } as const satisfies EditableSurfaceDefinition;
    const raw = {
      formatVersion: 1,
      surfaces: {
        'fixture.promo': {
          schemaVersion: 1,
          values: {
            copy: '<p>Safe <a href="/guide">guide</a></p><script>alert(1)</script>',
            cta: { href: '/download', label: 'Download' },
            image: {
              mediaId: 'fixture-image',
              alt: 'Application view'
            }
          }
        }
      }
    } as const satisfies StructuredContentPayload;

    const normalized = normalizeStructuredContent(raw, [surface])!;
    expect(JSON.stringify(normalized)).not.toContain('<script');
    expect(structuredLinks(normalized, [surface])).toEqual([
      {
        href: '/guide',
        path: 'fixture.promo.copy'
      },
      {
        href: '/download',
        path: 'fixture.promo.cta'
      }
    ]);
    expect(structuredMediaReferences(normalized, [surface])).toEqual([
      {
        mediaId: 'fixture-image',
        path: 'fixture.promo.image',
        acceptedKinds: ['image']
      }
    ]);
    expect(structuredPlainText(normalized, [surface])).toContain('Safe guide');

    const hidden = structuredClone(normalized);
    (hidden.surfaces['fixture.promo'] as any).visibility = {
      copy: false
    };
    expect(structuredPlainText(hidden, [surface])).not.toContain('Safe guide');
  });
});
