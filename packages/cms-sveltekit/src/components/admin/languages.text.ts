import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the website languages screen. */
export const languagesText = defineInterfaceText({
  en: {
    pageTitle: 'Languages | {site} editor',
    structure: 'Structure',
    title: 'Website languages',
    introduction:
      'Add a language as a draft, prepare it, then make it live. Visitors only see live languages.',
    primary: 'Primary language',
    live: 'Live',
    draft: 'Draft',
    rightToLeft: 'Right to left',
    checklist: 'Before it goes live',
    siteSettings: 'Site settings',
    messages: 'Interface messages',
    messagesMissing: {
      one: '{count} interface message missing',
      other: '{count} interface messages missing'
    },
    navigation: 'A published main menu',
    ready: 'Ready to go live.',
    pagesTranslated:
      'Pages published in this language: {available} of {expected}',
    translatePages: 'Translate pages',
    editMenu: 'Edit the menu',
    editMessages: 'Edit interface messages',
    makeLive: 'Make live',
    makeLiveConfirm:
      'Make {language} live? Visitors will be able to choose it.',
    returnToDraft: 'Return to draft',
    returnToDraftConfirm:
      'Return {language} to draft? Visitors will no longer see it.',
    details: 'Names and settings',
    englishName: 'Name in English',
    nativeName: 'Name in the language itself',
    direction: 'Text direction',
    leftToRight: 'Left to right',
    ogLocale: 'Region for link previews',
    ogLocaleHelp:
      'Language and region with an underscore, such as fr_FR. Social networks use it when your pages are shared.',
    save: 'Save',
    addLanguage: 'Add a language',
    code: 'Language code',
    codeHelp:
      'A short code such as fr or pt-br. It appears in addresses and cannot change later.',
    add: 'Add as draft',
    messagesHeading: 'Interface messages: {language}',
    messagesIntroduction:
      'The words the site shows around your content, such as the language menu and page-not-found text. Each one is shown in the primary language for reference.',
    messageMissing: 'Missing',
    messageSuggested: 'Suggested wording',
    saveMessages: 'Save interface messages',
    closeMessages: 'Close',
    unavailable: 'Languages cannot be managed until the database is available.'
  },
  pl: {
    pageTitle: 'Języki | Edytor witryny {site}',
    structure: 'Struktura',
    title: 'Języki witryny',
    introduction:
      'Dodaj język jako wersję roboczą, przygotuj go, a potem udostępnij. Odwiedzający widzą tylko udostępnione języki.',
    primary: 'Język główny',
    live: 'Udostępniony',
    draft: 'Wersja robocza',
    rightToLeft: 'Od prawej do lewej',
    checklist: 'Przed udostępnieniem',
    siteSettings: 'Ustawienia witryny',
    messages: 'Komunikaty interfejsu',
    messagesMissing: {
      one: 'Brakuje {count} komunikatu interfejsu',
      few: 'Brakuje {count} komunikatów interfejsu',
      many: 'Brakuje {count} komunikatów interfejsu',
      other: 'Brakuje {count} komunikatu interfejsu'
    },
    navigation: 'Opublikowane menu główne',
    ready: 'Gotowy do udostępnienia.',
    pagesTranslated:
      'Strony opublikowane w tym języku: {available} z {expected}',
    translatePages: 'Przetłumacz strony',
    editMenu: 'Edytuj menu',
    editMessages: 'Edytuj komunikaty interfejsu',
    makeLive: 'Udostępnij',
    makeLiveConfirm:
      'Udostępnić język {language}? Odwiedzający będą mogli go wybrać.',
    returnToDraft: 'Przywróć wersję roboczą',
    returnToDraftConfirm:
      'Przywrócić język {language} do wersji roboczej? Odwiedzający przestaną go widzieć.',
    details: 'Nazwy i ustawienia',
    englishName: 'Nazwa po angielsku',
    nativeName: 'Nazwa w tym języku',
    direction: 'Kierunek tekstu',
    leftToRight: 'Od lewej do prawej',
    ogLocale: 'Region dla podglądów linków',
    ogLocaleHelp:
      'Język i region rozdzielone podkreśleniem, np. fr_FR. Serwisy społecznościowe używają go, gdy ktoś udostępnia Twoje strony.',
    save: 'Zapisz',
    addLanguage: 'Dodaj język',
    code: 'Kod języka',
    codeHelp:
      'Krótki kod, np. fr albo pt-br. Pojawia się w adresach i później nie można go zmienić.',
    add: 'Dodaj jako wersję roboczą',
    messagesHeading: 'Komunikaty interfejsu: {language}',
    messagesIntroduction:
      'Słowa, które witryna pokazuje wokół treści, np. menu języków i tekst o nieznalezionej stronie. Każdy komunikat widać też w języku głównym.',
    messageMissing: 'Brak',
    messageSuggested: 'Proponowane brzmienie',
    saveMessages: 'Zapisz komunikaty interfejsu',
    closeMessages: 'Zamknij',
    unavailable:
      'Językami można zarządzać dopiero wtedy, gdy baza danych jest dostępna.'
  },
  de: {
    pageTitle: 'Sprachen | {site} Editor',
    structure: 'Struktur',
    title: 'Sprachen der Website',
    introduction:
      'Fügen Sie eine Sprache als Entwurf hinzu, bereiten Sie sie vor und schalten Sie sie dann frei. Besucher sehen nur freigeschaltete Sprachen.',
    primary: 'Hauptsprache',
    live: 'Freigeschaltet',
    draft: 'Entwurf',
    rightToLeft: 'Von rechts nach links',
    checklist: 'Vor der Freischaltung',
    siteSettings: 'Website-Einstellungen',
    messages: 'Oberflächentexte',
    messagesMissing: {
      one: '{count} Oberflächentext fehlt',
      other: '{count} Oberflächentexte fehlen'
    },
    navigation: 'Ein veröffentlichtes Hauptmenü',
    ready: 'Bereit zur Freischaltung.',
    pagesTranslated:
      'In dieser Sprache veröffentlichte Seiten: {available} von {expected}',
    translatePages: 'Seiten übersetzen',
    editMenu: 'Menü bearbeiten',
    editMessages: 'Oberflächentexte bearbeiten',
    makeLive: 'Freischalten',
    makeLiveConfirm:
      '{language} freischalten? Besucher können die Sprache dann wählen.',
    returnToDraft: 'Zurück zum Entwurf',
    returnToDraftConfirm:
      '{language} wieder zum Entwurf machen? Besucher sehen die Sprache dann nicht mehr.',
    details: 'Namen und Einstellungen',
    englishName: 'Name auf Englisch',
    nativeName: 'Name in der Sprache selbst',
    direction: 'Schreibrichtung',
    leftToRight: 'Von links nach rechts',
    ogLocale: 'Region für Linkvorschauen',
    ogLocaleHelp:
      'Sprache und Region mit Unterstrich, etwa fr_FR. Soziale Netzwerke verwenden sie, wenn Ihre Seiten geteilt werden.',
    save: 'Speichern',
    addLanguage: 'Sprache hinzufügen',
    code: 'Sprachcode',
    codeHelp:
      'Ein kurzer Code wie fr oder pt-br. Er erscheint in Adressen und lässt sich später nicht ändern.',
    add: 'Als Entwurf hinzufügen',
    messagesHeading: 'Oberflächentexte: {language}',
    messagesIntroduction:
      'Die Wörter, die die Website um Ihre Inhalte herum zeigt, etwa das Sprachmenü und den Text für nicht gefundene Seiten. Jeder Text steht zum Vergleich auch in der Hauptsprache da.',
    messageMissing: 'Fehlt',
    messageSuggested: 'Vorgeschlagene Formulierung',
    saveMessages: 'Oberflächentexte speichern',
    closeMessages: 'Schließen',
    unavailable:
      'Sprachen lassen sich erst verwalten, wenn die Datenbank verfügbar ist.'
  }
});
