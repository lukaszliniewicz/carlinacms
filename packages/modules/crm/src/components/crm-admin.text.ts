import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * Words for the private CRM administrator screen. People's names, addresses,
 * contact values, tags, relationship labels, notes and interaction text are
 * stored data and are never translated; stored kind, state and reason codes
 * are shown only through the catalogue words selected by the code here.
 */
export const crmAdminText = defineInterfaceText({
  en: {
    pageTitle: 'CRM | CarlinaCMS',
    heading: 'CRM',
    newParty: 'New party',
    introduction:
      'Manage manually created party records. Imported or shared records stay read-only here.',
    recoveryTruncatedValues:
      'Some of the submitted values were too long to show here and have been shortened. Re-enter them or review the affected fields; submitting them unchanged will not work.',
    recoveryTruncatedNote:
      'Some of the note text was too long to show here and has been shortened. Enter it again or check it; submitting it unchanged will not work.',
    recoveryTruncatedAssociations:
      'Some of the association values were too long to show here and have been shortened. Check them before trying again.',
    tagRecoveryWarning:
      'The tags you selected could not all be shown with the current options. Check the selection below and change it before saving again.',
    submittedTagKeys: 'Submitted tag keys',
    emptyValue: '(empty)',
    relationshipRecoveryWarning:
      'The relationships you selected could not all be shown with the current options. Check them below and change them before saving again.',
    submittedRelationships: 'Submitted relationships',
    emptyType: '(empty type)',
    emptyParty: '(empty party)',
    directoryLabel: 'CRM party directory',
    partiesHeading: 'Parties',
    partiesShown: {
      one: '{count} party shown',
      other: '{count} parties shown'
    },
    kindLabel: 'Kind',
    all: 'All',
    people: 'People',
    organisations: 'Organisations',
    stateLabel: 'State',
    stateActive: 'Active',
    stateRestricted: 'Restricted',
    stateAnonymised: 'Anonymised',
    stateMerged: 'Merged',
    filter: 'Filter',
    recordsLabel: 'CRM records',
    person: 'Person',
    organisation: 'Organisation',
    loadMore: 'Load more',
    selectedSummary: '{kind} · {state}',
    readOnlyNote:
      'This record is read-only because it is imported, shared with another source, or no longer active. CRM does not edit another system’s data.',
    mergedPartyHeading: 'Merged party',
    mergedPartyNote:
      'This metadata-only record has been merged and its personal data is no longer shown here.',
    openSurvivingParty: 'Open surviving party',
    saveChanges: 'Save changes',
    unsavedPartyChanges: 'Unsaved party changes',
    savedVersion: 'Saved version',
    timelineHeading: 'Notes and interactions',
    timelineIntroduction:
      'Append plain-text staff notes. Existing provider interactions remain read-only.',
    interactionNote: 'Note',
    interactionMeeting: 'Meeting',
    interactionSystem: 'System',
    systemActor: 'System',
    email: 'Email',
    phone: 'Phone',
    noInteractions: 'No interactions yet.',
    noteTitle: 'Title',
    noteBody: 'Note',
    addNote: 'Add note',
    unsavedNote: 'Unsaved note',
    associationsHeading: 'Tags and relationships',
    associationsIntroduction:
      'Only the tags and relationships available here are stored. Association changes take effect immediately.',
    configurationDriftWarning:
      "Some stored tags and relationships are no longer offered by this site's setup. They are kept unchanged and cannot be edited here. Whoever maintains the site's setup can restore or move them.",
    legacyTagKeys: 'Legacy tag keys ({count})',
    legacyOutgoingRelationshipTypes:
      'Legacy outgoing relationship types ({count})',
    legacyIncomingRelationshipTypes:
      'Legacy incoming relationship types ({count})',
    tagReviewLabel: 'I have checked the tags shown and the current selection.',
    tagsLegend: {
      one: 'Tags ({count} selected)',
      other: 'Tags ({count} selected)'
    },
    noTagsConfigured: 'No tags are configured for this installation.',
    saveTags: 'Save tags',
    confirmTagReviewOrChange: 'Confirm review or change the selection',
    unsavedTagChanges: 'Unsaved tag changes',
    relationshipReviewLabel:
      'I have checked the relationships shown and the current options.',
    outgoingRelationshipsLegend: {
      one: 'Outgoing relationship ({count})',
      other: 'Outgoing relationships ({count})'
    },
    relationshipLabel: 'Relationship',
    chooseRelationship: 'Choose a relationship',
    activeParty: 'Active party',
    chooseParty: 'Choose a party',
    partyWithKind: '{name} · {kind}',
    removeRelationship: 'Remove relationship',
    noOutgoingRelationships: 'No outgoing relationships.',
    addRelationship: 'Add relationship',
    saveRelationships: 'Save relationships',
    confirmRelationshipReviewOrChange:
      'Confirm review or change a relationship',
    unsavedRelationshipChanges: 'Unsaved relationship changes',
    incomingRelationshipsHeading: 'Incoming relationships',
    noIncomingRelationships: 'No incoming relationships.',
    associationsNotConfigured:
      'This installation has not set up tags and relationships for CRM. Existing CRM administration remains available, but tags and relationships cannot be changed here.',
    mergeHeading: 'Merge duplicate parties',
    mergeIntroductionPerson:
      'Merge only two active person records after reviewing their transfer counts. This cannot be undone.',
    mergeIntroductionOrganisation:
      'Merge only two active organisation records after reviewing their transfer counts. This cannot be undone.',
    irreversibleAction: 'Irreversible action.',
    mergeReviewExpires:
      'This review expires at {date}. Applying it merges the losing record into the survivor.',
    survivingPartyHeading: 'Surviving party',
    partyBeingMergedHeading: 'Party being merged',
    kindVersionSummary: '{kind}',
    namesLabel: 'Names',
    contactPointsLabel: 'Contact points',
    addressesLabel: 'Addresses',
    sourcesLabel: 'Sources',
    tagsLabel: 'Tags',
    interactionsLabel: 'Interactions',
    mergeAcknowledgement:
      'I understand that this merge is irreversible and will move eligible CRM data to the surviving party.',
    applyMerge: 'Apply irreversible merge',
    mergeWithActivePerson: 'Merge with an active person',
    mergeWithActiveOrganisation: 'Merge with an active organisation',
    chooseActiveParty: 'Choose an active party',
    candidateVersionOption: '{name}',
    survivingRecordLegend: 'Keep as the surviving record',
    selectedPartyName: 'Selected party: {name}',
    chosenCandidate: 'Chosen candidate',
    prepareMergeReview: 'Prepare merge review',
    newRecordHeading: 'New CRM record',
    newRecordIntroduction:
      'Check exact contact matches before creating a record.',
    checkExactDuplicates: 'Check exact duplicates',
    createParty: 'Create party',
    possibleExactMatches: 'Possible exact matches',
    reasonExactEmail: 'Exact email match',
    reasonExactPhone: 'Exact phone match',
    reasonExactSourceKey: 'Exact source key match',
    reasonNormalisedName: 'Matching normalised name',
    reasonNormalisedNameAndAddress: 'Matching normalised name and address',
    partyLegend: 'Party',
    typeLabel: 'Kind',
    displayNameLabel: 'Display name',
    givenNameLabel: 'Given name',
    familyNameLabel: 'Family name',
    moveUp: 'Move up',
    moveDown: 'Move down',
    addName: 'Add name',
    valueLabel: 'Value',
    verifiedLabel: 'Verified',
    addContact: 'Add contact',
    streetLabel: 'Street',
    localityLabel: 'Locality',
    regionLabel: 'Region',
    postalCodeLabel: 'Postal code',
    countryCodeLabel: 'Country code',
    addressLabelField: 'Label',
    addAddress: 'Add address',
    noteReloadConfirm:
      'Adding this note reloads the record and discards other unsaved CRM changes. Continue?',
    associationReloadConfirm:
      'Saving associations reloads the record and discards other unsaved CRM changes. Continue?',
    leavePageConfirm: 'Leave this page and discard unsaved CRM changes?'
  },
  pl: {
    pageTitle: 'CRM | CarlinaCMS',
    heading: 'CRM',
    newParty: 'Nowy podmiot',
    introduction:
      'Zarządzaj ręcznie utworzonymi rekordami podmiotów. Zaimportowane lub współdzielone rekordy pozostają tutaj tylko do odczytu.',
    recoveryTruncatedValues:
      'Część przesłanych wartości była zbyt długa, aby ją tu wyświetlić, i została skrócona. Wprowadź je ponownie lub sprawdź odpowiednie pola; przesłanie ich bez zmian nie zadziała.',
    recoveryTruncatedNote:
      'Część tekstu notatki była zbyt długa, aby ją tu wyświetlić, i została skrócona. Wprowadź ją ponownie lub sprawdź; przesłanie jej bez zmian nie zadziała.',
    recoveryTruncatedAssociations:
      'Niektóre wartości powiązań były zbyt długie, aby je tu wyświetlić, i zostały skrócone. Sprawdź je przed ponowną próbą.',
    tagRecoveryWarning:
      'Nie można pokazać wszystkich wybranych tagów przy użyciu bieżących opcji. Sprawdź wybór poniżej i zmień go przed ponownym zapisem.',
    submittedTagKeys: 'Przesłane klucze tagów',
    emptyValue: '(puste)',
    relationshipRecoveryWarning:
      'Nie można pokazać wszystkich wybranych relacji przy użyciu bieżących opcji. Sprawdź je poniżej i zmień je przed ponownym zapisem.',
    submittedRelationships: 'Przesłane relacje',
    emptyType: '(pusty typ)',
    emptyParty: '(pusty podmiot)',
    directoryLabel: 'Katalog podmiotów CRM',
    partiesHeading: 'Podmioty',
    partiesShown: {
      one: '{count} wyświetlony podmiot',
      few: '{count} wyświetlone podmioty',
      many: '{count} wyświetlonych podmiotów',
      other: '{count} wyświetlonego podmiotu'
    },
    kindLabel: 'Rodzaj',
    all: 'Wszystkie',
    people: 'Osoby',
    organisations: 'Organizacje',
    stateLabel: 'Stan',
    stateActive: 'Aktywny',
    stateRestricted: 'Ograniczony',
    stateAnonymised: 'Zanonimizowany',
    stateMerged: 'Połączony',
    filter: 'Filtruj',
    recordsLabel: 'Rekordy CRM',
    person: 'Osoba',
    organisation: 'Organizacja',
    loadMore: 'Wczytaj więcej',
    selectedSummary: 'Rodzaj: {kind} · Stan: {state}',
    readOnlyNote:
      'Ten rekord jest tylko do odczytu, ponieważ został zaimportowany, jest współdzielony z innym źródłem albo nie jest już aktywny. CRM nie edytuje danych innego systemu.',
    mergedPartyHeading: 'Połączony podmiot',
    mergedPartyNote:
      'Ten rekord wyłącznie z metadanymi został połączony i jego dane osobowe nie są już tutaj wyświetlane.',
    openSurvivingParty: 'Otwórz zachowywany podmiot',
    saveChanges: 'Zapisz zmiany',
    unsavedPartyChanges: 'Niezapisane zmiany podmiotu',
    savedVersion: 'Zapisana wersja',
    timelineHeading: 'Notatki i interakcje',
    timelineIntroduction:
      'Dopisuj notatki personelu jako zwykły tekst. Istniejące interakcje dostawcy pozostają tylko do odczytu.',
    interactionNote: 'Notatka',
    interactionMeeting: 'Spotkanie',
    interactionSystem: 'System',
    systemActor: 'System',
    email: 'E-mail',
    phone: 'Telefon',
    noInteractions: 'Brak interakcji.',
    noteTitle: 'Tytuł',
    noteBody: 'Notatka',
    addNote: 'Dodaj notatkę',
    unsavedNote: 'Niezapisana notatka',
    associationsHeading: 'Tagi i relacje',
    associationsIntroduction:
      'Przechowywane są tylko tagi i relacje dostępne tutaj. Zmiany powiązań obowiązują natychmiast.',
    configurationDriftWarning:
      'Niektóre zapisane tagi i relacje nie są już oferowane przez konfigurację tej witryny. Pozostają niezmienione i nie można ich tutaj edytować. Osoba zajmująca się konfiguracją witryny może je przywrócić lub przenieść.',
    legacyTagKeys: 'Dawne klucze tagów ({count})',
    legacyOutgoingRelationshipTypes:
      'Dawne typy relacji wychodzących ({count})',
    legacyIncomingRelationshipTypes:
      'Dawne typy relacji przychodzących ({count})',
    tagReviewLabel: 'Sprawdzono pokazane tagi i bieżący wybór.',
    tagsLegend: {
      one: 'Tagi (wybrano {count})',
      few: 'Tagi (wybrano {count})',
      many: 'Tagi (wybrano {count})',
      other: 'Tagi (wybrano {count})'
    },
    noTagsConfigured: 'Dla tej instalacji nie skonfigurowano tagów.',
    saveTags: 'Zapisz tagi',
    confirmTagReviewOrChange: 'Potwierdź sprawdzenie lub zmień wybór',
    unsavedTagChanges: 'Niezapisane zmiany tagów',
    relationshipReviewLabel: 'Sprawdzono pokazane relacje i bieżące opcje.',
    outgoingRelationshipsLegend: {
      one: 'Relacja wychodząca ({count})',
      few: 'Relacje wychodzące ({count})',
      many: 'Relacji wychodzących ({count})',
      other: 'Relacji wychodzącej ({count})'
    },
    relationshipLabel: 'Relacja',
    chooseRelationship: 'Wybierz relację',
    activeParty: 'Aktywny podmiot',
    chooseParty: 'Wybierz podmiot',
    partyWithKind: '{name} · {kind}',
    removeRelationship: 'Usuń relację',
    noOutgoingRelationships: 'Brak relacji wychodzących.',
    addRelationship: 'Dodaj relację',
    saveRelationships: 'Zapisz relacje',
    confirmRelationshipReviewOrChange:
      'Potwierdź sprawdzenie lub zmień relację',
    unsavedRelationshipChanges: 'Niezapisane zmiany relacji',
    incomingRelationshipsHeading: 'Relacje przychodzące',
    noIncomingRelationships: 'Brak relacji przychodzących.',
    associationsNotConfigured:
      'Ta instalacja nie skonfigurowała tagów i relacji CRM. Istniejąca administracja CRM pozostaje dostępna, ale tagów i relacji nie można tutaj zmieniać.',
    mergeHeading: 'Łączenie zduplikowanych podmiotów',
    mergeIntroductionPerson:
      'Łącz tylko dwa aktywne rekordy osoby po sprawdzeniu liczby przenoszonych danych. Tej operacji nie można cofnąć.',
    mergeIntroductionOrganisation:
      'Łącz tylko dwa aktywne rekordy organizacji po sprawdzeniu liczby przenoszonych danych. Tej operacji nie można cofnąć.',
    irreversibleAction: 'Nieodwracalna czynność.',
    mergeReviewExpires:
      'To sprawdzenie wygasa: {date}. Jego zastosowanie przeniesie dane łączonego rekordu do zachowywanego podmiotu.',
    survivingPartyHeading: 'Podmiot zachowywany',
    partyBeingMergedHeading: 'Łączony podmiot',
    kindVersionSummary: '{kind}',
    namesLabel: 'Nazwy',
    contactPointsLabel: 'Punkty kontaktowe',
    addressesLabel: 'Adresy',
    sourcesLabel: 'Źródła',
    tagsLabel: 'Tagi',
    interactionsLabel: 'Interakcje',
    mergeAcknowledgement:
      'Rozumiem, że to połączenie jest nieodwracalne i przeniesie kwalifikujące się dane CRM do zachowywanego podmiotu.',
    applyMerge: 'Zastosuj nieodwracalne połączenie',
    mergeWithActivePerson: 'Połącz z aktywną osobą',
    mergeWithActiveOrganisation: 'Połącz z aktywną organizacją',
    chooseActiveParty: 'Wybierz aktywny podmiot',
    candidateVersionOption: '{name}',
    survivingRecordLegend: 'Zachowaj jako zachowywany rekord',
    selectedPartyName: 'Wybrany podmiot: {name}',
    chosenCandidate: 'Wybrany kandydat',
    prepareMergeReview: 'Przygotuj sprawdzenie połączenia',
    newRecordHeading: 'Nowy rekord CRM',
    newRecordIntroduction:
      'Przed utworzeniem rekordu sprawdź dokładne dopasowania kontaktów.',
    checkExactDuplicates: 'Sprawdź dokładne duplikaty',
    createParty: 'Utwórz podmiot',
    possibleExactMatches: 'Możliwe dokładne dopasowania',
    reasonExactEmail: 'Dokładne dopasowanie adresu e-mail',
    reasonExactPhone: 'Dokładne dopasowanie numeru telefonu',
    reasonExactSourceKey: 'Dokładne dopasowanie klucza źródłowego',
    reasonNormalisedName: 'Dopasowana znormalizowana nazwa',
    reasonNormalisedNameAndAddress: 'Dopasowana znormalizowana nazwa i adres',
    partyLegend: 'Podmiot',
    typeLabel: 'Rodzaj',
    displayNameLabel: 'Nazwa wyświetlana',
    givenNameLabel: 'Imię',
    familyNameLabel: 'Nazwisko',
    moveUp: 'Przenieś w górę',
    moveDown: 'Przenieś w dół',
    addName: 'Dodaj nazwę',
    valueLabel: 'Wartość',
    verifiedLabel: 'Zweryfikowano',
    addContact: 'Dodaj kontakt',
    streetLabel: 'Ulica',
    localityLabel: 'Miejscowość',
    regionLabel: 'Region',
    postalCodeLabel: 'Kod pocztowy',
    countryCodeLabel: 'Kod kraju',
    addressLabelField: 'Etykieta',
    addAddress: 'Dodaj adres',
    noteReloadConfirm:
      'Dodanie tej notatki przeładuje rekord i odrzuci inne niezapisane zmiany CRM. Kontynuować?',
    associationReloadConfirm:
      'Zapisanie powiązań przeładuje rekord i odrzuci inne niezapisane zmiany CRM. Kontynuować?',
    leavePageConfirm: 'Opuścić tę stronę i odrzucić niezapisane zmiany CRM?'
  },
  de: {
    pageTitle: 'CRM | CarlinaCMS',
    heading: 'CRM',
    newParty: 'Neuer Datensatz',
    introduction:
      'Verwalten Sie manuell erstellte Datensätze. Importierte oder gemeinsam genutzte Datensätze bleiben hier schreibgeschützt.',
    recoveryTruncatedValues:
      'Einige der übermittelten Werte waren zu lang, um sie hier anzuzeigen, und wurden gekürzt. Geben Sie sie erneut ein oder prüfen Sie die betroffenen Felder; das unveränderte Absenden funktioniert nicht.',
    recoveryTruncatedNote:
      'Ein Teil des Notiztextes war zu lang, um ihn hier anzuzeigen, und wurde gekürzt. Geben Sie ihn erneut ein oder prüfen Sie ihn; das unveränderte Absenden funktioniert nicht.',
    recoveryTruncatedAssociations:
      'Einige der Zuordnungswerte waren zu lang, um sie hier anzuzeigen, und wurden gekürzt. Prüfen Sie sie, bevor Sie es erneut versuchen.',
    tagRecoveryWarning:
      'Die von Ihnen ausgewählten Tags konnten nicht alle mit den aktuellen Optionen angezeigt werden. Prüfen Sie die Auswahl unten und ändern Sie sie, bevor Sie erneut speichern.',
    submittedTagKeys: 'Übermittelte Tag-Schlüssel',
    emptyValue: '(leer)',
    relationshipRecoveryWarning:
      'Die von Ihnen ausgewählten Beziehungen konnten nicht alle mit den aktuellen Optionen angezeigt werden. Prüfen Sie sie unten und ändern Sie sie, bevor Sie erneut speichern.',
    submittedRelationships: 'Übermittelte Beziehungen',
    emptyType: '(kein Typ)',
    emptyParty: '(kein Datensatz)',
    directoryLabel: 'CRM-Datensatzverzeichnis',
    partiesHeading: 'Datensätze',
    partiesShown: {
      one: '{count} Datensatz angezeigt',
      other: '{count} Datensätze angezeigt'
    },
    kindLabel: 'Art',
    all: 'Alle',
    people: 'Personen',
    organisations: 'Organisationen',
    stateLabel: 'Status',
    stateActive: 'Aktiv',
    stateRestricted: 'Eingeschränkt',
    stateAnonymised: 'Anonymisiert',
    stateMerged: 'Zusammengeführt',
    filter: 'Filtern',
    recordsLabel: 'CRM-Datensätze',
    person: 'Person',
    organisation: 'Organisation',
    loadMore: 'Mehr laden',
    selectedSummary: '{kind} · {state}',
    readOnlyNote:
      'Dieser Datensatz ist schreibgeschützt, weil er importiert wurde, mit einer anderen Quelle gemeinsam genutzt wird oder nicht mehr aktiv ist. CRM bearbeitet keine Daten eines anderen Systems.',
    mergedPartyHeading: 'Zusammengeführter Datensatz',
    mergedPartyNote:
      'Dieser nur Metadaten enthaltende Datensatz wurde zusammengeführt, und seine personenbezogenen Daten werden hier nicht mehr angezeigt.',
    openSurvivingParty: 'Den verbleibenden Datensatz öffnen',
    saveChanges: 'Änderungen speichern',
    unsavedPartyChanges: 'Nicht gespeicherte Datensatzänderungen',
    savedVersion: 'Gespeicherte Version',
    timelineHeading: 'Notizen und Interaktionen',
    timelineIntroduction:
      'Fügen Sie Klartext-Notizen des Personals hinzu. Bestehende Interaktionen des Anbieters bleiben schreibgeschützt.',
    interactionNote: 'Notiz',
    interactionMeeting: 'Besprechung',
    interactionSystem: 'System',
    systemActor: 'System',
    email: 'E-Mail',
    phone: 'Telefon',
    noInteractions: 'Noch keine Interaktionen.',
    noteTitle: 'Titel',
    noteBody: 'Notiz',
    addNote: 'Notiz hinzufügen',
    unsavedNote: 'Nicht gespeicherte Notiz',
    associationsHeading: 'Tags und Beziehungen',
    associationsIntroduction:
      'Nur die hier verfügbaren Tags und Beziehungen werden gespeichert. Änderungen an Zuordnungen gelten sofort.',
    configurationDriftWarning:
      'Einige gespeicherte Tags und Beziehungen werden von der Einrichtung dieser Website nicht mehr angeboten. Sie bleiben unverändert und können hier nicht bearbeitet werden. Wer die Einrichtung der Website wartet, kann sie wiederherstellen oder verschieben.',
    legacyTagKeys: 'Frühere Tag-Schlüssel ({count})',
    legacyOutgoingRelationshipTypes:
      'Frühere ausgehende Beziehungstypen ({count})',
    legacyIncomingRelationshipTypes:
      'Frühere eingehende Beziehungstypen ({count})',
    tagReviewLabel:
      'Ich habe die angezeigten Tags und die aktuelle Auswahl geprüft.',
    tagsLegend: {
      one: 'Tag ({count} ausgewählt)',
      other: 'Tags ({count} ausgewählt)'
    },
    noTagsConfigured: 'Für diese Installation sind keine Tags konfiguriert.',
    saveTags: 'Tags speichern',
    confirmTagReviewOrChange: 'Prüfung bestätigen oder Auswahl ändern',
    unsavedTagChanges: 'Nicht gespeicherte Tag-Änderungen',
    relationshipReviewLabel:
      'Ich habe die angezeigten Beziehungen und die aktuellen Optionen geprüft.',
    outgoingRelationshipsLegend: {
      one: 'Ausgehende Beziehung ({count})',
      other: 'Ausgehende Beziehungen ({count})'
    },
    relationshipLabel: 'Beziehung',
    chooseRelationship: 'Beziehung auswählen',
    activeParty: 'Aktiver Datensatz',
    chooseParty: 'Datensatz auswählen',
    partyWithKind: '{name} · {kind}',
    removeRelationship: 'Beziehung entfernen',
    noOutgoingRelationships: 'Keine ausgehenden Beziehungen.',
    addRelationship: 'Beziehung hinzufügen',
    saveRelationships: 'Beziehungen speichern',
    confirmRelationshipReviewOrChange:
      'Prüfung bestätigen oder Beziehung ändern',
    unsavedRelationshipChanges: 'Nicht gespeicherte Beziehungsänderungen',
    incomingRelationshipsHeading: 'Eingehende Beziehungen',
    noIncomingRelationships: 'Keine eingehenden Beziehungen.',
    associationsNotConfigured:
      'Diese Installation hat keine Tags und Beziehungen für CRM eingerichtet. Die bestehende CRM-Administration bleibt verfügbar, aber Tags und Beziehungen können hier nicht geändert werden.',
    mergeHeading: 'Doppelte Datensätze zusammenführen',
    mergeIntroductionPerson:
      'Führen Sie nur zwei aktive Datensätze für eine Person zusammen, nachdem Sie die Anzahl der zu übertragenden Daten geprüft haben. Dies kann nicht rückgängig gemacht werden.',
    mergeIntroductionOrganisation:
      'Führen Sie nur zwei aktive Datensätze für eine Organisation zusammen, nachdem Sie die Anzahl der zu übertragenden Daten geprüft haben. Dies kann nicht rückgängig gemacht werden.',
    irreversibleAction: 'Unumkehrbare Aktion.',
    mergeReviewExpires:
      'Diese Prüfung läuft ab: {date}. Ihre Anwendung überträgt die Daten des zusammenzuführenden Datensatzes in den verbleibenden Datensatz.',
    survivingPartyHeading: 'Verbleibender Datensatz',
    partyBeingMergedHeading: 'Datensatz, der zusammengeführt wird',
    kindVersionSummary: '{kind}',
    namesLabel: 'Namen',
    contactPointsLabel: 'Kontaktpunkte',
    addressesLabel: 'Adressen',
    sourcesLabel: 'Quellen',
    tagsLabel: 'Tags',
    interactionsLabel: 'Interaktionen',
    mergeAcknowledgement:
      'Ich verstehe, dass diese Zusammenführung unumkehrbar ist und geeignete CRM-Daten in den verbleibenden Datensatz überträgt.',
    applyMerge: 'Unumkehrbare Zusammenführung anwenden',
    mergeWithActivePerson: 'Mit einer aktiven Person zusammenführen',
    mergeWithActiveOrganisation:
      'Mit einer aktiven Organisation zusammenführen',
    chooseActiveParty: 'Einen aktiven Datensatz auswählen',
    candidateVersionOption: '{name}',
    survivingRecordLegend: 'Als verbleibenden Datensatz behalten',
    selectedPartyName: 'Ausgewählter Datensatz: {name}',
    chosenCandidate: 'Ausgewählter Kandidat',
    prepareMergeReview: 'Zusammenführungsprüfung vorbereiten',
    newRecordHeading: 'Neuer CRM-Datensatz',
    newRecordIntroduction:
      'Prüfen Sie vor dem Erstellen eines Datensatzes die exakten Kontaktübereinstimmungen.',
    checkExactDuplicates: 'Exakte Duplikate prüfen',
    createParty: 'Datensatz erstellen',
    possibleExactMatches: 'Mögliche exakte Übereinstimmungen',
    reasonExactEmail: 'Exakte E-Mail-Übereinstimmung',
    reasonExactPhone: 'Exakte Telefonnummern-Übereinstimmung',
    reasonExactSourceKey: 'Exakte Übereinstimmung des Quellenschlüssels',
    reasonNormalisedName: 'Übereinstimmender normalisierter Name',
    reasonNormalisedNameAndAddress:
      'Übereinstimmender normalisierter Name und übereinstimmende Adresse',
    partyLegend: 'Datensatz',
    typeLabel: 'Art',
    displayNameLabel: 'Anzeigename',
    givenNameLabel: 'Vorname',
    familyNameLabel: 'Nachname',
    moveUp: 'Nach oben verschieben',
    moveDown: 'Nach unten verschieben',
    addName: 'Name hinzufügen',
    valueLabel: 'Wert',
    verifiedLabel: 'Verifiziert',
    addContact: 'Kontaktpunkt hinzufügen',
    streetLabel: 'Straße',
    localityLabel: 'Ort',
    regionLabel: 'Region',
    postalCodeLabel: 'Postleitzahl',
    countryCodeLabel: 'Ländercode',
    addressLabelField: 'Bezeichnung',
    addAddress: 'Adresse hinzufügen',
    noteReloadConfirm:
      'Das Hinzufügen dieser Notiz lädt den Datensatz erneut und verwirft andere nicht gespeicherte CRM-Änderungen. Fortfahren?',
    associationReloadConfirm:
      'Das Speichern der Zuordnungen lädt den Datensatz erneut und verwirft andere nicht gespeicherte CRM-Änderungen. Fortfahren?',
    leavePageConfirm:
      'Diese Seite verlassen und nicht gespeicherte CRM-Änderungen verwerfen?'
  }
});
