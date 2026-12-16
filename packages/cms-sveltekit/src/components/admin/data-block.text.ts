import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** The form that edits a data block inside the rich-text editor. */
export const dataBlockText = defineInterfaceText({
  en: {
    dialogDescription:
      'Fill in this section. The page shows it in the site’s own design.',
    closeDialog: 'Close the section editor',
    placeBlock: 'Place section',
    updateBlock: 'Update section',
    fixBeforeSaving: {
      one: 'Fix {count} field before saving.',
      other: 'Fix {count} fields before saving.'
    },
    editBlock: 'Edit section: {label}',
    noPreview: 'This section has no preview here; it shows on the page.',
    emptyCollection: 'No items yet.'
  },
  pl: {
    dialogDescription:
      'Wypełnij tę sekcję. Strona pokaże ją we własnym wyglądzie witryny.',
    closeDialog: 'Zamknij edytor sekcji',
    placeBlock: 'Wstaw sekcję',
    updateBlock: 'Zaktualizuj sekcję',
    fixBeforeSaving: {
      one: 'Popraw {count} pole przed zapisaniem.',
      few: 'Popraw {count} pola przed zapisaniem.',
      many: 'Popraw {count} pól przed zapisaniem.',
      other: 'Popraw {count} pola przed zapisaniem.'
    },
    editBlock: 'Edytuj sekcję: {label}',
    noPreview: 'Ta sekcja nie ma tu podglądu; pojawi się na stronie.',
    emptyCollection: 'Na razie brak elementów.'
  },
  de: {
    dialogDescription:
      'Füllen Sie diesen Abschnitt aus. Die Seite zeigt ihn im Design der Website.',
    closeDialog: 'Abschnittseditor schließen',
    placeBlock: 'Abschnitt einfügen',
    updateBlock: 'Abschnitt aktualisieren',
    fixBeforeSaving: {
      one: 'Korrigieren Sie vor dem Speichern {count} Feld.',
      other: 'Korrigieren Sie vor dem Speichern {count} Felder.'
    },
    editBlock: 'Abschnitt bearbeiten: {label}',
    noPreview:
      'Dieser Abschnitt hat hier keine Vorschau; er erscheint auf der Seite.',
    emptyCollection: 'Noch keine Einträge.'
  }
});
