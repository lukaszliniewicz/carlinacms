// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { page } from '$app/state';
import NewsAdminScreen from '@carlinacms/module-news/components/NewsAdminScreen.svelte';
import NewsEditArticleLink from '@carlinacms/module-news/components/NewsEditArticleLink.svelte';
import NewsFrontendEditor from '@carlinacms/module-news/components/NewsFrontendEditor.svelte';

const locales = [
  { code: 'en', nativeName: 'English' },
  { code: 'pl', nativeName: 'Polski' }
];

const mounted: Array<Record<string, unknown>> = [];
function render(
  component: Parameters<typeof mount>[0],
  props: Record<string, unknown>
) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(component as never, { target, props: props as never })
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

describe('the News screens in the interface language', () => {
  it('renders the admin screen in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(NewsAdminScreen, {
      data: {
        editorName: 'Example editor',
        locales,
        primaryLocale: 'en',
        newsSlug: 'news',
        schedules: [],
        authors: [],
        ownAuthor: undefined,
        people: [],
        user: { name: 'Ada Editor' },
        isAdmin: true,
        translationReviewPolicy: 'advisory',
        groups: [
          {
            id: 'group-1',
            entry: {
              featured: true,
              archivedAt: null,
              lockVersion: 1,
              attributionMode: 'byline',
              authorName: 'Ada Editor',
              firstPublishedAt: '2026-01-02T10:00:00.000Z'
            },
            pages: {
              en: {
                id: 'page-1',
                locale: 'en',
                slug: 'hello',
                h1: 'Hello article',
                isLive: true,
                hasUnpublishedChanges: true,
                lockVersion: 2
              }
            }
          }
        ]
      },
      form: undefined
    });
    const text = normalized(target.textContent);

    expect(document.title).toBe('Aktualności | Example editor');
    expect(target.querySelector('.eyebrow')?.textContent?.trim()).toBe('Treść');
    expect(target.querySelector('h1')?.textContent?.trim()).toBe(
      'Aktualności i artykuły'
    );
    expect(text).toContain(
      'Utwórz jeden artykuł w oryginale, przetłumacz go obok siebie'
    );
    expect(
      [...target.querySelectorAll('h2')].map((heading) =>
        heading.textContent?.trim()
      )
    ).toEqual([
      'Twój profil autora',
      'Nowy artykuł w oryginale',
      'Grupy artykułów'
    ]);
    expect(text).toContain('Zapisz profil: angielski');
    expect(text).toContain('Zapisz profil: polski');
    expect(text).toContain('Zaczyna jako prywatna wersja robocza: angielski.');
    expect(text).toContain('Utwórz wersję roboczą artykułu');
    expect(text).toContain('1 artykuł');
    expect(text).toContain('Wyróżniony · Artykuł');
    expect(text).toContain('Pierwsza publikacja:');
    expect(text).toContain('Otwórz tłumaczenie obok siebie');
    expect(text).toContain('Zapisz szczegóły artykułu');
    expect(text).toContain(
      'Opublikowana · są nieopublikowane zmiany w wersji roboczej'
    );
    expect(text).toContain('Podgląd');
    expect(text).toContain('Brak tłumaczenia');
    expect(text).toContain('Utwórz tłumaczenie: polski');
    expect(text).toContain('Zarchiwizuj artykuł');
  });

  it('carries the schedule version and shows a stale-schedule refusal in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const article = (id: string, slug: string, scheduleVersion: number) => ({
      id,
      locale: 'en',
      slug,
      h1: slug,
      isLive: false,
      hasUnpublishedChanges: false,
      lockVersion: 4,
      scheduleVersion
    });
    const target = render(NewsAdminScreen, {
      data: {
        editorName: 'Example editor',
        locales,
        primaryLocale: 'en',
        newsSlug: 'news',
        schedules: [
          {
            id: 'schedule-1',
            pageId: 'page-scheduled',
            publishAt: '2026-12-24T10:00:00.000Z',
            completedAt: null,
            cancelledAt: null,
            version: 3
          }
        ],
        authors: [],
        ownAuthor: undefined,
        people: [],
        user: { name: 'Ada Editor' },
        isAdmin: true,
        translationReviewPolicy: 'advisory',
        groups: ['scheduled', 'unscheduled'].map((name) => ({
          id: `group-${name}`,
          entry: {
            featured: false,
            archivedAt: null,
            lockVersion: 1,
            attributionMode: 'byline',
            authorName: 'Ada Editor',
            firstPublishedAt: null
          },
          pages: {
            en: article(`page-${name}`, name, name === 'scheduled' ? 3 : 2)
          }
        }))
      },
      form: {
        success: false,
        code: 'page.schedule_changed_elsewhere',
        message: 'The scheduled publication changed elsewhere.'
      }
    });
    const version = (action: string) =>
      (
        target.querySelector(
          `form[action="?/${action}"] input[name="scheduleVersion"]`
        ) as HTMLInputElement | null
      )?.value;
    expect(version('cancelSchedule')).toBe('3');
    expect(version('schedule')).toBe('2');
    expect(normalized(target.textContent)).toContain(
      'Zaplanowana publikacja została zmieniona w innym miejscu'
    );
  });

  it('renders the frontend editor in Polish', async () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(NewsFrontendEditor, {
      data: {
        primaryLocale: 'en',
        newsSlug: 'news',
        locales,
        user: { name: 'Ada Editor' },
        isAdmin: true
      }
    });
    const text = normalized(target.textContent);

    expect(
      target.querySelector('.news-frontend-editor')?.getAttribute('aria-label')
    ).toBe('Edycja aktualności');
    expect(
      target.querySelector('.news-frontend-editor')?.getAttribute('lang')
    ).toBe('pl');
    expect(text).toContain('Wersje robocze artykułów są widoczne');
    expect(text).toContain('Nowy artykuł');

    target.querySelector<HTMLButtonElement>('.button-primary')?.click();
    await tick();

    const opened = normalized(target.textContent);
    expect(opened).toContain('Utwórz artykuł w oryginale');
    expect(opened).toContain('Tworzy to prywatną wersję roboczą: angielski.');
    expect(opened).toContain('Podpis autora');
    expect(opened).toContain('Utwórz artykuł i edytuj go');
    expect(opened).toContain(
      'Gdy strona będzie gotowa, użyj przycisku „Opublikuj” na pasku edycji.'
    );
  });

  it('renders the edit-article link in Polish and keeps it out of the public page', async () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(NewsEditArticleLink, {
      href: '/en/news/hello?edit=1'
    });
    const link = target.querySelector('a');

    expect(normalized(link?.textContent)).toBe('Edytuj artykuł →');
    expect(link?.getAttribute('href')).toBe('/en/news/hello?edit=1');

    const source = await readFile(
      'packages/modules/news/src/components/NewsIndexPage.svelte',
      'utf8'
    );
    expect(source).not.toContain('Loading news editor');
    expect(source).not.toContain("'Edit article'");
    expect(source).not.toContain('news-editor.text');
    expect(source).not.toContain('use-interface-text');
    expect(source).toContain("import('./NewsEditArticleLink.svelte')");
    expect(source).toContain('aria-busy="true"');
  });
});
