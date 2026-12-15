// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';
import { testSurface } from '../support/editable/surface';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

const page: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  h1: 'Make progress legible.',
  introduction: 'One calm place for notes.',
  bodyHtml: '<p>Body copy.</p>',
  lockVersion: 3,
  publishedAt: '2026-12-09T09:00:00.000Z',
  isLive: true,
  hasUnpublishedChanges: true,
  seo: { title: 'Home', description: 'Home page', socialImageAlt: '' },
  updatedAt: '2026-12-10T10:00:00.000Z',
  structuredContent: {
    formatVersion: 1,
    surfaces: {
      'test.surface': {
        schemaVersion: 1,
        values: {
          label: 'Calm collaboration',
          note: 'A short note.',
          link: { href: '/en/features', label: 'Explore' },
          image: { mediaId: 'abc', alt: 'A desk', focalX: 50, focalY: 50 },
          cards: [
            { id: 'one', title: 'First' },
            { id: 'two', title: 'Second' }
          ]
        }
      }
    }
  }
};

const values = {
  label: 'Calm collaboration',
  note: 'A short note.',
  link: { href: '/en/features', label: 'Explore' },
  image: { src: '/media/abc', alt: 'A desk' },
  cards: [
    { id: 'one', title: 'First' },
    { id: 'two', title: 'Second' }
  ]
};

const profile = resolvePageEditorProfile({
  id: 'test.standard',
  moduleId: 'test',
  label: 'Standard',
  description: 'Safety net test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, seo: false }
});

const revisions = [
  {
    id: 'rev-2',
    revisionNumber: 2,
    createdAt: '2026-12-09T09:00:00.000Z',
    createdByName: 'Ada Editor',
    changes: [{ key: 'heading', label: 'Heading' }]
  },
  {
    id: 'rev-1',
    revisionNumber: 1,
    createdAt: '2026-12-01T09:00:00.000Z',
    createdByName: null,
    changes: [{ key: 'first', label: 'First version' }]
  }
];

async function renderShell(isAdmin = true) {
  stubModalDialogs();
  const requests = pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(EditShellHarness, {
      target,
      props: {
        data: {
          page,
          locale: 'en',
          editMode: true,
          isAdmin,
          editableSurfaces: [testSurface],
          editorProfile: profile
        },
        values
      }
    })
  );
  await tick();
  await tick();
  flushSync();
  const button = (text: string) =>
    [...document.querySelectorAll('button')].find(
      (candidate) =>
        candidate.textContent?.replace(/\s+/g, ' ').trim() === text ||
        candidate.getAttribute('aria-label') === text
    );
  const click = (text: string) => {
    const element = button(text);
    if (!element) throw new Error(`No "${text}" button.`);
    element.click();
    flushSync();
  };
  const textbox = (label: string) =>
    target.querySelector<HTMLElement>(
      `[role="textbox"][aria-label="${label}"]`
    )!;
  const cards = () =>
    [...target.querySelectorAll('.card [role="textbox"]')].map(
      (element) => element.textContent
    );
  const notice = () =>
    document.querySelector('.cms-undo-notice p')?.textContent ?? null;
  const dialog = () => document.querySelector<HTMLElement>('dialog[open]');
  /** Waits for a request, such as one a lazily loaded dialog sends. */
  const request = (index: number) =>
    vi.waitFor(
      () => {
        if (!requests[index]) throw new Error(`No request ${index} yet.`);
        return requests[index];
      },
      { timeout: 15_000 }
    );
  return {
    request,
    target,
    view,
    requests,
    button,
    click,
    textbox,
    cards,
    notice,
    dialog
  };
}

describe('safety nets in frontend editing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    document.documentElement.classList.remove('cms-previewing');
    document.body.replaceChildren();
  });

  it('previews the draft without its editing chrome, and comes back', async () => {
    const shell = await renderShell();
    const heading = shell.textbox('Page heading');
    expect(heading.getAttribute('contenteditable')).toMatch(
      /plaintext-only|true/
    );

    const toggle = shell.button('Preview')!;
    toggle.focus();
    toggle.click();
    flushSync();

    expect(document.documentElement.classList).toContain('cms-previewing');
    expect(heading.getAttribute('contenteditable')).toBe('false');
    expect(heading.getAttribute('aria-readonly')).toBe('true');
    expect(heading.tabIndex).toBe(-1);
    expect(
      document.querySelector('.inline-editor-state strong')?.textContent
    ).toContain('Previewing');
    // Only the way back, publishing and leaving stay in the toolbar.
    expect(shell.button('Save draft')).toBeUndefined();
    expect(shell.button('History')).toBeUndefined();
    // The same button, so focus stays where it was.
    expect(document.activeElement).toBe(toggle);
    expect(toggle.textContent?.trim()).toBe('Back to editing');

    toggle.click();
    flushSync();
    expect(document.documentElement.classList).not.toContain('cms-previewing');
    expect(heading.getAttribute('contenteditable')).toMatch(
      /plaintext-only|true/
    );
    expect(shell.button('Save draft')).toBeDefined();
    await unmount(shell.view);
  });

  it('opens in the preview from ?preview=1 and drops it on leaving', async () => {
    window.history.replaceState(null, '', '/en?preview=1');
    const shell = await renderShell();

    expect(document.documentElement.classList).toContain('cms-previewing');
    shell.click('Back to editing');
    expect(window.location.search).toBe('');
    await unmount(shell.view);
    expect(document.documentElement.classList).not.toContain('cms-previewing');
  });

  it('takes back a removed item, and stops offering once the draft changes', async () => {
    const shell = await renderShell();

    shell.click('Remove Card');
    expect(shell.cards()).toEqual(['Second']);
    expect(shell.notice()).toBe('Card removed.');
    // The removed button took focus with it: the notice catches it.
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe('Undo')
    );

    shell.click('Undo');
    expect(shell.cards()).toEqual(['First', 'Second']);
    expect(shell.notice()).toBeNull();

    shell.click('Remove Card');
    expect(shell.notice()).toBe('Card removed.');
    const heading = shell.textbox('Page heading');
    heading.textContent = 'Changed afterwards';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(shell.notice()).toBeNull();
    expect(shell.cards()).toEqual(['Second']);
    await unmount(shell.view);
  });

  it('takes back a removed link', async () => {
    stubModalDialogs();
    const shell = await renderShell();

    shell.click('Edit: Call to action');
    await vi.waitFor(() => expect(shell.button('Remove link')).toBeDefined(), {
      timeout: 15_000
    });
    shell.click('Remove link');
    await vi.waitFor(() =>
      expect(shell.notice()).toBe('Call to action removed.')
    );
    expect(shell.target.querySelector('a[href="/en/features"]')).toBeNull();

    shell.click('Undo');
    expect(shell.target.querySelector('a[href="/en/features"]')).not.toBeNull();
    await unmount(shell.view);
  });

  it('lets the undo notice go after ten seconds, but not while it is held', async () => {
    vi.useFakeTimers();
    const shell = await renderShell();

    shell.click('Remove Card');
    const box = document.querySelector<HTMLElement>('.cms-undo-notice')!;
    box.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(15_000);
    flushSync();
    expect(shell.notice()).toBe('Card removed.');

    box.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(10_000);
    flushSync();
    expect(shell.notice()).toBeNull();
    await unmount(shell.view);
  });

  it('lists published versions with author and changes', async () => {
    const shell = await renderShell(false);

    shell.click('History');
    await shell.request(0);
    const [list] = shell.requests;
    expect(list.url.pathname).toBe('/api/admin/pages/page-1/revisions');
    await list.respond(jsonReply(200, { revisions }));

    const entries = [...document.querySelectorAll('.history-list li')].map(
      (entry) => entry.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(entries[0]).toContain('Version 2');
    expect(entries[0]).toContain('Ada Editor');
    expect(entries[0]).toContain('Heading');
    expect(entries[1]).toContain('a former user');
    // Restoring a version is for administrators.
    expect(shell.button('Restore version 2')).toBeUndefined();
    expect(shell.button('Preview version 2')).toBeDefined();
    await unmount(shell.view);
  });

  it('previews a version read-only', async () => {
    const shell = await renderShell();

    shell.click('History');
    await shell.request(0);
    await shell.requests[0].respond(jsonReply(200, { revisions }));
    shell.click('Preview version 2');
    const read = await shell.request(1);
    expect(read.url.pathname).toBe('/api/admin/pages/page-1/revisions/rev-2');
    await read.respond(
      jsonReply(200, {
        revision: {
          id: 'rev-2',
          snapshot: { ...page, h1: 'An older heading' }
        }
      })
    );

    const preview = document.querySelector('.revision-preview')!;
    expect(preview.querySelector('h3')?.textContent).toContain(
      'An older heading'
    );
    expect(
      preview.querySelector('h3 .revision-preview-changed')
    ).not.toBeNull();
    // Labels come from the surface definitions.
    expect(preview.textContent).toContain('Calm collaboration');
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe('All versions')
    );

    shell.click('All versions');
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Preview version 2'
      )
    );
    await unmount(shell.view);
  });

  it('reverts the draft only after confirmation', async () => {
    const shell = await renderShell(false);

    shell.click('History');
    await shell.request(0);
    await shell.requests[0].respond(jsonReply(200, { revisions }));
    shell.click('Revert to published');
    await tick();
    expect(shell.dialog()?.getAttribute('aria-label')).toBe(
      'Revert to the published version?'
    );
    // Nothing is sent until the editor confirms; Cancel holds focus.
    expect(shell.requests).toHaveLength(1);
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe('Cancel')
    );

    shell.click('Cancel');
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe('history-revert')
    );

    shell.click('Revert to published');
    shell.click('Revert the draft');
    const revert = await shell.request(1);
    expect(revert.method).toBe('POST');
    expect(revert.url.pathname).toBe('/api/admin/pages/page-1/revert');
    expect(revert.json).toEqual({ lockVersion: 3 });
    await revert.respond(
      jsonReply(200, { message: 'The draft now matches the published page.' })
    );
    // The page reloads to load the replaced draft, and says what happened.
    expect(
      JSON.parse(sessionStorage.getItem('carlinacms-editor-notice')!)
    ).toEqual({
      page: 'page-1',
      message: 'The draft now matches the published page.'
    });
    await unmount(shell.view);
  });

  it('keeps the dialog open with the reason when a revert is refused', async () => {
    const shell = await renderShell();

    shell.click('History');
    await shell.request(0);
    await shell.requests[0].respond(jsonReply(200, { revisions }));
    shell.click('Restore version 2');
    await tick();
    expect(shell.dialog()?.getAttribute('aria-label')).toBe(
      'Restore version 2?'
    );
    shell.click('Restore version 2');
    const restore = await shell.request(1);
    expect(restore.url.pathname).toBe(
      '/api/admin/pages/page-1/revisions/rev-2/restore'
    );
    await restore.respond(
      jsonReply(409, {
        success: false,
        message: 'Someone else saved this page.'
      })
    );
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'Someone else saved this page.'
    );
    expect(sessionStorage.getItem('carlinacms-editor-notice')).toBeNull();
    await unmount(shell.view);
  });

  it('shows the notice a reload carried over', async () => {
    sessionStorage.setItem(
      'carlinacms-editor-notice',
      JSON.stringify({
        page: 'page-1',
        message: 'The draft now matches the published page.'
      })
    );
    const shell = await renderShell();

    expect(shell.notice()).toBe('The draft now matches the published page.');
    expect(shell.button('Undo')).toBeUndefined();
    expect(sessionStorage.getItem('carlinacms-editor-notice')).toBeNull();
    await unmount(shell.view);
  });

  it("leaves another page's notice unshown", async () => {
    sessionStorage.setItem(
      'carlinacms-editor-notice',
      JSON.stringify({ page: 'another', message: 'Not for this page.' })
    );
    const shell = await renderShell();

    expect(shell.notice()).toBeNull();
    await unmount(shell.view);
  });
});
