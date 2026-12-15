// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminMedia from '@carlinacms/sveltekit/components/admin/AdminMedia.svelte';

const locales = [
  { code: 'en', nativeName: 'English' },
  { code: 'pl', nativeName: 'Polski' }
];

const assets = [
  {
    id: 'image-1',
    originalFilename: 'river.jpg',
    mimeType: 'image/jpeg',
    width: 1200,
    height: 800,
    byteSize: 204800,
    focalX: 50,
    focalY: 50,
    lockVersion: 1
  },
  {
    id: 'video-1',
    originalFilename: 'tour.mp4',
    mimeType: 'video/mp4',
    width: null,
    height: null,
    byteSize: 102400,
    focalX: 50,
    focalY: 50,
    lockVersion: 1
  },
  {
    id: 'document-1',
    originalFilename: 'notes.pdf',
    mimeType: 'application/pdf',
    width: null,
    height: null,
    byteSize: 51200,
    focalX: 50,
    focalY: 50,
    lockVersion: 1
  }
];

const libraryData = (overrides: Record<string, unknown> = {}) => ({
  siteName: 'Northstar',
  primaryLocale: 'en',
  targetLocale: 'pl',
  targetLocales: locales,
  locales,
  assets,
  variants: [
    {
      mediaId: 'image-1',
      kind: 'management',
      format: 'webp',
      width: 600,
      height: 400
    },
    {
      mediaId: 'image-1',
      kind: 'display',
      format: 'jpeg',
      width: 1200,
      height: 800
    }
  ],
  query: '',
  nextCursor: null,
  hasMore: true,
  isAdmin: true,
  ...overrides
});

const mounted: Array<Record<string, unknown>> = [];
function render(data: Record<string, unknown>) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(AdminMedia, { target, props: { data, form: undefined } })
  );
  mounted.push(view as Record<string, unknown>);
  return target;
}

const normalized = (value: string | null | undefined) =>
  (value ?? '').replace(/\s+/gu, ' ').trim();

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('the media library in the interface language', () => {
  it('renders in Polish, reusing the media picker words', async () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(libraryData() as Record<string, unknown>);
    const text = normalized(target.textContent);

    expect(document.title).toBe('Biblioteka mediów | Edytor witryny Northstar');
    expect(target.querySelector('h1')?.textContent?.trim()).toBe(
      'Biblioteka mediów'
    );
    expect(target.querySelector('.eyebrow')?.textContent?.trim()).toBe('Pliki');
    expect(text).toContain(
      'Prześlij obrazy, wideo lub dokumenty, a następnie edytuj opisy w oryginale i w tłumaczeniu oraz ustaw punkt, który pozostaje w polu widzenia.'
    );

    const selector = target.querySelector('.target-locale-selector')!;
    expect(normalized(selector.textContent)).toContain('Język tłumaczenia');
    expect(
      [...selector.querySelectorAll('option')].map((option) =>
        option.textContent?.trim()
      )
    ).toEqual(['Angielski (en)', 'Polski (pl)']);

    expect(
      target.querySelector('#media-add-heading')?.textContent?.trim()
    ).toBe('Dodaj pliki do biblioteki');
    expect(
      target.querySelector('label[for="media-file"]')?.textContent?.trim()
    ).toBe('Wybierz plik');
    expect(normalized(target.querySelector('.field-help')?.textContent)).toBe(
      'JPEG, PNG, WebP, AVIF, Wideo MP4, Wideo WebM, Napisy WebVTT, SVG lub PDF · wideo do 100 MB · napisy do 2 MB · inne pliki do 25 MB · obrazy do 40 MP'
    );
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      normalized(button.textContent)
    );
    expect(buttons).toContain('Prześlij wybrany plik');
    expect(text).toContain('Znajdź obraz na otwartej licencji');
    expect(buttons).toContain('Szukaj w Openverse');

    expect(target.querySelector('.section-title h2')?.textContent?.trim()).toBe(
      'Biblioteka'
    );
    expect(
      target.querySelector('.section-title span')?.textContent?.trim()
    ).toBe('3 pliki na tej stronie');
    expect(
      target
        .querySelector('label[for="admin-media-query"]')
        ?.textContent?.trim()
    ).toBe('Szukaj w bibliotece mediów');
    expect(
      target
        .querySelector<HTMLInputElement>('#admin-media-query')
        ?.getAttribute('placeholder')
    ).toBe('Szukaj nazw plików');
    expect(buttons).toContain('Szukaj');

    // File names are content and stay as they are.
    expect(
      [...target.querySelectorAll('.media-card-summary h3')].map((heading) =>
        heading.textContent?.trim()
      )
    ).toEqual(['river.jpg', 'tour.mp4', 'notes.pdf']);
    expect(
      [...target.querySelectorAll('.media-card-summary p')].map((summary) =>
        normalized(summary.textContent)
      )
    ).toEqual([
      '1200 × 800 · 200 KB · 2 warianty',
      '100 KB · Wideo MP4',
      '50 KB · Dokument PDF'
    ]);
    expect(text).not.toContain('image / jpeg');
    expect(text).not.toContain('video / mp4');
    expect(text).not.toContain('application / pdf');

    expect(target.querySelector('video')?.getAttribute('aria-label')).toBe(
      'Podgląd: tour.mp4'
    );

    const deleteButtons = [
      ...target.querySelectorAll<HTMLButtonElement>('.media-delete-form button')
    ];
    expect(deleteButtons[0]?.getAttribute('aria-label')).toBe(
      'Usuń na stałe: river.jpg'
    );
    expect(deleteButtons[0]?.getAttribute('title')).toBe('Usuń na stałe');

    const editButtons = [
      ...target.querySelectorAll<HTMLButtonElement>('.media-card-edit')
    ];
    // The accessible name starts with the visible text and names the file
    // in a visually hidden span, instead of replacing the visible label.
    expect(editButtons.map((button) => normalized(button.textContent))).toEqual(
      [
        'Punkt w polu widzenia i opis: river.jpg',
        'Punkt w polu widzenia i opis: tour.mp4',
        'Edytuj opisy: notes.pdf'
      ]
    );
    for (const button of editButtons)
      expect(button.getAttribute('aria-label')).toBeNull();

    expect(
      target.querySelector('nav[aria-label]')?.getAttribute('aria-label')
    ).toBe('Strony biblioteki mediów');
    expect(
      normalized(target.querySelector('.openverse-pagination')?.textContent)
    ).toBe('Wczytaj starsze media');

    // A search with results words the matching count.
    const searched = render(
      libraryData({ query: 'river' }) as Record<string, unknown>
    );
    expect(
      searched.querySelector('.section-title span')?.textContent?.trim()
    ).toBe('3 pasujące pliki na tej stronie');
    expect(
      searched.querySelector<HTMLInputElement>('#admin-media-query')?.value
    ).toBe('river');
  });
});
