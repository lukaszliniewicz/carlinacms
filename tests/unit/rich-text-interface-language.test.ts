// @vitest-environment jsdom
import { page } from '$app/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import ElementPalette from '@carlinacms/sveltekit/components/admin/ElementPalette.svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
import { standardPaletteElements } from '@carlinacms/sveltekit/editor/block-catalog';
import { stubModalDialogs } from '../support/editable/dialog-stub';

// jsdom cannot measure a range, and the editor measures the selection.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

const settle = async () => {
  for (let round = 0; round < 4; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
  flushSync();
};

describe('the rich text interface in Polish', () => {
  afterEach(() => {
    page.data = {};
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('renders the editor toolbar in Polish with lang set', async () => {
    page.data.interfaceLanguage = 'pl';
    stubModalDialogs();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: { value: '<p>Hello world.</p>', onchange: vi.fn() }
      })
    );
    await settle();

    const chrome = host.querySelector('.block-editor-chrome')!;
    expect(chrome.getAttribute('lang')).toBe('pl');
    const toolbar = host.querySelector('.block-editor-toolbar')!;
    expect(toolbar.getAttribute('aria-label')).toBe(
      'Kontrolki bloków i tekstu'
    );
    expect(host.textContent).toContain('Dodaj blok');
    expect(host.textContent).toContain('Akapit');
    expect(
      [...host.querySelectorAll('button')].some(
        (button) =>
          button.getAttribute('aria-label') === null &&
          button.textContent?.includes('Oznacz zmianę języka')
      )
    ).toBe(true);
    await unmount(editor);
  });

  it('renders the block palette in Polish, keeping managed labels', async () => {
    page.data.interfaceLanguage = 'pl';
    const host = document.createElement('div');
    document.body.append(host);
    const palette = flushSync(() =>
      mount(ElementPalette, {
        target: host,
        props: {
          open: true,
          elements: [
            ...standardPaletteElements,
            {
              kind: 'managed:team-directory' as const,
              blockKind: 'team-directory',
              label: 'Team directory',
              description: 'Managed people',
              category: 'Managed' as const
            },
            {
              kind: 'data:call-to-action' as const,
              blockKind: 'call-to-action',
              label: 'Call to action',
              labels: { pl: 'Wezwanie do działania' },
              description: 'A short invitation.',
              category: 'Feature' as const
            }
          ],
          scopes: ['single', 'source', 'target', 'both'],
          onclose: vi.fn(),
          onpick: vi.fn()
        }
      })
    );

    const aside = host.querySelector('aside.element-palette')!;
    expect(aside.getAttribute('lang')).toBe('pl');
    expect(aside.getAttribute('aria-label')).toBe('Dodaj blok');
    expect(host.textContent).toContain('Zamknij listę bloków');
    expect(host.textContent).toContain('Tekst');
    expect(host.textContent).toContain('Akapit');
    expect(host.textContent).toContain('Zwykły tekst główny.');
    expect(host.textContent).toContain('Automatyczne');
    expect(host.textContent).toContain('Team directory');
    // A data block shows its label in the interface language.
    expect(host.textContent).toContain('Wezwanie do działania');
    expect(host.textContent).not.toContain('Call to action');
    // Placement scopes use the glossary words, never source/target.
    expect(host.textContent).toContain('Oryginał');
    expect(host.textContent).toContain('Tłumaczenie');
    expect(host.textContent).toContain('Obie strony');
    await unmount(palette);
  });
});
