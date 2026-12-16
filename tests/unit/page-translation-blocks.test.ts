import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiActor } from '@carlinacms/sveltekit/server/api/operations';
import { northstarCmsRegistry } from '../../apps/reference-site/src/lib/site/registry';

const fixture = vi.hoisted(() => ({
  registry: undefined as unknown,
  queries: [] as unknown[][],
  insertError: undefined as Error | undefined,
  inserts: 0
}));

vi.mock('@carlinacms/sveltekit/server/db', () => {
  const query = (result: unknown) => {
    const promise = Promise.resolve(result);
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      limit: () => chain,
      orderBy: () => chain,
      for: () => chain,
      then: (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown
      ) => promise.then(resolve, reject)
    };
    return chain;
  };
  const tx = {
    select: () => query(fixture.queries.shift() ?? []),
    insert: () => {
      fixture.inserts += 1;
      throw fixture.insertError ?? new Error('Unexpected insert.');
    }
  };
  return {
    db: {
      transaction: async (
        callback: (transaction: typeof tx) => Promise<unknown>
      ) => callback(tx)
    }
  };
});

vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => fixture.registry,
  getConfiguredSiteDefinition: () => ({
    localization: { fallbackLocale: 'en' }
  })
}));

vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteConfiguration: vi.fn(async () => ({ primaryLocale: 'en' })),
  getSiteLocale: vi.fn(async (locale: string) => ({ code: locale }))
}));

vi.mock('@carlinacms/sveltekit/server/site-baseline', () => ({
  missingSiteLocaleConflict: vi.fn(async () => null),
  siteBaselineConflict: vi.fn(async () => null)
}));

vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getSettings: vi.fn(async () => ({})),
  mapDbPage: vi.fn((row: unknown) => row)
}));

vi.mock('@carlinacms/sveltekit/server/content/page-writer', () => ({
  savePageMutation: vi.fn()
}));

import { createPageTranslation } from '@carlinacms/sveltekit/server/api/operations';

const actor: ApiActor = {
  userId: 'user-1',
  apiKeyId: 'key-1',
  canPublish: true,
  isAdmin: true,
  ipAddress: '127.0.0.1'
};

function sourcePage(overrides: Record<string, unknown> = {}) {
  return {
    id: 'source-page',
    seedKey: 'example:about',
    pageGroupId: 'group-1',
    locale: 'en',
    slug: 'about',
    kind: 'feature-overview',
    status: 'draft',
    needsReview: false,
    translationStatus: 'current',
    sourcePageId: null,
    sourceRevisionNumber: null,
    translationBlockState: null,
    translationFieldState: null,
    h1: 'About',
    eyebrow: '',
    introduction: 'Introduction',
    bodyHtml:
      '<p data-block-id="intro">Intro</p>' +
      '<h3 data-block-id="old-heading">Old heading</h3>' +
      '<section class="dynamic-content-block content-block-feature-grid" data-content-block="feature-grid" data-block-id="grid"></section>',
    structuredContent: null,
    heroVariant: 'split',
    heroMediaId: null,
    heroAlt: '',
    heroDecorative: false,
    heroFocalX: 50,
    heroFocalY: 50,
    seoTitle: 'About',
    metaDescription: 'About this page',
    socialTitle: '',
    socialDescription: '',
    socialMediaId: null,
    socialImageAlt: '',
    excludeFromSearch: false,
    lockVersion: 1,
    ...overrides
  };
}

describe('page translation block validation', () => {
  beforeEach(() => {
    fixture.registry = northstarCmsRegistry;
    fixture.queries = [];
    fixture.insertError = new Error('STOP_AFTER_VALIDATION');
    fixture.inserts = 0;
  });

  it('translates a page that keeps blocks restricted after its kind narrowed', async () => {
    fixture.queries = [[sourcePage()]];

    await expect(
      createPageTranslation(
        'source-page',
        { locale: 'de', slug: 'ueber-uns' },
        actor
      )
    ).rejects.toThrow('STOP_AFTER_VALIDATION');
    expect(fixture.inserts).toBe(1);
  });

  it('still rejects a source page with invalid data blocks', async () => {
    fixture.queries = [
      [
        sourcePage({
          bodyHtml:
            '<section class="data-content-block content-block-mystery" data-content-block="mystery" data-block-schema="1" data-block-data="{}" data-block-id="mystery-1"></section>'
        })
      ]
    ];

    const result = await createPageTranslation(
      'source-page',
      { locale: 'de', slug: 'ueber-uns' },
      actor
    );
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      details: { code: 'page.blocks_invalid' }
    });
    expect(fixture.inserts).toBe(0);
  });
});
