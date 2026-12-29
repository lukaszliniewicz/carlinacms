// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
import RemovedMarkupNotice from '@carlinacms/sveltekit/components/admin/RemovedMarkupNotice.svelte';

// jsdom cannot measure a range, and the editor measures the selection to
// scroll it into view.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

const layout =
  '<div class="cards" data-block-id="x"><section class="card"><h3>One</h3>' +
  '<table><tr><td>A &amp; B</td></tr></table></section>' +
  '<img src="https://example.org/a.png" onerror="run()">' +
  '<img src="/\\\\evil.test/a.png"></div>';

const list = '<ul class="facts" data-block-id="f"><li>One</li></ul>';

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  flushSync();
};

describe('blocks an edit does not touch', () => {
  afterEach(() => document.body.replaceChildren());

  it('come back character for character, known to the editor or not', async () => {
    const onchange = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value: `<p class="lead" data-block-id="p">First</p>${layout}${list}`,
          onchange
        }
      })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    const preview = surface.querySelector('.editor-data-block-preview')!;
    expect(preview.querySelector('.cards .card h3')?.textContent).toBe('One');
    // The preview shows the layout without anything that loads or runs.
    expect(preview.innerHTML).not.toMatch(/onerror|example\.org|evil/u);

    surface.focus();
    surface.querySelector('p')!.firstChild!.textContent = 'First, edited';
    await settle();
    const html = onchange.mock.lastCall?.[0] as string;
    // The edited paragraph is written the editor's way, the others as loaded.
    expect(html).toBe(`<p data-block-id="p">First, edited</p>${layout}${list}`);
    await unmount(editor);
  });

  it('come back as they were without ids too, and stay out of a quote', async () => {
    const plain = (html: string) =>
      html.replace(/ data-block-id="[^"]*"/gu, '');
    const value = plain(`<p>First</p>${layout}${list}`);
    const onchange = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, { target: host, props: { value, onchange } })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    surface.focus();
    surface.querySelector('p')!.firstChild!.textContent = 'First, edited';
    await settle();
    expect(plain(onchange.mock.lastCall?.[0])).toBe(
      value.replace('First', 'First, edited')
    );

    // Everything selected and quoted: the sealed block cannot go along.
    surface.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true })
    );
    const quote = [...host.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Blockquote'
    );
    expect(quote).toBeDefined();
    quote!.click();
    await settle();
    expect(plain(onchange.mock.lastCall?.[0])).toContain(plain(layout));
    expect(onchange.mock.lastCall?.[0]).not.toContain('carlina-kept-block');
    await unmount(editor);
  });
});

describe('blocks that look alike', () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ['without ids', '', ''],
    ['with the same id', ' data-block-id="d"', ' data-block-id="d"']
  ])('each keep their own classes %s', async (_case, first, second) => {
    const plain = (html: string) =>
      html.replace(/ data-block-id="[^"]*"/gu, '');
    const twins =
      `<p class="first"${first}>Repeat</p>` +
      `<p class="second"${second}>Repeat</p>`;
    const onchange = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: { value: `<p>Other</p>${twins}`, onchange }
      })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    const loaded = host.querySelector<HTMLTextAreaElement>(
      'textarea.visually-hidden'
    )!.value;
    expect(plain(loaded)).toBe(plain(`<p>Other</p>${twins}`));

    surface.focus();
    surface.querySelector('p')!.firstChild!.textContent = 'Other, edited';
    await settle();
    expect(onchange.mock.lastCall?.[0]).toBe(
      loaded.replace('Other', 'Other, edited')
    );

    // Undoing past the edit leaves the ids, and so the classes, in place.
    for (let step = 0; step < 3; step += 1)
      surface.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })
      );
    await settle();
    expect(onchange.mock.lastCall?.[0]).toBe(loaded);
    await unmount(editor);
  });
});

describe('the removed markup notice', () => {
  afterEach(() => document.body.replaceChildren());
  const issues = [
    {
      code: 'page.block_taken_apart',
      message: 'English',
      params: { block: 'One', markup: '<div>' }
    }
  ];

  it('offers to save anyway only while a save is refused', async () => {
    const session = {
      busy: false,
      removedMarkup: [],
      markupRefusal: { request: 'publish' as const, issues },
      acceptMarkupRemoval: vi.fn(),
      dismissRemovedMarkup: vi.fn()
    };
    const target = document.createElement('div');
    document.body.append(target);
    const notice = flushSync(() =>
      mount(RemovedMarkupNotice, { target, props: { session } })
    );
    expect(target.querySelector('[role="alert"]')).not.toBeNull();
    expect(target.querySelector('li')?.textContent).toContain('“One”');
    const button = target.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Publish without this layout');
    button.click();
    expect(session.acceptMarkupRemoval).toHaveBeenCalledOnce();
    await unmount(notice);
  });

  it('lists what earlier saves removed until it is dismissed', async () => {
    const session = {
      busy: false,
      removedMarkup: issues,
      markupRefusal: null,
      acceptMarkupRemoval: vi.fn(),
      dismissRemovedMarkup: vi.fn()
    };
    const target = document.createElement('div');
    document.body.append(target);
    const notice = flushSync(() =>
      mount(RemovedMarkupNotice, { target, props: { session } })
    );
    expect(target.querySelector('[role="status"]')).not.toBeNull();
    target.querySelector('button')!.click();
    expect(session.dismissRemovedMarkup).toHaveBeenCalledOnce();
    await unmount(notice);
  });
});
