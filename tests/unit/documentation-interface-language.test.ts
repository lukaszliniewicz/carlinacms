// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@carlinacms/sveltekit/server/edit-mode', () => ({
  resolveEditMode: () => false
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteLocales: async () => [
    { code: 'en', nativeName: 'English' },
    { code: 'pl', nativeName: 'Polski' }
  ],
  getLocaleMessages: async () => ({})
}));
vi.mock(
  '../../packages/modules/documentation/src/server/configuration',
  () => ({
    getDocumentationConfiguration: async () => ({
      enabled: true,
      slug: 'docs',
      lockVersion: 3
    })
  })
);
vi.mock('../../packages/modules/documentation/src/server/repository', () => ({
  getDocumentationRecords: async () => []
}));

import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import DocumentationAdminScreen from '@carlinacms/module-documentation/components/DocumentationAdminScreen.svelte';
import {
  loadDocumentationIndexRoute,
  buildDocumentationIndexData
} from '@carlinacms/module-documentation/server/public';
import { documentationApplicationRuntime } from '@carlinacms/module-documentation/server/runtime';

const layout = {
  locale: 'en',
  messages: {},
  navigation: [],
  settings: {}
};

describe('documentation loads and the interface language', () => {
  it('carries the language to a signed-in editor and not to an anonymous visitor', async () => {
    const signedIn = await loadDocumentationIndexRoute({
      locale: 'en',
      section: 'docs',
      url: new URL('https://example.test/en/docs?edit=1'),
      layout,
      user: { role: 'editor' },
      cookies: { get: () => undefined, set: vi.fn() } as never,
      interfaceLanguage: 'pl'
    });
    expect(signedIn).toMatchObject({
      kind: 'documentation-index',
      interfaceLanguage: 'pl'
    });

    const anonymous = await loadDocumentationIndexRoute({
      locale: 'en',
      section: 'docs',
      url: new URL('https://example.test/en/docs'),
      layout,
      user: null,
      cookies: { get: () => undefined, set: vi.fn() } as never,
      interfaceLanguage: 'pl'
    });
    expect('interfaceLanguage' in anonymous).toBe(false);
  });

  it('carries the language through the runtime index resolution only when signed in', async () => {
    const context = {
      locale: 'en',
      slug: 'docs',
      url: new URL('https://example.test/en/docs'),
      layout,
      editMode: true,
      interfaceLanguage: 'de'
    };
    const resolvePublicIndex =
      documentationApplicationRuntime.resolvePublicIndex;
    if (!resolvePublicIndex)
      throw new Error('Documentation resolves its index.');
    const signedIn = await resolvePublicIndex({
      ...context,
      user: { role: 'editor' }
    });
    expect(signedIn).toMatchObject({ interfaceLanguage: 'de' });

    const anonymous = await resolvePublicIndex({
      ...context,
      user: null
    });
    expect(anonymous).not.toHaveProperty('interfaceLanguage');

    const built = await buildDocumentationIndexData({
      locale: 'en',
      layout,
      interfaceLanguage: 'pl'
    });
    expect(built).toMatchObject({ interfaceLanguage: 'pl' });
  });
});

const mounted: Array<Record<string, unknown>> = [];
function render<Props extends Record<string, unknown>>(
  component: Parameters<typeof mount>[0],
  props: Props
) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(component as never, { target, props: props as never })
  );
  mounted.push(view as Record<string, unknown>);
  return target;
}

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('the documentation administration screen in Polish', () => {
  it('renders the screen in Polish and keeps site words as given', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(DocumentationAdminScreen, {
      data: {
        primaryLocale: 'en',
        isAdmin: true,
        locales: [
          { code: 'en', nativeName: 'English' },
          { code: 'pl', nativeName: 'Polski' }
        ],
        configuration: { enabled: true, slug: 'docs', lockVersion: 3 },
        hierarchyHealth: {
          cyclePageGroupIds: ['guide'],
          orphanPageGroupIds: []
        },
        outline: [
          {
            pageGroupId: 'guide',
            title: 'Getting started',
            depth: 0,
            status: 'published',
            navigationHidden: true,
            hierarchyIssue: 'cycle',
            parentPageGroupId: undefined,
            sortOrder: 2,
            minimumVersion: '',
            relatedTools: [],
            audiences: ['developer'],
            lockVersion: 1,
            variants: {
              en: {
                id: 'page-guide-en',
                locale: 'en',
                slug: 'guide',
                status: 'draft',
                translationStatus: 'current',
                needsReview: true,
                sourcePageId: undefined,
                documentationHref: ''
              }
            }
          }
        ]
      },
      form: undefined
    });

    expect(document.title).toBe('Administracja dokumentacją');
    expect(target.querySelector('h1')?.textContent).toBe('Dokumentacja');
    expect(target.textContent).toContain('Moduł treści');
    expect(target.textContent).toContain('Hierarchia wymaga uwagi');
    expect(target.textContent).toContain('Publiczny adres');
    expect(target.textContent).toContain('Włącz publiczną dokumentację');
    expect(target.textContent).toContain('Zapisz konfigurację');
    expect(target.textContent).toContain('Utwórz wersję roboczą dokumentacji');
    expect(target.textContent).toContain('Nowi użytkownicy');
    expect(target.textContent).toContain('Programiści');
    expect(target.textContent).toContain('Hierarchia i tłumaczenia');
    expect(target.textContent).toContain('1 strona dokumentacji');
    // Page titles stay as given; statuses and controls are translated.
    expect(target.textContent).toContain('Getting started');
    expect(target.textContent).toContain('Opublikowana');
    expect(target.textContent).toContain('Ukryta');
    expect(target.textContent).toContain('Wymaga naprawy: cykl');
    expect(target.textContent).toContain('Nieopublikowana');
    expect(target.textContent).toContain('Tłumaczenie jest aktualne');
    expect(target.textContent).toContain('Wymaga sprawdzenia');
    expect(target.textContent).toContain('Edytuj na stronie: angielski');
    expect(target.textContent).toContain('Otwórz pełny edytor');
    expect(target.textContent).toContain('Utwórz tłumaczenie: polski');
    expect(target.textContent).not.toContain('Create a documentation draft');
    expect(target.textContent).not.toContain('Save hierarchy metadata');
    expect(target.textContent).not.toContain('Localized address');
  });
});
