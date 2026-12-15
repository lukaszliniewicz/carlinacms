import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the Theme screen: preview, editable values and history. */
export const themeText = defineInterfaceText({
  en: {
    pageTitle: 'Theme | {site} editor',
    eyebrow: 'Colours, fonts and shapes',
    heading: 'Theme',
    introduction:
      'Change only the colours, fonts and shape sizes that this theme offers.',
    preview: 'Preview',
    fixedLightOnly:
      'This theme uses light colours only. Visitors and editors cannot switch to dark colours.',
    fixedDarkOnly:
      'This theme uses dark colours only. Visitors and editors cannot switch to light colours.',
    lightMode: 'Light mode',
    darkMode: 'Dark mode',
    sharedValue: 'Both modes',
    previewHeading: 'An easy-to-read layout',
    previewText:
      'Changes here update the site’s colours, fonts and shapes. They do not replace parts of the site or add new styling.',
    exampleAction: 'Example action',
    colours: 'Colours',
    typography: 'Typography',
    shapes: 'Shapes',
    otherValues: 'Other values',
    setByTheme: 'Set by the theme',
    checks: 'Accessibility and validation checks',
    saveTheme: 'Save theme',
    history: 'Theme history',
    version: 'Version {number}',
    restore: 'Restore',
    historyEmpty: 'Theme history begins with the first saved change.'
  },
  pl: {
    pageTitle: 'Motyw | Edytor witryny {site}',
    eyebrow: 'Kolory, czcionki i kształty',
    heading: 'Motyw',
    introduction:
      'Zmień tylko kolory, czcionki i rozmiary kształtów oferowane przez ten motyw.',
    preview: 'Podgląd',
    fixedLightOnly:
      'Ten motyw używa tylko jasnych kolorów. Odwiedzający i redakcja nie mogą przełączyć się na ciemne kolory.',
    fixedDarkOnly:
      'Ten motyw używa tylko ciemnych kolorów. Odwiedzający i redakcja nie mogą przełączyć na jasne kolory.',
    lightMode: 'Tryb jasny',
    darkMode: 'Tryb ciemny',
    sharedValue: 'Oba tryby',
    previewHeading: 'Łatwy do czytania układ',
    previewText:
      'Zmiany tutaj aktualizują kolory, czcionki i kształty witryny. Nie zastępują części witryny ani nie dodają nowych stylów.',
    exampleAction: 'Przykładowa akcja',
    colours: 'Kolory',
    typography: 'Typografia',
    shapes: 'Kształty',
    otherValues: 'Inne wartości',
    setByTheme: 'Ustawiono w motywie',
    checks: 'Sprawdzenia dostępności i poprawności',
    saveTheme: 'Zapisz motyw',
    history: 'Historia motywu',
    version: 'Wersja {number}',
    restore: 'Przywróć',
    historyEmpty: 'Historia motywu zaczyna się od pierwszej zapisanej zmiany.'
  },
  de: {
    pageTitle: 'Design | Editor für {site}',
    eyebrow: 'Farben, Schriften und Formen',
    heading: 'Design',
    introduction:
      'Ändern Sie nur die Farben, Schriften und Formengrößen, die dieses Design anbietet.',
    preview: 'Vorschau',
    fixedLightOnly:
      'Dieses Design verwendet nur helle Farben. Besucher und die Redaktion können nicht zu dunklen Farben wechseln.',
    fixedDarkOnly:
      'Dieses Design verwendet nur dunkle Farben. Besucher und die Redaktion können nicht zu hellen Farben wechseln.',
    lightMode: 'Heller Modus',
    darkMode: 'Dunkler Modus',
    sharedValue: 'Beide Modi',
    previewHeading: 'Ein gut lesbares Layout',
    previewText:
      'Änderungen hier aktualisieren die Farben, Schriften und Formen der Website. Dabei werden keine Teile der Website ersetzt, und Sie können keine eigenen Gestaltungsregeln hinzufügen.',
    exampleAction: 'Beispielaktion',
    colours: 'Farben',
    typography: 'Typografie',
    shapes: 'Formen',
    otherValues: 'Andere Werte',
    setByTheme: 'Im Design festgelegt',
    checks: 'Prüfungen zu Barrierefreiheit und Gültigkeit',
    saveTheme: 'Design speichern',
    history: 'Designverlauf',
    version: 'Version {number}',
    restore: 'Wiederherstellen',
    historyEmpty:
      'Der Designverlauf beginnt mit der ersten gespeicherten Änderung.'
  }
});
