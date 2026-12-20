// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminRevisions from '@carlinacms/sveltekit/components/admin/AdminRevisions.svelte';
import StructuredSurfaceEditor from '@carlinacms/sveltekit/components/admin/StructuredSurfaceEditor.svelte';
import { testSurface } from '../support/editable/surface';

// jsdom cannot measure a range, and the rich-text editor measures it.
if (!('getClientRects' in Range.prototype)) {
  Object.assign(Range.prototype, {
    getClientRects: () => Object.assign([], { item: () => null }),
    getBoundingClientRect: () => new DOMRect()
  });
}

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
  delete page.data.interfaceLanguage;
});

describe('the translation and revision views in Polish', () => {
  it('renders the version history in Polish with lang set', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminRevisions, {
      data: {
        siteName: 'Example',
        canRestore: true,
        page: {
          id: 'page-1',
          h1: 'Home',
          locale: 'en',
          slug: '',
          lockVersion: 4
        },
        revisions: [
          {
            id: 'rev-2',
            number: 2,
            createdAt: '2026-12-09T09:00:00.000Z',
            heading: 'Home',
            createdByName: 'Ada Editor',
            changes: [{ key: 'heading', label: 'Heading' }]
          }
        ]
      }
    });

    const header = target.querySelector<HTMLElement>(
      'header.admin-page-heading'
    )!;
    expect(header.getAttribute('lang')).toBe('pl');
    expect(header.textContent).toContain('Historia publikacji');
    expect(header.textContent).toContain('Historia: Home');
    expect(header.textContent).toContain('Wróć do edytora');
    expect(target.textContent).toContain('Opublikowane wersje');
    expect(target.textContent).toContain('Wersja 2: Home');
    expect(target.textContent).toContain('Zmieniono: Nagłówek strony');
    expect(target.textContent).not.toContain('Published versions');
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(buttons).toContain('Podgląd');
    expect(buttons).toContain('Przywróć jako wersję roboczą');
  });

  it('renders structured fields in Polish with lang set', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(StructuredSurfaceEditor, {
      surfaces: [testSurface],
      value: {
        formatVersion: 1,
        surfaces: {
          'test.surface': {
            schemaVersion: 1,
            values: {
              label: 'Calm collaboration',
              note: 'A short note.',
              link: { href: '/en/features', label: 'Explore' },
              image: {
                mediaId: 'abc',
                alt: 'A desk',
                focalX: 50,
                focalY: 50
              },
              cards: [
                { id: 'one', title: 'First', subtitle: 'a' },
                { id: 'two', title: 'Second', subtitle: 'b' }
              ]
            }
          }
        }
      },
      onchange: vi.fn()
    });

    const root = target.querySelector<HTMLElement>(
      '.structured-surface-editor'
    )!;
    expect(root.getAttribute('lang')).toBe('pl');
    expect(target.textContent).toContain('Widoczne');
    expect(target.textContent).toContain('2 elementy: Card');
    expect(target.textContent).toContain('Dodaj: Card');
    expect(target.textContent).toContain('Cel linku');
    expect(target.textContent).toContain(
      'Pozostaw w polu widzenia, w poziomie'
    );
    expect(target.textContent).not.toContain('Schema 1');
    expect(target.textContent).not.toContain('Visible');
  });
});
