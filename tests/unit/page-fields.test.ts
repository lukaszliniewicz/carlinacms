import { describe, expect, it } from 'vitest';
import {
  pageField,
  pageFields,
  pageFieldsIn,
  pageTextField,
  type PageFieldId
} from '@carlinacms/core/page-fields';
import type { PageContent } from '@carlinacms/core/content-types';
import { pages } from '@carlinacms/sveltekit/server/db/schema/core';
import { mapDbPage } from '@carlinacms/sveltekit/server/content/repository';
import { draftInputFromSnapshot } from '@carlinacms/sveltekit/server/content/revision-service';
import { pageDraftSchema } from '@carlinacms/sveltekit/server/content/validation';
import {
  createSourcePageBodySchema,
  updatePageInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import { EDITOR_CHUNK_NAMES } from '../../scripts/lib/public-bundle-gate.mjs';

const expectedIds: PageFieldId[] = [
  'heroVariant',
  'heroAlt',
  'heroDecorative',
  'seoTitle',
  'metaDescription',
  'excludeFromSearch',
  'socialTitle',
  'socialDescription',
  'socialImageAlt'
];

const expectedFields = [
  {
    id: 'heroVariant',
    group: 'hero',
    profileField: 'hero',
    kind: 'choice',
    label: 'Layout',
    help: undefined
  },
  {
    id: 'heroAlt',
    group: 'hero',
    profileField: 'hero',
    kind: 'text',
    label: 'Image description',
    help: 'For people who cannot see the image.'
  },
  {
    id: 'heroDecorative',
    group: 'hero',
    profileField: 'hero',
    kind: 'toggle',
    label: 'Decorative only, nothing to describe',
    help: undefined
  },
  {
    id: 'seoTitle',
    group: 'search',
    profileField: 'seo',
    kind: 'text',
    label: 'Title in search results',
    help: undefined
  },
  {
    id: 'metaDescription',
    group: 'search',
    profileField: 'seo',
    kind: 'text',
    label: 'Description in search results',
    help: undefined
  },
  {
    id: 'excludeFromSearch',
    group: 'search',
    profileField: 'seo',
    kind: 'toggle',
    label: 'Keep this page out of search engines',
    help: undefined
  },
  {
    id: 'socialTitle',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Title when shared',
    help: undefined
  },
  {
    id: 'socialDescription',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Description when shared',
    help: undefined
  },
  {
    id: 'socialImageAlt',
    group: 'sharing',
    profileField: 'seo',
    kind: 'text',
    label: 'Shared image description',
    help: 'For people who cannot see the image.'
  }
] as const;

describe('page field descriptor', () => {
  it('lists every page field id once, in order', () => {
    const ids = pageFields.map((field) => field.id);
    expect(ids).toEqual(expectedIds);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('records the group, profile field, kind, label and help for each field', () => {
    for (const expected of expectedFields) {
      const field = pageField(expected.id);
      expect(field).toMatchObject({
        id: expected.id,
        group: expected.group,
        profileField: expected.profileField,
        kind: expected.kind,
        label: expected.label
      });
      expect(field.help).toBe(expected.help);
    }
  });

  it('records the hero layout choices from the corrected wording', () => {
    const field = pageField('heroVariant');
    expect(field.kind).toBe('choice');
    if (field.kind !== 'choice') throw new Error('Expected a choice field.');
    expect(field.options).toEqual([
      {
        value: 'split',
        label: 'Beside the text',
        description: 'The image sits next to the heading'
      },
      {
        value: 'overlay',
        label: 'Behind the text',
        description: 'The heading sits over a full-width image'
      }
    ]);
    expect(field.help).toBeUndefined();
    expect(pageField('heroDecorative').help).toBeUndefined();
  });

  it('records text limits and line counts', () => {
    const expectedText = [
      ['heroAlt', 500, true],
      ['seoTitle', 255, false],
      ['metaDescription', 500, true],
      ['socialTitle', 255, false],
      ['socialDescription', 500, true],
      ['socialImageAlt', 500, true]
    ] as const;
    for (const [id, maxLength, multiline] of expectedText) {
      const field = pageTextField(id);
      expect(field.maxLength).toBe(maxLength);
      expect(field.multiline).toBe(multiline);
    }
  });

  it('records what each text field falls back to when empty', () => {
    expect(pageTextField('heroAlt').fallback).toBeUndefined();
    expect(pageTextField('seoTitle').fallback).toEqual(['h1']);
    expect(pageTextField('metaDescription').fallback).toEqual(['introduction']);
    expect(pageTextField('socialTitle').fallback).toEqual(['seoTitle', 'h1']);
    expect(pageTextField('socialDescription').fallback).toEqual([
      'metaDescription',
      'introduction'
    ]);
    expect(pageTextField('socialImageAlt').fallback).toEqual(['heroAlt', 'h1']);
  });

  it('throws when a non-text field is read as text, and for unknown ids', () => {
    expect(() => pageTextField('heroVariant')).toThrow(/not a text field/u);
    expect(() => pageTextField('heroDecorative')).toThrow(/not a text field/u);
    expect(() => pageTextField('excludeFromSearch')).toThrow(
      /not a text field/u
    );
    expect(() => pageField('missing' as PageFieldId)).toThrow(
      /Unknown page field/u
    );
  });

  it('groups fields by panel group', () => {
    expect(pageFieldsIn('hero').map((field) => field.id)).toEqual([
      'heroVariant',
      'heroAlt',
      'heroDecorative'
    ]);
    expect(pageFieldsIn('search').map((field) => field.id)).toEqual([
      'seoTitle',
      'metaDescription',
      'excludeFromSearch'
    ]);
    expect(pageFieldsIn('sharing').map((field) => field.id)).toEqual([
      'socialTitle',
      'socialDescription',
      'socialImageAlt'
    ]);
  });
});

describe('server limits read from the descriptor', () => {
  const draft = {
    h1: 'Title',
    introduction: 'Introduction',
    bodyHtml: '<p>Body</p>',
    lockVersion: 1
  };

  it('accepts exactly each descriptor limit and refuses one character more', () => {
    const textFields = pageFields.filter((field) => field.kind === 'text');
    expect(textFields.length).toBeGreaterThan(0);
    for (const field of textFields) {
      if (field.kind !== 'text') throw new Error('Expected a text field.');
      const atLimit = 'x'.repeat(field.maxLength);
      const overLimit = 'x'.repeat(field.maxLength + 1);

      expect(
        pageDraftSchema.safeParse({ ...draft, [field.id]: atLimit }).success
      ).toBe(true);
      expect(
        pageDraftSchema.safeParse({ ...draft, [field.id]: overLimit }).success
      ).toBe(false);

      const updateBase = {
        id: 'page-1',
        idempotencyKey: 'page-fields-test',
        lockVersion: 1
      };
      expect(
        updatePageInputSchema.safeParse({ ...updateBase, [field.id]: atLimit })
          .success
      ).toBe(true);
      expect(
        updatePageInputSchema.safeParse({
          ...updateBase,
          [field.id]: overLimit
        }).success
      ).toBe(false);

      const createBase = {
        locale: 'en',
        slug: 'test-page',
        h1: 'Title',
        introduction: 'Introduction'
      };
      expect(
        createSourcePageBodySchema.safeParse({
          ...createBase,
          [field.id]: atLimit
        }).success
      ).toBe(true);
      expect(
        createSourcePageBodySchema.safeParse({
          ...createBase,
          [field.id]: overLimit
        }).success
      ).toBe(false);
    }
  });

  it('takes the hero layout values from the descriptor options', () => {
    for (const value of ['split', 'overlay']) {
      expect(
        pageDraftSchema.safeParse({ ...draft, heroVariant: value }).success
      ).toBe(true);
      expect(
        updatePageInputSchema.safeParse({
          id: 'page-1',
          idempotencyKey: 'page-fields-test',
          lockVersion: 1,
          heroVariant: value
        }).success
      ).toBe(true);
    }
    expect(
      pageDraftSchema.safeParse({ ...draft, heroVariant: 'stacked' }).success
    ).toBe(false);
    expect(
      createSourcePageBodySchema.safeParse({
        locale: 'en',
        slug: 'test-page',
        h1: 'Title',
        introduction: 'Introduction',
        heroVariant: 'stacked'
      }).success
    ).toBe(false);
  });
});

function pageRow(socialMediaId: string | null): typeof pages.$inferSelect {
  return {
    id: 'page-1',
    seedKey: null,
    pageGroupId: 'group-1',
    locale: 'en',
    slug: 'descriptor-page',
    kind: 'standard',
    status: 'draft',
    needsReview: false,
    translationStatus: 'current',
    sourcePageId: null,
    sourceRevisionNumber: null,
    translationBlockState: null,
    translationFieldState: null,
    h1: 'Descriptor page',
    eyebrow: null,
    introduction: 'Introduction',
    bodyHtml: '<p>Body</p>',
    structuredContent: null,
    heroVariant: 'split',
    heroMediaId: null,
    heroAlt: null,
    heroDecorative: false,
    heroFocalX: 50,
    heroFocalY: 50,
    seoTitle: 'Descriptor page',
    metaDescription: 'Descriptor description',
    socialTitle: null,
    socialDescription: null,
    socialMediaId,
    socialImageAlt: '',
    excludeFromSearch: false,
    lockVersion: 1,
    publishedAt: null,
    publishedBy: null,
    seedOwned: false,
    editedSinceSeed: false,
    createdAt: new Date('2026-10-12T00:00:00.000Z'),
    updatedAt: new Date('2026-10-12T00:00:00.000Z')
  };
}

describe('social media id on the page', () => {
  it('carries socialMediaId from the row beside socialImage', () => {
    const mapped = mapDbPage(pageRow('social-1'));
    expect(mapped.seo.socialMediaId).toBe('social-1');
    expect(mapped.seo.socialImage).toBe('/media/social-1/social.jpg');
    expect(mapDbPage(pageRow(null)).seo.socialMediaId).toBeUndefined();
    expect(mapDbPage(pageRow(null)).seo.socialImage).toBeUndefined();
  });

  it('prefers the stored socialMediaId in a snapshot and derives it for older ones', () => {
    const baseSeo = {
      title: 'Title',
      description: 'Description',
      socialImage: '/media/derived-1/social.jpg',
      socialImageAlt: 'Shared image'
    };
    const current = {
      seo: { ...baseSeo, socialMediaId: 'stored-1' }
    } as unknown as PageContent;
    const older = { seo: baseSeo } as unknown as PageContent;

    expect(draftInputFromSnapshot(current, 1).socialMediaId).toBe('stored-1');
    expect(draftInputFromSnapshot(older, 1).socialMediaId).toBe('derived-1');
  });
});

describe('editor bundle gate names', () => {
  it('keeps the shared panel chunks out of the anonymous bundle', () => {
    expect(EDITOR_CHUNK_NAMES).toContain('HeroPanel');
    expect(EDITOR_CHUNK_NAMES).toContain('SearchPanel');
    expect(EDITOR_CHUNK_NAMES).toContain('SharingPanel');
  });
});
