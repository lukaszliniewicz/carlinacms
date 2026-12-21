// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import type { PageContent } from '@carlinacms/core/content-types';
import {
  absoluteUrl,
  resolveSeo,
  resolveSeoPresentation
} from '@carlinacms/sveltekit/seo';
import SeoHead from '@carlinacms/sveltekit/components/SeoHead.svelte';
import { page as appPage } from '$app/state';

const organization = {
  name: 'Example',
  countryCode: 'GB',
  logo: { path: '/logo.svg', width: 100, height: 40 },
  contactType: 'customer service'
};

const page = (): PageContent => ({
  id: 'en-about',
  seedKey: 'en:about',
  pageGroupId: 'group-about',
  locale: 'en',
  slug: 'about',
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  h1: 'About',
  introduction: 'Introduction',
  bodyHtml: '<p>Body</p>',
  seo: {
    title: 'About',
    description: 'Description',
    socialImageAlt: 'About',
    excludeFromSearch: false
  },
  updatedAt: '2026-07-01T10:00:00.000Z',
  publishedAt: '2026-07-02T12:30:00.000Z',
  lockVersion: 1
});

describe('SEO origin', () => {
  it('builds absolute URLs from the origin it is given', () => {
    expect(absoluteUrl('/en/about', 'https://example.test')).toBe(
      'https://example.test/en/about'
    );
  });

  it('uses the given origin for canonical, alternate and social URLs', () => {
    const seo = resolveSeo(page(), [], {
      site: { organization },
      primaryLocale: 'en',
      siteUrl: 'https://example.test'
    });

    expect(seo.canonical).toBe('https://example.test/en/about');
    expect(seo.xDefault).toBe('https://example.test/en/about');
    expect(seo.socialImage).toBe('https://example.test/logo.svg');
  });

  it('uses the given origin in structured data', () => {
    const presentation = resolveSeoPresentation(page(), [], {
      site: { name: 'Example', organization },
      primaryLocale: 'en',
      siteUrl: 'https://example.test'
    });
    const graph = presentation.structuredData['@graph'] as Record<
      string,
      unknown
    >[];
    const organizationNode = graph.find(
      (node) => node['@type'] === 'Organization'
    );

    expect(organizationNode?.['@id']).toBe(
      'https://example.test/#organization'
    );
  });
});

describe('SeoHead origin', () => {
  const mounted: Array<Record<string, unknown>> = [];

  function render(siteUrl?: string) {
    const target = document.createElement('div');
    document.body.append(target);
    const view = flushSync(() =>
      mount(SeoHead as never, {
        target,
        props: {
          page: page(),
          settings: {} as never,
          site: { name: 'Example', organization },
          primaryLocale: 'en',
          siteUrl
        } as never
      })
    );
    mounted.push(view as Record<string, unknown>);
  }

  const canonical = () =>
    document.head.querySelector('link[rel="canonical"]')?.getAttribute('href');

  afterEach(async () => {
    for (const view of mounted.splice(0)) await unmount(view);
    document.body.replaceChildren();
    document.head.replaceChildren();
    appPage.url = new URL('http://localhost/') as typeof appPage.url;
  });

  it('uses the siteUrl it is given', () => {
    appPage.url = new URL(
      'https://request.example/en/about'
    ) as typeof appPage.url;
    render('https://canonical.example');
    expect(canonical()).toBe('https://canonical.example/en/about');
  });

  it('uses the page origin when no siteUrl is given', () => {
    appPage.url = new URL(
      'https://request.example/en/about'
    ) as typeof appPage.url;
    render();
    expect(canonical()).toBe('https://request.example/en/about');
  });
});
