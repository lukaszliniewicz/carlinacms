// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import type {
  CoreSiteSettings,
  PageContent
} from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import RegularPage from '@carlinacms/sveltekit/components/RegularPage.svelte';

const page: PageContent = {
  id: 'page-1',
  seedKey: 'example:about',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: 'about',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'About',
  introduction: 'Who we are.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 1,
  seo: { title: 'About', description: 'About us', socialImageAlt: '' },
  updatedAt: '2026-12-04T10:00:00.000Z'
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Inline recovery test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: {
    heading: true,
    introduction: true,
    body: false,
    hero: false,
    seo: true,
    structuredContent: false
  }
});

function respondWith(...replies: { status: number; body: unknown }[]) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    const reply = replies.shift();
    if (!reply) throw new Error('Unexpected request.');
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' }
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

// A translation makes the toolbar's full editor open the translated page.
const translation: PageContent = {
  ...page,
  id: 'page-1-de',
  locale: 'de',
  slug: 'ueber-uns',
  sourcePageId: page.id,
  h1: 'Über uns'
};

function renderInlineEditor() {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(RegularPage, {
      target,
      props: {
        page,
        alternate: translation,
        locale: 'en',
        navigation: [],
        settings: {} as CoreSiteSettings,
        user: { id: 'user-1' },
        editMode: true,
        isAdmin: true,
        editorProfile: profile,
        header: createRawSnippet(() => ({ render: () => '<header></header>' }))
      }
    })
  );
  const button = (label: string) =>
    [...target.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === label
    );
  return { target, view, button };
}

describe('inline editor recovery from refused saves', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('lists publication blockers in the toolbar and focuses the inline field', async () => {
    respondWith({
      status: 422,
      body: {
        success: false,
        lockVersion: 1,
        message: 'Publishing is blocked until the listed issues are resolved.',
        validation: {
          errors: [
            'A page heading is required.',
            'The social image needs localized alt text.'
          ],
          warnings: [],
          fieldErrors: {
            h1: ['A page heading is required.'],
            socialImageAlt: ['The social image needs localized alt text.']
          }
        }
      }
    });
    const { target, view, button } = renderInlineEditor();
    button('Publish')!.click();

    await vi.waitFor(() =>
      expect(target.querySelector('.inline-editor-notice')).not.toBeNull()
    );
    const summary = target.querySelector(
      '.inline-editor-notice .editor-issues'
    )!;
    expect(summary.textContent).toContain(
      'Publishing is blocked until these are fixed'
    );
    // Search fields are edited in the full editor, so that issue links there.
    const elsewhere = summary.querySelector<HTMLAnchorElement>('a')!;
    expect(elsewhere.textContent).toBe('Fix this in the full editor');
    expect(elsewhere.getAttribute('href')).toBe('/admin/edit/en/about');
    expect(target.querySelector('#inline-h1-issues')?.textContent).toContain(
      'A page heading is required.'
    );

    summary.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.classList).toContain(
        'inline-heading-input'
      )
    );
    const heading = document.activeElement!;
    expect(heading.getAttribute('aria-invalid')).toBe('true');
    expect(heading.getAttribute('aria-describedby')).toBe('inline-h1-issues');
    await unmount(view);
  });

  it('clears field errors that stopped a publish attempt once a draft is saved', async () => {
    respondWith(
      {
        status: 400,
        body: {
          success: false,
          message: 'Review the highlighted fields.',
          fieldErrors: { h1: ['A page heading is required.'] }
        }
      },
      {
        status: 200,
        body: { success: true, lockVersion: 2, message: 'Draft saved.' }
      }
    );
    const { target, view, button } = renderInlineEditor();
    button('Publish')!.click();
    await vi.waitFor(() =>
      expect(target.querySelector('#inline-h1-issues')).not.toBeNull()
    );
    const notice = target.querySelector('.inline-editor-notice')!;
    expect(notice.textContent).toContain('Your latest changes were not saved');
    expect(notice.textContent).not.toContain(
      'Publishing is blocked until these are fixed'
    );

    button('Save draft')!.click();
    await vi.waitFor(() =>
      expect(target.querySelector('#inline-h1-issues')).toBeNull()
    );
    expect(
      target.querySelector('.inline-editor-notice .editor-issues')
    ).toBeNull();
    await unmount(view);
  });

  it('keeps its version after a conflict until the editor overwrites', async () => {
    const fetchMock = respondWith(
      {
        status: 409,
        body: {
          success: false,
          conflict: true,
          lockVersion: 4,
          message: 'This page changed in another session.'
        }
      },
      { status: 200, body: { success: true, lockVersion: 5 } }
    );
    const { target, view, button } = renderInlineEditor();
    button('Save draft')!.click();

    await vi.waitFor(() =>
      expect(target.textContent).toContain(
        'Someone else saved this page while you were editing'
      )
    );
    expect(button('Save draft')!.disabled).toBe(true);
    expect(button('Publish')!.disabled).toBe(true);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(firstBody.lockVersion).toBe(1);

    button('Overwrite with mine')!.click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(retryBody.lockVersion).toBe(4);
    await tick();
    await vi.waitFor(() =>
      expect(target.textContent).not.toContain(
        'Someone else saved this page while you were editing'
      )
    );
    await unmount(view);
  });
});
