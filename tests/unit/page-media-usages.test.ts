import { describe, expect, it } from 'vitest';
import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
import {
  draftPageMediaReferences,
  pageMediaReferences,
  pageMediaUsageEntries,
  publicationSnapshotMediaReferences
} from '@carlinacms/sveltekit/server/content/page-media-usages';

const surface = {
  id: 'fixture.promo',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Promo',
  description: 'Media usage fixture.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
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

const structuredWithImage = (mediaId: string) => ({
  formatVersion: 1,
  surfaces: {
    'fixture.promo': {
      schemaVersion: 1,
      values: { image: { mediaId, alt: 'Promo image' } }
    }
  }
});

describe('page media usages', () => {
  it('reads the media a stored publication snapshot still serves', () => {
    expect(
      publicationSnapshotMediaReferences(
        {
          hero: '/media/hero-a',
          seo: { socialImage: '/media/social-b/social.jpg' },
          bodyHtml:
            '<p><img src="/media/body-c" alt="Chart"></p><p><img src="https://example.test/x.jpg" alt=""></p>',
          structuredContent: structuredWithImage('promo-d')
        },
        [surface]
      )
    ).toEqual({
      hero: 'hero-a',
      social: 'social-b',
      structured: ['promo-d'],
      body: ['body-c']
    });
  });

  it('contributes nothing for missing, legacy or external snapshot values', () => {
    const empty = { hero: null, social: null, structured: [], body: [] };
    expect(publicationSnapshotMediaReferences(null, [surface])).toEqual(empty);
    expect(publicationSnapshotMediaReferences('legacy', [surface])).toEqual(
      empty
    );
    expect(
      publicationSnapshotMediaReferences(
        {
          hero: 'https://cdn.example.test/hero.jpg',
          seo: { socialImage: '/media/social-b/other.png' },
          bodyHtml: 42,
          structuredContent: 'not structured'
        },
        [surface]
      )
    ).toEqual(empty);
  });

  it('reads a stored draft row, including its JSON structured column', () => {
    expect(
      draftPageMediaReferences(
        {
          heroMediaId: 'hero-a',
          socialMediaId: null,
          bodyHtml: '<p>No media</p>',
          structuredContent: JSON.stringify(structuredWithImage('promo-d'))
        },
        [surface]
      )
    ).toEqual({
      hero: 'hero-a',
      social: null,
      structured: ['promo-d'],
      body: []
    });
  });

  it('records the union of draft and live publication, one row per item', () => {
    const draft = pageMediaReferences({
      heroMediaId: 'hero-b',
      bodyHtml:
        '<img src="/media/shared" alt=""><img src="/media/hero-b" alt="">'
    });
    const live = publicationSnapshotMediaReferences(
      {
        hero: '/media/hero-a',
        seo: { socialImage: '/media/shared/social.jpg' },
        bodyHtml: ''
      },
      [surface]
    );
    expect(pageMediaUsageEntries([draft, live, null])).toEqual([
      { mediaId: 'hero-b', field: 'hero' },
      { mediaId: 'shared', field: 'social' },
      { mediaId: 'hero-a', field: 'hero' }
    ]);
  });

  it('records only the draft when the page is not live', () => {
    const draft = pageMediaReferences({
      heroMediaId: 'hero-b',
      socialMediaId: '',
      bodyHtml: ''
    });
    expect(pageMediaUsageEntries([draft, null])).toEqual([
      { mediaId: 'hero-b', field: 'hero' }
    ]);
  });
});
