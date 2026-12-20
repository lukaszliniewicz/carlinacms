// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import PageEditor from '@carlinacms/sveltekit/components/admin/PageEditor.svelte';
import HeroPanel from '@carlinacms/sveltekit/components/page-panels/HeroPanel.svelte';
import SearchPanel from '@carlinacms/sveltekit/components/page-panels/SearchPanel.svelte';
import SharingPanel from '@carlinacms/sveltekit/components/page-panels/SharingPanel.svelte';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/cms${path}` }));

const media = {
  locale: 'en',
  sourceLocale: 'en',
  locales: [],
  picker: 'dialog' as const
};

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
const typeInto = (
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) => {
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
};
const buttonIn = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find(
    (button) => button.textContent?.replace(/\s+/g, ' ').trim() === text
  );

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the shared page panels', () => {
  it('shows what an empty search field falls back to', () => {
    const onchange = vi.fn();
    const target = render(SearchPanel, {
      value: { seoTitle: '', metaDescription: '', excludeFromSearch: false },
      fallbacks: { h1: 'Welcome home', introduction: 'A calm place.' },
      address: '/en',
      onchange
    });
    const title = target.querySelector<HTMLInputElement>(
      'input[name="seoTitle"]'
    )!;
    expect(title.placeholder).toBe('Welcome home');
    expect(target.textContent).toContain('Empty, so the page heading is used.');
    expect(target.querySelector('figure')?.textContent).toContain(
      'Welcome home'
    );
    expect(target.querySelector('figure')?.textContent).toContain(
      'A calm place.'
    );

    typeInto(title, 'A better title');
    expect(onchange).toHaveBeenLastCalledWith({ seoTitle: 'A better title' });
    target
      .querySelector<HTMLInputElement>('input[name="excludeFromSearch"]')!
      .click();
    expect(onchange).toHaveBeenLastCalledWith({ excludeFromSearch: true });
  });

  it('says how much room is left near the limit', () => {
    const target = render(SearchPanel, {
      value: {
        seoTitle: 'x'.repeat(250),
        metaDescription: '',
        excludeFromSearch: false
      },
      onchange: () => {}
    });
    expect(target.textContent).toContain('5 characters left.');
  });

  it('changes the hero layout and shows each problem beside its field', () => {
    const onchange = vi.fn();
    const target = render(HeroPanel, {
      value: {
        mediaId: 'hero-1',
        src: '/media/hero-1',
        variant: 'split',
        alt: '',
        decorative: false,
        focalX: 50,
        focalY: 50
      },
      issues: (key: string) =>
        key === 'heroAlt' ? ['Describe the image or mark it decorative.'] : [],
      fallbacks: {},
      media,
      onchange
    });
    target.querySelector<HTMLInputElement>('input[value="overlay"]')!.click();
    expect(onchange).toHaveBeenLastCalledWith({ variant: 'overlay' });

    const alt = target.querySelector<HTMLTextAreaElement>(
      'textarea[name="heroAlt"]'
    )!;
    expect(alt.getAttribute('aria-invalid')).toBe('true');
    const described = alt
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(described).toContain('Describe the image or mark it decorative.');
    expect(
      target.querySelector('[data-editor-field="heroAlt"]')?.contains(alt)
    ).toBe(true);
  });

  it('brings the new image description when the image changes', async () => {
    const requests = pendingFetch();
    stubModalDialogs();
    const onchange = vi.fn();
    const target = render(HeroPanel, {
      value: {
        mediaId: 'desk',
        src: '/media/desk',
        variant: 'split',
        alt: 'A desk by a window',
        decorative: false,
        focalX: 50,
        focalY: 50
      },
      issues: () => [],
      fallbacks: {},
      media,
      onchange
    });
    const asset = (id: string, alt: string) => ({
      id,
      filename: `${id}.jpg`,
      mimeType: 'image/jpeg',
      src: `/media/${id}`,
      width: 1200,
      height: 800,
      focalX: 50,
      focalY: 50,
      localizations: { en: alt }
    });
    const choose = async (filename: string) => {
      const sent = requests.length;
      buttonIn(target, 'Replace hero image')!.click();
      flushSync();
      const library = await vi.waitFor(
        () => {
          const request = requests
            .slice(sent)
            .find((entry) => entry.url.pathname.endsWith('/api/admin/media'));
          if (!request) throw new Error('No library request yet.');
          return request;
        },
        { timeout: 15_000 }
      );
      await library.respond(
        jsonReply(200, {
          assets: [asset('garden', 'A garden path'), asset('desk', 'A desk')]
        })
      );
      document
        .querySelector<HTMLButtonElement>(
          `button[aria-label="Use: ${filename}"]`
        )!
        .click();
      flushSync();
    };

    await choose('garden.jpg');
    expect(onchange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mediaId: 'garden',
        alt: 'A garden path',
        decorative: false
      })
    );
    await choose('desk.jpg');
    expect(onchange).toHaveBeenLastCalledWith(
      expect.objectContaining({ mediaId: 'desk', alt: 'A desk by a window' })
    );
  });

  it('keeps a decorative image description posted but read-only', () => {
    const target = render(HeroPanel, {
      value: {
        mediaId: 'hero-1',
        src: '/media/hero-1',
        variant: 'split',
        alt: 'Kept for later',
        decorative: true,
        focalX: 50,
        focalY: 50
      },
      media,
      onchange: () => {}
    });
    const alt = target.querySelector<HTMLTextAreaElement>(
      'textarea[name="heroAlt"]'
    )!;
    expect(alt.readOnly).toBe(true);
    expect(alt.disabled).toBe(false);
  });

  it('posts the image details even before an image is chosen', () => {
    const form = document.createElement('form');
    document.body.append(form);
    const view = flushSync(() =>
      mount(HeroPanel, {
        target: form,
        props: {
          value: {
            mediaId: null,
            variant: 'overlay',
            alt: 'An old description',
            decorative: false,
            focalX: 30,
            focalY: 70
          },
          media,
          onchange: () => {}
        }
      })
    );
    mounted.push(view as Record<string, unknown>);
    const posted = new FormData(form);
    // The image id is the editor's to send, and only once it changes.
    expect(posted.has('heroMediaId')).toBe(false);
    expect(posted.get('heroVariant')).toBe('overlay');
    expect(posted.get('heroAlt')).toBe('An old description');
    expect(posted.get('heroFocalX')).toBe('30');
    expect(posted.get('heroFocalY')).toBe('70');
    expect(posted.getAll('heroAlt')).toHaveLength(1);
  });

  it('says which image a page without its own shares', () => {
    const props = {
      value: {
        socialTitle: '',
        socialDescription: '',
        socialMediaId: null,
        socialImageAlt: ''
      },
      media,
      onchange: () => {}
    };
    expect(
      render(SharingPanel, { ...props, heroSrc: '/media/hero-1' }).textContent
    ).toContain('Without an image of its own, the page shares its hero image.');
    expect(render(SharingPanel, props).textContent).toContain(
      "the page shares the site's default image."
    );
  });

  it('lets the host take back a removed shared image', () => {
    const onremove = vi.fn();
    const target = render(SharingPanel, {
      value: {
        socialTitle: '',
        socialDescription: '',
        socialMediaId: 'social-1',
        socialSrc: '/media/social-1/social.jpg',
        socialImageAlt: 'A view'
      },
      media,
      onchange: () => {},
      onremove
    });
    buttonIn(target, 'Remove shared image')!.click();
    expect(onremove).toHaveBeenCalledOnce();
  });
});

const adminPage: PageContent = {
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
  hero: '/media/hero-1',
  heroAlt: 'A garden',
  heroFocalX: 40,
  heroFocalY: 60,
  lockVersion: 1,
  seo: {
    title: '',
    description: 'About us',
    socialImage: '/media/social-1/social.jpg',
    socialMediaId: 'social-1',
    socialImageAlt: 'A view'
  },
  updatedAt: '2026-12-04T10:00:00.000Z'
};
const adminProfile = resolvePageEditorProfile({
  id: 'example.standard',
  moduleId: 'example',
  label: 'Standard',
  description: 'Panel test editor.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, hero: true, seo: true }
});

describe('the admin editor with the shared panels', () => {
  const renderAdmin = (
    props: { form?: unknown; source?: PageContent; page?: PageContent } = {}
  ) => {
    stubModalDialogs();
    const requests = pendingFetch();
    const target = render(PageEditor, {
      page: adminPage,
      editorProfile: adminProfile,
      editableSurfaces: [],
      isAdmin: true,
      ...props
    });
    const click = (label: string, root: ParentNode = target) => {
      const button = buttonIn(root, label);
      if (!button) throw new Error(`No "${label}" button.`);
      button.click();
      flushSync();
    };
    /** Saves the draft and returns what the save sent. */
    const save = () => {
      click('Save draft');
      const request = requests.at(-1)!;
      return request.form ?? new FormData();
    };
    const status = () =>
      target.querySelector('.save-status')?.textContent ?? '';
    return { target, requests, click, save, status };
  };
  const sharingIn = (root: ParentNode) =>
    root.querySelector<HTMLElement>('[aria-labelledby="sharing-panel-title"]')!;

  it('saves every panel field, and an image only once it changes', () => {
    const { target, save } = renderAdmin();
    expect(target.textContent).toContain('Hero image');
    expect(target.textContent).toContain('Search results');
    expect(target.textContent).toContain('When shared');
    target
      .querySelector<HTMLInputElement>('input[name="heroDecorative"]')!
      .click();
    flushSync();
    const sent = save();
    expect(sent.get('heroAlt')).toBe('A garden');
    expect(sent.get('heroDecorative')).toBe('true');
    expect(sent.get('heroFocalX')).toBe('40');
    expect(sent.get('metaDescription')).toBe('About us');
    expect(sent.get('socialImageAlt')).toBe('A view');
    expect(sent.getAll('heroAlt')).toHaveLength(1);
    expect(sent.has('heroMediaId')).toBe(false);
    expect(sent.has('socialMediaId')).toBe(false);
  });

  it('names each image button after its image', () => {
    const { target } = renderAdmin();
    const names = [...target.querySelectorAll('.editor-side-panels button')]
      .map((button) => button.textContent?.replace(/\s+/g, ' ').trim())
      .filter((name) => name?.includes('image'));
    expect(names).toEqual(
      expect.arrayContaining([
        'Replace hero image',
        'Remove hero image',
        'Replace shared image',
        'Remove shared image'
      ])
    );
    expect(new Set(names).size).toBe(names.length);
  });

  it('removes the shared image by sending an empty id', () => {
    const { target, click, save } = renderAdmin();
    click('Remove shared image', sharingIn(target));
    expect(sharingIn(target).textContent).toContain('shares its hero image');
    const sent = save();
    expect(sent.get('socialMediaId')).toBe('');
    expect(sent.has('heroMediaId')).toBe(false);
  });

  it('keeps the images a refused save posted', () => {
    const { save } = renderAdmin({
      form: { values: { heroMediaId: '', socialMediaId: 'social-2' } }
    });
    const sent = save();
    expect(sent.get('heroMediaId')).toBe('');
    expect(sent.get('socialMediaId')).toBe('social-2');
  });

  it('does not save, or count as a change, when the media library searches', async () => {
    const { target, requests, click, status } = renderAdmin();
    const before = status();
    click('Replace hero image');
    const search = await vi.waitFor(
      () => {
        const form = document.querySelector<HTMLFormElement>(
          'form.media-library-search'
        );
        if (!form) throw new Error('No library search yet.');
        return form;
      },
      { timeout: 15_000 }
    );
    const query = search.querySelector<HTMLInputElement>('input')!;
    typeInto(query, 'garden');
    expect(status()).toBe(before);
    const sent = requests.length;
    search.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    flushSync();
    expect(
      requests.slice(sent).filter((request) => request.method === 'POST')
    ).toHaveLength(0);
    void target;
  });

  const source: PageContent = {
    ...adminPage,
    id: 'page-en',
    locale: 'en',
    lockVersion: 2
  };
  const translation: PageContent = {
    ...adminPage,
    id: 'page-fr',
    locale: 'fr',
    slug: 'a-propos',
    h1: 'À propos',
    lockVersion: 4
  };

  it('saves an image changed before switching to the translation view', () => {
    const { target, click, save } = renderAdmin({ page: translation, source });
    click('Standard editor');
    click('Remove shared image', sharingIn(target));
    click('Translation view');
    const sent = save();
    expect(sent.get('socialMediaId')).toBe('');
  });

  it('sends a changed image with a pair save', async () => {
    const { target, requests, click } = renderAdmin({
      page: translation,
      source
    });
    const section = target.querySelector<HTMLDetailsElement>(
      'details.translation-workspace-section'
    )!;
    section.open = true;
    section.dispatchEvent(new Event('toggle'));
    flushSync();
    typeInto(
      target.querySelector<HTMLInputElement>(
        '.translation-source-value input'
      )!,
      'About us'
    );
    click('Standard editor');
    click('Remove shared image', sharingIn(target));
    click('Save both drafts');
    const pair = requests.at(-1)!;
    expect(pair.method).toBe('PATCH');
    expect(pair.json?.target).toMatchObject({ socialMediaId: null });
    expect(pair.json?.target).not.toHaveProperty('heroMediaId');
  });
});

const frontendPage: PageContent = {
  ...adminPage,
  slug: '',
  seo: { ...adminPage.seo, title: 'Home' }
};
const frontendProfile = resolvePageEditorProfile({
  id: 'test.standard',
  moduleId: 'test',
  label: 'Standard',
  description: 'Panel test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, seo: true, structuredContent: false }
});

describe('search and sharing in frontend editing', () => {
  async function renderShell() {
    stubModalDialogs();
    const requests = pendingFetch();
    const target = render(EditShellHarness, {
      data: {
        page: frontendPage,
        locale: 'en',
        editMode: true,
        isAdmin: true,
        editableSurfaces: [],
        editorProfile: frontendProfile
      },
      values: {}
    });
    await tick();
    await tick();
    flushSync();
    const more = [...document.querySelectorAll('button')].find((button) =>
      button.textContent?.trim().startsWith('More fields')
    );
    return { target, requests, more };
  }

  it('edits them under More fields and saves them with the page', async () => {
    const shell = await renderShell();
    expect(shell.more).toBeDefined();
    shell.more!.click();
    const title = await vi.waitFor(
      () => {
        const field = document.querySelector<HTMLInputElement>(
          '.cms-edit-panel input[name="seoTitle"]'
        );
        if (!field) throw new Error('No search title yet.');
        return field;
      },
      { timeout: 15_000 }
    );
    expect(document.querySelector('.cms-edit-panel')?.textContent).toContain(
      'When shared'
    );
    typeInto(title, 'Notes that stay readable');

    buttonIn(document, 'Save draft')!.click();
    flushSync();
    const save = shell.requests.at(-1)!;
    expect(save.json?.seoTitle).toBe('Notes that stay readable');
    expect(save.json?.metaDescription).toBe('About us');
    // Unchanged, the shared image is left to the server as it is.
    expect(save.json).not.toHaveProperty('socialMediaId');
    await save.respond(jsonReply(200, { success: true, lockVersion: 2 }));
  });

  it('sends a shared image put back after a save', async () => {
    const shell = await renderShell();
    shell.more!.click();
    const panel = await vi.waitFor(
      () => {
        const element = document.querySelector<HTMLElement>(
          '.cms-edit-panel [aria-labelledby$="-sharing"]'
        );
        if (!element) throw new Error('No sharing panel yet.');
        return element;
      },
      { timeout: 15_000 }
    );
    buttonIn(panel, 'Remove shared image')!.click();
    flushSync();
    buttonIn(document, 'Save draft')!.click();
    flushSync();
    const removal = shell.requests.at(-1)!;
    expect(removal.json?.socialMediaId).toBeNull();
    await removal.respond(jsonReply(200, { success: true, lockVersion: 4 }));

    buttonIn(document, 'Undo')!.click();
    flushSync();
    buttonIn(document, 'Save draft')!.click();
    flushSync();
    expect(shell.requests.at(-1)!.json?.socialMediaId).toBe('social-1');
  });

  it('takes back a removed shared image', async () => {
    const shell = await renderShell();
    shell.more!.click();
    const panel = await vi.waitFor(
      () => {
        const element = document.querySelector<HTMLElement>(
          '.cms-edit-panel [aria-labelledby$="-sharing"]'
        );
        if (!element) throw new Error('No sharing panel yet.');
        return element;
      },
      { timeout: 15_000 }
    );
    buttonIn(panel, 'Remove shared image')!.click();
    flushSync();
    expect(document.querySelector('.cms-undo-notice p')?.textContent).toBe(
      'Shared image removed.'
    );
    expect(panel.textContent).toContain('shares its hero image');

    buttonIn(document, 'Undo')!.click();
    flushSync();
    expect(panel.querySelector('img')).not.toBeNull();
  });
});
