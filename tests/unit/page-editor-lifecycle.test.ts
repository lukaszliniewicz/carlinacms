// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import PageEditorRoute from '@carlinacms/sveltekit/components/admin/AdminPageEditorScreen.svelte';
import { actionReply, pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

const page: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'home',
  status: 'draft',
  translationStatus: 'current',
  h1: 'Home',
  introduction: 'First line\nSecond line',
  bodyHtml: '<p>First & second\nline</p>',
  lockVersion: 1,
  seo: { title: 'Home', description: '', socialImageAlt: '' },
  updatedAt: '2026-10-12T10:00:00.000Z'
};
const profile = resolvePageEditorProfile({
  id: 'example.home',
  moduleId: 'example',
  label: 'Home',
  description: 'Lifecycle test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['home'] },
  fields: {
    heading: true,
    introduction: false,
    body: false,
    hero: false,
    seo: false,
    structuredContent: false
  }
});

function renderEditor(
  props: { page?: PageContent; isAdmin?: boolean; canPublish?: boolean } = {}
) {
  const target = document.createElement('div');
  document.body.append(target);
  const editor = flushSync(() =>
    mount(PageEditor, {
      target,
      props: {
        page: props.page ?? page,
        editorProfile: profile,
        isAdmin: props.isAdmin ?? false,
        canPublish: props.canPublish
      }
    })
  );
  const form = target.querySelector('form')!;
  const type = (value: string) => {
    const heading = target.querySelector<HTMLInputElement>('input[name="h1"]')!;
    heading.value = value;
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  const status = () => target.querySelector('.save-status')?.textContent ?? '';
  const unpublishButton = () =>
    target.querySelector<HTMLButtonElement>('button[value="unpublish"]');
  return { target, editor, form, type, status, unpublishButton };
}

describe('page editor autosave lifetime', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('loads an independent draft when the edit route switches page identity', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const first = {
      page,
      editorProfile: profile,
      editableSurfaces: [],
      isAdmin: false,
      variants: [],
      locales: []
    };
    const store = writable(first);
    const current = fromStore(store);
    const target = document.createElement('div');
    document.body.append(target);
    const editor = flushSync(() =>
      mount(PageEditorRoute, {
        target,
        props: {
          get data() {
            return current.current;
          },
          form: undefined
        }
      })
    );
    const heading = target.querySelector<HTMLInputElement>('input[name="h1"]')!;
    heading.value = 'First page unsaved draft';
    heading.dispatchEvent(new Event('input', { bubbles: true }));
    const secondPage = {
      ...page,
      id: 'page-2',
      pageGroupId: 'group-2',
      slug: 'second',
      h1: 'Second page',
      lockVersion: 7
    };
    flushSync(() => store.set({ ...first, page: secondPage }));
    const nextForm = target.querySelector('form')!;
    expect(new FormData(nextForm).get('pageId')).toBe('page-2');
    expect(new FormData(nextForm).get('h1')).toBe('Second page');
    expect(new FormData(nextForm).get('lockVersion')).toBe('7');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(0);
    await unmount(editor);
  });

  it.each([
    ['/admin/custom', '/cms/admin/custom'],
    ['https://example.test/tools', 'https://example.test/tools']
  ])(
    'resolves application notice %s while preserving external URLs',
    async (href, expected) => {
      const target = document.createElement('div');
      document.body.append(target);
      const editor = flushSync(() =>
        mount(PageEditor, {
          target,
          props: {
            page,
            editorProfile: profile,
            isAdmin: false,
            moduleNotice: {
              eyebrow: 'Custom module',
              heading: 'Tools',
              description: 'Open module tools.',
              href,
              label: 'Module tools'
            }
          }
        })
      );
      const link = [...target.querySelectorAll('a')].find((element) =>
        element.textContent?.includes('Module tools')
      );
      expect(link?.getAttribute('href')).toBe(expected);
      expect(
        [...target.querySelectorAll('a')]
          .find((element) => element.textContent?.includes('Preview'))
          ?.getAttribute('href')
      ).toMatch(/^\/cms\//);
      await unmount(editor);
    }
  );

  it('autosaves a pending draft through the save action while mounted', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const view = renderEditor();
    expect(new FormData(view.form).get('introduction')).toBe(page.introduction);
    expect(new FormData(view.form).get('bodyHtml')).toBe(page.bodyHtml);
    expect(view.target.querySelectorAll('textarea')).toHaveLength(0);

    view.type('Edited heading');
    expect(view.status()).toContain('Unsaved changes');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe('POST');
    expect(request.url.pathname + request.url.search).toBe(
      '/admin/edit/en/_home?/save'
    );
    expect(request.form?.get('intent')).toBe('save');
    expect(request.form?.get('h1')).toBe('Edited heading');
    expect(request.form?.get('lockVersion')).toBe('1');
    expect(request.form?.has('reviewDecision')).toBe(false);
    expect(view.status()).toContain('Saving draft…');

    await request.respond(actionReply(200, { success: true, lockVersion: 2 }));
    expect(view.status()).toContain('Draft saved');
    expect(new FormData(view.form).get('lockVersion')).toBe('2');
    await unmount(view.editor);
  });

  it('does not run a queued autosave after the editor is removed', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const view = renderEditor();
    view.type('Discarded heading');
    await unmount(view.editor);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(0);
  });

  it('saves edits made during a save straight after it, with the new version', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const view = renderEditor();
    view.type('First');
    await vi.advanceTimersByTimeAsync(1_500);
    view.type('Second');
    expect(requests).toHaveLength(1);

    await requests[0].respond(
      actionReply(200, { success: true, lockVersion: 2 })
    );
    expect(requests).toHaveLength(2);
    expect(requests[1].form?.get('h1')).toBe('Second');
    expect(requests[1].form?.get('lockVersion')).toBe('2');
    await unmount(view.editor);
  });

  it('discards a follow-up save when removed while a save is in flight', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const view = renderEditor();
    view.type('First');
    await vi.advanceTimersByTimeAsync(1_500);
    view.type('Second');
    await unmount(view.editor);

    await requests[0].respond(
      actionReply(200, { success: true, lockVersion: 2 })
    );
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(1);
  });

  it('shows publishing to publishers and keeps admin-only links from them', async () => {
    const livePage = { ...page, isLive: true };
    const publishButton = (target: HTMLElement) =>
      [...target.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Publish'
      );

    const publisher = renderEditor({
      page: livePage,
      isAdmin: false,
      canPublish: true
    });
    expect(publishButton(publisher.target)).toBeDefined();
    expect(publisher.unpublishButton()).not.toBeNull();
    expect(
      publisher.target.querySelector('a[href="/admin/navigation"]')
    ).toBeNull();
    expect(
      publisher.target.querySelector(`a[href="/admin/revisions/${page.id}"]`)
    ).toBeNull();
    await unmount(publisher.editor);

    const editor = renderEditor({ page: livePage, isAdmin: false });
    expect(publishButton(editor.target)).toBeUndefined();
    expect(editor.unpublishButton()).toBeNull();
    await unmount(editor.editor);
  });

  it('blocks unpublish while changes are unsaved or a save is in flight', async () => {
    vi.useFakeTimers();
    const requests = pendingFetch();
    const view = renderEditor({
      page: { ...page, isLive: true },
      isAdmin: true
    });
    expect(view.unpublishButton()?.disabled).toBe(false);

    view.type('Edited');
    expect(view.unpublishButton()?.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(1);
    expect(view.unpublishButton()?.disabled).toBe(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    view.unpublishButton()?.click();
    expect(confirm).not.toHaveBeenCalled();
    expect(requests).toHaveLength(1);

    await requests[0].respond(
      actionReply(200, { success: true, lockVersion: 2 })
    );
    expect(view.unpublishButton()?.disabled).toBe(false);
    await unmount(view.editor);
  });

  it('retains edits made during unpublish and saves them after its response', async () => {
    vi.useFakeTimers();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const requests = pendingFetch();
    const view = renderEditor({
      page: { ...page, isLive: true },
      isAdmin: true
    });

    view.unpublishButton()?.click();
    flushSync();
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain('The published page is removed');
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname + requests[0].url.search).toBe(
      '/admin/edit/en/_home?/unpublish'
    );
    expect([...requests[0].form!.keys()].sort()).toEqual([
      'lockVersion',
      'pageId'
    ]);
    expect(view.status()).toContain('Unpublishing…');

    view.type('New draft during unpublish');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(requests).toHaveLength(1);

    await requests[0].respond(
      actionReply(200, {
        success: true,
        message: 'This page is now a draft.',
        pageId: page.id,
        lockVersion: 2,
        published: false,
        unpublished: true
      })
    );
    expect(requests).toHaveLength(2);
    expect(requests[1].url.search).toBe('?/save');
    expect(requests[1].form?.get('h1')).toBe('New draft during unpublish');
    expect(requests[1].form?.get('lockVersion')).toBe('2');
    expect(view.unpublishButton()).toBeNull();
    expect(
      view.target.querySelector('.warning-summary')?.textContent
    ).toContain('This page is now a draft.');
    expect(view.target.textContent).toContain('Not published');
    await unmount(view.editor);
  });

  it('keeps the page live and the draft unsaved when unpublishing is refused', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const requests = pendingFetch();
    const view = renderEditor({
      page: { ...page, isLive: true },
      isAdmin: true
    });

    view.unpublishButton()?.click();
    await requests[0].respond(
      actionReply(500, {
        success: false,
        message: 'The page could not be unpublished right now.'
      })
    );
    expect(view.status()).toContain(
      'The page could not be unpublished right now.'
    );
    expect(view.target.textContent).toContain('Published');
    // An unpublish needs a fresh confirmation, so it is not retried for you.
    expect(
      [...view.target.querySelectorAll('button')].some(
        (button) => button.textContent?.trim() === 'Try again'
      )
    ).toBe(false);
    await unmount(view.editor);
  });
});
