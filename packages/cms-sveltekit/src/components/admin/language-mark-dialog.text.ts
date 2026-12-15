import { defineInterfaceText } from '../../i18n/interface-text';

/** Marking words in rich text as being in another language. */
export const languageMarkDialogText = defineInterfaceText({
  en: {
    title: 'Language of the selected words',
    explanation:
      'Screen readers pronounce the marked words in this language, and browsers hyphenate them by its rules.',
    language: 'Language',
    anotherLanguage: 'Another language…',
    code: 'Language code',
    codeHint:
      'For example he for Hebrew, or ar-Latn for Arabic written in Latin letters.',
    codeMissing: 'Type a language code.',
    codeInvalid: 'This is not a language code. Check the spelling.',
    apply: 'Mark language',
    removeMark: 'Remove language mark'
  },
  pl: {
    title: 'Język zaznaczonych słów',
    explanation:
      'Czytniki ekranu wymawiają oznaczone słowa w tym języku, a przeglądarki dzielą je według jego zasad.',
    language: 'Język',
    anotherLanguage: 'Inny język…',
    code: 'Kod języka',
    codeHint:
      'Na przykład he dla hebrajskiego albo ar-Latn dla arabskiego zapisanego alfabetem łacińskim.',
    codeMissing: 'Wpisz kod języka.',
    codeInvalid: 'To nie jest kod języka. Sprawdź pisownię.',
    apply: 'Oznacz język',
    removeMark: 'Usuń oznaczenie języka'
  },
  de: {
    title: 'Sprache der markierten Wörter',
    explanation:
      'Screenreader sprechen die markierten Wörter in dieser Sprache aus, und Browser trennen sie nach den Regeln dieser Sprache.',
    language: 'Sprache',
    anotherLanguage: 'Andere Sprache …',
    code: 'Sprachcode',
    codeHint:
      'Zum Beispiel he für Hebräisch oder ar-Latn für Arabisch in lateinischer Schrift.',
    codeMissing: 'Geben Sie einen Sprachcode ein.',
    codeInvalid: 'Das ist kein Sprachcode. Prüfen Sie die Schreibweise.',
    apply: 'Sprache markieren',
    removeMark: 'Sprachmarkierung entfernen'
  }
});
