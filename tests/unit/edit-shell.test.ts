// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { PageContent } from '@carlinacms/core/content-types';
import { resolvePageEditorProfile } from '@carlinacms/core/page-editor-profile';
import EditShellHarness from '../support/editable/EditShellHarness.svelte';
import FallbackHarness from '../support/editable/FallbackHarness.svelte';
import { testSurface } from '../support/editable/surface';
import { jsonReply, pendingFetch } from '../helpers/pending-fetch';

const page: PageContent = {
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
  eyebrow: 'Calm progress.',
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

const values = {
  label: 'Calm collaboration',
  note: 'A short note.',
  link: { href: '/en/features', label: 'Explore' },
  image: { src: '/media/abc', alt: 'A desk' },
  cards: [
    { id: 'one', title: 'First' },
    { id: 'two', title: 'Second' }
  ]
};

const profile = resolvePageEditorProfile({
  id: 'test.standard',
  moduleId: 'test',
  label: 'Standard',
  description: 'Edit shell test profile.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: { body: false, seo: false }
});

async function renderShell(
  harness: typeof EditShellHarness | typeof FallbackHarness = EditShellHarness
) {
  const requests = pendingFetch();
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(harness, {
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
        values
      }
    })
  );
  // Placement settles once every primitive has mounted.
  await tick();
  await tick();
  flushSync();
  const textbox = (label: string) =>
    target.querySelector<HTMLElement>(
      `[role="textbox"][aria-label="${label}"]`
    );
  const type = (label: string, text: string) => {
    const element = textbox(label);
    if (!element) throw new Error(`No "${label}" field.`);
    element.textContent = text;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  const button = (text: string) =>
    [...target.querySelectorAll('button')].find(
      (candidate) =>
        candidate.textContent?.trim() === text ||
        candidate.getAttribute('aria-label') === text
    );
  const click = (text: string) => {
    const element = button(text);
    if (!element) throw new Error(`No "${text}" button.`);
    element.click();
    flushSync();
  };
  const state = () =>
    target.querySelector('.inline-editor-state span')?.textContent ?? '';
  return { target, view, requests, textbox, type, button, click, state };
}

describe('edit shell around a site page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("edits text in the site's own elements", async () => {
    const shell = await renderShell();
    const heading = shell.textbox('Page heading')!;

    expect(heading.closest('h1')).not.toBeNull();
    expect(heading.textContent).toBe('Make progress legible.');
    expect(heading.getAttribute('contenteditable')).toMatch(
      /plaintext-only|true/
    );
    expect(shell.textbox('Introduction')?.getAttribute('aria-multiline')).toBe(
      'true'
    );

    shell.type('Page heading', 'Progress, legibly.');
    shell.type('Title', 'Renamed first card');
    expect(shell.state()).toContain('Unsaved changes');

    shell.click('Save draft');
    expect(shell.requests).toHaveLength(1);
    const [request] = shell.requests;
    expect(request.method).toBe('PATCH');
    expect(request.url.pathname).toBe('/api/admin/pages/page-1');
    expect(request.json).toMatchObject({
      intent: 'save',
      h1: 'Progress, legibly.',
      lockVersion: 3
    });
    const saved = (request.json?.structuredContent as any).surfaces[
      'test.surface'
    ].values;
    expect(saved.cards[0]).toEqual({
      id: 'one',
      title: 'Renamed first card',
      subtitle: 'a'
    });
    await request.respond(
      jsonReply(200, { success: true, lockVersion: 4, message: 'Draft saved.' })
    );
    expect(shell.state()).toContain('Draft saved.');
    await unmount(shell.view);
  });

  it('reorders, hides and lists the fields the page does not show', async () => {
    const shell = await renderShell();

    const down = shell.button('Move Card down')!;
    down.focus();
    down.click();
    flushSync();
    // The moved card keeps focus on its controls; it is now last, so the
    // still-usable button takes it.
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Move Card up'
      )
    );
    expect(document.activeElement?.closest('.card')?.textContent).toContain(
      'First'
    );
    expect(
      [...shell.target.querySelectorAll('.card [role="textbox"]')].map(
        (element) => element.textContent
      )
    ).toEqual(['Second', 'First']);

    const toggle = shell.target.querySelector<HTMLInputElement>(
      '.cms-edit-visible input[type="checkbox"]'
    )!;
    toggle.click();
    flushSync();
    expect(
      shell.target.querySelector('.cms-edit-visible')?.classList
    ).toContain('cms-edit-hidden');

    // The harness does not show the page hero, its eyebrow, `extra` or the
    // cards' subtitle.
    expect(shell.button('More fields (4)')).toBeDefined();

    shell.click('Save draft');
    // The eyebrow is a page field like the heading, saved with the page.
    expect(shell.requests[0].json?.eyebrow).toBe('Calm progress.');
    const surface = (shell.requests[0].json?.structuredContent as any).surfaces[
      'test.surface'
    ];
    expect(surface.values.cards.map((card: { id: string }) => card.id)).toEqual(
      ['two', 'one']
    );
    expect(surface.visibility).toEqual({ note: false });
    await unmount(shell.view);
  });

  it('keeps links and images from leaving the editor', async () => {
    const shell = await renderShell();
    const link = shell.target.querySelector<HTMLAnchorElement>('a.cta')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    // The site placed each chip inside its own element.
    expect(
      shell.target.querySelector('figure.frame .cms-edit-media-controls')
    ).not.toBeNull();
    expect(
      shell.button('Edit: Call to action')?.closest('.cms-edit-link')
    ).not.toBeNull();
    await unmount(shell.view);
  });

  it('places the controls itself when the site does not', async () => {
    const shell = await renderShell(FallbackHarness);

    const link = shell.button('Edit: Call to action');
    const image = shell.button('Change: Image');
    expect(
      link?.closest('.cms-edit-link')?.querySelector('a.cta')
    ).not.toBeNull();
    expect(
      image?.closest('.cms-edit-media')?.querySelector('img')
    ).not.toBeNull();
    expect(shell.target.querySelectorAll('.cms-edit-controls')).toHaveLength(2);
    await unmount(shell.view);
  });

  it('leaves Escape in a dialog opened from the field panel to the dialog', async () => {
    // jsdom has no modal dialogs.
    for (const name of ['showModal', 'close'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLDialogElement.prototype,
        name
      );
      Object.defineProperty(HTMLDialogElement.prototype, name, {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = name === 'showModal';
        }
      });
      onTestFinished(() => {
        if (descriptor)
          Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
        else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
      });
    }
    const shell = await renderShell();
    shell.click('More fields (4)');
    // The panel is a lazy chunk that pulls in the rich-text editor, which
    // can take seconds to transform when this file runs on its own.
    const panel = await vi.waitFor(
      () => {
        const element =
          shell.target.querySelector<HTMLElement>('.cms-edit-panel');
        if (!element) throw new Error('The panel has not opened.');
        return element;
      },
      { timeout: 15_000 }
    );
    const escape = (target: Element) => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      );
      flushSync();
    };

    [...panel.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Add: Hero image'))
      ?.click();
    flushSync();
    const dialog = await vi.waitFor(() => {
      const element = panel.querySelector('dialog');
      if (!element) throw new Error('The dialog has not opened.');
      return element;
    });
    escape(dialog.querySelector('button') ?? dialog);
    expect(shell.target.querySelector('.cms-edit-panel')).not.toBeNull();

    escape(panel.querySelector('h2')!);
    expect(shell.target.querySelector('.cms-edit-panel')).toBeNull();
    await unmount(shell.view);
  });

  it('shows a refused save beside the field it belongs to', async () => {
    const shell = await renderShell();
    shell.type('Label', 'x'.repeat(41));
    shell.click('Save draft');
    await shell.requests[0].respond(
      jsonReply(422, {
        success: false,
        message: 'The draft was not saved.',
        fieldErrors: { h1: ['Enter a heading.'] },
        structuredContentIssues: [
          {
            severity: 'error',
            code: 'text_too_long',
            path: 'structuredContent.surfaces.test.surface.values.label',
            message: 'Label must be 40 characters or fewer.'
          }
        ]
      })
    );

    const label = shell.textbox('Label')!;
    expect(label.getAttribute('aria-invalid')).toBe('true');
    const issues = document.getElementById(
      label.getAttribute('aria-describedby')!.split(' ')[0]
    );
    expect(issues?.textContent).toContain(
      'Label must be 40 characters or fewer.'
    );
    expect(shell.textbox('Page heading')?.getAttribute('aria-invalid')).toBe(
      'true'
    );
    await unmount(shell.view);
  });
});
