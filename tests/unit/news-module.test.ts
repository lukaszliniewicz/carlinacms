import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  registeredMessageKeys
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import {
  fallbackNewsLocaleMessages,
  newsLocaleMessageKeys
} from '@carlinacms/module-news/messages';
import { decorateNewsArticlePage } from '@carlinacms/module-news/seo';
import { buildNewsIndexData } from '@carlinacms/module-news/server/news-index';
import {
  normalizeAttributionMode,
  projectNewsAuthorAttribution
} from '@carlinacms/module-news/server/authors';
import {
  noNewsApplicationRuntime,
  noNewsCmsRegistry,
  noNewsOperationRegistry
} from '../fixtures/no-news/application';

describe('News proving module', () => {
  it('owns the complete registered vertical feature surface', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, newsCmsModule]
    });
    expect(registry.getContentType('article')).toMatchObject({
      moduleId: 'news',
      routeContributionId: 'news.route.article',
      seoContributionId: 'news.seo.article',
      translationReadiness: 'optional'
    });
    expect(new Set(registeredMessageKeys(registry))).toEqual(
      new Set([
        ...registeredMessageKeys(noNewsCmsRegistry),
        ...newsLocaleMessageKeys
      ])
    );
    expect(registry.getContributions('public-route')).toHaveLength(2);
    expect(registry.getContributions('admin-navigation')).toHaveLength(1);
    expect(registry.getContributions('media-usage')).toHaveLength(1);
    expect(registry.getContributions('seo')).toHaveLength(1);
    expect(registry.getContributions('feed')).toHaveLength(1);
    expect(registry.getContributions('sitemap')).toHaveLength(1);
    expect(registry.getContributions('health-check')).toHaveLength(1);
    expect(registry.getContributions('job')).toHaveLength(1);
    expect(
      registry.operations.every(
        (operation) =>
          operation.moduleId !== 'news' ||
          Boolean(operation.policy && operation.adapters)
      )
    ).toBe(true);
    expect(
      newsCmsModule.operations.find(
        (operation) => operation.id === 'news.author.save'
      )?.adapters?.rest
    ).toEqual({
      method: 'PUT',
      path: '/api/v1/news-authors',
      operationId: 'saveNewsAuthor'
    });
  });

  it('decorates article routing and SEO entirely inside the module', () => {
    const page = decorateNewsArticlePage(
      {
        id: 'article-de',
        seedKey: 'article:one',
        pageGroupId: 'article-one',
        locale: 'de',
        slug: 'neuigkeit',
        kind: 'article',
        status: 'published',
        translationStatus: 'current',
        h1: 'Neuigkeit',
        introduction: 'Einleitung',
        bodyHtml: '<p>Text</p>',
        seo: {
          title: 'Neuigkeit',
          description: 'Einleitung',
          socialImageAlt: 'Neuigkeit'
        },
        authorName: 'Editor',
        author: {
          profileId: 'profile-1',
          displayName: 'Editor',
          biographyHtml: '<p>Local guide and host.</p>',
          image: '/media/portrait-1',
          alt: 'Portrait of Editor'
        },
        firstPublishedAt: '2026-07-20T10:00:00.000Z',
        publishedAt: '2026-07-21T10:00:00.000Z',
        updatedAt: '2026-07-21T10:00:00.000Z',
        lockVersion: 1
      },
      {
        enabled: true,
        slug: 'journal'
      },
      fallbackNewsLocaleMessages('de')
    );

    expect(page.href).toBe('/de/journal/neuigkeit');
    expect(page.seo.openGraph).toMatchObject({
      type: 'article',
      author: 'Editor'
    });
    expect(page.seo.structuredData).toMatchObject({
      type: 'NewsArticle',
      nameProperty: 'headline',
      author: {
        name: 'Editor',
        image: '/media/portrait-1',
        description: 'Local guide and host.'
      }
    });
    expect(page.seo.breadcrumbs?.[0]).toEqual({
      name: 'Aktuelles',
      path: '/de/journal'
    });
  });

  it('keeps a configured News slug in the public index route contract', async () => {
    const data = await buildNewsIndexData({
      locale: 'en',
      url: new URL('https://example.test/en/journal'),
      layout: {
        locale: 'en',
        locales: [{ code: 'en' }],
        messages: {},
        settings: { siteName: 'Example' }
      },
      user: null,
      editMode: false,
      newsSlug: 'journal',
      interfaceLanguage: 'pl'
    });

    expect(data.newsSlug).toBe('journal');
    expect(data.listingPage.href).toBe('/en/journal');
    expect(data.listingPage).not.toHaveProperty('translationStatus');
    expect(data.listingPage).not.toHaveProperty('lockVersion');
    expect(data).not.toHaveProperty('editorProfile');
    expect('interfaceLanguage' in data).toBe(false);

    const editorData = await buildNewsIndexData({
      locale: 'en',
      url: new URL('https://example.test/en/journal?edit=1'),
      layout: {
        locale: 'en',
        locales: [{ code: 'en' }],
        messages: {},
        settings: { siteName: 'Example' }
      },
      user: { role: 'editor' },
      editMode: true,
      newsSlug: 'journal',
      interfaceLanguage: 'pl'
    });
    expect(editorData.listingPage.translationStatus).toBe('current');
    expect(editorData.listingPage.lockVersion).toBe(1);
    expect(editorData).toMatchObject({ interfaceLanguage: 'pl' });
  });

  it('makes attribution explicit and keeps optional People data behind a structural adapter', () => {
    expect(normalizeAttributionMode(undefined)).toBe('none');
    expect(normalizeAttributionMode('profile')).toBe('profile');
    expect(normalizeAttributionMode('unknown', 'byline')).toBe('byline');

    const localProfile = projectNewsAuthorAttribution({
      profileId: 'profile-1',
      fallbackName: 'Fallback',
      localized: {
        displayName: 'Lokalna autorka',
        biographyHtml: '<p>Biografia</p>',
        portraitAlt: 'Portret'
      },
      portrait: {
        id: 'portrait-1',
        width: 640,
        height: 640,
        credit: 'Photo credit'
      }
    });
    expect(localProfile).toEqual({
      profileId: 'profile-1',
      displayName: 'Lokalna autorka',
      biographyHtml: '<p>Biografia</p>',
      image: '/media/portrait-1',
      imageWidth: 640,
      imageHeight: 640,
      alt: 'Portret',
      credit: 'Photo credit'
    });

    const connectedPerson = projectNewsAuthorAttribution({
      profileId: 'profile-1',
      fallbackName: 'Fallback',
      localized: { displayName: 'News profile' },
      person: {
        reference: 'team:one',
        locale: 'pl',
        displayName: 'Połączona osoba',
        biographyHtml: '<p>Opis zespołu</p>',
        image: '/media/team-photo',
        alt: 'Zdjęcie'
      }
    });
    expect(connectedPerson).toMatchObject({
      profileId: 'profile-1',
      displayName: 'Połączona osoba',
      biographyHtml: '<p>Opis zespołu</p>',
      image: '/media/team-photo'
    });
  });

  it('runs a generic application with News completely unselected', async () => {
    expect(noNewsCmsRegistry.modules.map((module) => module.id)).toEqual([
      'core'
    ]);
    expect(noNewsCmsRegistry.getContentType('article')).toBeUndefined();
    expect(
      noNewsOperationRegistry.operations.some(
        ({ definition }) => definition.moduleId === 'news'
      )
    ).toBe(false);
    expect(noNewsApplicationRuntime.modules).toEqual([]);
    expect(await noNewsApplicationRuntime.adminNavigation()).toEqual([]);
    expect(await noNewsApplicationRuntime.sitemapEntries()).toEqual([]);
    expect(await noNewsApplicationRuntime.health()).toEqual([]);

    const independentRuntime = createApplicationRuntime([]);
    const layout = {
      locale: 'en',
      messages: { home: 'Home' },
      navigation: [],
      settings: {}
    };
    await expect(independentRuntime.decoratePublicLayout(layout)).resolves.toBe(
      layout
    );
  });
});
