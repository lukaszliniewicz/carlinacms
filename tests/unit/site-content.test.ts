import { describe, expect, it } from 'vitest';
import {
  parseSiteContent,
  siteContentJsonSchemas,
  siteContentLookups,
  SiteContentError,
  type SiteContentFiles
} from '@carlinacms/sveltekit/server/content/site-content';

const options = {
  idPrefix: 'site-0123456789ab',
  locales: ['en', 'pl'],
  primaryLocale: 'en',
  siteName: 'Example',
  defaultSocialImage: '/mark.svg'
};

const translation = (slug: string, title: string, extra = {}) => ({
  slug,
  updatedAt: '2026-07-25',
  title,
  introduction: `${title} introduction`,
  body: `<p>${title}</p>`,
  seo: { description: `${title} description` },
  ...extra
});

function files(
  overrides: Partial<Record<keyof SiteContentFiles, unknown>> = {}
) {
  return {
    pages: {
      pages: [
        {
          key: 'home',
          translations: {
            en: translation('', 'Home'),
            pl: translation('', 'Start')
          }
        },
        {
          key: 'about',
          hero: { media: 'harbour' },
          translations: {
            en: translation('about', 'About', {
              seo: { description: 'About us', socialImage: 'harbour' }
            }),
            pl: translation('o-stronie', 'O stronie')
          }
        }
      ]
    },
    navigation: {
      areas: {
        primary: [
          { page: 'home', labels: { en: 'Home', pl: 'Start' } },
          { page: 'about', labels: { en: 'About', pl: 'O stronie' } },
          {
            key: 'docs',
            href: 'https://docs.example',
            labels: { en: 'Docs' }
          }
        ]
      }
    },
    settings: {
      locales: { en: { siteName: 'Example' }, pl: { siteName: 'Example' } }
    },
    redirects: {
      redirects: [{ from: '/en/old-about', to: '/en/about', status: 301 }]
    },
    media: {
      schemaVersion: 1,
      assets: [
        {
          key: 'harbour',
          file: 'harbour.jpg',
          sha256: 'a'.repeat(64),
          mimeType: 'image/jpeg',
          alt: { en: 'The harbour at dawn', pl: 'Port o świcie' }
        }
      ]
    },
    ...overrides
  };
}

function problemsOf(
  input: ReturnType<typeof files>,
  parseOptions: Parameters<typeof parseSiteContent>[1] = options
) {
  try {
    parseSiteContent(input, parseOptions);
  } catch (cause) {
    if (cause instanceof SiteContentError) return cause.problems;
    throw cause;
  }
  return [];
}

describe('site content files', () => {
  it('derives the ids, translation sources and navigation addresses the starter used', () => {
    const content = parseSiteContent(files(), options);
    const aboutPl = content.pages.find(
      (page) => page.id === 'site-0123456789ab-about-pl'
    );
    expect(aboutPl).toMatchObject({
      seedKey: 'page:about',
      pageGroupId: 'site-0123456789ab-group-about',
      sourcePageId: 'site-0123456789ab-about-en',
      sourceRevisionNumber: 1,
      slug: 'o-stronie',
      status: 'published',
      heroAlt: 'Port o świcie',
      seo: { title: 'O stronie | Example', socialImage: '/mark.svg' }
    });
    const homeEn = content.pages.find(
      (page) => page.id === 'site-0123456789ab-home-en'
    );
    expect(homeEn?.sourcePageId).toBeUndefined();
    expect(homeEn?.publishedAt).toBe('2026-07-25T00:00:00.000Z');
    expect(content.navigation.filter((item) => item.locale === 'pl')).toEqual([
      expect.objectContaining({ id: 'nav-pl-home', href: '/pl', order: 0 }),
      expect.objectContaining({
        id: 'nav-pl-about',
        href: '/pl/o-stronie',
        order: 1
      })
    ]);
    expect(
      content.navigation.find((item) => item.id === 'nav-en-docs')
    ).toMatchObject({
      external: true,
      href: 'https://docs.example'
    });
    expect(content.pageMedia.get('site-0123456789ab-about-en')).toEqual({
      hero: 'harbour',
      social: 'harbour'
    });
    expect(content.redirects).toEqual([
      { from: '/en/old-about', to: '/en/about', status: 301 }
    ]);
  });

  it('keeps ids within 36 characters for long keys', () => {
    const input = files();
    (input.pages as { pages: unknown[] }).pages.push({
      key: 'a-rather-long-page-key-for-tests',
      translations: {
        en: translation('long', 'Long'),
        pl: translation('dlugi', 'Długi')
      }
    });
    const content = parseSiteContent(input, options);
    for (const page of content.pages) {
      expect(page.id.length).toBeLessThanOrEqual(36);
      expect(page.pageGroupId.length).toBeLessThanOrEqual(36);
    }
  });

  it('reports every problem the type checker cannot see, with its path', () => {
    const input = files({
      navigation: {
        areas: { primary: [{ page: 'missing', labels: { en: 'Missing' } }] }
      },
      redirects: { redirects: [{ from: '/en/about', to: '/en' }] }
    });
    const pages = (input.pages as { pages: Array<Record<string, unknown>> })
      .pages;
    pages.push({
      key: 'contact',
      hero: { media: 'nowhere' },
      translations: { en: translation('about', 'Contact') }
    });
    const messages = problemsOf(input).map(
      (problem) => `${problem.path}: ${problem.message}`
    );
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          'pages.json: pages[2].translations: The page has no "pl" translation'
        ),
        expect.stringContaining(
          'pages.json: pages[2].hero.media: media.json has no asset "nowhere"'
        ),
        expect.stringContaining(
          'pages.json: pages[2].translations.en.slug: The "en" slug "about" is also used by "about"'
        ),
        expect.stringContaining('pages.json: pages[2].translations.en.heroAlt'),
        expect.stringContaining(
          'navigation.json: areas.primary[0].page: pages.json has no page "missing"'
        ),
        expect.stringContaining(
          'redirects.json: redirects[0].from: "/en/about" is a live page address'
        )
      ])
    );
  });

  it('rejects unknown fields, bad slugs and unknown locales', () => {
    const input = files();
    const pages = (input.pages as { pages: Array<Record<string, unknown>> })
      .pages;
    pages[1] = {
      ...pages[1],
      id: 'hand-written',
      translations: {
        en: translation('About Us', 'About'),
        pl: translation('o-stronie', 'O stronie'),
        de: translation('ueber', 'Über')
      }
    };
    const paths = problemsOf(input).map((problem) => problem.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'pages.json: pages[1]',
        'pages.json: pages[1].translations.en.slug'
      ])
    );
    const second = files();
    (
      second.pages as { pages: Array<Record<string, unknown>> }
    ).pages[1].translations = {
      en: translation('about', 'About'),
      pl: translation('o-stronie', 'O stronie'),
      de: translation('ueber', 'Über')
    };
    expect(problemsOf(second).map((problem) => problem.message)).toContain(
      'The site defines no locale "de".'
    );
  });

  it('allows a translation to be left out on purpose, and keeps drafts out of navigation', () => {
    const input = files({
      navigation: {
        areas: {
          primary: [{ page: 'about', labels: { en: 'About', pl: 'O stronie' } }]
        }
      }
    });
    const pages = (input.pages as { pages: Array<Record<string, unknown>> })
      .pages;
    pages[1] = {
      key: 'about',
      untranslated: ['pl'],
      translations: { en: translation('about', 'About', { draft: true }) }
    };
    const messages = problemsOf(input).map((problem) => problem.message);
    expect(messages).toEqual([
      'The page "about" has no published "en" translation.',
      'The page "about" has no published "pl" translation.'
    ]);
  });

  it('gives each navigation area its own ids and accepts addresses of this site', () => {
    const content = parseSiteContent(
      files({
        navigation: {
          areas: {
            primary: [{ page: 'home', labels: { en: 'Home' } }],
            footer: [
              { page: 'home', labels: { en: 'Home' } },
              { key: 'news', href: '/en/news', labels: { en: 'News' } }
            ]
          }
        }
      }),
      options
    );
    expect(
      content.navigation.map((item) => [item.id, item.area, item.external])
    ).toEqual([
      ['nav-en-home', 'primary', undefined],
      ['nav-footer-en-home', 'footer', undefined],
      ['nav-footer-en-news', 'footer', undefined]
    ]);
  });

  it('refuses media the library could not link, redirect loops and case twins of live pages', () => {
    const input = files({
      redirects: {
        redirects: [
          { from: '/en/About', to: '/en' },
          { from: '/en/a', to: '/en/b' },
          { from: '/en/b', to: '/en/A' }
        ]
      }
    });
    const media = input.media as { assets: Array<Record<string, unknown>> };
    media.assets.push({
      ...media.assets[0],
      key: 'harbour-again',
      alt: { de: 'Hafen' }
    });
    const messages = problemsOf(input).map(
      (problem) => `${problem.path}: ${problem.message}`
    );
    expect(messages).toEqual([
      'media.json: assets[1].sha256: The same file is already listed as "harbour"; use that key.',
      'media.json: assets[1].alt.de: The site defines no locale "de".',
      'redirects.json: redirects[0].from: "/en/About" is a live page address.',
      'redirects.json: redirects[2].to: These redirects lead back to where they start.'
    ]);
  });

  it('reports ids that two keys derive alike, unsafe media paths and backslashes', () => {
    const input = files({
      redirects: { redirects: [{ from: '/en/old', to: '/\\evil.example' }] }
    });
    const pages = (input.pages as { pages: Array<Record<string, unknown>> })
      .pages;
    pages.push(
      {
        key: 'a-es',
        sourceLocale: 'ar',
        untranslated: ['en', 'pl', 'es-ar'],
        translations: { ar: translation('a-es', 'A') }
      },
      {
        key: 'a',
        sourceLocale: 'es-ar',
        untranslated: ['en', 'pl', 'ar'],
        translations: { 'es-ar': translation('a', 'B') }
      }
    );
    (
      input.media as { assets: Array<Record<string, unknown>> }
    ).assets[0]!.file = 'images/../harbour.jpg';
    const messages = problemsOf(input, {
      ...options,
      locales: ['en', 'pl', 'ar', 'es-ar']
    }).map((problem) => `${problem.path}: ${problem.message}`);
    expect(messages).toEqual([
      'redirects.json: redirects[0].to: Use a site path that starts with one "/", without "*" or "/:".',
      'media.json: assets[0].file: Use a relative path inside content/media, with "/" between folders.'
    ]);
    (
      input.media as { assets: Array<Record<string, unknown>> }
    ).assets[0]!.file = 'harbour.jpg';
    input.redirects = { redirects: [] };
    expect(
      problemsOf(input, {
        ...options,
        locales: ['en', 'pl', 'ar', 'es-ar']
      }).map((problem) => problem.message)
    ).toContain(
      'the "ar" page "a-es" and the "es-ar" page "a" derive the same id "site-0123456789ab-a-es-ar"; rename one key.'
    );
  });

  it('refuses host pattern syntax in redirects and media keys that name a path', () => {
    const input = files({
      redirects: {
        redirects: [
          { from: '/en/*', to: '/en/about' },
          { from: '/en/:slug', to: '/en' }
        ]
      }
    });
    (input.media as { assets: Array<Record<string, unknown>> }).assets[0]!.key =
      '../../content';
    expect(problemsOf(input).map((problem) => problem.path)).toEqual([
      'redirects.json: redirects[0].from',
      'redirects.json: redirects[1].from',
      'media.json: assets[0].key'
    ]);
  });

  it('reads a redirect source as the site routes it', () => {
    const input = files({
      redirects: {
        redirects: [
          { from: '/en/about/', to: '/en' },
          { from: '/en/%61bout', to: '/en' },
          { from: '/pl/O-STRONIE', to: '/pl' }
        ]
      }
    });
    expect(problemsOf(input).map((problem) => problem.message)).toEqual([
      '"/en/about/" is a live page address.',
      '"/en/%61bout" is a live page address.',
      '"/en/%61bout" is redirected twice.',
      '"/pl/O-STRONIE" is a live page address.'
    ]);
  });

  it('keeps a default SEO title within its column', () => {
    const content = parseSiteContent(files(), {
      ...options,
      siteName: 'S'.repeat(250)
    });
    expect(content.pages[0]?.seo.title).toBe('Home');
  });

  it('does not serve a draft through the lookups when a published page fits', () => {
    const input = files();
    const pages = (input.pages as { pages: Array<Record<string, unknown>> })
      .pages;
    pages.unshift({
      key: 'later',
      untranslated: ['pl'],
      translations: { en: translation('later', 'Later', { draft: true }) }
    });
    const content = parseSiteContent(input, options);
    const lookups = siteContentLookups(content);
    expect(lookups.pageByKind('en', 'standard')?.slug).toBe('');
    expect(lookups.pageBySlug('en', 'later')?.status).toBe('draft');
  });

  it('ships JSON Schemas that match the parser', async () => {
    for (const [name, schema] of Object.entries(siteContentJsonSchemas())) {
      await expect(`${JSON.stringify(schema, null, 2)}\n`).toMatchFileSnapshot(
        `../../packages/cms-sveltekit/schemas/${name}`
      );
    }
  });
});
