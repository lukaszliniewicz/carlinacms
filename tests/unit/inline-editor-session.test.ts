// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import type {
  CoreSiteSettings,
  PageContent
} from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import RegularPage from '@carlinacms/sveltekit/components/RegularPage.svelte';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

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
  updatedAt: '2026-12-05T10:00:00.000Z'
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Inline session test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: {
    heading: true,
    introduction: true,
    body: false,
    hero: false,
    seo: false,
    structuredContent: false
  }
});

function renderInline(
  props: {
    page?: PageContent;
    alternate?: PageContent;
    translationMode?: boolean;
  } = {}
) {
  const requests = pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(RegularPage, {
      target,
      props: {
        page,
        locale: 'en',
        navigation: [],
        settings: {} as CoreSiteSettings,
        user: { id: 'user-1' },
        editMode: true,
        isAdmin: true,
        editorProfile: profile,
        header: createRawSnippet(() => ({ render: () => '<header></header>' })),
        ...props
      }
    })
  );
  const button = (label: string) =>
    [...target.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === label
    );
  const click = (label: string) => {
    const element = button(label);
    if (!element) throw new Error(`No "${label}" button.`);
    element.click();
    flushSync();
  };
  const state = () =>
    target.querySelector('.inline-editor-state span')?.textContent ?? '';
  const editHeading = (value: string) => {
    if (!target.querySelector('.inline-heading-input')) {
      target
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Edit page heading"]'
        )!
        .click();
      flushSync();
    }
    const input = target.querySelector<HTMLInputElement>(
      '.inline-heading-input'
    )!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  return { target, view, requests, button, click, state, editHeading };
}

describe('inline editor draft session', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('autosaves an inline edit after a pause', async () => {
    vi.useFakeTimers();
    const view = renderInline();
    view.editHeading('About the project');
    expect(view.state()).toContain('Unsaved changes');
    await vi.advanceTimersByTimeAsync(1_500);

    expect(view.requests).toHaveLength(1);
    const [request] = view.requests;
    expect(request.method).toBe('PATCH');
    expect(request.url.pathname).toBe('/api/admin/pages/page-1');
    expect(request.json).toMatchObject({
      intent: 'save',
      id: 'page-1',
      h1: 'About the project',
      lockVersion: 1
    });
    expect(view.state()).toContain('Saving…');

    await request.respond(
      jsonReply(200, { success: true, lockVersion: 2, message: 'Draft saved.' })
    );
    expect(view.state()).toContain('Draft saved.');
    view.editHeading('About the project, again');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests[1].json).toMatchObject({
      h1: 'About the project, again',
      lockVersion: 2
    });
    await unmount(view.view);
  });

  it('offers to try again after the connection failed', async () => {
    const view = renderInline();
    view.editHeading('Offline edit');
    view.click('Save draft');
    await view.requests[0].fail();
    expect(view.state()).toContain('The editor could not reach the server.');

    view.click('Try again');
    expect(view.requests).toHaveLength(2);
    expect(view.requests[1].json).toMatchObject({
      intent: 'save',
      h1: 'Offline edit'
    });
    await view.requests[1].respond(
      jsonReply(200, { success: true, lockVersion: 2, message: 'Draft saved.' })
    );
    expect(view.button('Try again')).toBeUndefined();
    await unmount(view.view);
  });

  it('names a publish in flight and lets it wait for a save', async () => {
    vi.useFakeTimers();
    const view = renderInline();
    view.editHeading('Publish me');
    await vi.advanceTimersByTimeAsync(1_500);
    view.click('Publish');
    expect(view.requests).toHaveLength(1);

    await view.requests[0].respond(
      jsonReply(200, { success: true, lockVersion: 2, message: 'Draft saved.' })
    );
    expect(view.requests).toHaveLength(2);
    expect(view.requests[1].json).toMatchObject({
      intent: 'publish',
      lockVersion: 2
    });
    expect(view.state()).toContain('Publishing…');
    expect(view.button('Publish')?.disabled).toBe(true);

    await view.requests[1].respond(
      jsonReply(200, {
        success: true,
        published: true,
        lockVersion: 3,
        message: 'Page published.'
      })
    );
    expect(view.state()).toContain('Page published.');
    expect(view.button('Publish')?.disabled).toBe(false);
    await unmount(view.view);
  });

  it('saves a changed source with its translation, then the translation alone', async () => {
    const source: PageContent = { ...page, status: 'published', isLive: true };
    const translation: PageContent = {
      ...page,
      id: 'page-1-de',
      locale: 'de',
      slug: 'ueber-uns',
      sourcePageId: page.id,
      h1: 'Über uns',
      lockVersion: 3
    };
    const view = renderInline({
      page: translation,
      alternate: source,
      translationMode: true
    });
    const section = await vi.waitFor(() => {
      const element = view.target.querySelector<HTMLDetailsElement>(
        'details.translation-workspace-section'
      );
      if (!element) throw new Error('The translation workspace is loading.');
      return element;
    }, 20_000);
    section.open = true;
    section.dispatchEvent(new Event('toggle'));
    flushSync();
    const sourceHeading = view.target.querySelector<HTMLInputElement>(
      '.translation-source-value input'
    )!;
    sourceHeading.value = 'About us';
    sourceHeading.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    view.click('Save both drafts');
    expect(view.requests).toHaveLength(1);
    const [pair] = view.requests;
    expect(pair.url.pathname).toBe('/api/admin/page-groups/group-1');
    expect(pair.json).toMatchObject({
      intent: 'save',
      source: { id: 'page-1', h1: 'About us', lockVersion: 1 },
      target: { id: 'page-1-de', h1: 'Über uns', lockVersion: 3 }
    });
    await pair.respond(
      jsonReply(200, {
        success: true,
        published: false,
        source: { lockVersion: 2, bodyHtml: '<p>Body</p>' },
        target: {
          lockVersion: 4,
          bodyHtml: '<p>Body</p>',
          translationBlockState: {},
          translationFieldState: {}
        },
        message: 'Both drafts saved.'
      })
    );
    expect(view.state()).toContain('Both drafts saved.');
    expect(view.button('Save both drafts')).toBeUndefined();

    view.click('Save draft');
    expect(view.requests[1].url.pathname).toBe('/api/admin/pages/page-1-de');
    expect(view.requests[1].json).toMatchObject({ lockVersion: 4 });
    await view.requests[1].respond(
      jsonReply(200, { success: true, lockVersion: 5, message: 'Draft saved.' })
    );
    await unmount(view.view);
  });
});
