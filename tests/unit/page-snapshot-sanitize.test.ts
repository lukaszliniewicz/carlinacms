import { describe, expect, it } from 'vitest';
import type { PageContent } from '@carlinacms/core/content-types';
import type {
  EditableFieldCapabilities,
  EditableSurfaceDefinition
} from '@carlinacms/core/editable-surfaces';
import { sanitizePageSnapshot } from '@carlinacms/sveltekit/server/content/structured-content';

const editable = {
  value: true,
  visibility: false,
  order: false,
  count: false
} as const satisfies EditableFieldCapabilities;

// The current definitions call `intro` and each slide caption rich text,
// whatever kind held the stored values when they were saved.
const surface: EditableSurfaceDefinition = {
  id: 'home.gallery',
  moduleId: 'home',
  schemaVersion: 1,
  label: 'Gallery',
  description: 'Home page gallery.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: [
    {
      path: 'intro',
      kind: 'rich-text',
      label: 'Introduction',
      localization: 'localized',
      capabilities: editable,
      permissions: { read: 'public', write: 'editor' }
    },
    {
      path: 'slides',
      kind: 'collection',
      label: 'Slides',
      itemLabel: 'Slide',
      localization: 'localized',
      capabilities: editable,
      permissions: { read: 'public', write: 'editor' },
      fields: [
        {
          path: 'caption',
          kind: 'rich-text',
          label: 'Caption',
          localization: 'localized',
          capabilities: editable,
          permissions: { read: 'public', write: 'editor' }
        },
        {
          path: 'title',
          kind: 'text',
          label: 'Title',
          localization: 'localized',
          capabilities: editable,
          permissions: { read: 'public', write: 'editor' }
        }
      ]
    }
  ]
};

function snapshot(overrides: Partial<PageContent> = {}): PageContent {
  return {
    id: 'page-1',
    seedKey: 'page:standard',
    pageGroupId: 'group-1',
    locale: 'en',
    slug: 'history-page',
    kind: 'standard',
    status: 'published',
    translationStatus: 'current',
    h1: 'Heading',
    introduction: 'Introduction',
    bodyHtml: '<p>Body</p>',
    seo: {
      title: 'Search title',
      description: 'Search description',
      socialImageAlt: 'Social image text'
    },
    updatedAt: '2026-12-10T00:00:00.000Z',
    lockVersion: 3,
    ...overrides
  };
}

function surfaceValue(name: string, value: unknown): PageContent {
  return snapshot({
    structuredContent: {
      formatVersion: 1,
      surfaces: {
        'home.gallery': {
          schemaVersion: 1,
          values: { [name]: value }
        }
      }
    }
  });
}

const valuesOf = (content: PageContent) =>
  content.structuredContent?.surfaces['home.gallery']?.values as Record<
    string,
    unknown
  >;

describe('sanitizePageSnapshot', () => {
  it('cleans a body and rich-text fields saved before the current definitions', () => {
    const stored = surfaceValue('intro', '<img src=x onerror=alert(1)>Hello');
    stored.bodyHtml = '<p>Keep</p><script>alert(1)</script>';
    stored.structuredContent = {
      formatVersion: 1,
      surfaces: {
        'home.gallery': {
          schemaVersion: 1,
          values: {
            intro: '<img src=x onerror=alert(1)>Hello',
            slides: [
              {
                id: 'slide-1',
                caption:
                  '<img src="/media/image-1.png" onerror="alert(1)" alt="Slide">',
                title: 'Plain <b>title</b>'
              }
            ]
          }
        }
      }
    };

    const clean = sanitizePageSnapshot(stored, [surface]);

    expect(clean.bodyHtml).not.toContain('script');
    expect(clean.bodyHtml).not.toContain('alert');
    expect(clean.bodyHtml).toContain('Keep');
    expect(valuesOf(clean).intro).toBe('Hello');
    const slides = valuesOf(clean).slides as Array<Record<string, unknown>>;
    expect(slides[0]?.caption).not.toContain('onerror');
    expect(slides[0]?.caption).not.toContain('alert');
    expect(slides[0]?.caption).toContain('src="/media/image-1.png"');
    // A text field is not rich text, so its stored value is left alone.
    expect(slides[0]?.title).toBe('Plain <b>title</b>');
    // The stored snapshot itself is not rewritten.
    expect(valuesOf(stored).intro).toContain('onerror');
  });

  it('leaves ordinary rich text unchanged', () => {
    const stored = surfaceValue('intro', '<p>Keep <strong>this</strong></p>');
    stored.bodyHtml = '<p>Body <em>copy</em></p>';

    const clean = sanitizePageSnapshot(stored, [surface]);

    expect(clean.bodyHtml).toBe('<p>Body <em>copy</em></p>');
    expect(valuesOf(clean).intro).toBe('<p>Keep <strong>this</strong></p>');
  });

  it('sanitises the body even without surface definitions', () => {
    const stored = surfaceValue('intro', '<img src=x onerror=alert(1)>Hello');
    stored.bodyHtml = '<script>alert(1)</script><p>Keep</p>';

    const clean = sanitizePageSnapshot(stored);

    expect(clean.bodyHtml).toBe('<p>Keep</p>');
    expect(valuesOf(clean).intro).toContain('onerror');
  });
});
