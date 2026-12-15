// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';

// jsdom cannot measure a range, and the editor measures the selection.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

const settle = async (ms = 0) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  for (let round = 0; round < 4; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
  flushSync();
};

const setup = async (value: string) => {
  stubModalDialogs();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        pages: [{ id: 'r', title: 'Rooms', href: '/en/rooms' }]
      })
    )
  );
  const onchange = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const editor = flushSync(() =>
    mount(RichTextEditor, { target: host, props: { value, onchange } })
  );
  const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
  const select = async (node: Node, from: number, to = from) => {
    surface.focus();
    document.getSelection()!.setBaseAndExtent(node, from, node, to);
    document.dispatchEvent(new Event('selectionchange'));
    await settle(50);
  };
  const shortcut = async () => {
    surface.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })
    );
    await settle();
  };
  const dialog = () => host.querySelector<HTMLDialogElement>('dialog[open]');
  const radio = (name: string) =>
    [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (input) => input.parentElement?.textContent?.includes(name)
    )!;
  const fill = async (selector: string, text: string) => {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (item) => item.textContent?.trim() === name
    )!;
  const html = () => String(onchange.mock.lastCall?.[0] ?? '');
  return {
    host,
    surface,
    select,
    shortcut,
    dialog,
    radio,
    fill,
    button,
    html,
    unmount: () => unmount(editor)
  };
};

describe('links in rich text', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('adds, edits and removes a link from the keyboard', async () => {
    const editor = await setup('<p>Read the guide today.</p>');
    const text = editor.surface.querySelector('p')!.firstChild!;
    await editor.select(text, 9, 14);
    await editor.shortcut();
    expect(editor.dialog()?.textContent).toContain('Add link');
    // The selected words are the link's text, so none is asked for.
    expect(editor.host.querySelector('input[id$="-text"]')).toBeNull();
    editor.radio('Web, email or phone').click();
    await settle();
    await editor.fill('input[aria-label="Address"]', 'example.org/guide');
    editor.button('Use this link').click();
    await settle(50);
    expect(editor.dialog()).toBeNull();
    expect(editor.html()).toContain(
      '<a href="https://example.org/guide">guide</a>'
    );

    // Inside the link, the shortcut edits the whole link.
    const link = editor.surface.querySelector('a')!.firstChild!;
    await editor.select(link, 2);
    await editor.shortcut();
    expect(editor.dialog()?.textContent).toContain('Edit link');
    expect(
      editor.host.querySelector<HTMLInputElement>(
        'input[aria-label="Address"]'
      )!.value
    ).toBe('https://example.org/guide');
    editor.button('Remove link').click();
    await settle(50);
    expect(editor.html()).not.toContain('<a');
    expect(editor.html()).toContain('Read the guide today.');
    await editor.unmount();
  });

  it('links a selection that touches a link instead of editing it', async () => {
    const editor = await setup(
      '<p><a href="https://a.example">Alpha</a>beta and more.</p>'
    );
    const plain = editor.surface.querySelector('p')!.childNodes[1];
    // "beta" starts exactly where the link ends.
    await editor.select(plain, 0, 4);
    await editor.shortcut();
    expect(editor.dialog()?.textContent).toContain('Add link');
    editor.radio('Web, email or phone').click();
    await settle();
    await editor.fill('input[aria-label="Address"]', 'https://b.example');
    editor.button('Use this link').click();
    await settle(50);
    expect(editor.html()).toContain(
      '<a href="https://a.example">Alpha</a><a href="https://b.example">beta</a> and more.'
    );

    // From inside a link out into plain text, the whole selection is linked.
    const link = editor.surface.querySelector('a')!.firstChild!;
    const tail = editor.surface.querySelector('p')!.lastChild!;
    editor.surface.focus();
    document.getSelection()!.setBaseAndExtent(link, 2, tail, 4);
    document.dispatchEvent(new Event('selectionchange'));
    await settle(50);
    await editor.shortcut();
    // It starts from the link it touches, and applies to all of it.
    expect(editor.dialog()?.textContent).toContain('Edit link');
    editor.button('Use this link').click();
    await settle(50);
    expect(editor.html()).toContain(
      '<a href="https://a.example">Alphabeta and</a> more.'
    );
    await editor.unmount();
  });

  it('keeps a click on a link in the editor from leaving the page', async () => {
    const editor = await setup('<p>See <a href="/en/about">about</a>.</p>');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    editor.surface.querySelector('a')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await editor.unmount();
  });

  it('offers no link inside a code block', async () => {
    const editor = await setup('<pre><code>npm install</code></pre>');
    const text = editor.surface.querySelector('code')!.firstChild!;
    await editor.select(text, 0, 3);
    await editor.shortcut();
    expect(editor.dialog()).toBeNull();
    await editor.unmount();
  });

  it('inserts a link with its own text where nothing is selected', async () => {
    const editor = await setup('<p>See the list.</p>');
    const text = editor.surface.querySelector('p')!.firstChild!;
    await editor.select(text, 4);
    await editor.shortcut();
    await editor.fill('input[id$="-text"]', 'our rooms');
    const select = editor.host.querySelector('select')!;
    select.value = '/en/rooms';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    editor.button('Use this link').click();
    await settle(50);
    expect(editor.html()).toContain(
      'See <a href="/en/rooms">our rooms</a>the list.'
    );
    await editor.unmount();
  });
});

describe('language marks in rich text', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const choose = async (
    editor: Awaited<ReturnType<typeof setup>>,
    value: string
  ) => {
    const select = editor.dialog()!.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  };

  it('marks, edits and removes the language of selected words', async () => {
    const editor = await setup('<p>Read the guide today.</p>');
    const text = editor.surface.querySelector('p')!.firstChild!;
    await editor.select(text, 9, 14);
    editor.button('Mark language change').click();
    await settle();
    expect(editor.dialog()?.textContent).toContain(
      'Language of the selected words'
    );
    await choose(editor, 'fr');
    editor.button('Mark language').click();
    await settle(50);
    expect(editor.dialog()).toBeNull();
    expect(editor.html()).toContain('<span lang="fr">guide</span>');

    // At a caret inside the marked words, the dialog edits the whole mark.
    const marked = editor.surface.querySelector('span[lang]')!.firstChild!;
    await editor.select(marked, 2);
    editor.button('Mark language change').click();
    await settle();
    expect(editor.dialog()!.querySelector('select')!.value).toBe('fr');
    editor.button('Remove language mark').click();
    await settle(50);
    expect(editor.html()).not.toContain('lang=');
    expect(editor.html()).toContain('Read the guide today.');
    await editor.unmount();
  });

  it('takes any language code and writes it in its standard form', async () => {
    const editor = await setup('<p>Say salaam twice.</p>');
    const text = editor.surface.querySelector('p')!.firstChild!;
    await editor.select(text, 4, 10);
    editor.button('Mark language change').click();
    await settle();
    await choose(editor, '');
    await editor.fill('input[id$="-code"]', 'not a code!');
    editor.button('Mark language').click();
    await settle();
    expect(editor.dialog()?.textContent).toContain(
      'This is not a language code.'
    );
    await editor.fill('input[id$="-code"]', 'AR-latn');
    editor.button('Mark language').click();
    await settle(50);
    expect(editor.html()).toContain('<span lang="ar-Latn">salaam</span>');
    await editor.unmount();
  });
});
