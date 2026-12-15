// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';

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
});
