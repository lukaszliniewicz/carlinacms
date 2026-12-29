import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * What a save took out of the page, or would take out. The blocks and their
 * markup come from the server.
 */
export const removedMarkupText = defineInterfaceText({
  en: {
    removedHeading: 'Some layout was removed when the page was saved',
    removedHelp:
      'The text is still there. If the page was published with this layout, restoring that version brings the layout back.',
    refusedHeading: 'Not saved: some blocks would lose their layout',
    refusedHelp:
      'These blocks use a layout the editor cannot keep once they change. Undo your changes to them, or save without the layout. Their text stays.',
    saveAnyway: 'Save without this layout',
    publishAnyway: 'Publish without this layout',
    dismiss: 'Dismiss'
  },
  pl: {
    removedHeading: 'Podczas zapisywania strony usunięto część układu',
    removedHelp:
      'Tekst pozostał na miejscu. Jeśli strona była opublikowana z tym układem, przywrócenie tamtej wersji przywróci także układ.',
    refusedHeading: 'Nie zapisano: niektóre bloki straciłyby swój układ',
    refusedHelp:
      'Te bloki mają układ, którego edytor nie może zachować po ich zmianie. Cofnij zmiany w tych blokach albo zapisz stronę bez tego układu. Ich tekst pozostanie.',
    saveAnyway: 'Zapisz bez tego układu',
    publishAnyway: 'Opublikuj bez tego układu',
    dismiss: 'Zamknij'
  },
  de: {
    removedHeading:
      'Beim Speichern der Seite wurde ein Teil des Layouts entfernt',
    removedHelp:
      'Der Text ist noch da. Wurde die Seite mit diesem Layout veröffentlicht, holt das Wiederherstellen dieser Version auch das Layout zurück.',
    refusedHeading:
      'Nicht gespeichert: Einige Blöcke würden ihr Layout verlieren',
    refusedHelp:
      'Diese Blöcke haben ein Layout, das der Editor nach einer Änderung nicht beibehalten kann. Machen Sie Ihre Änderungen daran rückgängig, oder speichern Sie die Seite ohne dieses Layout. Der Text bleibt erhalten.',
    saveAnyway: 'Ohne dieses Layout speichern',
    publishAnyway: 'Ohne dieses Layout veröffentlichen',
    dismiss: 'Schließen'
  }
});
