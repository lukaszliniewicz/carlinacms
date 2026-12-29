// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';

// jsdom cannot measure a range, and the editor measures the selection to
// scroll it into view.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

describe('rich text editor change reports', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('reports content edits, not a selection that only moved', async () => {
    const onchange = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value: '<p>First paragraph</p><p>Second paragraph</p>',
          onchange
        }
      })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    expect(surface).not.toBeNull();
    const input = vi.fn();
    host.addEventListener('input', input);

    // Moving the caret, as a click does, changes only the selection.
    surface.focus();
    const text = surface.querySelectorAll('p')[1].firstChild!;
    document.getSelection()!.collapse(text, 3);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(onchange).not.toHaveBeenCalled();
    expect(input).not.toHaveBeenCalled();

    // Typing changes the content.
    text.textContent = 'Second paragraph, edited';
    await new Promise((resolve) => setTimeout(resolve, 50));
    flushSync();
    expect(onchange).toHaveBeenCalled();
    expect(onchange.mock.lastCall?.[0]).toContain('Second paragraph, edited');
    await unmount(editor);
  });

  it('marks the block under the pointer without drawing it again', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value: '<p>First paragraph</p><p>Second paragraph</p>',
          variant: 'inline'
        }
      })
    );
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      flushSync();
    };
    const blocks = () => [
      ...host.querySelectorAll<HTMLElement>('.editor-content-block')
    ];
    const marked = () =>
      blocks().map((block) => block.classList.contains('is-active'));
    await settle();
    const before = blocks();

    before[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();
    expect(marked()).toEqual([false, true]);
    before[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();
    expect(marked()).toEqual([true, false]);

    // Drawn again, a block would be a new element.
    expect(blocks()[0]).toBe(before[0]);
    expect(blocks()[1]).toBe(before[1]);
    await unmount(editor);
  });

  it('updates a block opened by a double-click on its lower half', async () => {
    stubModalDialogs();
    const host = document.createElement('div');
    document.body.append(host);
    const onchange = vi.fn();
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value:
            '<p>Before</p><aside class="content-highlight accent-blue" data-content-block="highlight" data-accent="blue" data-heading="Heading" data-text="Text" data-block-id="note"><h2>Heading</h2><p>Text</p></aside><p>After</p>',
          onchange
        }
      })
    );
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      flushSync();
    };
    await settle();
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    const blocks = () => surface.querySelectorAll('[data-content-block]');
    expect(blocks()).toHaveLength(1);
    const block = blocks()[0] as HTMLElement;

    // For a point on the lower half of a block that holds no text, a browser
    // reports the caret position after the block. ProseMirror listens to that
    // here only if the block does not drag, because jsdom poses as Safari, and
    // if the click lies below the block's top, which jsdom puts at zero.
    block.draggable = false;
    Object.defineProperties(document, {
      elementFromPoint: { configurable: true, value: () => block },
      caretPositionFromPoint: {
        configurable: true,
        value: () => ({
          offsetNode: surface,
          offset: [...surface.childNodes].indexOf(block) + 1
        })
      }
    });
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'elementFromPoint');
      Reflect.deleteProperty(document, 'caretPositionFromPoint');
    });
    for (const type of ['mousedown', 'mouseup'])
      block.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          detail: 2,
          clientY: 10
        })
      );
    await settle();

    const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
    expect(dialog).not.toBeNull();
    const heading =
      dialog.querySelector<HTMLInputElement>('#highlight-heading')!;
    expect(heading.value).toBe('Heading');
    heading.value = 'New heading';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    [...dialog.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Place highlight'))!
      .click();
    await settle();

    expect(blocks()).toHaveLength(1);
    const saved = onchange.mock.lastCall?.[0] as string;
    expect(saved.match(/data-content-block="highlight"/gu)).toHaveLength(1);
    expect(saved).toContain('New heading');
    expect(saved).toContain('data-block-id="note"');
    await unmount(editor);
  });
});
