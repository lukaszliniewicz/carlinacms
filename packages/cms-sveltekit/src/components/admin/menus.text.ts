import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the admin menus screen: menu areas, links and their order. */
export const menusText = defineInterfaceText({
  en: {
    pageTitle: 'Menus | {site} editor',
    structure: 'Structure',
    title: 'Menus',
    introduction:
      'Pages and menu placement are separate. Add a published page or a custom link, translate its label and destination, and then set its order.',
    translationLanguage: 'Translation language',
    switchLanguageDiscard: 'Switch language and discard unsaved changes?',
    maximum: 'Maximum: {count}',
    originalSide: 'Original: {language}',
    translationSide: 'Translation: {language}',
    linkText: 'Link text',
    destination: 'Destination',
    saveItem: 'Save: {label}',
    moveUp: 'Move up: {label}',
    moveDown: 'Move down: {label}',
    removeItem: 'Remove: {label}',
    removeConfirm: 'Remove: {label}?',
    translationLinkText: 'Link text in the translation',
    translationDestination: 'Destination in the translation',
    usePublishedPage: 'Use a published page',
    choosePage: 'Choose page…',
    createTranslationLink: 'Create translation link',
    originalLinkText: 'New link text in the original',
    addOriginalLink: 'Add link in the original'
  },
  pl: {
    pageTitle: 'Menu | Edytor witryny {site}',
    structure: 'Struktura',
    title: 'Menu',
    introduction:
      'Strony i umieszczanie w menu są osobne. Dodaj opublikowaną stronę lub własny link, przetłumacz tekst linku i cel, a następnie ustaw kolejność.',
    translationLanguage: 'Język tłumaczenia',
    switchLanguageDiscard: 'Zmienić język i odrzucić niezapisane zmiany?',
    maximum: 'Maksimum: {count}',
    originalSide: 'Oryginał: {language}',
    translationSide: 'Tłumaczenie: {language}',
    linkText: 'Tekst linku',
    destination: 'Cel linku',
    saveItem: 'Zapisz: {label}',
    moveUp: 'Przesuń w górę: {label}',
    moveDown: 'Przesuń w dół: {label}',
    removeItem: 'Usuń: {label}',
    removeConfirm: 'Usunąć: {label}?',
    translationLinkText: 'Tekst linku w tłumaczeniu',
    translationDestination: 'Cel linku w tłumaczeniu',
    usePublishedPage: 'Użyj opublikowanej strony',
    choosePage: 'Wybierz stronę…',
    createTranslationLink: 'Utwórz link w tłumaczeniu',
    originalLinkText: 'Nowy tekst linku w oryginale',
    addOriginalLink: 'Dodaj link w oryginale'
  },
  de: {
    pageTitle: 'Menüs | Editor für {site}',
    structure: 'Struktur',
    title: 'Menüs',
    introduction:
      'Seiten und die Platzierung im Menü sind getrennt. Fügen Sie eine veröffentlichte Seite oder einen eigenen Link hinzu, übersetzen Sie seinen Linktext und sein Ziel und legen Sie dann seine Reihenfolge fest.',
    translationLanguage: 'Sprache der Übersetzung',
    switchLanguageDiscard:
      'Sprache wechseln und ungespeicherte Änderungen verwerfen?',
    maximum: 'Maximum: {count}',
    originalSide: 'Original: {language}',
    translationSide: 'Übersetzung: {language}',
    linkText: 'Linktext',
    destination: 'Linkziel',
    saveItem: 'Speichern: {label}',
    moveUp: 'Nach oben verschieben: {label}',
    moveDown: 'Nach unten verschieben: {label}',
    removeItem: 'Entfernen: {label}',
    removeConfirm: 'Entfernen: {label}?',
    translationLinkText: 'Linktext in der Übersetzung',
    translationDestination: 'Linkziel in der Übersetzung',
    usePublishedPage: 'Veröffentlichte Seite verwenden',
    choosePage: 'Seite auswählen …',
    createTranslationLink: 'Übersetzungslink erstellen',
    originalLinkText: 'Neuer Linktext im Original',
    addOriginalLink: 'Link im Original hinzufügen'
  }
});
