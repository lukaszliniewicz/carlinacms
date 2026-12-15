import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the People administration screen and the directory editor. */
export const peopleText = defineInterfaceText({
  en: {
    adminPageTitle: 'Team | {editor}',
    cmsEditor: 'CMS editor',
    peopleEyebrow: 'People',
    teamTranslationsHeading: 'Team translations',
    teamTranslationsIntroduction:
      'Edit the original and one selected translation side by side. Every translation links directly to the original person.',
    unnamedPerson: 'Unnamed team member',
    pairLanguages: 'Original: {original} → translation: {translation}',
    statusDraft: 'Draft',
    statusPublished: 'Published',
    statusMissing: 'Missing',
    nameLabel: 'Name',
    conciseSummaryLabel: 'Concise summary',
    completeBiographyLabel: 'Complete biography',
    portraitDescriptionLabel: 'Portrait image description',
    reviewedCurrentSource:
      'I reviewed this translation against its current source',
    sourceChangedAfterReview:
      'The original changed after this translation was last reviewed.',
    translationNotReviewed:
      'This translation has not been marked as reviewed yet.',
    needsEditorialReview: 'Needs editorial review',
    saveDraftInLanguage: 'Save draft: {language}',
    publish: 'Publish',
    noTranslationYet: 'No translation yet: {language}',
    missingTranslationHelp:
      'Create a linked draft from the original, then translate it in this column.',
    createDraftInLanguage: 'Create draft: {language}',
    missingOriginalRecord: 'The original record is missing.',
    markReviewedBeforePublishing:
      'Mark this translation as reviewed before publishing. The review policy for this site requires it.',
    publishAnywayConfirm:
      'This translation still needs review. Publish it anyway?',
    editTeam: 'Edit team',
    editTeamHelp: 'Add, edit, remove or reorder members on the page.',
    addMember: 'Add member',
    missingTeamTranslations: 'Missing team translations: {language}',
    missingTeamTranslationsHelp:
      'Create a draft in this language from the original record, then translate and publish it here.',
    creating: 'Creating…',
    translatePerson: 'Translate: {name}',
    editControlsFor: 'Edit controls: {name}',
    dragToReorder: 'Drag to reorder: {name}',
    moveUp: 'Move up: {name}',
    moveDown: 'Move down: {name}',
    editPerson: 'Edit: {name}',
    removePerson: 'Remove: {name}',
    creditAwaitingConfirmation: 'Image credit awaiting confirmation',
    translationAwaitingReview: 'Translation awaiting human review',
    sourceChangedUpdateTranslation:
      'The original changed. Update this translation.',
    newTeamMember: 'New team member',
    teamMember: 'Team member',
    addPersonHeading: 'Add a person',
    editorHelp:
      'Changes apply to this language only. Only publishers and administrators can publish them.',
    closeTeamEditor: 'Close team editor',
    translationStillNeedsReview: 'This translation still needs review',
    portraitLabel: 'Portrait',
    saveDraft: 'Save draft',
    saveAndPublish: 'Save and publish',
    closeEditorDiscardConfirm:
      'Close the team editor and discard these unsaved changes?',
    leavePageDiscardConfirm: 'Leave this page and discard unsaved team edits?',
    publishTranslationRequiredAlert:
      'This translation must be marked as reviewed before publishing.',
    saveMemberFallback: 'Could not save this team member.',
    saveOrderFallback: 'Could not save the team order.',
    saveOrderFailedReload:
      'Reload the page before reordering again. Error: {message}',
    createTranslationFallback: 'Could not create this team translation.',
    removeMemberFallback: 'Could not remove this team member.',
    removePersonConfirm: 'Remove: {name}. This cannot be undone.'
  },
  pl: {
    adminPageTitle: 'Zespół | {editor}',
    cmsEditor: 'Edytor CMS',
    peopleEyebrow: 'Osoby',
    teamTranslationsHeading: 'Tłumaczenia zespołu',
    teamTranslationsIntroduction:
      'Edytuj oryginał i jedno wybrane tłumaczenie obok siebie. Każde tłumaczenie łączy się bezpośrednio z osobą z oryginału.',
    unnamedPerson: 'Członek zespołu bez nazwy',
    pairLanguages: 'Oryginał: {original} → tłumaczenie: {translation}',
    statusDraft: 'Wersja robocza',
    statusPublished: 'Opublikowana',
    statusMissing: 'Brak',
    nameLabel: 'Imię i nazwisko',
    conciseSummaryLabel: 'Krótkie podsumowanie',
    completeBiographyLabel: 'Pełna biografia',
    portraitDescriptionLabel: 'Opis obrazu portretu',
    reviewedCurrentSource:
      'Sprawdzono to tłumaczenie względem obecnego oryginału',
    sourceChangedAfterReview:
      'Oryginał zmieniono po ostatnim sprawdzeniu tego tłumaczenia.',
    translationNotReviewed:
      'To tłumaczenie nie zostało jeszcze oznaczone jako sprawdzone.',
    needsEditorialReview: 'Wymaga sprawdzenia przez redakcję',
    saveDraftInLanguage: 'Zapisz wersję roboczą: {language}',
    publish: 'Opublikuj',
    noTranslationYet: 'Brak tłumaczenia: {language}',
    missingTranslationHelp:
      'Utwórz powiązaną wersję roboczą z oryginału, a następnie przetłumacz ją w tej kolumnie.',
    createDraftInLanguage: 'Utwórz wersję roboczą: {language}',
    missingOriginalRecord: 'Brakuje rekordu oryginału.',
    markReviewedBeforePublishing:
      'Oznacz to tłumaczenie jako sprawdzone przed publikacją. Zasady sprawdzania na tej witrynie tego wymagają.',
    publishAnywayConfirm:
      'To tłumaczenie nadal wymaga sprawdzenia. Czy opublikować je mimo to?',
    editTeam: 'Edytuj zespół',
    editTeamHelp:
      'Dodawaj, edytuj, usuwaj lub zmieniaj kolejność członków na stronie.',
    addMember: 'Dodaj członka',
    missingTeamTranslations: 'Brak tłumaczeń zespołu: {language}',
    missingTeamTranslationsHelp:
      'Utwórz wersję roboczą w tym języku na podstawie rekordu oryginału, a następnie przetłumacz ją i opublikuj tutaj.',
    creating: 'Tworzenie…',
    translatePerson: 'Przetłumacz: {name}',
    editControlsFor: 'Przyciski edycji: {name}',
    dragToReorder: 'Przeciągnij, aby zmienić kolejność: {name}',
    moveUp: 'Przenieś w górę: {name}',
    moveDown: 'Przenieś w dół: {name}',
    editPerson: 'Edytuj: {name}',
    removePerson: 'Usuń: {name}',
    creditAwaitingConfirmation:
      'Przypisanie autorstwa zdjęcia czeka na potwierdzenie',
    translationAwaitingReview:
      'Tłumaczenie czeka na sprawdzenie przez redakcję',
    sourceChangedUpdateTranslation:
      'Oryginał zmieniono. Zaktualizuj to tłumaczenie.',
    newTeamMember: 'Nowy członek zespołu',
    teamMember: 'Członek zespołu',
    addPersonHeading: 'Dodaj osobę',
    editorHelp:
      'Zmiany dotyczą tylko tego języka. Publikować mogą je tylko redakcja naczelna i administracja.',
    closeTeamEditor: 'Zamknij edytor zespołu',
    translationStillNeedsReview: 'To tłumaczenie nadal wymaga sprawdzenia',
    portraitLabel: 'Portret',
    saveDraft: 'Zapisz wersję roboczą',
    saveAndPublish: 'Zapisz i opublikuj',
    closeEditorDiscardConfirm:
      'Zamknąć edytor zespołu i odrzucić te niezapisane zmiany?',
    leavePageDiscardConfirm:
      'Opuścić tę stronę i odrzucić niezapisane zmiany zespołu?',
    publishTranslationRequiredAlert:
      'To tłumaczenie musi zostać oznaczone jako sprawdzone przed publikacją.',
    saveMemberFallback: 'Nie można zapisać tego członka zespołu.',
    saveOrderFallback: 'Nie można zapisać kolejności zespołu.',
    saveOrderFailedReload:
      'Załaduj stronę ponownie, zanim zmienisz kolejność. Błąd: {message}',
    createTranslationFallback: 'Nie można utworzyć tego tłumaczenia zespołu.',
    removeMemberFallback: 'Nie można usunąć tego członka zespołu.',
    removePersonConfirm: 'Usunąć: {name}. Tej czynności nie można cofnąć.'
  },
  de: {
    adminPageTitle: 'Team | {editor}',
    cmsEditor: 'CMS-Editor',
    peopleEyebrow: 'Personen',
    teamTranslationsHeading: 'Teamübersetzungen',
    teamTranslationsIntroduction:
      'Bearbeiten Sie das Original und eine ausgewählte Übersetzung nebeneinander. Jede Übersetzung ist direkt mit der Person im Original verknüpft.',
    unnamedPerson: 'Teammitglied ohne Namen',
    pairLanguages: 'Original: {original} → Übersetzung: {translation}',
    statusDraft: 'Entwurf',
    statusPublished: 'Veröffentlicht',
    statusMissing: 'Fehlt',
    nameLabel: 'Name',
    conciseSummaryLabel: 'Kurze Zusammenfassung',
    completeBiographyLabel: 'Vollständige Biografie',
    portraitDescriptionLabel: 'Bildbeschreibung des Porträts',
    reviewedCurrentSource:
      'Ich habe diese Übersetzung mit dem aktuellen Original geprüft',
    sourceChangedAfterReview:
      'Das Original wurde geändert, nachdem diese Übersetzung zuletzt geprüft wurde.',
    translationNotReviewed:
      'Diese Übersetzung wurde noch nicht als geprüft markiert.',
    needsEditorialReview: 'Redaktionelle Prüfung nötig',
    saveDraftInLanguage: 'Entwurf speichern: {language}',
    publish: 'Veröffentlichen',
    noTranslationYet: 'Noch keine Übersetzung: {language}',
    missingTranslationHelp:
      'Erstellen Sie einen verknüpften Entwurf aus dem Original und übersetzen Sie ihn dann in dieser Spalte.',
    createDraftInLanguage: 'Entwurf erstellen: {language}',
    missingOriginalRecord: 'Der Originaldatensatz fehlt.',
    markReviewedBeforePublishing:
      'Markieren Sie diese Übersetzung vor der Veröffentlichung als geprüft. Die Prüfrichtlinie dieser Website verlangt dies.',
    publishAnywayConfirm:
      'Diese Übersetzung muss noch geprüft werden. Trotzdem veröffentlichen?',
    editTeam: 'Team bearbeiten',
    editTeamHelp:
      'Fügen Sie Mitglieder auf der Seite hinzu, bearbeiten oder entfernen Sie sie oder ordnen Sie sie neu an.',
    addMember: 'Mitglied hinzufügen',
    missingTeamTranslations: 'Fehlende Teamübersetzungen: {language}',
    missingTeamTranslationsHelp:
      'Erstellen Sie einen Entwurf in dieser Sprache aus dem Originaldatensatz und übersetzen und veröffentlichen Sie ihn dann hier.',
    creating: 'Wird erstellt …',
    translatePerson: 'Übersetzen: {name}',
    editControlsFor: 'Bearbeitungsleiste: {name}',
    dragToReorder: 'Zum Neuordnen ziehen: {name}',
    moveUp: 'Nach oben verschieben: {name}',
    moveDown: 'Nach unten verschieben: {name}',
    editPerson: 'Bearbeiten: {name}',
    removePerson: 'Entfernen: {name}',
    creditAwaitingConfirmation: 'Bildnachweis noch zu bestätigen',
    translationAwaitingReview: 'Übersetzung wartet auf redaktionelle Prüfung',
    sourceChangedUpdateTranslation:
      'Das Original wurde geändert. Aktualisieren Sie diese Übersetzung.',
    newTeamMember: 'Neues Teammitglied',
    teamMember: 'Teammitglied',
    addPersonHeading: 'Person hinzufügen',
    editorHelp:
      'Änderungen gelten nur für diese Sprache. Veröffentlichen können sie nur Chefredaktion und Administration.',
    closeTeamEditor: 'Team-Editor schließen',
    translationStillNeedsReview: 'Diese Übersetzung muss noch geprüft werden',
    portraitLabel: 'Porträt',
    saveDraft: 'Entwurf speichern',
    saveAndPublish: 'Speichern und veröffentlichen',
    closeEditorDiscardConfirm:
      'Den Team-Editor schließen und diese ungespeicherten Änderungen verwerfen?',
    leavePageDiscardConfirm:
      'Diese Seite verlassen und ungespeicherte Teamänderungen verwerfen?',
    publishTranslationRequiredAlert:
      'Diese Übersetzung muss vor der Veröffentlichung als geprüft markiert werden.',
    saveMemberFallback: 'Dieses Teammitglied konnte nicht gespeichert werden.',
    saveOrderFallback: 'Die Teamreihenfolge konnte nicht gespeichert werden.',
    saveOrderFailedReload:
      'Laden Sie die Seite neu, bevor Sie die Reihenfolge erneut ändern. Fehler: {message}',
    createTranslationFallback:
      'Diese Teamübersetzung konnte nicht erstellt werden.',
    removeMemberFallback: 'Dieses Teammitglied konnte nicht entfernt werden.',
    removePersonConfirm:
      'Entfernen: {name}. Dies kann nicht rückgängig gemacht werden.'
  }
});
