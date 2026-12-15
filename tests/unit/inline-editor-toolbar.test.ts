// @vitest-environment jsdom
import { page } from '$app/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import InlineEditorToolbar from '@carlinacms/sveltekit/components/InlineEditorToolbar.svelte';

describe('inline editor toolbar', () => {
  afterEach(() => {
    page.data = {};
    document.body.replaceChildren();
  });

  it('renders in German with a German lang attribute', async () => {
    page.data.interfaceLanguage = 'de';
    const target = document.createElement('div');
    document.body.append(target);
    const toolbar = flushSync(() =>
      mount(InlineEditorToolbar, {
        target,
        props: {
          locale: 'en',
          status: 'dirty',
          exitHref: '/en/hello',
          fullEditorHref: '/admin/edit/en/hello',
          isAdmin: true,
          onsave: vi.fn(),
          onpublish: vi.fn()
        }
      })
    );

    const aside = target.querySelector('aside')!;
    expect(aside.getAttribute('lang')).toBe('de');
    expect(aside.getAttribute('aria-label')).toBe('Bearbeitungsleiste');
    expect(aside.textContent).toContain('Bearbeitung: Englisch');
    expect(aside.textContent).toContain('Ungespeicherte Änderungen');
    expect(aside.textContent).toContain('Entwurf speichern');
    expect(aside.textContent).toContain('Veröffentlichen');
    expect(aside.textContent).toContain('Vollständiger Editor');
    await unmount(toolbar);
  });

  it('names the content language in English by default', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const toolbar = flushSync(() =>
      mount(InlineEditorToolbar, {
        target,
        props: {
          locale: 'pl',
          status: 'idle',
          exitHref: '/pl/hello',
          fullEditorHref: '/admin/edit/pl/hello',
          isAdmin: false,
          onsave: vi.fn(),
          onpublish: vi.fn()
        }
      })
    );

    const aside = target.querySelector('aside')!;
    expect(aside.getAttribute('lang')).toBe('en');
    expect(aside.textContent).toContain('Editing: Polish');
    expect(aside.textContent).toContain('Draft editing');
    expect(aside.textContent).toContain('Save draft');
    await unmount(toolbar);
  });
});
