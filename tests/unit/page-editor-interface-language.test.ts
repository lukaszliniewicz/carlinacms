// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import type {
  CoreSiteSettings,
  PageContent
} from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import MediaPickerDialog from '@carlinacms/sveltekit/components/admin/MediaPickerDialog.svelte';
import RegularPage from '@carlinacms/sveltekit/components/RegularPage.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

const pageContent: PageContent = {
  id: 'page-1',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'Home',
  introduction: 'First line.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 1,
  seo: { title: 'Home', description: '', socialImageAlt: '' },
  updatedAt: '2026-10-12T10:00:00.000Z'
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Interface language test editor.',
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

const mounted: Array<Record<string, unknown>> = [];
function render<Props extends Record<string, unknown>>(
  component: Parameters<typeof mount>[0],
  props: Props
) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(component as never, { target, props: props as never })
  );
  mounted.push(view as Record<string, unknown>);
  return target;
}

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete page.data.interfaceLanguage;
});

describe('the page editor and media picker in Polish', () => {
  it('renders the admin page editor in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(PageEditor, {
      page: pageContent,
      editorProfile: profile,
      isAdmin: true
    });

    expect(target.querySelector('h1')?.textContent).toBe('Edytuj: Home');
    expect(target.textContent).toContain('Nieopublikowana');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.trim()
    );
    expect(buttons).toContain('Zapisz wersję roboczą');
    expect(buttons).toContain('Opublikuj');
    expect(target.querySelector('label[for="h1"]')?.textContent).toBe(
      'Nagłówek strony'
    );
  });

  it('renders inline page editing in Polish with lang set', async () => {
    page.data.interfaceLanguage = 'pl';
    pendingFetch();
    const target = render(RegularPage, {
      page: pageContent,
      locale: 'en',
      navigation: [],
      settings: {} as CoreSiteSettings,
      user: { id: 'user-1' },
      editMode: true,
      isAdmin: true,
      editorProfile: profile,
      header: createRawSnippet(() => ({ render: () => '<header></header>' }))
    });

    const headingButton = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Edytuj nagłówek strony"]'
    )!;
    expect(headingButton).not.toBeNull();
    expect(headingButton.textContent?.trim()).toBe('Nagłówek');
    expect(headingButton.getAttribute('lang')).toBe('pl');

    headingButton.click();
    flushSync();
    expect(
      target.querySelector('.inline-heading-input')?.getAttribute('aria-label')
    ).toBe('Nagłówek strony');
  });

  it('renders the media chooser in Polish by default', async () => {
    page.data.interfaceLanguage = 'pl';
    stubModalDialogs();
    const requests = pendingFetch();
    const target = render(MediaPickerDialog, {
      onchoose: vi.fn(),
      onclose: vi.fn()
    });
    await requests[0]!.respond(
      jsonReply(200, { assets: [], nextCursor: null })
    );

    expect(target.textContent).toContain('Biblioteka mediów');
    expect(target.textContent).toContain('Wybierz media');
    expect(target.textContent).toContain('Szukaj w bibliotece mediów');
    expect(target.querySelector('dialog')?.getAttribute('lang')).toBe('pl');
    expect(target.querySelector('.media-picker')?.getAttribute('lang')).toBe(
      'pl'
    );
  });
});
