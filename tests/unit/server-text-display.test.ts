// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import AdminChangePassword from '@carlinacms/sveltekit/components/admin/AdminChangePassword.svelte';
import AdminNavigation from '@carlinacms/sveltekit/components/admin/AdminNavigation.svelte';
import AdminSiteSeo from '@carlinacms/sveltekit/components/admin/AdminSiteSeo.svelte';
import AdminTheme from '@carlinacms/sveltekit/components/admin/AdminTheme.svelte';
import AdminLogin from '@carlinacms/sveltekit/components/admin/AdminLogin.svelte';
import RevisionPreview from '@carlinacms/sveltekit/components/admin/RevisionPreview.svelte';
import { actionReply, pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

const signInEmail = vi.hoisted(() =>
  vi.fn(async () => ({
    data: null,
    error: {
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password',
      status: 401,
      statusText: 'Unauthorized'
    }
  }))
);
vi.mock('@carlinacms/sveltekit/auth-client', () => ({
  authClient: {
    signIn: { email: signInEmail },
    getSession: async () => ({ data: null, error: null }),
    twoFactor: { verifyTotp: async () => ({ data: null, error: null }) }
  }
}));

const pageContent: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'Home',
  introduction: 'First line.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 1,
  seo: { title: 'Home', description: '', socialImageAlt: '' },
  updatedAt: '2026-10-12T10:00:00.000Z'
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Server text display test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: {
    heading: true,
    introduction: false,
    body: false,
    hero: false,
    seo: false,
    structuredContent: false
  }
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete page.data.interfaceLanguage;
});

describe('server text on display, in Polish', () => {
  it('translates a structured issue from a refused page save', async () => {
    vi.useFakeTimers();
    page.data.interfaceLanguage = 'pl';
    const requests = pendingFetch();
    const target = render(PageEditor, {
      page: pageContent,
      editorProfile: profile,
      isAdmin: true
    });

    const heading = target.querySelector<HTMLInputElement>('input[name="h1"]')!;
    heading.value = 'Edited heading';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(1);

    await requests[0]!.respond(
      actionReply(400, {
        success: false,
        message: 'Review the highlighted fields.',
        structuredContentIssues: [
          {
            severity: 'error',
            code: 'invalid_media_focal_point',
            path: 'structuredContent.surfaces.fixture.values.hero.focalX',
            message: 'Media focal points must be between 0 and 100.'
          }
        ]
      })
    );

    const summary = target.querySelector('.editor-issues');
    expect(summary?.textContent).toContain(
      'Punkt ogniskowy musi być w zakresie od 0 do 100.'
    );
    expect(summary?.textContent).not.toContain(
      'Media focal points must be between 0 and 100.'
    );
  });

  it('translates a search settings issue, with its language named in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminSiteSeo, {
      data: {
        siteName: 'Northstar',
        locales: [{ code: 'en', nativeName: 'English' }],
        seo: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            indexingEnabled: true,
            localizations: {
              en: {
                siteName: 'Northstar',
                titleTemplate: '{title}',
                defaultDescription: '',
                defaultSocialTitle: '',
                defaultSocialDescription: ''
              }
            }
          },
          definition: {
            indexingEditable: true,
            siteNameEditable: true,
            titleTemplateEditable: true,
            defaultDescriptionEditable: true,
            socialDefaultsEditable: true
          },
          issues: [
            {
              severity: 'error',
              path: 'indexingEnabled',
              code: 'invalid_indexing_state',
              message: 'Indexing state must be enabled or disabled.'
            },
            {
              severity: 'error',
              path: 'localizations.en',
              code: 'missing_localization',
              message: 'SEO defaults are required for en.',
              params: { language: 'en' }
            }
          ]
        },
        status: {
          canonicalPattern: 'https://example.test/{locale}/{slug}',
          robots: '/robots.txt',
          siteMap: '/sitemap.xml',
          redirects: '/admin/redirects'
        }
      }
    });

    const checks = target.querySelector('.warning-summary');
    expect(checks?.textContent).toContain(
      'Wybierz, czy wyszukiwarki mogą indeksować tę witrynę.'
    );
    expect(checks?.textContent).not.toContain(
      'Indexing state must be enabled or disabled.'
    );
    // The language code arrives as data and becomes its Polish name.
    expect(checks?.textContent).toContain(
      'Brakuje domyślnych ustawień wyszukiwarek dla języka: angielski.'
    );
    expect(checks?.textContent).not.toContain(
      'SEO defaults are required for en.'
    );
  });

  it('turns a search settings field key into its Polish label', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminSiteSeo, {
      data: {
        siteName: 'Northstar',
        locales: [{ code: 'en', nativeName: 'English' }],
        seo: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            indexingEnabled: true,
            localizations: {
              en: {
                siteName: 'Northstar',
                titleTemplate: '{title}',
                defaultDescription: '',
                defaultSocialTitle: '',
                defaultSocialDescription: ''
              }
            }
          },
          definition: {
            indexingEditable: true,
            siteNameEditable: true,
            titleTemplateEditable: true,
            defaultDescriptionEditable: true,
            socialDefaultsEditable: true
          },
          issues: [
            {
              severity: 'error',
              path: 'localizations.en.defaultDescription',
              code: 'invalid_plain_text',
              message:
                'defaultDescription must be plain text of at most 500 characters.',
              params: { label: 'defaultDescription', maximum: 500 }
            }
          ]
        },
        status: {
          canonicalPattern: 'https://example.test/{locale}/{slug}',
          robots: '/robots.txt',
          siteMap: '/sitemap.xml',
          redirects: '/admin/redirects'
        }
      }
    });

    const checks = target.querySelector('.warning-summary');
    expect(checks?.textContent).toContain(
      'Ten tekst jest zbyt długi lub zawiera znaczniki: Domyślny opis. Maksymalna liczba znaków: 500.'
    );
    expect(checks?.textContent).not.toContain('defaultDescription');
  });

  it('translates default theme token descriptions and contrast labels', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminTheme, {
      data: {
        siteName: 'Northstar',
        theme: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            values: {
              'color.background': { light: '#ffffff', dark: '#16151a' },
              'color.text': { light: '#ffffff', dark: '#f4f1f7' },
              'typography.custom-size': { shared: 16 }
            }
          },
          definition: {
            tokens: [
              {
                id: 'color.background',
                kind: 'color',
                label: 'Page background',
                description: 'Page background in light and dark presentation.',
                cssVariable: '--cms-color-background',
                editable: true,
                modes: ['light', 'dark'],
                defaultValue: { light: '#ffffff', dark: '#16151a' }
              },
              {
                id: 'color.text',
                kind: 'color',
                label: 'Body text',
                description: 'Body text in light and dark presentation.',
                cssVariable: '--cms-color-text',
                editable: true,
                modes: ['light', 'dark'],
                defaultValue: { light: '#211f25', dark: '#f4f1f7' },
                contrastWith: 'color.background',
                minimumContrast: 4.5
              },
              {
                id: 'typography.custom-size',
                kind: 'number',
                label: 'Custom size',
                description: 'A site-specific description.',
                cssVariable: '--cms-typography-custom-size',
                editable: true,
                modes: ['shared'],
                defaultValue: { shared: 16 },
                minimum: 12,
                maximum: 20,
                step: 1,
                unit: 'px'
              }
            ]
          },
          issues: [
            {
              severity: 'warning',
              path: 'values.color.text.light',
              code: 'insufficient_contrast',
              message:
                'Body text has 1.00:1 contrast against Page background in light mode; 4.5:1 is recommended.',
              params: {
                label: 'Body text',
                tokenId: 'color.text',
                ratio: 1,
                minimum: 4.5
              }
            }
          ]
        },
        revisions: []
      }
    });

    expect(target.textContent).toContain(
      'Tło strony w jasnej i ciemnej prezentacji.'
    );
    expect(target.textContent).not.toContain(
      'Page background in light and dark presentation.'
    );
    expect(target.textContent).toContain('A site-specific description.');
    expect(target.textContent).toContain(
      'Kontrast jest zbyt niski: Tekst podstawowy. Obecny współczynnik: 1:1. Zalecany współczynnik: 4,5:1.'
    );
  });

  it('translates a password length refusal from the server', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminChangePassword, {
      data: {
        siteName: 'Northstar',
        editorName: 'Editor',
        adminBrand: { name: 'Northstar' }
      },
      form: {
        message: 'Use between 12 and 128 characters.',
        code: 'auth.password_length',
        params: { minimum: 12, maximum: 128 }
      }
    });

    expect(target.querySelector('.form-status')?.textContent).toContain(
      'Użyj hasła o długości od 12 do 128 znaków.'
    );
  });

  it('translates a Better Auth sign-in error by its code', async () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminLogin, {
      data: { siteName: 'Northstar', adminBrand: { name: 'Northstar' } }
    });

    const email = target.querySelector<HTMLInputElement>('#login-email')!;
    email.value = 'editor@example.test';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    const password = target.querySelector<HTMLInputElement>('#login-password')!;
    password.value = 'correct horse battery staple';
    password.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    target
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
    flushSync();

    expect(signInEmail).toHaveBeenCalled();
    expect(target.querySelector('.form-status')?.textContent).toBe(
      'Adres e-mail lub hasło są nieprawidłowe.'
    );
  });

  it('translates default menu areas and leaves overridden ones alone', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminNavigation, {
      data: {
        siteName: 'Northstar',
        navigation: [],
        areas: [
          {
            id: 'primary',
            label: 'Main menu',
            description: 'The main menu of the website.'
          },
          {
            id: 'footer',
            label: 'Stopka witryny',
            description: 'Opis własny witryny.'
          }
        ],
        locales: [],
        primaryLocale: 'en',
        targetLocales: [],
        pageOptions: []
      }
    });

    const headings = [...target.querySelectorAll('h2')].map(
      (heading) => heading.textContent
    );
    expect(headings).toContain('Menu główne');
    expect(headings).toContain('Stopka witryny');
    expect(target.textContent).not.toContain('Main menu');
    expect(target.textContent).toContain('Główne menu witryny.');
    expect(target.textContent).toContain('Opis własny witryny.');
  });

  it('translates default revision changes and leaves site labels alone', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(RevisionPreview, {
      snapshot: pageContent,
      changes: [
        { key: 'heading', label: 'Heading' },
        { key: 'surface:promo:label', label: 'Promo label' }
      ]
    });

    const summary = target.querySelector('.revision-preview-summary');
    expect(summary?.textContent).toContain('Nagłówek strony');
    expect(summary?.textContent).toContain('Promo label');
    expect(summary?.textContent).not.toContain('Heading');
  });
});
