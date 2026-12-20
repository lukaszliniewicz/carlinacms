import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the in-place editing controls, notices and field panel. */
export const editingText = defineInterfaceText({
  en: {
    pageHeading: 'Page heading',
    introduction: 'Introduction',
    labelAboveHeading: 'Label above the heading',
    pageContent: 'Page content',
    heroImage: 'Hero image',
    moreFields: 'More fields',
    moreFieldsWithCount: 'More fields ({count})',
    moreFieldsDescription:
      'These are saved with the page, but the page itself does not show them.',
    searchResults: 'Search results',
    whenShared: 'When shared',
    shown: 'Shown: {label}',
    hidden: 'Hidden: {label}',
    change: 'Change: {label}',
    mediaEmpty: 'Nothing chosen yet: {label}',
    chooseMedia: 'Choose: {label}',
    replaceMedia: 'Replace: {label}',
    removeMedia: 'Remove: {label}',
    add: 'Add: {label}',
    edit: 'Edit: {label}',
    removed: '{label} removed.',
    sharedImageRemoved: 'Shared image removed.',
    itemHeading: '{label} {number}',
    itemHeadingNamed: '{label} {number}: {title}',
    leavePage: 'Leave this page and discard unsaved changes?',
    discardAndLoad:
      'Discard your unsaved changes and load the version saved in the other session?',
    fixInFullEditor: 'Fix this in the full editor',
    publishingBlocked: 'Publishing is blocked until these are fixed',
    latestChangesNotSaved: 'Your latest changes were not saved',
    notice: 'Notice',
    dismiss: 'Dismiss',
    mediaDescription:
      'Choose the image, describe it for people who cannot see it, and set the point that stays in view when it is cropped.'
  },
  pl: {
    pageHeading: 'Nagłówek strony',
    introduction: 'Wstęp',
    labelAboveHeading: 'Etykieta nad nagłówkiem',
    pageContent: 'Treść strony',
    heroImage: 'Obraz główny',
    moreFields: 'Więcej pól',
    moreFieldsWithCount: 'Więcej pól ({count})',
    moreFieldsDescription:
      'Są zapisywane razem ze stroną, ale sama strona ich nie pokazuje.',
    searchResults: 'Wyniki wyszukiwania',
    whenShared: 'Po udostępnieniu',
    shown: 'Widoczne: {label}',
    hidden: 'Niewidoczne: {label}',
    change: 'Zmień: {label}',
    mediaEmpty: 'Nie wybrano jeszcze: {label}',
    chooseMedia: 'Wybierz: {label}',
    replaceMedia: 'Zastąp: {label}',
    removeMedia: 'Usuń: {label}',
    add: 'Dodaj: {label}',
    edit: 'Edytuj: {label}',
    removed: '{label}: usunięto.',
    sharedImageRemoved: 'Usunięto obraz do udostępniania.',
    itemHeading: '{label} {number}',
    itemHeadingNamed: '{label} {number}: {title}',
    leavePage: 'Opuścić tę stronę i odrzucić niezapisane zmiany?',
    discardAndLoad:
      'Odrzucić niezapisane zmiany i wczytać wersję zapisaną w innej sesji?',
    fixInFullEditor: 'Popraw to w pełnym edytorze',
    publishingBlocked:
      'Publikacja jest zablokowana do czasu naprawienia tych elementów.',
    latestChangesNotSaved: 'Nie zapisano najnowszych zmian.',
    notice: 'Powiadomienie',
    dismiss: 'Zamknij powiadomienie',
    mediaDescription:
      'Wybierz obraz, opisz go dla osób, które go nie widzą, i ustaw punkt, który pozostaje w polu widzenia po przycięciu.'
  },
  de: {
    pageHeading: 'Seitenüberschrift',
    introduction: 'Einleitung',
    labelAboveHeading: 'Dachzeile',
    pageContent: 'Seiteninhalt',
    heroImage: 'Titelbild',
    moreFields: 'Weitere Felder',
    moreFieldsWithCount: 'Weitere Felder ({count})',
    moreFieldsDescription:
      'Sie werden mit der Seite gespeichert, aber die Seite selbst zeigt sie nicht.',
    searchResults: 'Suchergebnisse',
    whenShared: 'Beim Teilen',
    shown: 'Sichtbar: {label}',
    hidden: 'Nicht sichtbar: {label}',
    change: 'Ändern: {label}',
    mediaEmpty: 'Noch nichts ausgewählt: {label}',
    chooseMedia: 'Auswählen: {label}',
    replaceMedia: 'Ersetzen: {label}',
    removeMedia: 'Entfernen: {label}',
    add: 'Hinzufügen: {label}',
    edit: 'Bearbeiten: {label}',
    removed: '{label} wurde entfernt.',
    sharedImageRemoved: 'Das Bild zum Teilen wurde entfernt.',
    itemHeading: '{label} {number}',
    itemHeadingNamed: '{label} {number}: {title}',
    leavePage: 'Diese Seite verlassen und ungespeicherte Änderungen verwerfen?',
    discardAndLoad:
      'Möchten Sie Ihre ungespeicherten Änderungen verwerfen und die Version laden, die in der anderen Sitzung gespeichert wurde?',
    fixInFullEditor: 'Im vollständigen Editor korrigieren',
    publishingBlocked:
      'Die Veröffentlichung ist blockiert, bis diese Elemente korrigiert sind.',
    latestChangesNotSaved: 'Ihre neuesten Änderungen wurden nicht gespeichert.',
    notice: 'Hinweis',
    dismiss: 'Hinweis schließen',
    mediaDescription:
      'Wählen Sie das Bild aus, beschreiben Sie es für Menschen, die es nicht sehen können, und legen Sie den Punkt fest, der beim Zuschneiden im Bild bleibt.'
  }
});
