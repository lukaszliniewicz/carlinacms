// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { page } from '$app/state';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import HistoryDialog from '@carlinacms/sveltekit/components/editable/HistoryDialog.svelte';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import { testSurface } from '../support/editable/surface';
import { stubModalDialogs } from '../support/editable/dialog-stub';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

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

describe('the editing interface in Polish', () => {
  it('renders the History dialog in Polish with lang set', async () => {
    page.data.interfaceLanguage = 'pl';
    stubModalDialogs();
    const requests = pendingFetch();
    const target = render(HistoryDialog, {
      pageId: 'page-1',
      isAdmin: true,
      published: true,
      draftDiffers: false,
      unsaved: false,
      busy: false,
      lockVersion: 3,
      surfaces: [],
      ondone: vi.fn(),
      onclose: vi.fn()
    });
    await tick();

    await requests[0]!.respond(
      jsonReply(200, {
        revisions: [
          {
            id: 'rev-2',
            revisionNumber: 2,
            createdAt: '2026-12-09T09:00:00.000Z',
            createdByName: 'Ada Editor',
            changes: [{ key: 'heading', label: 'Heading' }]
          }
        ]
      })
    );

    const dialog = target.querySelector<HTMLElement>('dialog')!;
    expect(dialog.getAttribute('aria-label')).toBe('Historia');
    expect(target.textContent).toContain('Opublikowane wersje');
    expect(target.textContent).toContain('Wersja 2');
    expect(target.textContent).toContain('Podgląd');
    expect(dialog.closest('[lang="pl"]')).not.toBeNull();
  });

  it('renders an edit control in Polish with lang set', async () => {
    page.data.interfaceLanguage = 'pl';
    pendingFetch();
    const pageContent: PageContent = {
      id: 'page-1',
      seedKey: 'example:home',
      pageGroupId: 'group-1',
      locale: 'en',
      slug: '',
      kind: 'standard',
      status: 'draft',
      translationStatus: 'current',
      h1: 'Make progress legible.',
      introduction: 'One calm place for notes.',
      bodyHtml: '<p>Body copy.</p>',
      lockVersion: 3,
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
                { id: 'one', title: 'First', subtitle: 'a' },
                { id: 'two', title: 'Second', subtitle: 'b' }
              ]
            }
          }
        }
      }
    };
    const profile = resolvePageEditorProfile({
      id: 'test.standard',
      moduleId: 'test',
      label: 'Standard',
      description: 'Interface language test profile.',
      appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
      fields: { body: false, seo: false }
    });
    const target = render(EditShellHarness, {
      data: {
        page: pageContent,
        locale: 'en',
        editMode: true,
        isAdmin: true,
        editableSurfaces: [testSurface],
        editorProfile: profile
      },
      values: {
        label: 'Calm collaboration',
        note: 'A short note.',
        link: { href: '/en/features', label: 'Explore' },
        image: { src: '/media/abc', alt: 'A desk' },
        cards: [
          { id: 'one', title: 'First' },
          { id: 'two', title: 'Second' }
        ]
      }
    });
    await tick();
    await tick();
    flushSync();

    const heading = target.querySelector<HTMLElement>(
      '[role="textbox"][aria-label="Nagłówek strony"]'
    )!;
    expect(heading).not.toBeNull();
    expect(heading.closest('.cms-edit-text')?.getAttribute('lang')).toBe('pl');

    const linkButton = [...target.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Edytuj: Call to action'
    )!;
    expect(linkButton).toBeDefined();
    expect(
      linkButton.closest('.cms-edit-link-controls')?.getAttribute('lang')
    ).toBe('pl');
  });
});
