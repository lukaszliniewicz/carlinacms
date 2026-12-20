// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import { testSurface } from '../support/editable/surface';
import { pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

const page: PageContent = {
  id: 'home',
  seedKey: 'example:home',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: '',
  kind: 'standard',
  status: 'draft',
  translationStatus: 'current',
  h1: 'Welcome',
  introduction: 'What it does.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 1,
  seo: { title: 'Welcome', description: '', socialImageAlt: '' },
  updatedAt: '2026-12-20T10:00:00.000Z'
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Hydration test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, hero: false, seo: false, structuredContent: false }
});

let view: Record<string, unknown> | undefined;

afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
  document.body.replaceChildren();
  // The edit view loads the rich text editor lazily; let that load finish
  // before the test environment is torn down.
  await import('@carlinacms/sveltekit/components/admin/RichTextEditor.svelte');
});

function mountEditView() {
  pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  view = mount(EditShellHarness, {
    target,
    props: {
      data: {
        page,
        locale: 'en',
        editMode: true,
        isAdmin: true,
        editableSurfaces: [testSurface],
        editorProfile: profile
      },
      values: {
        label: 'Label',
        note: '',
        link: { href: '/en', label: '' },
        image: { src: '', alt: '' },
        cards: []
      }
    }
  });
  return target.querySelector<HTMLElement>(
    '[role="textbox"][aria-label="Page heading"]'
  );
}

describe('in-place text before the page hydrates', () => {
  it('stays editable in a browser without plain-text editing', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'contentEditable'
    );
    Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('contenteditable') ?? 'inherit';
      },
      set(this: HTMLElement, value: string) {
        if (value === 'plaintext-only') throw new SyntaxError('Unsupported');
        this.setAttribute('contenteditable', value);
      }
    });
    try {
      const heading = mountEditView();
      flushSync();
      expect(heading!.getAttribute('contenteditable')).toBe('true');
    } finally {
      if (descriptor) {
        Object.defineProperty(
          HTMLElement.prototype,
          'contentEditable',
          descriptor
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
      }
    }
  });

  it('becomes editable only once the edit view is live', () => {
    const heading = mountEditView();
    expect(heading).not.toBeNull();
    // Text typed now would be lost when the page takes the element over.
    expect(heading!.getAttribute('contenteditable')).toBe('false');
    expect(heading!.getAttribute('aria-readonly')).toBe('true');
    expect(heading!.tabIndex).toBe(-1);

    flushSync();
    expect(heading!.getAttribute('contenteditable')).toBe('plaintext-only');
    expect(heading!.getAttribute('aria-readonly')).toBeNull();
    expect(heading!.tabIndex).toBe(0);
  });
});
