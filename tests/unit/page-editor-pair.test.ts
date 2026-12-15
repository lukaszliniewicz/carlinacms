// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import { actionReply, jsonReply, pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

const source: PageContent = {
  id: 'page-en',
  seedKey: 'example:about',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: 'about',
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  h1: 'About',
  introduction: 'Who we are.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 2,
  isLive: true,
  seo: { title: 'About', description: 'About us', socialImageAlt: '' },
  updatedAt: '2026-12-05T10:00:00.000Z'
};
const target: PageContent = {
  ...source,
  id: 'page-fr',
  locale: 'fr',
  slug: 'a-propos',
  status: 'draft',
  translationStatus: 'needs_review',
  h1: 'À propos',
  lockVersion: 4,
  isLive: false
};
const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Pair test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: {
    heading: true,
    introduction: false,
    body: false,
    hero: false,
    seo: false,
    structuredContent: false
  }
});

const pairSaved = (
  sourceVersion: number,
  targetVersion: number,
  extra: Record<string, unknown> = {}
) =>
  jsonReply(200, {
    success: true,
    published: false,
    source: { lockVersion: sourceVersion, bodyHtml: '<p>Body</p>' },
    target: {
      lockVersion: targetVersion,
      bodyHtml: '<p>Body</p>',
      translationBlockState: {},
      translationFieldState: {}
    },
    message: 'Both drafts saved.',
    ...extra
  });

function renderPair() {
  const requests = pendingFetch();
  const host = document.createElement('div');
  document.body.append(host);
  const editor = flushSync(() =>
    mount(PageEditor, {
      target: host,
      props: { page: target, source, editorProfile: profile, isAdmin: true }
    })
  );
  // The workspace renders a field section's inputs only while it is open.
  const pageSection = host.querySelector<HTMLDetailsElement>(
    'details.translation-workspace-section'
  )!;
  const toggleSection = (open: boolean) => {
    pageSection.open = open;
    pageSection.dispatchEvent(new Event('toggle'));
    flushSync();
  };
  toggleSection(true);
  const input = (selector: string, value: string) => {
    const field = host.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === label
    );
  return { host, editor, requests, input, button, toggleSection };
}

describe('page editor page-pair saves', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('saves a changed source with its translation, then the translation alone', async () => {
    vi.useFakeTimers();
    const view = renderPair();
    view.input('.translation-source-value input', 'About us');
    expect(view.button('Save both drafts')).toBeDefined();
    await vi.advanceTimersByTimeAsync(1_500);

    expect(view.requests).toHaveLength(1);
    const [pair] = view.requests;
    expect(pair.method).toBe('PATCH');
    expect(pair.url.pathname).toBe('/api/admin/page-groups/group-1');
    expect(pair.json).toMatchObject({
      intent: 'save',
      source: { id: 'page-en', h1: 'About us', lockVersion: 2 },
      target: { id: 'page-fr', h1: 'À propos', lockVersion: 4 }
    });

    await pair.respond(pairSaved(3, 5));
    expect(view.host.querySelector('.warning-summary')?.textContent).toContain(
      'Both drafts saved.'
    );
    expect(view.button('Save both drafts')).toBeUndefined();
    expect(view.button('Save draft')).toBeDefined();
    expect(
      new FormData(view.host.querySelector('form')!).get('lockVersion')
    ).toBe('5');

    view.input('input[name="h1"]', 'À propos de nous');
    expect(view.host.querySelector('.warning-summary')).toBeNull();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(2);
    expect(view.requests[1].url.search).toBe('?/save');
    expect(view.requests[1].form?.get('h1')).toBe('À propos de nous');
    expect(view.requests[1].form?.get('lockVersion')).toBe('5');
    await view.requests[1].respond(
      actionReply(200, { success: true, lockVersion: 6 })
    );
    await unmount(view.editor);
  });

  it('keeps "Publish original" an original publication when it waits for a pair save', async () => {
    vi.useFakeTimers();
    const view = renderPair();
    view.input('.translation-source-value input', 'About us');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(1);

    view.button('Publish original')!.click();
    flushSync();
    expect(view.requests).toHaveLength(1);

    // Saving the pair leaves the source unchanged, but the waiting publish
    // must still publish the source, not this translation.
    await view.requests[0].respond(pairSaved(3, 5));
    expect(view.requests).toHaveLength(2);
    expect(view.requests[1].url.pathname).toBe(
      '/api/admin/page-groups/group-1'
    );
    expect(view.requests[1].json).toMatchObject({
      intent: 'publish-source',
      source: { lockVersion: 3 },
      target: { lockVersion: 5 }
    });

    await view.requests[1].respond(
      pairSaved(4, 6, {
        published: true,
        message: 'Page pair saved and selected page published.'
      })
    );
    expect(view.host.textContent).toContain('Not published');
    expect(view.host.querySelector('.save-status')?.textContent).toContain(
      'Draft saved'
    );
    expect(view.host.querySelector('.warning-summary')?.textContent).toContain(
      'Page pair saved and selected page published.'
    );
    await unmount(view.editor);
  });

  it('publishes only the translation when a source edit arrives while "Publish" waits', async () => {
    vi.useFakeTimers();
    // The translation is not reviewed yet; publish it anyway.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const view = renderPair();
    view.input('input[name="h1"]', 'À propos de nous');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(1);
    expect(view.requests[0].url.search).toBe('?/save');

    // "Publish" means this page only; the source is edited before it is sent.
    view.button('Publish')!.click();
    flushSync();
    view.input('.translation-source-value input', 'About us');

    await view.requests[0].respond(
      actionReply(200, { success: true, lockVersion: 5 })
    );
    expect(view.requests).toHaveLength(2);
    expect(view.requests[1].url.pathname).toBe(
      '/api/admin/page-groups/group-1'
    );
    expect(view.requests[1].json?.intent).toBe('publish-target');
    await unmount(view.editor);
  });

  it("saves the translation's own fields while their section is collapsed", async () => {
    const view = renderPair();
    view.input('input[name="h1"]', 'À propos de nous');
    view.toggleSection(false);
    expect(view.host.querySelector('input[name="h1"]')).toBeNull();

    view.button('Save draft')!.click();
    flushSync();
    expect(view.requests).toHaveLength(1);
    expect(view.requests[0].url.search).toBe('?/save');
    expect(view.requests[0].form?.get('h1')).toBe('À propos de nous');
    expect(view.requests[0].form?.get('introduction')).toBe('Who we are.');
    expect(view.requests[0].form?.get('seoTitle')).toBe('About');
    await unmount(view.editor);
  });
});
