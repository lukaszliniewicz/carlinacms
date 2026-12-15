import { describe, expect, it } from 'vitest';
import type { PageContent } from '@carlinacms/core/content-types';
import { pageSnapshotChanges } from '@carlinacms/sveltekit/server/content/page-changes';

function page(overrides: Partial<PageContent> = {}): PageContent {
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

function withSurface(
  base: PageContent,
  surfaceId: string,
  values: Record<string, unknown>,
  visibility?: Record<string, boolean>
): PageContent {
  return {
    ...base,
    structuredContent: {
      formatVersion: 1,
      surfaces: {
        [surfaceId]: {
          schemaVersion: 1,
          values,
          ...(visibility ? { visibility } : {})
        }
      }
    }
  };
}

const keys = (changes: ReturnType<typeof pageSnapshotChanges>) =>
  changes.map((change) => change.key);

describe('pageSnapshotChanges', () => {
  it('marks a snapshot with no older revision as the first publication', () => {
    expect(pageSnapshotChanges(undefined, page())).toEqual([
      { key: 'first', label: 'First version' }
    ]);
  });

  it('reports no changes for identical snapshots', () => {
    expect(pageSnapshotChanges(page(), page())).toEqual([]);
  });

  it('reports each core field group with its label', () => {
    const older = page();
    expect(pageSnapshotChanges(older, page({ h1: 'New heading' }))).toEqual([
      { key: 'heading', label: 'Heading' }
    ]);
    expect(
      pageSnapshotChanges(older, page({ eyebrow: 'New eyebrow' }))
    ).toEqual([{ key: 'eyebrow', label: 'Eyebrow' }]);
    expect(
      pageSnapshotChanges(older, page({ introduction: 'New introduction' }))
    ).toEqual([{ key: 'introduction', label: 'Introduction' }]);
    expect(
      pageSnapshotChanges(older, page({ bodyHtml: '<p>New</p>' }))
    ).toEqual([{ key: 'body', label: 'Body' }]);
  });

  it('treats undefined, null and empty text as equal', () => {
    const older = page({ eyebrow: undefined, heroAlt: undefined });
    expect(pageSnapshotChanges(older, page({ eyebrow: '' }))).toEqual([]);
    expect(
      pageSnapshotChanges(
        page({ eyebrow: null as unknown as string }),
        page({ eyebrow: '' })
      )
    ).toEqual([]);
    expect(
      pageSnapshotChanges(
        older,
        page({
          seo: {
            title: 'Search title',
            description: 'Search description',
            socialTitle: '',
            socialImageAlt: 'Social image text'
          }
        })
      )
    ).toEqual([]);
  });

  it('lists the hero group once when several hero fields differ', () => {
    const older = page();
    const newer = page({
      hero: '/media/image-1',
      heroVariant: 'overlay',
      heroAlt: 'Alt text',
      heroDecorative: true,
      heroFocalX: 25,
      heroFocalY: 75
    });
    expect(pageSnapshotChanges(older, newer)).toEqual([
      { key: 'hero', label: 'Hero image' }
    ]);
    for (const changed of [
      page({ hero: '/media/image-1' }),
      page({ heroVariant: 'overlay' }),
      page({ heroAlt: 'Alt text' }),
      page({ heroDecorative: true }),
      page({ heroFocalX: 25 }),
      page({ heroFocalY: 75 })
    ]) {
      expect(keys(pageSnapshotChanges(older, changed))).toEqual(['hero']);
    }
  });

  it('lists the search group once for title, description or exclusion', () => {
    const older = page();
    const seo = (patch: Partial<PageContent['seo']>): PageContent =>
      page({ seo: { ...older.seo, ...patch } });
    expect(keys(pageSnapshotChanges(older, seo({ title: 'Other' })))).toEqual([
      'search'
    ]);
    expect(
      keys(pageSnapshotChanges(older, seo({ description: 'Other' })))
    ).toEqual(['search']);
    expect(
      keys(pageSnapshotChanges(older, seo({ excludeFromSearch: true })))
    ).toEqual(['search']);
    expect(
      pageSnapshotChanges(
        older,
        seo({
          title: 'Other',
          description: 'Other',
          excludeFromSearch: true
        })
      )
    ).toEqual([{ key: 'search', label: 'Search result' }]);
  });

  it('lists the social group once for its four fields', () => {
    const older = page();
    const seo = (patch: Partial<PageContent['seo']>): PageContent =>
      page({ seo: { ...older.seo, ...patch } });
    for (const changed of [
      seo({ socialTitle: 'Shared title' }),
      seo({ socialDescription: 'Shared description' }),
      seo({ socialImage: '/media/social.jpg' }),
      seo({ socialImageAlt: 'Other text' })
    ]) {
      expect(keys(pageSnapshotChanges(older, changed))).toEqual(['social']);
    }
    expect(
      pageSnapshotChanges(
        older,
        seo({
          socialTitle: 'Shared title',
          socialDescription: 'Shared description',
          socialImage: '/media/social.jpg',
          socialImageAlt: 'Other text'
        })
      )
    ).toEqual([{ key: 'social', label: 'Sharing' }]);
  });

  it('keeps the core groups in the declared order', () => {
    const older = page();
    const newer = page({
      h1: 'Changed heading',
      eyebrow: 'Changed eyebrow',
      introduction: 'Changed introduction',
      bodyHtml: '<p>Changed body</p>',
      heroAlt: 'Changed alt',
      seo: {
        title: 'Changed title',
        description: 'Changed description',
        socialTitle: 'Changed social title',
        socialImageAlt: 'Changed social text'
      }
    });
    expect(keys(pageSnapshotChanges(older, newer))).toEqual([
      'heading',
      'eyebrow',
      'introduction',
      'body',
      'hero',
      'search',
      'social'
    ]);
  });

  it('reports surface values and visibility with the resolver label', () => {
    const older = withSurface(page(), 'home.hero', { caption: 'Old' });
    const newer = withSurface(page(), 'home.hero', { caption: 'New' });
    const label = (surfaceId: string, fieldPath: string) =>
      surfaceId === 'home.hero' && fieldPath === 'caption'
        ? 'Caption'
        : undefined;
    expect(pageSnapshotChanges(older, newer, label)).toEqual([
      { key: 'surface:home.hero:caption', label: 'Caption' }
    ]);
    expect(pageSnapshotChanges(older, newer)).toEqual([
      { key: 'surface:home.hero:caption', label: 'caption' }
    ]);
    expect(pageSnapshotChanges(older, newer, () => undefined)).toEqual([
      { key: 'surface:home.hero:caption', label: 'caption' }
    ]);
  });

  it('lists a surface field once when both value and visibility differ', () => {
    const older = withSurface(
      page(),
      'home.hero',
      { caption: 'Same' },
      {
        caption: true
      }
    );
    const newer = withSurface(
      page(),
      'home.hero',
      { caption: 'Same' },
      {
        caption: false
      }
    );
    expect(keys(pageSnapshotChanges(older, newer))).toEqual([
      'surface:home.hero:caption'
    ]);
    const bothChanged = withSurface(
      page(),
      'home.hero',
      { caption: 'Changed' },
      { caption: false }
    );
    expect(pageSnapshotChanges(older, bothChanged)).toHaveLength(1);
  });

  it('reports visibility inside a collection item as the collection', () => {
    const itemId = 'b3d4c5d6-0000-4000-8000-000000000001';
    const slides = [{ id: itemId, caption: 'First slide' }];
    const older = withSurface(
      page(),
      'home.gallery',
      { slides },
      {
        [`slides[${itemId}].caption`]: true
      }
    );
    const label = (surfaceId: string, fieldPath: string) =>
      surfaceId === 'home.gallery' && fieldPath === 'slides'
        ? 'Slides'
        : undefined;

    const hidden = withSurface(
      page(),
      'home.gallery',
      { slides },
      {
        [`slides[${itemId}].caption`]: false
      }
    );
    expect(pageSnapshotChanges(older, hidden, label)).toEqual([
      { key: 'surface:home.gallery:slides', label: 'Slides' }
    ]);
    expect(pageSnapshotChanges(older, hidden)).toEqual([
      { key: 'surface:home.gallery:slides', label: 'slides' }
    ]);

    // A value change to the same collection is listed with it, once.
    const edited = withSurface(
      page(),
      'home.gallery',
      { slides: [{ id: itemId, caption: 'Changed slide' }] },
      { [`slides[${itemId}].caption`]: false }
    );
    expect(pageSnapshotChanges(older, edited, label)).toEqual([
      { key: 'surface:home.gallery:slides', label: 'Slides' }
    ]);
  });

  it('compares surface values deeply without depending on key order', () => {
    const older = withSurface(page(), 'home.hero', {
      link: { href: '/about', label: 'About' },
      items: [{ id: 'one' }, { id: 'two' }]
    });
    const reorderedKeys = withSurface(page(), 'home.hero', {
      items: [{ id: 'one' }, { id: 'two' }],
      link: { label: 'About', href: '/about' }
    });
    expect(pageSnapshotChanges(older, reorderedKeys)).toEqual([]);

    const reorderedItems = withSurface(page(), 'home.hero', {
      link: { href: '/about', label: 'About' },
      items: [{ id: 'two' }, { id: 'one' }]
    });
    expect(keys(pageSnapshotChanges(older, reorderedItems))).toEqual([
      'surface:home.hero:items'
    ]);
  });

  it('reports surfaces that were added or removed', () => {
    const older = page();
    const newer = withSurface(page(), 'home.hero', { caption: 'New' });
    expect(keys(pageSnapshotChanges(older, newer))).toEqual([
      'surface:home.hero:caption'
    ]);
    expect(keys(pageSnapshotChanges(newer, older))).toEqual([
      'surface:home.hero:caption'
    ]);
  });

  it('places surface changes after the core groups', () => {
    const older = withSurface(page(), 'home.hero', { caption: 'Old' });
    const newer = withSurface(page({ h1: 'Changed heading' }), 'home.hero', {
      caption: 'New'
    });
    expect(keys(pageSnapshotChanges(older, newer))).toEqual([
      'heading',
      'surface:home.hero:caption'
    ]);
  });
});
