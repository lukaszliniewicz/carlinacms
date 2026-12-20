// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import type {
  CoreSiteSettings,
  PageContent
} from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import RegularPage from '@carlinacms/sveltekit/components/RegularPage.svelte';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import { testSurface } from '../support/editable/surface';
import { pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

const source: PageContent = {
  id: 'source',
  seedKey: 'example:features',
  pageGroupId: 'group-1',
  locale: 'en',
  slug: 'features',
  kind: 'standard',
  status: 'published',
  translationStatus: 'current',
  h1: 'Features',
  introduction: 'What it does.',
  bodyHtml: '<p>Body</p>',
  lockVersion: 1,
  seo: { title: 'Features', description: '', socialImageAlt: '' },
  updatedAt: '2026-12-19T10:00:00.000Z'
};

const translation: PageContent = {
  ...source,
  id: 'translation',
  locale: 'de',
  slug: 'funktionen',
  h1: 'Funktionen',
  sourcePageId: source.id
};

const profile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Full editor link test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, hero: false, seo: false, structuredContent: false }
});

const mounted: Array<Record<string, unknown>> = [];

async function render(
  component: Parameters<typeof mount>[0],
  props: Record<string, unknown>
) {
  pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(
    flushSync(() =>
      mount(component as never, { target, props: props as never })
    ) as Record<string, unknown>
  );
  await tick();
  flushSync();
  return target;
}

function fullEditorHref(target: HTMLElement) {
  const link = [...target.querySelectorAll('a')].find(
    (candidate) => candidate.textContent?.trim() === 'Full editor'
  );
  if (!link) throw new Error('No "Full editor" link.');
  return link.getAttribute('href');
}

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const pageProps = {
  locale: 'en',
  navigation: [],
  settings: {} as CoreSiteSettings,
  user: { id: 'user-1' },
  editMode: true,
  isAdmin: true,
  editorProfile: profile,
  header: createRawSnippet(() => ({ render: () => '<header></header>' }))
};

describe('the "Full editor" link', () => {
  it('opens the source page being edited, not its translation', async () => {
    const target = await render(RegularPage, {
      ...pageProps,
      page: source,
      alternate: translation
    });
    expect(fullEditorHref(target)).toBe('/admin/edit/en/features');
  });

  it('opens the translation workspace from the paired translation view', async () => {
    const target = await render(RegularPage, {
      ...pageProps,
      locale: 'de',
      page: translation,
      alternate: source,
      translationMode: true
    });
    expect(fullEditorHref(target)).toBe(
      '/admin/edit/de/funktionen?translation=1#translation-workspace'
    );
  });

  it('opens the page being edited from a site-owned edit view', async () => {
    const target = await render(EditShellHarness, {
      data: {
        page: { ...source, slug: '' },
        alternate: { ...translation, slug: '' },
        locale: 'en',
        editMode: true,
        isAdmin: true,
        editableSurfaces: [testSurface],
        editorProfile: profile
      },
      values: {
        label: '',
        note: '',
        link: { href: '/en', label: '' },
        image: { src: '', alt: '' },
        cards: []
      }
    });
    expect(fullEditorHref(target)).toBe('/admin/edit/en/_home');
    // The edit view loads the rich text editor lazily; let that load finish
    // before the test environment is torn down.
    await import('@carlinacms/sveltekit/components/admin/RichTextEditor.svelte');
  });
});
