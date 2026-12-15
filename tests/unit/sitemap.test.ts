import { describe, expect, it } from 'vitest';
import type { PageContent } from '@carlinacms/core/content-types';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';
import {
  buildSitemapXml,
  handleSitemapXml
} from '@carlinacms/sveltekit/server/seo-routes';

const page = (
  locale: string,
  slug: string,
  overrides: Partial<PageContent> = {}
): PageContent => ({
  id: `${locale}-${slug || 'home'}`,
  seedKey: `${locale}:${slug || 'home'}`,
  pageGroupId: 'group-home',
  locale,
  slug,
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  h1: 'Page',
  introduction: 'Introduction',
  bodyHtml: '<p>Body</p>',
  seo: {
    title: 'Page',
    description: 'Description',
    socialImageAlt: 'Page',
    excludeFromSearch: false
  },
  updatedAt: '2026-07-01T10:00:00.000Z',
  publishedAt: '2026-07-02T12:30:00.000Z',
  lockVersion: 1,
  ...overrides
});

describe('multilingual sitemap rendering', () => {
  it('emits active canonical variants with reciprocal hreflang and one stable fallback', () => {
    const xml = buildSitemapXml({
      pages: [
        page('pl', ''),
        page('en', ''),
        page('de', '', {
          id: 'de-home',
          locale: 'de'
        }),
        page('en', 'private', {
          id: 'en-private',
          pageGroupId: 'group-private',
          seo: {
            title: 'Private',
            description: 'Private',
            socialImageAlt: 'Private',
            excludeFromSearch: true
          }
        })
      ],
      locales: [{ code: 'en' }, { code: 'pl' }],
      primaryLocale: 'en',
      siteUrl: 'https://example.test'
    });

    expect(xml).toContain('<loc>https://example.test/en</loc>');
    expect(xml).toContain('<loc>https://example.test/pl</loc>');
    expect(xml).not.toContain('/de');
    expect(xml).not.toContain('/private');
    expect(xml.match(/hreflang="en"/g)).toHaveLength(2);
    expect(xml.match(/hreflang="pl"/g)).toHaveLength(2);
    expect(
      xml.match(/hreflang="x-default" href="https:\/\/example\.test\/en"/g)
    ).toHaveLength(2);
    expect(xml).toContain('<lastmod>2026-07-02T12:30:00.000Z</lastmod>');
  });

  it('merges module routes, filters inactive alternates, and remains deterministic', () => {
    const options = {
      pages: [page('pl', ''), page('en', '')],
      locales: [{ code: 'en' }, { code: 'pl' }],
      primaryLocale: 'en',
      moduleEntries: [
        {
          location: '/pl/news/wpis',
          lastModified: '2026-07-03',
          alternates: [
            { locale: 'pl', location: '/pl/news/wpis' },
            { locale: 'en', location: '/en/news/post' },
            { locale: 'de', location: '/de/news/beitrag' }
          ]
        },
        {
          location: '/en/news/post',
          lastModified: 'not-a-date',
          alternates: [
            { locale: 'pl', location: '/pl/news/wpis' },
            { locale: 'en', location: '/en/news/post' }
          ]
        }
      ],
      siteUrl: 'https://example.test'
    };
    const xml = buildSitemapXml(options);

    expect(buildSitemapXml(options)).toBe(xml);
    expect(xml).toContain('<loc>https://example.test/en/news/post</loc>');
    expect(xml).toContain('<loc>https://example.test/pl/news/wpis</loc>');
    expect(xml).not.toContain('/de/news/');
    expect(xml).toContain('<lastmod>2026-07-03</lastmod>');
    expect(xml).not.toContain('not-a-date');
  });

  it('splits emitted URLs by locale without losing reciprocal alternates', () => {
    const xml = buildSitemapXml({
      pages: [page('pl', ''), page('en', '')],
      locales: [{ code: 'en' }, { code: 'pl' }],
      primaryLocale: 'en',
      includedLocales: ['pl'],
      moduleEntries: [
        {
          location: '/en/news',
          alternates: [
            { locale: 'en', location: '/en/news' },
            { locale: 'pl', location: '/pl/news' }
          ]
        },
        {
          location: '/pl/news',
          alternates: [
            { locale: 'en', location: '/en/news' },
            { locale: 'pl', location: '/pl/news' }
          ]
        }
      ],
      siteUrl: 'https://example.test'
    });

    expect(xml).toContain('<loc>https://example.test/pl</loc>');
    expect(xml).toContain('<loc>https://example.test/pl/news</loc>');
    expect(xml).not.toContain('<loc>https://example.test/en</loc>');
    expect(xml).not.toContain('<loc>https://example.test/en/news</loc>');
    expect(xml).toContain('hreflang="en" href="https://example.test/en"');
    expect(xml).toContain('hreflang="en" href="https://example.test/en/news"');
  });

  it('does not read page or module contributions when staging indexing is disabled', async () => {
    const previous = process.env.STAGING_NOINDEX;
    process.env.STAGING_NOINDEX = 'true';
    let runtimeCalled = false;
    const runtime = {
      async decoratePages() {
        runtimeCalled = true;
        throw new Error('Page decoration must remain private.');
      },
      async sitemapEntries() {
        runtimeCalled = true;
        throw new Error('Module entries must remain private.');
      }
    } as unknown as ApplicationRuntime;

    try {
      const response = await handleSitemapXml(runtime);

      expect(runtimeCalled).toBe(false);
      expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(await response.text()).not.toContain('<url>');
    } finally {
      if (previous === undefined) {
        delete process.env.STAGING_NOINDEX;
      } else {
        process.env.STAGING_NOINDEX = previous;
      }
    }
  });
});
