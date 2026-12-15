import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * The draft session's and transports' own fallback messages, the
 * translation review prompts, and Word document import errors. Server
 * messages are shown as sent; only these client fallbacks are translated.
 */
export const editorText = defineInterfaceText({
  en: {
    serverTrouble: 'The server could not save the page.',
    pageNotSaved: 'The page could not be saved.',
    signInAgain: 'Sign in again to keep saving.',
    changedElsewhere:
      'This page was changed elsewhere. Reload it before saving.',
    publishRefused:
      'The page could not be published. Check the highlighted fields.',
    saveRefused: 'The page could not be saved. Check the highlighted fields.',
    unpublishRefused: 'The page could not be unpublished.',
    reviewRequired:
      'This site requires translation review before publication. Mark the remaining fields and blocks as reviewed first.',
    publishAnyway:
      'Some translated items are not marked reviewed. Publish this version anyway?',
    docxInvalidSize: 'Word documents must be between 1 byte and 15 MB.',
    docxTooLong: 'The Word document took too long to convert.',
    docxCouldNotConvert: 'The Word document could not be converted.',
    docxTooManyImages: 'This document contains more than {count} images.',
    docxTooLarge: 'The converted document is too large for one page.'
  },
  pl: {
    serverTrouble: 'Serwer nie mógł zapisać strony.',
    pageNotSaved: 'Nie można zapisać strony.',
    signInAgain: 'Zaloguj się ponownie, aby kontynuować zapisywanie.',
    changedElsewhere:
      'Tę stronę zmieniono w innym miejscu. Wczytaj ją ponownie przed zapisaniem.',
    publishRefused: 'Nie można opublikować strony. Sprawdź oznaczone pola.',
    saveRefused: 'Nie można zapisać strony. Sprawdź oznaczone pola.',
    unpublishRefused: 'Nie można wycofać strony z publikacji.',
    reviewRequired:
      'Ta witryna wymaga sprawdzenia tłumaczenia przed publikacją. Najpierw oznacz pozostałe pola i bloki jako sprawdzone.',
    publishAnyway:
      'Niektóre przetłumaczone elementy nie są oznaczone jako sprawdzone. Czy mimo to opublikować tę wersję?',
    docxInvalidSize: 'Dokumenty Word muszą mieć od 1 bajta do 15 MB.',
    docxTooLong: 'Konwersja dokumentu Word trwała zbyt długo.',
    docxCouldNotConvert: 'Nie można przekonwertować dokumentu Word.',
    docxTooManyImages:
      'Dokument zawiera za dużo obrazów. Limit obrazów: {count}.',
    docxTooLarge: 'Przekonwertowany dokument jest zbyt duży na jedną stronę.'
  },
  de: {
    serverTrouble: 'Der Server konnte die Seite nicht speichern.',
    pageNotSaved: 'Die Seite konnte nicht gespeichert werden.',
    signInAgain: 'Melden Sie sich erneut an, um weiter speichern zu können.',
    changedElsewhere:
      'Diese Seite wurde an anderer Stelle geändert. Laden Sie sie vor dem Speichern neu.',
    publishRefused:
      'Die Seite konnte nicht veröffentlicht werden. Prüfen Sie die markierten Felder.',
    saveRefused:
      'Die Seite konnte nicht gespeichert werden. Prüfen Sie die markierten Felder.',
    unpublishRefused:
      'Die Seite konnte nicht aus der Veröffentlichung zurückgezogen werden.',
    reviewRequired:
      'Diese Website erfordert vor der Veröffentlichung eine Prüfung der Übersetzung. Markieren Sie zuerst die verbleibenden Felder und Blöcke als geprüft.',
    publishAnyway:
      'Einige übersetzte Einträge sind nicht als geprüft markiert. Möchten Sie diese Version trotzdem veröffentlichen?',
    docxInvalidSize:
      'Word-Dokumente müssen zwischen 1 Byte und 15 MB groß sein.',
    docxTooLong: 'Die Konvertierung des Word-Dokuments hat zu lange gedauert.',
    docxCouldNotConvert: 'Das Word-Dokument konnte nicht konvertiert werden.',
    docxTooManyImages: 'Dieses Dokument enthält mehr als {count} Bilder.',
    docxTooLarge: 'Das konvertierte Dokument ist für eine Seite zu groß.'
  }
});
