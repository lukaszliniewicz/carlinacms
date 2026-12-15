// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import PeopleAdminScreen from '@carlinacms/module-people/components/PeopleAdminScreen.svelte';
import PeopleDirectoryEditor from '@carlinacms/module-people/components/PeopleDirectoryEditor.svelte';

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

const personEn = {
  id: 'person-en',
  locale: 'en',
  name: 'Ada Example',
  summary: 'Example summary',
  biographyHtml: '<p>Biography</p>',
  image: '/media/ada',
  imageWidth: 350,
  imageHeight: 350,
  alt: 'Ada Example',
  order: 1,
  portraitMediaId: 'portrait-1',
  lockVersion: 2,
  status: 'published' as const,
  needsReview: false
};
const personPl = {
  ...personEn,
  id: 'person-pl',
  locale: 'pl',
  sourceMemberId: 'person-en',
  status: 'draft' as const,
  needsReview: true,
  translationStatus: 'outdated' as const
};

describe('the people screens in Polish', () => {
  it('renders the team administration screen in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(PeopleAdminScreen, {
      data: {
        locales: [
          { code: 'en', nativeName: 'English' },
          { code: 'pl', nativeName: 'Polski' }
        ],
        primaryLocale: 'en',
        targetLocale: 'pl',
        targetLocales: [{ code: 'pl', nativeName: 'Polski' }],
        translationReviewPolicy: 'advisory',
        pairs: [
          {
            key: 'ada',
            members: { en: personEn, pl: personPl }
          }
        ]
      },
      form: undefined
    });

    expect(document.title).toBe('Zespół | Edytor CMS');
    expect(target.querySelector('h1')?.textContent).toBe('Tłumaczenia zespołu');
    expect(target.textContent).toContain('Osoby');
    expect(target.textContent).toContain(
      'Edytuj oryginał i jedno wybrane tłumaczenie obok siebie.'
    );
    expect(target.querySelector('.language-chip')?.textContent).toBe('Polski');
    // Names and content stay as given; controls and statuses are translated.
    expect(target.textContent).toContain('Ada Example');
    expect(target.textContent).toContain(
      'Oryginał: angielski → tłumaczenie: polski'
    );
    expect(target.textContent).toContain('Opublikowana');
    expect(target.textContent).toContain('Wersja robocza');
    expect(target.textContent).not.toContain('Team translations');
    expect(target.textContent).not.toContain('source');
    expect(target.textContent).not.toContain('target');
  });

  it('renders the directory editor chrome in Polish and keeps public words', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(PeopleDirectoryEditor, {
      members: [{ ...personEn, status: 'draft' as const }],
      sourceMembers: [],
      locale: 'en',
      locales: [
        { code: 'en', nativeName: 'English' },
        { code: 'pl', nativeName: 'Polski' }
      ],
      primaryLocale: 'en',
      translationReviewPolicy: 'advisory',
      editMode: true,
      isAdmin: true
    });

    expect(target.textContent).toContain('Edytuj zespół');
    expect(target.textContent).toContain(
      'Dodawaj, edytuj, usuwaj lub zmieniaj kolejność członków na stronie.'
    );
    expect(target.textContent).toContain('Dodaj członka');
    // Member content stays as given.
    expect(target.textContent).toContain('Ada Example');
    expect(target.textContent).toContain('Example summary');
    expect(
      target.querySelector('.team-card-editor')?.getAttribute('aria-label')
    ).toBe('Przyciski edycji: Ada Example');
    expect(target.textContent).toContain('Edytuj: Ada Example');
    expect(target.textContent).toContain('Wersja robocza');
    // The public heading still comes from the content-language messages.
    expect(target.textContent).toContain('Team members');
    expect(target.textContent).not.toContain('Edit team');
    expect(target.textContent).not.toContain('Add member');
  });
});
