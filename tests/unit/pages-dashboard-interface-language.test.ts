// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import AdminDashboard from '@carlinacms/sveltekit/components/admin/AdminDashboard.svelte';
import AdminPageEditorScreen from '@carlinacms/sveltekit/components/admin/AdminPageEditorScreen.svelte';
import AdminPages from '@carlinacms/sveltekit/components/admin/AdminPages.svelte';

const mounted: Array<Record<string, unknown>> = [];
function render(
  component: Parameters<typeof mount>[0],
  props: Record<string, unknown>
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

const pageOf = (
  overrides: Record<string, unknown>
): Record<string, unknown> => ({
  id: 'page-1',
  seedKey: 'example:page',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: 'home',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'Home',
  introduction: 'Welcome.',
  bodyHtml: '<p>Welcome.</p>',
  lockVersion: 1,
  seo: { title: 'Home', description: '', socialImageAlt: '' },
  updatedAt: '2026-10-12T10:00:00.000Z',
  isLive: false,
  hasUnpublishedChanges: false,
  ...overrides
});

describe('the pages list and dashboard in Polish', () => {
  it('renders the pages list in Polish with interface language names', () => {
    page.data.interfaceLanguage = 'pl';
    const source = pageOf({ isLive: true });
    const targetPage = pageOf({
      id: 'page-2',
      locale: 'pl',
      slug: 'start',
      h1: 'Start',
      translationStatus: 'needs_review',
      sourcePageId: 'page-1'
    });
    const lonelySource = pageOf({
      id: 'page-3',
      pageGroupId: 'group-2',
      slug: 'about',
      h1: 'About'
    });
    const host = render(AdminPages, {
      data: {
        siteName: 'Test site',
        primaryLocale: 'en',
        locales: [
          { code: 'en', nativeName: 'English' },
          { code: 'pl', nativeName: 'Polski' }
        ],
        targetLocales: [{ code: 'pl', nativeName: 'Polski' }],
        targetLocale: 'pl',
        isAdmin: true,
        creatablePageKinds: [
          { kind: 'standard' },
          {
            kind: 'feature-overview',
            label: 'Feature overview',
            labels: {
              de: 'Funktionsübersicht',
              pl: 'Przegląd funkcji'
            },
            description: 'A feature layout.'
          }
        ],
        groups: [
          { id: 'group-1', pages: { en: source, pl: targetPage } },
          { id: 'group-2', pages: { en: lonelySource } }
        ]
      },
      form: undefined
    });

    expect(document.title).toBe('Strony | Edytor witryny Test site');
    expect(host.querySelector('h1')?.textContent).toBe('Strony i tłumaczenia');
    expect(host.textContent).toContain('Dodaj stronę w języku: angielski');
    expect(host.textContent).not.toContain('Add a English source page');
    expect(host.textContent).toContain('Utwórz wersję roboczą oryginału');
    expect(host.textContent).toContain('2 strony');
    expect(host.textContent).toContain('Oryginał: angielski');
    expect(host.textContent).toContain('Tłumaczenie: polski');
    expect(host.textContent).toContain('Opublikowana');
    expect(host.textContent).toContain('Nieopublikowana');
    expect(host.textContent).toContain('Tłumaczenie wymaga sprawdzenia');
    expect(host.textContent).toContain('Przetłumacz i sprawdź');
    expect(host.textContent).toContain('Brak tłumaczenia');
    expect(host.textContent).toContain('Utwórz tłumaczenie: polski');
    expect(host.textContent).toContain('Przegląd funkcji');
    expect(host.textContent).not.toContain('Feature overview');
    expect(host.textContent).not.toContain('Translate / review');
  });

  it('renders the dashboard in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const host = render(AdminDashboard, {
      data: {
        siteName: 'Test site',
        primaryLocale: 'en',
        locales: [
          { code: 'en', nativeName: 'English', status: 'active' },
          { code: 'pl', nativeName: 'Polski', status: 'active' }
        ],
        pages: [
          pageOf({ id: 'page-1', isLive: true, needsReview: false }),
          pageOf({
            id: 'page-2',
            locale: 'pl',
            slug: 'start',
            h1: 'Start',
            needsReview: true,
            sourcePageId: 'page-1'
          })
        ],
        presentation: {
          brand: {
            payload: {
              organization: { name: 'Test organisation' },
              media: {}
            }
          },
          theme: {
            definition: { tokens: ['one', 'two'] },
            issues: ['one issue']
          },
          seo: { payload: { indexingEnabled: true } },
          redirects: { active: 1, total: 3 },
          robotsPath: '/robots.txt',
          sitemapPath: '/sitemap.xml'
        },
        maintenance: { status: 'healthy', issues: [] }
      }
    });

    expect(document.title).toBe('Pulpit | Edytor witryny Test site');
    expect(host.querySelector('h1')?.textContent).toBe('Pulpit');
    expect(host.textContent).toContain('Strony we wszystkich językach');
    expect(host.textContent).toContain('Strony wymagające sprawdzenia');
    expect(host.textContent).toContain('Działający');
    expect(host.textContent).toContain('2 ustawienia do zmiany');
    expect(host.textContent).toContain(
      '1 ostrzeżenie dotyczące poprawności lub kontrastu'
    );
    expect(host.textContent).toContain('1 aktywne przekierowanie');
    expect(host.textContent).toContain('3 skonfigurowane łącznie');
    expect(host.textContent).toContain('Opublikowana');
    expect(host.textContent).toContain('Wymaga sprawdzenia');
    expect(host.textContent).toContain('Angielski · /en/home');
    expect(host.textContent).toContain('Polski · /pl/start');
    expect(host.textContent).toContain('Edytuj stronę');
    expect(host.textContent).toContain('Przetłumacz i sprawdź');
    expect(host.textContent).not.toContain('live');
  });

  it('titles the admin page editor in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const content = pageOf({
      id: 'page-1',
      slug: '',
      h1: 'Home'
    }) as unknown as PageContent;
    const profile = resolvePageEditorProfile({
      id: 'example.standard',
      moduleId: 'example',
      label: 'Standard',
      description: 'Interface language test editor.',
      appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
      fields: {
        heading: true,
        introduction: true,
        body: false,
        hero: false,
        seo: false,
        structuredContent: false
      }
    });
    const host = render(AdminPageEditorScreen, {
      data: {
        siteName: 'Test site',
        page: content,
        variants: [content],
        locales: [],
        primaryLocale: 'en',
        editableSurfaces: [],
        editorProfile: profile,
        isAdmin: false
      },
      form: undefined
    });

    expect(document.title).toBe('Edytuj: Home | Edytor witryny Test site');
    expect(host.querySelector('h1')?.textContent).toBe('Edytuj: Home');
  });
});
