import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the page editor's address and scheduled-publication panels. */
export const pagePublicationText = defineInterfaceText({
  en: {
    addressHeading: 'Page address',
    currentAddress: 'Current address',
    newAddress: 'New address after /{code}/',
    changeAddress: 'Change address',
    addressHelpLive:
      'The old address keeps working: visitors and search engines are sent on to the new one. Menu links follow the page.',
    addressHelpDraft:
      'The page is not published, so no redirect is needed. Menu links follow the page.',
    addressConfirmLive:
      'Move this page to {path}? The old address will redirect there.',
    addressConfirmDraft: 'Move this page to {path}?',
    addressSaveFirst:
      'Save or discard your changes before changing the address.',
    movedRedirected: 'The address changed. The old address now redirects here.',
    movedDraft: 'The address changed.',
    otherLanguagesKeepAddress:
      'Each language has its own address; translations keep theirs.',
    scheduleHeading: 'Scheduled publication',
    scheduledFor: 'Scheduled for {date}.',
    scheduleOlderSnapshot:
      'Edits saved after it was scheduled are not included. Schedule it again to include them.',
    scheduleFailed: 'The last attempt failed: {error}',
    publishAtLocalTime: 'Publish at (your local time)',
    schedule: 'Schedule',
    reschedule: 'Reschedule',
    cancelSchedule: 'Cancel schedule',
    cancelScheduleConfirm: 'Cancel the scheduled publication?',
    scheduleHelp:
      'The saved draft is checked now and published at that time. Publishing or unpublishing by hand cancels the schedule.',
    scheduleSaveFirst:
      'Save your changes first: a schedule publishes the saved draft.',
    scheduleDespiteReview: 'Schedule even though the translation needs review',
    completeTranslationReview:
      'Finish the translation review before scheduling this translation.',
    notScheduled: 'Not scheduled.',
    publisherOnly: 'Publishers can change the address and schedule publication.'
  },
  pl: {
    addressHeading: 'Adres strony',
    currentAddress: 'Obecny adres',
    newAddress: 'Nowy adres po /{code}/',
    changeAddress: 'Zmień adres',
    addressHelpLive:
      'Stary adres nadal działa: odwiedzający i wyszukiwarki trafią pod nowy. Odnośniki w menu podążą za stroną.',
    addressHelpDraft:
      'Strona nie jest opublikowana, więc przekierowanie nie jest potrzebne. Odnośniki w menu podążą za stroną.',
    addressConfirmLive:
      'Przenieść tę stronę pod {path}? Stary adres będzie tam przekierowywać.',
    addressConfirmDraft: 'Przenieść tę stronę pod {path}?',
    addressSaveFirst: 'Zapisz lub odrzuć zmiany, zanim zmienisz adres.',
    movedRedirected:
      'Adres został zmieniony. Stary adres przekierowuje teraz tutaj.',
    movedDraft: 'Adres został zmieniony.',
    otherLanguagesKeepAddress:
      'Każdy język ma własny adres; tłumaczenia zachowują swoje.',
    scheduleHeading: 'Zaplanowana publikacja',
    scheduledFor: 'Zaplanowano na {date}.',
    scheduleOlderSnapshot:
      'Zmiany zapisane po zaplanowaniu nie zostaną uwzględnione. Zaplanuj ponownie, aby je dodać.',
    scheduleFailed: 'Ostatnia próba się nie powiodła: {error}',
    publishAtLocalTime: 'Opublikuj (Twój czas lokalny)',
    schedule: 'Zaplanuj',
    reschedule: 'Zmień termin',
    cancelSchedule: 'Anuluj plan',
    cancelScheduleConfirm: 'Anulować zaplanowaną publikację?',
    scheduleHelp:
      'Zapisana wersja robocza jest sprawdzana teraz i publikowana o wybranej porze. Ręczna publikacja lub wycofanie anuluje plan.',
    scheduleSaveFirst:
      'Najpierw zapisz zmiany: plan publikuje zapisaną wersję roboczą.',
    scheduleDespiteReview: 'Zaplanuj, choć tłumaczenie wymaga sprawdzenia',
    completeTranslationReview:
      'Dokończ sprawdzanie tłumaczenia, zanim je zaplanujesz.',
    notScheduled: 'Brak planu publikacji.',
    publisherOnly: 'Adres i plan publikacji mogą zmieniać osoby publikujące.'
  },
  de: {
    addressHeading: 'Seitenadresse',
    currentAddress: 'Aktuelle Adresse',
    newAddress: 'Neue Adresse nach /{code}/',
    changeAddress: 'Adresse ändern',
    addressHelpLive:
      'Die alte Adresse funktioniert weiter: Besucher und Suchmaschinen werden zur neuen weitergeleitet. Menülinks folgen der Seite.',
    addressHelpDraft:
      'Die Seite ist nicht veröffentlicht, daher ist keine Weiterleitung nötig. Menülinks folgen der Seite.',
    addressConfirmLive:
      'Diese Seite nach {path} verschieben? Die alte Adresse leitet dorthin weiter.',
    addressConfirmDraft: 'Diese Seite nach {path} verschieben?',
    addressSaveFirst:
      'Speichern oder verwerfen Sie Ihre Änderungen, bevor Sie die Adresse ändern.',
    movedRedirected:
      'Die Adresse wurde geändert. Die alte Adresse leitet jetzt hierher weiter.',
    movedDraft: 'Die Adresse wurde geändert.',
    otherLanguagesKeepAddress:
      'Jede Sprache hat ihre eigene Adresse; Übersetzungen behalten ihre.',
    scheduleHeading: 'Geplante Veröffentlichung',
    scheduledFor: 'Geplant für {date}.',
    scheduleOlderSnapshot:
      'Nach der Planung gespeicherte Änderungen sind nicht enthalten. Planen Sie erneut, um sie aufzunehmen.',
    scheduleFailed: 'Der letzte Versuch ist fehlgeschlagen: {error}',
    publishAtLocalTime: 'Veröffentlichen am (Ihre Ortszeit)',
    schedule: 'Planen',
    reschedule: 'Neu planen',
    cancelSchedule: 'Planung aufheben',
    cancelScheduleConfirm: 'Die geplante Veröffentlichung aufheben?',
    scheduleHelp:
      'Der gespeicherte Entwurf wird jetzt geprüft und zum gewählten Zeitpunkt veröffentlicht. Manuelles Veröffentlichen oder Zurückziehen hebt die Planung auf.',
    scheduleSaveFirst:
      'Speichern Sie zuerst Ihre Änderungen: Geplant wird der gespeicherte Entwurf.',
    scheduleDespiteReview: 'Planen, obwohl die Übersetzung geprüft werden muss',
    completeTranslationReview:
      'Schließen Sie die Prüfung der Übersetzung ab, bevor Sie sie planen.',
    notScheduled: 'Nicht geplant.',
    publisherOnly:
      'Die Adresse und die Planung können Personen mit Veröffentlichungsrecht ändern.'
  }
});
