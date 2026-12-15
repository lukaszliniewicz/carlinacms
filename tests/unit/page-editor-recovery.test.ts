// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import {
  actionReply,
  pendingFetch,
  type PendingRequest
} from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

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

const surface = {
  id: 'fixture.promo',
  moduleId: 'fixture',
  schemaVersion: 1,
  label: 'Promo',
  description: 'Issue placement fixture.',
  appliesTo: { contentTypeId: 'page' },
  fields: [
    {
      path: 'label',
      kind: 'text',
      label: 'Promo label',
      localization: 'localized',
      required: true,
      maxLength: 20,
      capabilities: {
        value: true,
        visibility: false,
        order: false,
        count: false
      },
      permissions: { read: 'public', write: 'editor' }
    }
  ]
} as const satisfies EditableSurfaceDefinition;

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Recovery test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: {
    heading: true,
    introduction: true,
    body: false,
    hero: true,
    seo: true,
    structuredContent: true
  }
});

type ActionBody = Record<string, unknown>;

function renderEditor(props: { page?: PageContent; form?: unknown } = {}) {
  const requests = pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  const editor = flushSync(() =>
    mount(PageEditor, {
      target,
      props: {
        page,
        editorProfile: profile,
        editableSurfaces: [surface],
        isAdmin: true,
        ...props
      }
    })
  );
  const formElement = target.querySelector('form')!;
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
  const latest = (): PendingRequest => {
    const request = requests.at(-1);
    if (!request) throw new Error('No request was sent.');
    return request;
  };
  /** Sends the save or publish the button starts and answers it. */
  async function send(
    label: 'Save draft' | 'Publish',
    status: number,
    body: ActionBody
  ) {
    const before = requests.length;
    click(label);
    expect(requests).toHaveLength(before + 1);
    await latest().respond(actionReply(status, body));
  }
  const type = (selector: string, value: string) => {
    const field = target.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  const lockVersion = () => new FormData(formElement).get('lockVersion');
  const status = () => target.querySelector('.save-status')?.textContent ?? '';
  return {
    target,
    editor,
    requests,
    latest,
    send,
    click,
    type,
    lockVersion,
    status,
    button
  };
}

describe('page editor recovery from refused saves', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('keeps its own version after a conflict and pauses autosave until the editor chooses', async () => {
    vi.useFakeTimers();
    const view = renderEditor();
    view.type('input[name="h1"]', 'My heading');
    await view.send('Save draft', 409, {
      success: false,
      conflict: true,
      lockVersion: 5,
      message: 'This page changed in another session.'
    });

    expect(view.target.textContent).toContain(
      'Someone else saved this page while you were editing'
    );
    expect(view.status()).toContain('Not saved: a newer version exists');
    // The refused save must not borrow the server's version for a retry.
    expect(view.lockVersion()).toBe('1');
    expect(view.button('Save draft')?.disabled).toBe(true);
    expect(view.button('Publish')?.disabled).toBe(true);

    view.type('input[name="h1"]', 'My heading, still editing');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(view.requests).toHaveLength(1);

    vi.spyOn(window, 'confirm').mockReturnValue(false);
    view.click('Load the newer version');
    expect(view.target.textContent).toContain(
      'Someone else saved this page while you were editing'
    );

    view.click('Overwrite with mine');
    expect(view.lockVersion()).toBe('5');
    expect(view.requests).toHaveLength(2);
    expect(view.latest().form?.get('lockVersion')).toBe('5');
    expect(view.latest().form?.get('h1')).toBe('My heading, still editing');
    expect(view.target.textContent).not.toContain(
      'Someone else saved this page while you were editing'
    );
    await unmount(view.editor);
  });

  it('autosaves a draft the browser would refuse so the server can list its errors', async () => {
    vi.useFakeTimers();
    const view = renderEditor();
    view.type('input[name="h1"]', '');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(1);
    expect(view.latest().form?.get('h1')).toBe('');
    await unmount(view.editor);
  });

  it('keeps its version after any other refusal', async () => {
    const view = renderEditor();
    view.type('input[name="h1"]', 'About us');
    await view.send('Save draft', 400, {
      success: false,
      message: 'Review the highlighted fields.',
      lockVersion: 9,
      fieldErrors: { h1: ['A page heading is required.'] }
    });
    expect(view.lockVersion()).toBe('1');
    expect(view.status()).toContain('Review the highlighted fields.');
    // The listed fields are the way forward, not sending the same draft again.
    expect(view.button('Try again')).toBeUndefined();
    await unmount(view.editor);
  });

  it('offers to send a save again after the connection failed', async () => {
    const view = renderEditor();
    view.type('input[name="h1"]', 'Offline heading');
    view.click('Save draft');
    await view.latest().fail();
    expect(view.status()).toContain('The editor could not reach the server.');

    view.click('Try again');
    expect(view.requests).toHaveLength(2);
    expect(view.latest().form?.get('intent')).toBe('save');
    expect(view.latest().form?.get('h1')).toBe('Offline heading');
    await view
      .latest()
      .respond(actionReply(200, { success: true, lockVersion: 2 }));
    expect(view.status()).toContain('Draft saved');
    expect(view.button('Try again')).toBeUndefined();
    await unmount(view.editor);
  });

  it('lists publication blockers, shows each beside its field and focuses it', async () => {
    const view = renderEditor();
    await view.send('Publish', 422, {
      success: false,
      lockVersion: 1,
      message: 'Publishing is blocked until the listed issues are resolved.',
      validation: {
        errors: [
          'The hero image needs localized alt text or must be marked decorative.',
          'Mark the translation reviewed before publishing.'
        ],
        warnings: [
          'Add a focused SEO title; the page H1 will be used for now.'
        ],
        fieldErrors: {
          heroAlt: [
            'The hero image needs localized alt text or must be marked decorative.'
          ]
        }
      }
    });
    expect(view.latest().form?.get('intent')).toBe('publish');

    const summary = view.target.querySelector('.editor-issues')!;
    expect(summary.getAttribute('role')).toBe('alert');
    expect(summary.textContent).toContain(
      'Publishing is blocked until these are fixed'
    );
    expect(summary.textContent).toContain(
      'Mark the translation reviewed before publishing.'
    );
    expect(summary.textContent).toContain('Suggestions');

    // The hero panel shows the description with its problem, even before
    // an image is chosen.
    const heroAlt = view.target.querySelector<HTMLTextAreaElement>(
      'textarea[name="heroAlt"]'
    )!;
    expect(heroAlt.getAttribute('aria-invalid')).toBe('true');
    const describedBy = heroAlt.getAttribute('aria-describedby')!.split(' ');
    expect(
      describedBy
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    ).toContain('needs localized alt text');

    const links = [...summary.querySelectorAll('button')];
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'The hero image needs localized alt text or must be marked decorative.'
    ]);
    links[0].click();
    expect(document.activeElement).toBe(heroAlt);

    // A later accepted draft save does not hide blockers it did not check.
    await view.send('Save draft', 200, { success: true, lockVersion: 2 });
    expect(view.target.querySelector('.editor-issues')).not.toBeNull();

    await view.send('Publish', 200, {
      success: true,
      published: true,
      lockVersion: 3
    });
    expect(view.target.querySelector('.editor-issues')).toBeNull();
    // With the problem gone and no image, nothing is left to describe.
    expect(
      view.target.querySelector('textarea[name="heroAlt"][aria-invalid]')
    ).toBeNull();
    expect(view.status()).toContain('Published');
    expect(view.target.textContent).toContain('Published');
    await unmount(view.editor);
  });

  it('places structured-content issues beside the structured field', async () => {
    const view = renderEditor();
    const path = 'structuredContent.surfaces.fixture.promo.values.label';
    await view.send('Publish', 422, {
      success: false,
      lockVersion: 1,
      message:
        'Structured page content does not match its registered editable surfaces.',
      structuredContentIssues: [
        {
          severity: 'error',
          code: 'required_field_missing',
          path,
          message: 'Promo label is required.'
        }
      ]
    });

    const field = view.target.querySelector<HTMLElement>(
      `[data-editor-field="${path}"]`
    )!;
    const input = field.querySelector<HTMLInputElement>('input')!;
    expect(field.textContent).toContain('Promo label is required.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const message = document.getElementById(
      input.getAttribute('aria-describedby')!
    );
    expect(message?.textContent).toContain('Promo label is required.');

    view.target
      .querySelector<HTMLButtonElement>('.editor-issues button')!
      .click();
    expect(document.activeElement).toBe(input);
    await unmount(view.editor);
  });

  it('reports a refused draft save until a later save is accepted', async () => {
    const view = renderEditor();
    await view.send('Save draft', 400, {
      success: false,
      message: 'Review the highlighted fields.',
      fieldErrors: { introduction: ['An introduction is required.'] }
    });
    expect(view.target.textContent).toContain(
      'Your latest changes were not saved'
    );
    const introduction =
      view.target.querySelector<HTMLTextAreaElement>('#introduction')!;
    expect(introduction.getAttribute('aria-invalid')).toBe('true');

    await view.send('Save draft', 200, { success: true, lockVersion: 2 });
    expect(view.target.textContent).not.toContain(
      'Your latest changes were not saved'
    );
    expect(introduction.hasAttribute('aria-invalid')).toBe(false);
    await unmount(view.editor);
  });

  it('clears field errors that stopped a publish attempt once a save is accepted', async () => {
    const view = renderEditor();
    // The draft schema refuses the request before any publication check runs.
    await view.send('Publish', 400, {
      success: false,
      message: 'Review the highlighted fields.',
      fieldErrors: { h1: ['A page heading is required.'] }
    });
    expect(view.target.textContent).toContain(
      'Your latest changes were not saved'
    );
    expect(view.target.textContent).not.toContain(
      'Publishing is blocked until these are fixed'
    );
    const heading = view.target.querySelector<HTMLInputElement>('#h1')!;
    expect(heading.getAttribute('aria-invalid')).toBe('true');

    await view.send('Save draft', 200, { success: true, lockVersion: 2 });
    expect(view.target.querySelector('.editor-issues')).toBeNull();
    expect(heading.hasAttribute('aria-invalid')).toBe(false);
    await unmount(view.editor);
  });

  it('lets a publish wait for the save in flight instead of dropping the click', async () => {
    vi.useFakeTimers();
    const view = renderEditor();
    view.type('input[name="h1"]', 'Ready to publish');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(1);
    expect(view.button('Publish')?.disabled).toBe(false);

    view.click('Publish');
    expect(view.requests).toHaveLength(1);
    await view
      .latest()
      .respond(actionReply(200, { success: true, lockVersion: 2 }));
    expect(view.requests).toHaveLength(2);
    expect(view.latest().form?.get('intent')).toBe('publish');
    expect(view.latest().form?.get('lockVersion')).toBe('2');
    expect(view.status()).toContain('Publishing…');
    expect(view.button('Publish')?.disabled).toBe(true);
    await unmount(view.editor);
  });

  it('offers to try again after a lost connection while old publication issues are listed', async () => {
    vi.useFakeTimers();
    const view = renderEditor();
    await view.send('Publish', 422, {
      success: false,
      validation: {
        fieldErrors: { metaDescription: ['Add a meta description.'] },
        errors: ['Add a meta description.']
      }
    });
    expect(view.target.textContent).toContain(
      'Publishing is blocked until these are fixed'
    );
    expect(view.button('Try again')).toBeUndefined();

    view.type('input[name="h1"]', 'Edited after the refusal');
    await vi.advanceTimersByTimeAsync(1_500);
    await view.latest().fail();
    expect(view.status()).toContain('The editor could not reach the server.');
    expect(view.button('Try again')).toBeDefined();
    await unmount(view.editor);
  });

  it('offers no overwrite when an unpublish meets a newer version', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const view = renderEditor({
      page: { ...page, status: 'published', isLive: true, lockVersion: 7 }
    });
    view.click('Unpublish to draft');
    expect(view.latest().url.search).toBe('?/unpublish');
    await view.latest().respond(
      actionReply(409, {
        success: false,
        message: 'This page changed elsewhere.',
        details: { currentLockVersion: 9 },
        conflict: true,
        lockVersion: 9
      })
    );

    expect(view.target.textContent).toContain('The page is still published.');
    expect(view.target.textContent).not.toContain(
      'Your changes are still here'
    );
    expect(view.button('Overwrite with mine')).toBeUndefined();
    expect(view.button('Load the newer version')).toBeDefined();
    expect(view.requests).toHaveLength(1);
    await unmount(view.editor);
  });

  it('shows the conflict a form sent without JavaScript met and keeps autosave paused', async () => {
    vi.useFakeTimers();
    // The page as it was loaded again, after another session saved version 9.
    const view = renderEditor({
      page: { ...page, h1: 'Their heading', lockVersion: 9 },
      form: {
        success: false,
        conflict: true,
        lockVersion: 9,
        message: 'This draft changed in another session.',
        values: { h1: 'My heading', lockVersion: '8' }
      }
    });

    expect(
      view.target.querySelector<HTMLInputElement>('input[name="h1"]')!.value
    ).toBe('My heading');
    expect(view.status()).toContain('Not saved: a newer version exists');
    expect(view.target.textContent).toContain('Your changes are still here');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    view.type('input[name="h1"]', 'My heading, edited');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(0);

    view.click('Overwrite with mine');
    expect(view.requests).toHaveLength(1);
    expect(view.latest().form?.get('lockVersion')).toBe('9');
    expect(view.latest().form?.get('h1')).toBe('My heading, edited');
    await unmount(view.editor);
  });

  it('lists the issues of a form sent without JavaScript and keeps its version', async () => {
    vi.useFakeTimers();
    const view = renderEditor({
      page: { ...page, lockVersion: 3 },
      form: {
        success: false,
        message: 'Check the highlighted fields.',
        fieldErrors: { h1: ['A page heading is required.'] },
        values: { h1: '', lockVersion: '2' }
      }
    });

    expect(view.status()).toContain('Check the highlighted fields.');
    expect(view.target.querySelector('#h1-issues')?.textContent).toContain(
      'A page heading is required.'
    );
    expect(view.button('Try again')).toBeUndefined();

    view.type('input[name="h1"]', 'A heading');
    await vi.advanceTimersByTimeAsync(1_500);
    expect(view.requests).toHaveLength(1);
    expect(view.latest().form?.get('lockVersion')).toBe('2');
    await unmount(view.editor);
  });

  it('leaves required fields to the server once the editor runs', async () => {
    const view = renderEditor();
    expect(view.target.querySelector('form')!.noValidate).toBe(true);
    await unmount(view.editor);
  });
});
