import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the History dialog and the versions it lists. */
export const historyText = defineInterfaceText({
  en: {
    title: 'History',
    version: 'Version {number}',
    revertTitle: 'Revert to the published version?',
    restoreTitle: 'Restore version {number}?',
    listDescription: 'Each publication keeps a version of the page.',
    publishedOn: 'Published: {date} · {author}',
    formerUser: 'a former user',
    sessionEnded: 'Your session has ended. Sign in again to continue.',
    requestFailed: 'The request did not succeed.',
    versionsLoadFailed: 'Versions could not load.',
    versionLoadFailed: 'This version could not load.',
    draftReplaced: 'The draft was replaced.',
    draftNotReplaced: 'The draft was not replaced.',
    closeHistory: 'Close history',
    publishedPage: 'Published page',
    notPublishedYet:
      'This page has not been published yet, so there is no published version to go back to.',
    draftHasUnpublished: 'The draft has changes that are not published yet.',
    revertToPublished: 'Revert to published',
    draftMatches: 'The draft matches the published page.',
    publishedVersions: 'Published versions',
    loadingVersions: 'Loading versions…',
    noVersionsYet: 'None yet. Publishing the page adds one.',
    noVersionsKept:
      'None kept. The page was published before its versions were recorded; the next publication keeps one.',
    preview: 'Preview',
    previewVersion: 'Preview version {number}',
    restore: 'Restore',
    restoreVersion: 'Restore version {number}',
    allVersions: 'All versions',
    restoreThisVersion: 'Restore this version',
    loadingVersion: 'Loading this version…',
    reverting: 'Reverting…',
    restoring: 'Restoring…',
    revertDraft: 'Revert the draft',
    revertConsequence:
      'The draft is replaced with the page as it was last published. Changes made since then are discarded. The published page does not change.',
    revertConsequenceUnsaved:
      'The draft is replaced with the page as it was last published. Changes made since then are discarded, including those not saved yet. The published page does not change.',
    restoreConsequence:
      "The draft is replaced with version {number}. Published: {date} · {author}. The current draft's changes are discarded. The published page does not change until you publish.",
    restoreConsequenceUnsaved:
      "The draft is replaced with version {number}. Published: {date} · {author}. The current draft's changes are discarded, including those not saved yet. The published page does not change until you publish.",
    draftBeingSaved: 'Wait a moment: the draft is being saved.'
  },
  pl: {
    title: 'Historia',
    version: 'Wersja {number}',
    revertTitle: 'Cofnąć do opublikowanej wersji?',
    restoreTitle: 'Przywrócić wersję {number}?',
    listDescription: 'Każda publikacja zachowuje wersję strony.',
    publishedOn: 'Opublikowano: {date} · {author}',
    formerUser: 'były użytkownik',
    sessionEnded: 'Twoja sesja wygasła. Zaloguj się ponownie, aby kontynuować.',
    requestFailed: 'Nie udało się wykonać żądania.',
    versionsLoadFailed: 'Nie można wczytać wersji.',
    versionLoadFailed: 'Nie można wczytać tej wersji.',
    draftReplaced: 'Zastąpiono wersję roboczą.',
    draftNotReplaced: 'Nie zastąpiono wersji roboczej.',
    closeHistory: 'Zamknij historię',
    publishedPage: 'Opublikowana strona',
    notPublishedYet:
      'Ta strona nie została jeszcze opublikowana, więc nie ma opublikowanej wersji, do której można wrócić.',
    draftHasUnpublished:
      'Wersja robocza ma zmiany, które nie zostały jeszcze opublikowane.',
    revertToPublished: 'Cofnij do opublikowanej wersji',
    draftMatches: 'Wersja robocza odpowiada opublikowanej stronie.',
    publishedVersions: 'Opublikowane wersje',
    loadingVersions: 'Wczytywanie wersji…',
    noVersionsYet: 'Brak wersji. Opublikowanie strony doda pierwszą.',
    noVersionsKept:
      'Brak zapisanych wersji. Stronę opublikowano, zanim zaczęto zapisywać jej wersje; następna publikacja zapisze pierwszą.',
    preview: 'Podgląd',
    previewVersion: 'Podgląd wersji {number}',
    restore: 'Przywróć',
    restoreVersion: 'Przywróć wersję {number}',
    allVersions: 'Wszystkie wersje',
    restoreThisVersion: 'Przywróć tę wersję',
    loadingVersion: 'Wczytywanie tej wersji…',
    reverting: 'Cofanie…',
    restoring: 'Przywracanie…',
    revertDraft: 'Odrzuć zmiany w wersji roboczej',
    revertConsequence:
      'Wersja robocza jest zastępowana stroną taką, jaka była przy ostatniej publikacji. Zmiany wprowadzone od tego czasu są odrzucane. Opublikowana strona się nie zmienia.',
    revertConsequenceUnsaved:
      'Wersja robocza jest zastępowana stroną taką, jaka była przy ostatniej publikacji. Zmiany wprowadzone od tego czasu są odrzucane, w tym jeszcze niezapisane. Opublikowana strona się nie zmienia.',
    restoreConsequence:
      'Wersja robocza jest zastępowana wersją {number}. Opublikowano: {date} · {author}. Zmiany w bieżącej wersji roboczej są odrzucane. Opublikowana strona nie zmieni się do czasu publikacji.',
    restoreConsequenceUnsaved:
      'Wersja robocza jest zastępowana wersją {number}. Opublikowano: {date} · {author}. Zmiany w bieżącej wersji roboczej są odrzucane, w tym jeszcze niezapisane. Opublikowana strona nie zmieni się do czasu publikacji.',
    draftBeingSaved: 'Poczekaj chwilę: wersja robocza jest zapisywana.'
  },
  de: {
    title: 'Verlauf',
    version: 'Version {number}',
    revertTitle: 'Zurück zur veröffentlichten Version?',
    restoreTitle: 'Version {number} wiederherstellen?',
    listDescription: 'Jede Veröffentlichung behält eine Version der Seite.',
    publishedOn: 'Veröffentlicht: {date} · {author}',
    formerUser: 'ein früherer Benutzer',
    sessionEnded:
      'Ihre Sitzung ist beendet. Melden Sie sich erneut an, um fortzufahren.',
    requestFailed: 'Die Anfrage war nicht erfolgreich.',
    versionsLoadFailed: 'Die Versionen konnten nicht geladen werden.',
    versionLoadFailed: 'Diese Version konnte nicht geladen werden.',
    draftReplaced: 'Der Entwurf wurde ersetzt.',
    draftNotReplaced: 'Der Entwurf wurde nicht ersetzt.',
    closeHistory: 'Verlauf schließen',
    publishedPage: 'Veröffentlichte Seite',
    notPublishedYet:
      'Diese Seite wurde noch nicht veröffentlicht, daher gibt es keine veröffentlichte Version, zu der Sie zurückkehren können.',
    draftHasUnpublished:
      'Der Entwurf enthält Änderungen, die noch nicht veröffentlicht wurden.',
    revertToPublished: 'Zur veröffentlichten Version zurückkehren',
    draftMatches: 'Der Entwurf entspricht der veröffentlichten Seite.',
    publishedVersions: 'Veröffentlichte Versionen',
    loadingVersions: 'Versionen werden geladen …',
    noVersionsYet:
      'Noch keine. Wenn Sie die Seite veröffentlichen, wird eine hinzugefügt.',
    noVersionsKept:
      'Keine gespeichert. Die Seite wurde veröffentlicht, bevor ihre Versionen aufgezeichnet wurden; die nächste Veröffentlichung speichert eine.',
    preview: 'Vorschau',
    previewVersion: 'Vorschau von Version {number}',
    restore: 'Wiederherstellen',
    restoreVersion: 'Version {number} wiederherstellen',
    allVersions: 'Alle Versionen',
    restoreThisVersion: 'Diese Version wiederherstellen',
    loadingVersion: 'Diese Version wird geladen …',
    reverting: 'Wird zurückgesetzt …',
    restoring: 'Wird wiederhergestellt …',
    revertDraft: 'Entwurf zurücksetzen',
    revertConsequence:
      'Der Entwurf wird durch die Seite ersetzt, wie sie zuletzt veröffentlicht wurde. Die seither vorgenommenen Änderungen werden verworfen. Die veröffentlichte Seite bleibt unverändert.',
    revertConsequenceUnsaved:
      'Der Entwurf wird durch die Seite ersetzt, wie sie zuletzt veröffentlicht wurde. Die seither vorgenommenen Änderungen werden verworfen, einschließlich der noch nicht gespeicherten. Die veröffentlichte Seite bleibt unverändert.',
    restoreConsequence:
      'Der Entwurf wird durch Version {number} ersetzt. Veröffentlicht: {date} · {author}. Die Änderungen im aktuellen Entwurf werden verworfen. Die veröffentlichte Seite bleibt unverändert, bis Sie veröffentlichen.',
    restoreConsequenceUnsaved:
      'Der Entwurf wird durch Version {number} ersetzt. Veröffentlicht: {date} · {author}. Die Änderungen im aktuellen Entwurf werden verworfen, einschließlich der noch nicht gespeicherten. Die veröffentlichte Seite bleibt unverändert, bis Sie veröffentlichen.',
    draftBeingSaved: 'Einen Moment: Der Entwurf wird gerade gespeichert.'
  }
});
