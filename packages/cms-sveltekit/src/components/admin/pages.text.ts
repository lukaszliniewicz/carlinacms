import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the pages list: creating originals and their translations. */
export const pagesText = defineInterfaceText({
  en: {
    pageTitle: 'Pages | {site} editor',
    editorTitle: 'Edit: {title} | {site} editor',
    heading: 'Pages and translations',
    introduction:
      'Create drafts in the original language, then translate them.',
    addPage: 'Add page',
    find: 'Find',
    lastChange: 'Last change',
    liveWithChanges: 'Unpublished changes',
    createTranslationDraft: 'Create draft',
    nothingFound: 'No page matches.',
    unfinishedCount: '{count} with something unfinished',
    addPageTitle: 'Add a page in {language}',
    addPageHelp:
      'It begins as a draft. Menus are separate, so unpublished pages do not get published menu links.',
    addressAfter: 'Address after /{code}/',
    newPagePlaceholder: 'new-page',
    translatedPagePlaceholder: 'translated-page',
    pageKind: 'Kind of page',
    standardPageKind: 'Standard page',
    standardPageKindHelp:
      'Heading, introduction, body, hero image and search settings.',
    createOriginalDraft: 'Create original draft',
    pagesHeading: 'Pages',
    pageCount: {
      one: '{count} page',
      other: '{count} pages'
    },
    editOnPage: 'Edit on page',
    noOriginal: 'This page has no original.',
    createTranslationInLanguage: 'Create translation: {language}'
  },
  pl: {
    pageTitle: 'Strony | Edytor witryny {site}',
    editorTitle: 'Edytuj: {title} | Edytor witryny {site}',
    heading: 'Strony i tłumaczenia',
    introduction:
      'Twórz wersje robocze w języku oryginału, a następnie je tłumacz.',
    addPage: 'Dodaj stronę',
    find: 'Znajdź',
    lastChange: 'Ostatnia zmiana',
    liveWithChanges: 'Nieopublikowane zmiany',
    createTranslationDraft: 'Utwórz wersję roboczą',
    nothingFound: 'Brak pasujących stron.',
    unfinishedCount: '{count} do dokończenia',
    addPageTitle: 'Dodaj stronę w języku: {language}',
    addPageHelp:
      'Zaczyna jako wersja robocza. Menu są osobne, więc nieopublikowane strony nie otrzymują opublikowanych linków w menu.',
    addressAfter: 'Adres po /{code}/',
    newPagePlaceholder: 'nowa-strona',
    translatedPagePlaceholder: 'nowy-adres',
    pageKind: 'Rodzaj strony',
    standardPageKind: 'Strona standardowa',
    standardPageKindHelp:
      'Nagłówek, wstęp, treść, obraz główny i ustawienia wyszukiwarek.',
    createOriginalDraft: 'Utwórz wersję roboczą oryginału',
    pagesHeading: 'Strony',
    pageCount: {
      one: '{count} strona',
      few: '{count} strony',
      many: '{count} stron',
      other: '{count} strony'
    },
    editOnPage: 'Edytuj na stronie',
    noOriginal: 'Ta strona nie ma oryginału.',
    createTranslationInLanguage: 'Utwórz tłumaczenie: {language}'
  },
  de: {
    pageTitle: 'Seiten | Editor für {site}',
    editorTitle: 'Bearbeiten: {title} | Editor für {site}',
    heading: 'Seiten und Übersetzungen',
    introduction:
      'Erstellen Sie Entwürfe in der Sprache des Originals und übersetzen Sie sie dann.',
    addPage: 'Seite hinzufügen',
    find: 'Suchen',
    lastChange: 'Letzte Änderung',
    liveWithChanges: 'Unveröffentlichte Änderungen',
    createTranslationDraft: 'Entwurf erstellen',
    nothingFound: 'Keine Seite gefunden.',
    unfinishedCount: '{count} mit etwas Unfertigem',
    addPageTitle: 'Fügen Sie eine Seite hinzu: {language}',
    addPageHelp:
      'Sie beginnt als Entwurf. Menüs sind getrennt, sodass unveröffentlichte Seiten keine veröffentlichten Menülinks erhalten.',
    addressAfter: 'Adresse nach /{code}/',
    newPagePlaceholder: 'neue-seite',
    translatedPagePlaceholder: 'neue-adresse',
    pageKind: 'Seitenart',
    standardPageKind: 'Standardseite',
    standardPageKindHelp:
      'Überschrift, Einleitung, Inhalt, Titelbild und Sucheinstellungen.',
    createOriginalDraft: 'Originalentwurf erstellen',
    pagesHeading: 'Seiten',
    pageCount: {
      one: '{count} Seite',
      other: '{count} Seiten'
    },
    editOnPage: 'Auf der Seite bearbeiten',
    noOriginal: 'Für diese Seite ist kein Original vorhanden.',
    createTranslationInLanguage: 'Übersetzung erstellen: {language}'
  }
});
