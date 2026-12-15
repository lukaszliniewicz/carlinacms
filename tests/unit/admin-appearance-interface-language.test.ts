// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminBrand from '@carlinacms/sveltekit/components/admin/AdminBrand.svelte';
import AdminTheme from '@carlinacms/sveltekit/components/admin/AdminTheme.svelte';
import AdminSiteSeo from '@carlinacms/sveltekit/components/admin/AdminSiteSeo.svelte';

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

const seoLocalization = {
  siteName: 'Northstar',
  titleTemplate: '{title} | {site}',
  defaultDescription: '',
  defaultSocialTitle: '',
  defaultSocialDescription: ''
};

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('the brand, theme and search engine screens in Polish', () => {
  it('renders the search engine settings in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminSiteSeo, {
      data: {
        siteName: 'Northstar',
        locales: [
          { code: 'en', nativeName: 'English' },
          { code: 'pl', nativeName: 'Polski' }
        ],
        seo: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            indexingEnabled: true,
            localizations: { en: seoLocalization, pl: seoLocalization }
          },
          definition: {
            indexingEditable: true,
            siteNameEditable: true,
            titleTemplateEditable: true,
            defaultDescriptionEditable: true,
            socialDefaultsEditable: true
          },
          issues: []
        },
        status: {
          canonicalPattern: 'https://example.test/{locale}/{slug}',
          robots: 'https://example.test/robots.txt',
          sitemap: 'https://example.test/sitemap.xml',
          redirects: '/admin/redirects'
        }
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Wyszukiwarki');
    expect(target.textContent).toContain('Indeksowanie przez wyszukiwarki');
    expect(target.textContent).toContain('Angielski');
    expect(target.textContent).toContain('Polski');
    expect(target.textContent).toContain('Nazwa witryny');
    expect(target.textContent).toContain('Szablon tytułu');
    expect(target.textContent).toContain(
      'Tytuł musi zawierać {title}. Możesz też użyć {site} jako nazwy witryny.'
    );
    // The site-wide defaults reuse the page panels' search and sharing words.
    expect(target.textContent).toContain('Opis w wynikach wyszukiwania');
    expect(target.textContent).toContain('Tytuł po udostępnieniu');
    expect(target.textContent).toContain('Opis po udostępnieniu');
    expect(target.textContent).toContain('Preferowany adres i pliki');
    expect(target.textContent).toContain('Wzorzec preferowanego adresu');
    expect(target.textContent).not.toContain('Site SEO');
    expect(target.textContent).not.toContain('Default sharing title');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(buttons).toContain('Zapisz ustawienia wyszukiwarek');
  });

  it('renders the theme screen in Polish and keeps definition labels', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminTheme, {
      data: {
        siteName: 'Northstar',
        revisions: [],
        theme: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            values: {
              'color.primary': { light: '#167b70', dark: '#86ddd2' },
              'shape.radius-medium': { shared: 1.25 }
            }
          },
          definition: {
            colorModes: ['light', 'dark'],
            tokens: [
              {
                id: 'color.primary',
                label: 'Primary',
                description: 'Primary colour.',
                cssVariable: '--cms-color-primary',
                editable: true,
                kind: 'color',
                modes: ['light', 'dark'],
                defaultValue: {}
              },
              {
                id: 'shape.radius-medium',
                label: 'Medium radius',
                description: 'Medium radius.',
                cssVariable: '--cms-shape-radius-medium',
                editable: false,
                kind: 'number',
                minimum: 0,
                maximum: 3,
                step: 0.05,
                unit: 'rem',
                modes: ['shared'],
                defaultValue: {}
              }
            ]
          },
          issues: []
        }
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Motyw');
    expect(target.textContent).toContain('Kolory, czcionki i kształty');
    expect(target.textContent).toContain('Podgląd');
    expect(target.textContent).toContain('Tryb jasny');
    expect(target.textContent).toContain('Tryb ciemny');
    expect(target.textContent).toContain('Kolory');
    expect(target.textContent).toContain('Kształty');
    expect(target.textContent).toContain('Oba tryby');
    // Labels equal to the engine defaults are translated by token id; the
    // fixture descriptions are the site's own words and stay as written.
    expect(target.textContent).toContain('Podstawowy kolor');
    expect(target.textContent).toContain('Średni promień');
    expect(target.textContent).toContain('Primary colour.');
    expect(target.textContent).toContain('Medium radius.');
    expect(target.textContent).toContain('#167b70');
    expect(target.textContent).toContain('Ustawiono w motywie');
    expect(target.textContent).toContain('Historia motywu zaczyna się');
    expect(target.textContent).not.toContain('Presentation tokens');
    expect(target.textContent).not.toContain('Code-owned');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(buttons).toContain('Zapisz motyw');
    expect(buttons).toContain('Przykładowa akcja');
  });

  it('renders the brand screen in Polish and translates default role labels', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminBrand, {
      data: {
        siteName: 'Northstar',
        primaryLocale: 'en',
        locales: [{ code: 'en', nativeName: 'English' }],
        brand: {
          lockVersion: 1,
          payload: {
            schemaVersion: 1,
            organization: { name: '', countryCode: '', contactType: '' },
            media: {
              'public-logo': {
                mediaId: 'media-1',
                decorative: false,
                alt: { en: '' }
              }
            }
          },
          definition: {
            editableOrganizationFields: ['name', 'countryCode', 'contactType'],
            roles: [
              {
                id: 'public-logo',
                label: 'Public logo',
                description: 'The primary logo.',
                acceptedMimeTypes: ['image/png', 'image/svg+xml'],
                minimumWidth: 64,
                minimumHeight: 32,
                localizedAlt: true,
                decorativeAllowed: true
              }
            ]
          },
          resolved: {
            media: {
              'public-logo': {
                path: '/media/logo.png',
                alt: '',
                decorative: false
              }
            }
          },
          issues: []
        }
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Marka');
    expect(target.textContent).toContain('Organizacja');
    expect(target.textContent).toContain('Kod kraju');
    expect(target.textContent).toContain('Media marki');
    // The fixture label is the engine default, so it is translated; the
    // fixture description is not the engine default and stays as written.
    expect(target.textContent).toContain('Logo publiczne');
    expect(target.textContent).not.toContain('Public logo');
    expect(target.textContent).toContain('The primary logo.');
    expect(target.textContent).toContain('Z biblioteki mediów');
    expect(target.textContent).toContain('Wybierz inny obraz');
    expect(target.textContent).toContain('PNG lub SVG');
    expect(target.textContent).toContain('Ten obraz jest dekoracyjny');
    expect(target.textContent).toContain('Opis obrazu: angielski');
    expect(target.textContent).toContain('Użyj obrazu witryny');
    expect(target.textContent).not.toContain('Alternative text');
    expect(target.textContent).not.toContain('Immutable site fallback');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(buttons).toContain('Zapisz markę');
  });
});
