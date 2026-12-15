import { defineInterfaceText } from './interface-text';

/** Words used across the interface. Area catalogues hold everything else. */
export const commonText = defineInterfaceText({
  en: {
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    done: 'Done',
    edit: 'Edit',
    add: 'Add',
    remove: 'Remove',
    delete: 'Delete',
    undo: 'Undo',
    retry: 'Try again',
    back: 'Back',
    loading: 'Loading…',
    saving: 'Saving…',
    saved: 'Saved',
    unsavedChanges: 'Unsaved changes',
    interfaceLanguage: 'Interface language',
    changeInterfaceLanguage: 'Change language',
    serverUnreachable:
      'The editor could not reach the server. Check the connection and try again.',
    unexpectedResponse:
      'The server returned an unexpected response. Try again in a moment.'
  },
  pl: {
    save: 'Zapisz',
    cancel: 'Anuluj',
    close: 'Zamknij',
    done: 'Gotowe',
    edit: 'Edytuj',
    add: 'Dodaj',
    remove: 'Usuń',
    delete: 'Usuń na stałe',
    undo: 'Cofnij',
    retry: 'Spróbuj ponownie',
    back: 'Wstecz',
    loading: 'Wczytywanie…',
    saving: 'Zapisywanie…',
    saved: 'Zapisano',
    unsavedChanges: 'Niezapisane zmiany',
    interfaceLanguage: 'Język interfejsu',
    changeInterfaceLanguage: 'Zmień język',
    serverUnreachable:
      'Nie można połączyć się z serwerem. Sprawdź połączenie i spróbuj ponownie.',
    unexpectedResponse:
      'Serwer zwrócił nieoczekiwaną odpowiedź. Spróbuj ponownie za chwilę.'
  },
  de: {
    save: 'Speichern',
    cancel: 'Abbrechen',
    close: 'Schließen',
    done: 'Fertig',
    edit: 'Bearbeiten',
    add: 'Hinzufügen',
    remove: 'Entfernen',
    delete: 'Löschen',
    undo: 'Rückgängig',
    retry: 'Erneut versuchen',
    back: 'Zurück',
    loading: 'Wird geladen …',
    saving: 'Wird gespeichert …',
    saved: 'Gespeichert',
    unsavedChanges: 'Ungespeicherte Änderungen',
    interfaceLanguage: 'Sprache der Oberfläche',
    changeInterfaceLanguage: 'Sprache ändern',
    serverUnreachable:
      'Der Editor kann den Server nicht erreichen. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    unexpectedResponse:
      'Der Server hat eine unerwartete Antwort gesendet. Versuchen Sie es gleich noch einmal.'
  }
});
