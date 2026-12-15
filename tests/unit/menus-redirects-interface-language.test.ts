// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminNavigation from '@carlinacms/sveltekit/components/admin/AdminNavigation.svelte';
import AdminRedirects from '@carlinacms/sveltekit/components/admin/AdminRedirects.svelte';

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

describe('the menus and redirects screens in Polish', () => {
  it('renders the menus screen in Polish and keeps site words as given', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminNavigation, {
      data: {
        siteName: 'Example',
        navigation: [
          {
            id: 'item-home-en',
            translationGroupId: 'group-home',
            locale: 'en',
            area: 'header',
            label: 'Home',
            href: '/en/',
            order: 1,
            lockVersion: 2
          },
          {
            id: 'item-about-en',
            translationGroupId: 'group-about',
            locale: 'en',
            area: 'header',
            label: 'About',
            href: '/en/about/',
            order: 2,
            lockVersion: 1
          },
          {
            id: 'item-about-pl',
            translationGroupId: 'group-about',
            locale: 'pl',
            area: 'header',
            label: 'O nas',
            href: '/pl/o-nas/',
            order: 2,
            lockVersion: 3
          }
        ],
        areas: [
          {
            id: 'header',
            label: 'Header',
            description: 'Main menu',
            maxItems: 5
          }
        ],
        locales: [
          { code: 'en', nativeName: 'English' },
          { code: 'pl', nativeName: 'Polski' },
          { code: 'de', nativeName: 'Deutsch' },
          { code: 'xx', nativeName: 'Unknown tongue' }
        ],
        primaryLocale: 'en',
        targetLocales: [
          { code: 'pl', nativeName: 'Polski' },
          { code: 'de', nativeName: 'Deutsch' },
          { code: 'xx', nativeName: 'Unknown tongue' }
        ],
        targetLocale: 'pl',
        pageOptions: [
          { id: 'page-en', locale: 'en', label: 'About', href: '/en/about/' },
          { id: 'page-pl', locale: 'pl', label: 'O nas', href: '/pl/o-nas/' }
        ]
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Menu');
    expect(target.textContent).toContain('Struktura');
    expect(target.textContent).toContain('Dodaj opublikowaną stronę');
    // Menu area label and description are the site's words, shown as given.
    expect(target.textContent).toContain('Header');
    expect(target.textContent).toContain('Main menu');
    expect(target.textContent).toContain('Maksimum: 5');
    // Languages are named in Polish; xx falls back to the site's name.
    expect(target.textContent).toContain('Oryginał: angielski');
    expect(target.textContent).toContain('Tłumaczenie: polski');
    const selector = target.querySelector<HTMLSelectElement>(
      '.target-locale-selector select'
    )!;
    expect([...selector.options].map((option) => option.textContent)).toEqual([
      'Polski (pl)',
      'Niemiecki (de)',
      'Unknown tongue (xx)'
    ]);
    expect(target.textContent).toContain('Język tłumaczenia');
    expect(target.textContent).toContain('Tekst linku');
    expect(target.textContent).toContain('Cel linku');
    expect(
      target
        .querySelector('button[aria-label="Zapisz: Home"]')
        ?.getAttribute('aria-label')
    ).toBe('Zapisz: Home');
    expect(target.textContent).toContain('Przesuń w górę: Home');
    expect(target.textContent).toContain('Przesuń w dół: Home');
    expect(target.textContent).toContain('Usuń: Home');
    // The missing Polish version gets translation fields; page titles stay.
    expect(target.textContent).toContain('Tekst linku w tłumaczeniu');
    expect(target.textContent).toContain('Cel linku w tłumaczeniu');
    expect(target.textContent).toContain('Użyj opublikowanej strony');
    expect(target.textContent).toContain('Wybierz stronę…');
    expect(target.textContent).toContain('Utwórz link w tłumaczeniu');
    expect(target.textContent).toContain('Nowy tekst linku w oryginale');
    expect(target.textContent).toContain('Dodaj link w oryginale');
    expect(target.textContent).not.toContain('Website navigation');
    expect(target.textContent).not.toContain('Target language');
    expect(target.textContent).not.toContain('Localized');
  });

  it('renders the redirects screen in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminRedirects, {
      data: {
        siteName: 'Example',
        redirects: [
          {
            id: 'redirect-1',
            fromPath: '/en/old/',
            toPath: '/en/new/',
            statusCode: 308,
            active: true,
            lockVersion: 1
          },
          {
            id: 'redirect-2',
            fromPath: '/en/gone/',
            toPath: '/en/home/',
            statusCode: 301,
            active: false,
            lockVersion: 4
          }
        ]
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Przekierowania');
    expect(target.textContent).toContain('Wyłączone przekierowania');
    expect(target.querySelector('h2')?.textContent).toBe(
      'Dodaj przekierowanie'
    );
    expect(target.textContent).toContain('Stary adres');
    expect(target.textContent).toContain('Nowy adres');
    expect(target.textContent).toContain('Status');
    expect(target.textContent).toContain('Aktywne');
    expect(
      target.querySelector<HTMLInputElement>('input[name="fromPath"]')
        ?.placeholder
    ).toBe('/język/stary-adres');
    expect(target.textContent).toContain('Stałe (308)');
    expect(target.textContent).toContain('Stałe (301)');
    expect(target.textContent).toContain('Istniejące przekierowania');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.trim()
    );
    expect(buttons).toContain('Zapisz');
    expect(buttons).toContain('Dezaktywuj');
    expect(buttons).toContain('Aktywuj');
    expect(target.textContent).not.toContain('Old path');
    expect(target.textContent).not.toContain('308 permanent');
    expect(target.textContent).not.toContain('Mappings');
  });
});
