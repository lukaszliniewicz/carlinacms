import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the pages list: creating originals and their translations. */
export const pagesText = defineInterfaceText({
  en: {
    pageTitle: 'Pages | {site} editor',
    editorTitle: 'Edit: {title} | {site} editor',
    eyebrow: 'Content',
    heading: 'Pages and translations',
    introduction:
      'Create drafts in the original language, then compare them with a translation in one selected language.',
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
    compareWith: 'Compare with: {language}',
    editOnPage: 'Edit on page',
    noOriginal: 'This page has no original.',
    translationNotCreatedHelp:
      'Create a translation draft from the original. It stays unpublished until you publish it.',
    createTranslationInLanguage: 'Create translation: {language}'
  },
  pl: {
    pageTitle: 'Strony | Edytor witryny {site}',
    editorTitle: 'Edytuj: {title} | Edytor witryny {site}',
    eyebrow: 'Treść',
    heading: 'Strony i tłumaczenia',
    introduction:
      'Twórz wersje robocze w języku oryginału, a następnie porównuj je z tłumaczeniem w jednym wybranym języku.',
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
    compareWith: 'Porównaj: {language}',
    editOnPage: 'Edytuj na stronie',
    noOriginal: 'Ta strona nie ma oryginału.',
    translationNotCreatedHelp:
      'Utwórz wersję roboczą tłumaczenia na podstawie oryginału. Pozostaje nieopublikowana do czasu publikacji.',
    createTranslationInLanguage: 'Utwórz tłumaczenie: {language}'
  },
  de: {
    pageTitle: 'Seiten | Editor für {site}',
    editorTitle: 'Bearbeiten: {title} | Editor für {site}',
    eyebrow: 'Inhalt',
    heading: 'Seiten und Übersetzungen',
    introduction:
      'Erstellen Sie Entwürfe in der Sprache des Originals und vergleichen Sie sie dann mit einer Übersetzung in einer ausgewählten Sprache.',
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
    compareWith: 'Vergleichen: {language}',
    editOnPage: 'Auf der Seite bearbeiten',
    noOriginal: 'Für diese Seite ist kein Original vorhanden.',
    translationNotCreatedHelp:
      'Erstellen Sie einen Übersetzungsentwurf aus dem Original. Er bleibt unveröffentlicht, bis Sie ihn veröffentlichen.',
    createTranslationInLanguage: 'Übersetzung erstellen: {language}'
  }
});
