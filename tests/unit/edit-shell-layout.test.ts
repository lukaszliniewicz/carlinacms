// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import LayoutShellHarness from '../support/editable/LayoutShellHarness.svelte';
import { layoutSurface } from '../support/editable/surface';
import { pendingFetch } from '../helpers/pending-fetch';

const values = {
  layout: 'wide',
  story: '<p>Built in 1936.</p>',
  facts: [
    { id: 'guests', value: '12' },
    { id: 'rooms', value: '4' }
  ],
  slides: [
    { id: 'garden', caption: 'Garden' },
    { id: 'porch', caption: 'Porch' }
  ]
};

const page: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'A house above the valley.',
  introduction: 'For twelve guests.',
  bodyHtml: '',
  lockVersion: 3,
  seo: { title: 'Home', description: 'Home page', socialImageAlt: '' },
  updatedAt: '2026-12-10T10:00:00.000Z',
  structuredContent: {
    formatVersion: 1,
    surfaces: { 'test.layout': { schemaVersion: 1, values } }
  }
};

const profile = resolvePageEditorProfile({
  id: 'test.standard',
  moduleId: 'test',
  label: 'Standard',
  description: 'Site layout test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, seo: false }
});

async function renderShell(withStory = false) {
  pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(LayoutShellHarness, {
      target,
      props: {
        data: {
          page,
          locale: 'en',
          editMode: true,
          isAdmin: true,
          editableSurfaces: [layoutSurface],
          editorProfile: profile
        },
        values,
        withStory
      }
    })
  );
  // Placement settles once every primitive has mounted.
  await tick();
  await tick();
  flushSync();
  const click = (label: string) => {
    const button = [...target.querySelectorAll('button')].find(
      (candidate) =>
        candidate.textContent?.trim() === label ||
        candidate.getAttribute('aria-label') === label
    );
    if (!button) throw new Error(`No "${label}" button.`);
    button.click();
    flushSync();
  };
  const texts = (selector: string) =>
    [...target.querySelectorAll(selector)].map((element) =>
      element.textContent?.trim()
    );
  return { target, view, click, texts };
}

describe('edit shell around a site layout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('edits a page field inside a surface when the primitive says `page`', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shell = await renderShell();

    const heading = shell.target.querySelector<HTMLElement>(
      'h1 [role="textbox"]'
    );
    expect(heading?.getAttribute('aria-label')).toBe('Page heading');
    heading!.textContent = 'A house in the hills.';
    heading!.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(shell.texts('.echo')).toEqual(['A house in the hills.']);

    // Without `page`, the surface's missing field stays read-only, and the
    // developer is told why, once.
    expect(
      shell.target.querySelector('.misaddressed [role="textbox"]')
    ).toBeNull();
    expect(shell.texts('.misaddressed')).toEqual(['For twelve guests.']);
    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(
      messages.filter((message) => message.includes('"introduction"'))
    ).toHaveLength(1);
    expect(messages.join('\n')).toContain('add `page` to the primitive');

    // A public value of another shape than the field's stays public.
    expect(shell.texts('.hero-variant')).toEqual(['split']);
    expect(messages.join('\n')).toContain('EditableValue for "hero"');
    await unmount(shell.view);
  });

  it('gives a fixed list no item controls', async () => {
    const shell = await renderShell();

    expect(
      shell.target.querySelectorAll('.fact [role="textbox"]')
    ).toHaveLength(2);
    expect(
      shell.target.querySelector('.fact .cms-edit-item-controls')
    ).toBeNull();
    expect(
      shell.target.querySelector('.facts .cms-edit-collection-add')
    ).toBeNull();
    expect(
      shell.target.querySelectorAll('.slide .cms-edit-item-controls')
    ).toHaveLength(2);
    await unmount(shell.view);
  });

  it('puts the add control where the site placed it, and a second rendering follows the draft', async () => {
    const shell = await renderShell();

    expect(
      shell.target.querySelectorAll('.cms-edit-collection-add')
    ).toHaveLength(1);
    expect(
      shell.target.querySelector('.slider-add .cms-edit-collection-add')
    ).not.toBeNull();
    expect(shell.texts('.thumbs li')).toEqual(['Garden', 'Porch']);

    shell.click('Move Slide down');
    expect(shell.texts('.thumbs li')).toEqual(['Porch', 'Garden']);
    expect(shell.texts('.slide figcaption [role="textbox"]')).toEqual([
      'Porch',
      'Garden'
    ]);

    // Item values follow too, and a list-level value inside an item
    // addresses the list.
    const caption = shell.target.querySelector<HTMLElement>(
      '.slide figcaption [role="textbox"]'
    )!;
    caption.textContent = 'Porch at dusk';
    caption.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(shell.texts('.thumbs li')).toEqual(['Porch at dusk', 'Garden']);
    expect(shell.texts('.slide-count')).toEqual(['2', '2']);

    shell.click('Add Slide');
    expect(shell.target.querySelectorAll('.slide')).toHaveLength(3);
    expect(shell.target.querySelectorAll('.thumbs li')).toHaveLength(3);
    expect(shell.texts('.slide-count')).toEqual(['3', '3', '3']);
    await unmount(shell.view);
  });

  // Rendered on its own: in jsdom, the other controls on a page with an
  // editable rich-text field never finish mounting. Browsers are unaffected.
  it('edits surface rich text with toolbars that appear where the editor works', async () => {
    const shell = await renderShell(true);

    const rich = await vi.waitFor(
      () => {
        const element = shell.target.querySelector(
          '.story .cms-edit-rich .inline-editor-surface'
        );
        if (!element) throw new Error('The rich text editor has not loaded.');
        return element;
      },
      { timeout: 15_000 }
    );
    expect(rich.textContent).toContain('Built in 1936.');
    expect(
      shell.target.querySelector('.story .block-editor-chrome')
    ).toBeNull();
    expect(shell.target.querySelector('.story .block-drag-handle')).toBeNull();
    // A text-only field keeps to the text toolbar, even after a pointer.
    const paragraph = rich.querySelector('p')!;
    paragraph.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    paragraph.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    await tick();
    expect(
      shell.target.querySelector('.story .inline-block-toolbar')
    ).toBeNull();
    await unmount(shell.view);
  });

  it("publishes the toolbar's space while it is shown", async () => {
    const shell = await renderShell();
    const space = () =>
      document.documentElement.style.getPropertyValue(
        '--cms-editor-toolbar-space'
      );

    expect(space()).toMatch(/^\d+px$/);
    await unmount(shell.view);
    expect(space()).toBe('');
  });
});
