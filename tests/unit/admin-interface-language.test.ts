// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { page } from '$app/state';
import AdminShell from '@carlinacms/sveltekit/components/admin/AdminShell.svelte';
import FrontendEditorLauncher from '@carlinacms/sveltekit/components/FrontendEditorLauncher.svelte';
import { createAdminNavigation } from '@carlinacms/sveltekit/admin/profile';

const children = createRawSnippet(() => ({ render: () => '<p>Body</p>' }));

const renderShell = () => {
  const host = document.createElement('div');
  document.body.append(host);
  const shell = flushSync(() =>
    mount(AdminShell, {
      target: host,
      props: {
        user: { name: 'Ada' },
        isAdmin: true,
        navigation: createAdminNavigation(),
        moduleNavigation: [
          { id: 'booking.rooms', label: 'Rooms', href: '/admin/rooms' }
        ],
        brand: { name: 'Northstar' },
        children
      }
    })
  );
  return { host, unmount: () => unmount(shell) };
};

describe('the admin in the interface language', () => {
  afterEach(() => {
    page.data = {};
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('names the engine menu in Polish and keeps module labels as given', async () => {
    page.data = { interfaceLanguage: 'pl' };
    const shell = renderShell();
    const frame = shell.host.querySelector('.admin-frame')!;
    expect(frame.getAttribute('lang')).toBe('pl');
    const menu = shell.host.querySelector('nav')!;
    expect(menu.getAttribute('aria-label')).toBe('Menu edytora');
    expect(menu.textContent).toContain('Strony');
    expect(menu.textContent).toContain('Biblioteka mediów');
    expect(menu.textContent).toContain('Rooms');
    expect(shell.host.textContent).toContain('Wyloguj się');
    expect(shell.host.textContent).toContain('Edytor witryny Northstar');
    await shell.unmount();
  });

  it('saves a new interface language and applies it in place', async () => {
    page.data = { interfaceLanguage: 'en' };
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const shell = renderShell();
    const select = shell.host.querySelector<HTMLSelectElement>(
      '.interface-language select'
    )!;
    expect([...select.options].map((option) => option.text)).toEqual([
      'English',
      'Polski',
      'Deutsch'
    ]);
    // Once enhanced, the form changes language without a submit button.
    await tick();
    expect(shell.host.querySelector('.interface-language button')).toBeNull();
    select.value = 'de';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('de'));
    expect(fetch).toHaveBeenCalledWith(
      '/api/interface-language',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ language: 'de' })
      })
    );
    await shell.unmount();
  });
});

describe('the public-page editor launcher', () => {
  afterEach(() => {
    page.data = {};
    document.body.replaceChildren();
  });

  it('speaks the interface language unless the site words it', async () => {
    page.data = { interfaceLanguage: 'pl' };
    const host = document.createElement('div');
    document.body.append(host);
    const launcher = flushSync(() =>
      mount(FrontendEditorLauncher, {
        target: host,
        props: { user: { id: 'u1' }, currentPath: '/pl/o-nas' }
      })
    );
    const aside = host.querySelector('aside')!;
    expect(aside.getAttribute('aria-label')).toBe('Edycja witryny');
    expect(aside.getAttribute('lang')).toBe('pl');
    expect(aside.textContent).toContain('Edytuj tę stronę');
    expect(aside.textContent).toContain('Otwórz edytor');
    await unmount(launcher);

    const worded = flushSync(() =>
      mount(FrontendEditorLauncher, {
        target: host,
        props: {
          user: { id: 'u1' },
          currentPath: '/pl/o-nas',
          editLabel: 'Popraw tekst'
        }
      })
    );
    expect(host.textContent).toContain('Popraw tekst');
    expect(host.querySelector('aside')!.hasAttribute('lang')).toBe(false);
    await unmount(worded);
  });
});
