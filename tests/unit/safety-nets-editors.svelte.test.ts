// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import AdminRevisions from '@carlinacms/sveltekit/components/admin/AdminRevisions.svelte';
import RevisionPreview from '@carlinacms/sveltekit/components/admin/RevisionPreview.svelte';
import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';
import { testSurface } from '../support/editable/surface';

// jsdom cannot measure a range, and the editor measures the selection.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

const settle = async () => {
  for (let round = 0; round < 6; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
  flushSync();
};

const buttonNamed = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find(
    (button) =>
      button.textContent?.replace(/\s+/g, ' ').trim() === name ||
      button.getAttribute('aria-label') === name
  );

describe('rich text safety nets', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('removes a block with an offer to take it back', async () => {
    const onblockremove = vi.fn();
    const confirm = vi.spyOn(window, 'confirm');
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value: '<p>Keep this.</p><p>Remove this.</p>',
          variant: 'inline',
          onblockremove
        }
      })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    // The block toolbar follows the pointer to a block.
    const second = surface.querySelectorAll('p')[1];
    second.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();

    buttonNamed(host, 'More actions for Paragraph')!.click();
    await settle();
    buttonNamed(host, 'Delete')!.click();
    await settle();
    expect(confirm).not.toHaveBeenCalled();
    expect(surface.textContent).toBe('Keep this.');
    expect(onblockremove).toHaveBeenCalledWith(
      'Paragraph block removed.',
      expect.any(Function)
    );

    onblockremove.mock.calls[0][1]();
    await settle();
    expect(surface.textContent).toBe('Keep this.Remove this.');
    await unmount(editor);
  });

  it('takes a block back even after its editor has gone', async () => {
    const onblockremove = vi.fn();
    const onchange = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const editor = flushSync(() =>
      mount(RichTextEditor, {
        target: host,
        props: {
          value: '<p>Keep this.</p><p>Remove this.</p>',
          variant: 'inline',
          onblockremove,
          onchange
        }
      })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    surface
      .querySelectorAll('p')[1]
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();
    buttonNamed(host, 'More actions for Paragraph')!.click();
    await settle();
    buttonNamed(host, 'Delete')!.click();
    await settle();
    const after = onchange.mock.calls.at(-1)![0] as string;
    expect(after).toContain('Keep this.');
    expect(after).not.toContain('Remove this.');

    // As when the fields panel holding the editor closes.
    await unmount(editor);
    onblockremove.mock.calls[0][1]();
    expect(onchange).toHaveBeenLastCalledWith(
      expect.stringContaining('Remove this.')
    );
  });

  it('shows its content without editing it while read-only', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const props = $state({
      value: '<p>Read me.</p>',
      variant: 'inline' as const,
      readonly: false
    });
    const editor = flushSync(() =>
      mount(RichTextEditor, { target: host, props })
    );
    const surface = host.querySelector<HTMLElement>('.ProseMirror')!;
    expect(surface.getAttribute('contenteditable')).toBe('true');

    props.readonly = true;
    await settle();
    expect(surface.getAttribute('contenteditable')).toBe('false');
    surface
      .querySelector('p')!
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();
    expect(host.querySelector('.inline-block-toolbar')).toBeNull();

    props.readonly = false;
    await settle();
    expect(surface.getAttribute('contenteditable')).toBe('true');
    expect(surface.textContent).toBe('Read me.');
    await unmount(editor);
  });
});

const snapshot: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  eyebrow: 'Calm',
  h1: 'An older heading',
  introduction: 'Then.',
  bodyHtml: '<p>Old body.</p>',
  lockVersion: 1,
  seo: { title: 'Older title', description: '', socialImageAlt: '' },
  updatedAt: '2026-12-01T09:00:00.000Z',
  structuredContent: {
    formatVersion: 1,
    surfaces: {
      'test.surface': {
        schemaVersion: 1,
        values: {
          label: 'Calm collaboration',
          note: '',
          link: { href: '/en/features', label: 'Explore' },
          cards: [{ id: 'one', title: 'First' }]
        },
        visibility: { note: false }
      }
    }
  }
};

describe('revision preview', () => {
  afterEach(() => document.body.replaceChildren());

  it('reads a version with its changes marked, labelled from its surfaces', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = flushSync(() =>
      mount(RevisionPreview, {
        target: host,
        props: {
          snapshot,
          changes: [
            { key: 'heading', label: 'Heading' },
            { key: 'surface:test.surface:link', label: 'Link' }
          ],
          surfaces: [testSurface]
        }
      })
    );
    const text = host.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('Changed in this version: Heading and Link');
    expect(host.querySelector('h3')?.textContent).toContain('Changed');
    expect(text).toContain('Explore → /en/features');
    expect(text).toContain('Hidden on the page');
    expect(text).toContain('Older title');
    expect(host.querySelectorAll('.revision-preview-changed')).toHaveLength(2);
    void unmount(view);
  });

  it('shows markup in a text field as text', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const hostile = '<img src="x" onerror="window.__previewed = true">';
    const values = snapshot.structuredContent!.surfaces['test.surface'].values;
    for (const surfaces of [[testSurface], []]) {
      const view = flushSync(() =>
        mount(RevisionPreview, {
          target: host,
          props: {
            snapshot: {
              ...snapshot,
              structuredContent: {
                formatVersion: 1,
                surfaces: {
                  'test.surface': {
                    schemaVersion: 1,
                    values: { ...values, label: hostile }
                  }
                }
              }
            },
            surfaces
          }
        })
      );
      expect(host.querySelector('dd img')).toBeNull();
      // A defined text field shows what was typed; without a definition the
      // markup is read as text.
      if (surfaces.length) expect(host.textContent).toContain(hostile);
      void unmount(view);
    }
  });

  it('falls back to readable keys without definitions', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = flushSync(() =>
      mount(RevisionPreview, { target: host, props: { snapshot } })
    );
    expect(host.textContent).toContain('Test surface');
    expect(host.textContent).toContain('Cards');
    void unmount(view);
  });

  it('reads markup without a definition as text', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const values = snapshot.structuredContent!.surfaces['test.surface'].values;
    const view = flushSync(() =>
      mount(RevisionPreview, {
        target: host,
        props: {
          snapshot: {
            ...snapshot,
            structuredContent: {
              formatVersion: 1,
              surfaces: {
                'test.surface': {
                  schemaVersion: 1,
                  values: { ...values, story: '<p>Built in <b>1936</b>.</p>' }
                }
              }
            }
          }
        }
      })
    );
    expect(host.textContent).toContain('Built in 1936.');
    expect(host.querySelector('dd b')).toBeNull();
    void unmount(view);
  });
});

describe('admin revisions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('asks before restoring a revision as the draft', async () => {
    stubModalDialogs();
    const host = document.createElement('div');
    document.body.append(host);
    const view = flushSync(() =>
      mount(AdminRevisions, {
        target: host,
        props: {
          data: {
            siteName: 'Example',
            canRestore: true,
            page: {
              id: 'page-1',
              h1: 'Home',
              locale: 'en',
              slug: '',
              lockVersion: 4
            },
            revisions: [
              {
                id: 'rev-2',
                number: 2,
                createdAt: '2026-12-09T09:00:00.000Z',
                heading: 'Home',
                createdByName: 'Ada Editor',
                changes: [{ key: 'heading', label: 'Heading' }]
              }
            ]
          }
        }
      })
    );
    expect(host.textContent).toContain('Ada Editor');
    expect(host.textContent).toContain('Changed: Heading');
    // No restore form until the administrator asks for one.
    expect(document.querySelector('form[action="?/restore"]')).toBeNull();

    buttonNamed(host, 'Restore as draft')!.click();
    await settle();
    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog.getAttribute('aria-label')).toBe('Restore version 2?');
    const form = dialog.querySelector<HTMLFormElement>(
      'form[action="?/restore"]'
    )!;
    expect(new FormData(form).get('revisionId')).toBe('rev-2');
    expect(new FormData(form).get('lockVersion')).toBe('4');

    buttonNamed(dialog, 'Cancel')!.click();
    await settle();
    expect(document.querySelector('dialog[open]')).toBeNull();
    await unmount(view);
  });

  it('hides the restore controls from an editor who may read the history', async () => {
    stubModalDialogs();
    const host = document.createElement('div');
    document.body.append(host);
    const view = flushSync(() =>
      mount(AdminRevisions, {
        target: host,
        props: {
          data: {
            siteName: 'Example',
            canRestore: false,
            page: {
              id: 'page-1',
              h1: 'Home',
              locale: 'en',
              slug: '',
              lockVersion: 4
            },
            revisions: [
              {
                id: 'rev-2',
                number: 2,
                createdAt: '2026-12-09T09:00:00.000Z',
                heading: 'Home',
                createdByName: 'Ada Editor',
                changes: []
              }
            ]
          }
        }
      })
    );
    // The history is readable, but nothing offers a restore.
    expect(host.textContent).toContain('Ada Editor');
    expect(buttonNamed(host, 'Restore as draft')).toBeUndefined();
    expect(document.querySelector('form[action="?/restore"]')).toBeNull();
    await unmount(view);
  });
});
