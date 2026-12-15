import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CorePageContent,
  TranslationBlockState
} from '@carlinacms/core/content-types';

const fixture = vi.hoisted(() => ({
  selected: [] as unknown[][]
}));

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  db: {
    select: () => ({
      from: () => {
        const result = Promise.resolve(fixture.selected.shift() ?? []);
        return {
          where: () => Object.assign(result, { limit: () => result })
        };
      }
    })
  }
}));

vi.mock('@carlinacms/sveltekit/server/responsive-media', () => ({
  resolveResponsiveImageSource: vi.fn(async () => undefined)
}));

vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteLocales: vi.fn(async () => [
    { code: 'en' },
    { code: 'fr' },
    { code: 'nl' }
  ])
}));

vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => ({
    getEditableSurfacesFor: () => []
  }),
  getConfiguredSiteDefinition: () => ({
    localization: { fallbackLocale: 'en' }
  })
}));

import {
  getAllPages,
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';

const unsafeSnapshot =
  '<p data-block-id="source-1">Keep <strong>rich text</strong></p>' +
  '<script>alert(1)</script>' +
  '<img src="/media/image-1" alt="Image" onerror="alert(2)">' +
  '<a href="javascript:alert(3)">Unsafe link</a>';

function blockState(): TranslationBlockState {
  return {
    'target-1': {
      sourceBlockId: 'source-1',
      sourceHash: 'source-hash-1',
      sourceSnapshot: unsafeSnapshot,
      status: 'reviewed'
    }
  };
}

function pageSnapshot(
  locale: string,
  translationBlockState?: TranslationBlockState
): CorePageContent<string> {
  return {
    id: `page-${locale}`,
    seedKey: `seed-${locale}`,
    pageGroupId: 'group-public-snapshot',
    locale,
    slug: 'public-snapshot',
    kind: 'standard',
    status: 'published',
    translationStatus: 'current',
    ...(translationBlockState === undefined ? {} : { translationBlockState }),
    translationFieldState: {
      h1: {
        sourceHash: 'field-hash-1',
        sourceSnapshot: '<literal>&',
        status: 'reviewed'
      }
    },
    h1: `Public heading ${locale}`,
    introduction: 'Public introduction',
    bodyHtml: '<p>Unrelated public body remains unchanged.</p>',
    seo: {
      title: 'Public snapshot title',
      description: 'Public snapshot description',
      socialImageAlt: '',
      excludeFromSearch: false
    },
    updatedAt: '2026-10-12T00:00:00.000Z',
    lockVersion: 4
  };
}

function expectSafePublicPage(page: CorePageContent<string>, locale: string) {
  const unit = page.translationBlockState?.['target-1'];
  const snapshot = unit?.sourceSnapshot;
  if (typeof snapshot !== 'string') {
    throw new Error('Expected a public translation source snapshot.');
  }
  expect(snapshot).toContain('data-block-id="source-1"');
  expect(snapshot).toContain('<strong>rich text</strong>');
  expect(snapshot).not.toMatch(/<script|onerror=|javascript:/i);
  expect(unit).toMatchObject({
    sourceBlockId: 'source-1',
    sourceHash: 'source-hash-1',
    status: 'reviewed'
  });
  expect(page.translationFieldState?.h1?.sourceSnapshot).toBe('<literal>&');
  expect(page).toMatchObject({
    locale,
    h1: `Public heading ${locale}`,
    bodyHtml: '<p>Unrelated public body remains unchanged.</p>',
    seo: { title: 'Public snapshot title' }
  });
}

describe('public publication snapshot safety', () => {
  beforeEach(() => {
    fixture.selected.length = 0;
  });

  it('sanitizes object snapshots returned by getPage without mutating the publication', async () => {
    const snapshot = pageSnapshot('en', blockState());
    const original = structuredClone(snapshot);
    fixture.selected.push([{ snapshot }]);

    const page = await getPage('en', { slug: 'public-snapshot' });

    if (!page) throw new Error('Expected the public publication page.');
    expectSafePublicPage(page, 'en');
    expect(snapshot).toEqual(original);
  });

  it('sanitizes JSON-string snapshots returned by getAllPages without altering plain fields', async () => {
    const snapshot = pageSnapshot('en', blockState());
    const original = structuredClone(snapshot);
    const serializedSnapshot = JSON.stringify(snapshot);
    fixture.selected.push([{ snapshot: serializedSnapshot }]);

    const pages = await getAllPages('en');

    expect(pages).toHaveLength(1);
    const [page] = pages;
    if (!page) throw new Error('Expected the public publication page.');
    expectSafePublicPage(page, 'en');
    expect(serializedSnapshot).toBe(JSON.stringify(original));
    expect(snapshot).toEqual(original);
  });

  it('sanitizes object snapshots from getPageVariants and keeps null or omitted state absent', async () => {
    const englishSnapshot = pageSnapshot('en', blockState());
    const originalEnglishSnapshot = structuredClone(englishSnapshot);
    const frenchSnapshot = {
      ...pageSnapshot('fr'),
      translationBlockState: null
    };
    const dutchSnapshot = pageSnapshot('nl');
    fixture.selected.push([
      { snapshot: englishSnapshot },
      { snapshot: frenchSnapshot },
      { snapshot: dutchSnapshot }
    ]);

    const pages = await getPageVariants('group-public-snapshot');

    expect(pages.map((page) => page.locale)).toEqual(['en', 'fr', 'nl']);
    const [englishPage, frenchPage, dutchPage] = pages;
    if (!englishPage || !frenchPage || !dutchPage) {
      throw new Error('Expected all public locale variants.');
    }
    expectSafePublicPage(englishPage, 'en');
    expect(frenchPage.translationBlockState).toBeUndefined();
    expect(dutchPage.translationBlockState).toBeUndefined();
    expect(frenchPage.translationFieldState?.h1?.sourceSnapshot).toBe(
      '<literal>&'
    );
    expect(englishSnapshot).toEqual(originalEnglishSnapshot);
    expect(frenchSnapshot.translationBlockState).toBeNull();
    expect(dutchSnapshot.translationBlockState).toBeUndefined();
    expect(Object.hasOwn(dutchSnapshot, 'translationBlockState')).toBe(false);
  });
});
