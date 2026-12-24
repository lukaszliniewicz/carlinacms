// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SiteHeader from '../../packages/cms-cli/template/site/src/lib/site/components/SiteHeader.svelte';

vi.mock('#lib/site/locale-cookie.ts', () => ({ rememberLocale: vi.fn() }));

const locales = [
  { code: 'en', nativeName: 'English', status: 'active' as const },
  { code: 'pl', nativeName: 'Polski', status: 'active' as const },
  { code: 'de', nativeName: 'Deutsch', status: 'active' as const },
  { code: 'fr', nativeName: 'Français', status: 'draft' as const }
];

describe('the starter header', () => {
  afterEach(() => document.body.replaceChildren());

  it('links only to languages that have something to open', async () => {
    const header = flushSync(() =>
      mount(SiteHeader, {
        target: document.body,
        props: {
          locale: 'en',
          navigation: [],
          locales,
          homeLocales: ['pl'],
          currentPath: '/en',
          brand: { name: 'Example' }
        }
      })
    );
    const links = () =>
      [...document.querySelectorAll('a[hreflang]')].map((link) => [
        link.textContent?.trim(),
        link.getAttribute('href')
      ]);
    expect(links()).toEqual([['Polski', '/pl']]);
    await unmount(header);
  });
});
