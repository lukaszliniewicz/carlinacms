import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the structured sections of a page and the fields inside them. */
export const structuredContentText = defineInterfaceText({
  en: {
    sectionsTitle: 'Page sections',
    sectionsDescription: 'Fields in the sections of this page.',
    needAttention: {
      one: '{count} needs attention',
      other: '{count} need attention'
    },
    stableItemsNote:
      'The same items appear in both languages, in the same order.',
    addItem: 'Add: {label}',
    moveInBothLanguages: 'Move in both languages',
    itemFieldLabel: '{label} “{item}” · {field}',
    statusMissing: 'Missing',
    statusCopied: 'Copied',
    statusTranslated: 'Translated',
    statusOutOfDate: 'Out of date',
    statusReviewed: 'Reviewed',
    localizationShared: 'Same in both languages',
    localizationInherited: 'From the original',
    localizationCodeOwned: 'Set by the site',
    markLabelAsReviewed: 'Mark as reviewed: {label}',
    previousOriginalUsed: 'Previous original used',
    emptyValue: 'Empty value',
    copyFromOriginal: 'Copy from the original',
    localizationHelpShared: 'This value is the same in both languages.',
    localizationHelpInherited: 'This value comes from the original.',
    localizationHelpCodeOwned:
      'This value is set by this site and cannot be changed here.',
    showCollection: 'Show this collection',
    visible: 'Visible',
    itemCount: {
      one: '{count} item: {label}',
      other: '{count} items: {label}'
    },
    collectionItemHeading: '{label} {number}',
    moveItemUp: 'Move up: {label}',
    moveItemDown: 'Move down: {label}',
    removeItem: 'Remove: {label}',
    linkDestination: 'Destination',
    linkDestinationPlaceholder: '/page or https://…',
    linkLabel: 'Link label',
    selectedVideoPreview: 'Preview of the selected video',
    noMediaSelected: 'No media selected',
    chooseMedia: 'Choose media',
    changeMedia: 'Change media',
    videoDescriptionLabel: 'Description of the video',
    imageDescriptionLabel: 'Image description',
    decorativeMedia: 'Decorative media',
    horizontalFocus: 'Keep in view, across',
    verticalFocus: 'Keep in view, down',
    mediaPickerDescription:
      'Choose a file from the media library, upload a new file, or search Openverse. This field stays where it is while the library opens.'
  },
  pl: {
    sectionsTitle: 'Sekcje strony',
    sectionsDescription: 'Pola w sekcjach tej strony.',
    needAttention: {
      one: '{count} element wymaga sprawdzenia',
      few: '{count} elementy wymagają sprawdzenia',
      many: '{count} elementów wymaga sprawdzenia',
      other: '{count} elementu wymaga sprawdzenia'
    },
    stableItemsNote:
      'Te same elementy występują w obu językach, w tej samej kolejności.',
    addItem: 'Dodaj: {label}',
    moveInBothLanguages: 'Przenieś w obu językach',
    itemFieldLabel: '{label} „{item}” · {field}',
    statusMissing: 'Brak',
    statusCopied: 'Skopiowane',
    statusTranslated: 'Przetłumaczone',
    statusOutOfDate: 'Nieaktualne',
    statusReviewed: 'Sprawdzone',
    localizationShared: 'Ta sama w obu językach',
    localizationInherited: 'Z oryginału',
    localizationCodeOwned: 'Ustawiona przez witrynę',
    markLabelAsReviewed: 'Oznacz jako sprawdzone: {label}',
    previousOriginalUsed: 'Poprzednio użyty oryginał',
    emptyValue: 'Pusta wartość',
    copyFromOriginal: 'Kopiuj z oryginału',
    localizationHelpShared: 'Ta wartość jest taka sama w obu językach.',
    localizationHelpInherited: 'Ta wartość pochodzi z oryginału.',
    localizationHelpCodeOwned:
      'Tę wartość ustawia ta witryna i nie można jej tu zmienić.',
    showCollection: 'Pokaż tę kolekcję',
    visible: 'Widoczne',
    itemCount: {
      one: '{count} element: {label}',
      few: '{count} elementy: {label}',
      many: '{count} elementów: {label}',
      other: '{count} elementu: {label}'
    },
    collectionItemHeading: '{label} {number}',
    moveItemUp: 'Przenieś w górę: {label}',
    moveItemDown: 'Przenieś w dół: {label}',
    removeItem: 'Usuń: {label}',
    linkDestination: 'Cel linku',
    linkDestinationPlaceholder: '/strona lub https://…',
    linkLabel: 'Tekst linku',
    selectedVideoPreview: 'Podgląd wybranego wideo',
    noMediaSelected: 'Nie wybrano mediów',
    chooseMedia: 'Wybierz media',
    changeMedia: 'Zmień media',
    videoDescriptionLabel: 'Opis wideo',
    imageDescriptionLabel: 'Opis obrazu',
    decorativeMedia: 'Media dekoracyjne',
    horizontalFocus: 'Pozostaw w polu widzenia, w poziomie',
    verticalFocus: 'Pozostaw w polu widzenia, w pionie',
    mediaPickerDescription:
      'Wybierz plik z biblioteki mediów, prześlij nowy plik albo wyszukaj w Openverse. To pole pozostaje na miejscu, gdy otwiera się biblioteka.'
  },
  de: {
    sectionsTitle: 'Seitenabschnitte',
    sectionsDescription: 'Felder in den Abschnitten dieser Seite.',
    needAttention: {
      one: '{count} Eintrag muss geprüft werden',
      other: '{count} Einträge müssen geprüft werden'
    },
    stableItemsNote:
      'Dieselben Einträge erscheinen in beiden Sprachen in derselben Reihenfolge.',
    addItem: 'Hinzufügen: {label}',
    moveInBothLanguages: 'In beiden Sprachen verschieben',
    itemFieldLabel: '{label} „{item}“ · {field}',
    statusMissing: 'Fehlt',
    statusCopied: 'Kopiert',
    statusTranslated: 'Übersetzt',
    statusOutOfDate: 'Veraltet',
    statusReviewed: 'Geprüft',
    localizationShared: 'In beiden Sprachen gleich',
    localizationInherited: 'Vom Original',
    localizationCodeOwned: 'Von der Website vorgegeben',
    markLabelAsReviewed: 'Als geprüft markieren: {label}',
    previousOriginalUsed: 'Zuvor verwendetes Original',
    emptyValue: 'Leerer Wert',
    copyFromOriginal: 'Aus dem Original kopieren',
    localizationHelpShared: 'Dieser Wert ist in beiden Sprachen gleich.',
    localizationHelpInherited: 'Dieser Wert stammt aus dem Original.',
    localizationHelpCodeOwned:
      'Dieser Wert wird von dieser Website vorgegeben und kann hier nicht geändert werden.',
    showCollection: 'Diese Sammlung anzeigen',
    visible: 'Sichtbar',
    itemCount: {
      one: '{count} Eintrag: {label}',
      other: '{count} Einträge: {label}'
    },
    collectionItemHeading: '{label} {number}',
    moveItemUp: 'Nach oben verschieben: {label}',
    moveItemDown: 'Nach unten verschieben: {label}',
    removeItem: 'Entfernen: {label}',
    linkDestination: 'Linkziel',
    linkDestinationPlaceholder: '/Seite oder https://…',
    linkLabel: 'Linktext',
    selectedVideoPreview: 'Vorschau des ausgewählten Videos',
    noMediaSelected: 'Keine Medien ausgewählt',
    chooseMedia: 'Medien auswählen',
    changeMedia: 'Medien ändern',
    videoDescriptionLabel: 'Beschreibung des Videos',
    imageDescriptionLabel: 'Bildbeschreibung',
    decorativeMedia: 'Dekorative Medien',
    horizontalFocus: 'Im Bild behalten, horizontal',
    verticalFocus: 'Im Bild behalten, vertikal',
    mediaPickerDescription:
      'Wählen Sie eine Datei aus der Mediathek, laden Sie eine neue Datei hoch oder suchen Sie in Openverse. Dieses Feld bleibt an Ort und Stelle, während sich die Mediathek öffnet.'
  }
});
