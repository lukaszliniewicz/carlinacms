import { describe, expect, it } from 'vitest';
import { negotiateInterfaceLanguage } from '../../packages/cms-sveltekit/src/i18n/interface-languages';
import {
  createInterfaceFormat,
  createTranslate,
  defineInterfaceText
} from '../../packages/cms-sveltekit/src/i18n/interface-text';

const text = defineInterfaceText({
  en: {
    changes: { one: '{count} change', other: '{count} changes' },
    language: 'Language: {language}',
    plain: 'Saved'
  },
  pl: {
    changes: {
      one: '{count} zmiana',
      few: '{count} zmiany',
      many: '{count} zmian',
      other: '{count} zmiany'
    },
    language: 'Język: {language}',
    plain: 'Zapisano'
  },
  de: {
    changes: { one: '{count} Änderung', other: '{count} Änderungen' },
    language: 'Sprache: {language}',
    plain: 'Gespeichert'
  }
});

describe('interface text', () => {
  it('chooses Polish plural forms from the count', () => {
    const t = createTranslate(text, 'pl');
    expect(t('changes', { count: 1 })).toBe('1 zmiana');
    expect(t('changes', { count: 3 })).toBe('3 zmiany');
    expect(t('changes', { count: 5 })).toBe('5 zmian');
    expect(t('changes', { count: 22 })).toBe('22 zmiany');
    expect(t('changes', { count: 1.5 })).toBe('1,5 zmiany');
  });

  it('formats numbers for the language and fills placeholders', () => {
    expect(createTranslate(text, 'de')('changes', { count: 1200 })).toBe(
      '1.200 Änderungen'
    );
    expect(
      createTranslate(text, 'en')('language', { language: 'Polish' })
    ).toBe('Language: Polish');
  });

  it('leaves a placeholder without a value visible', () => {
    expect(createTranslate(text, 'en')('language')).toBe(
      'Language: {language}'
    );
  });

  it('formats lists and language names in the interface language', () => {
    const format = createInterfaceFormat('pl');
    expect(format.languageName('en')).toBe('angielski');
    expect(format.list(['a', 'b', 'c'], 'disjunction')).toBe('a, b lub c');
    expect(createInterfaceFormat('de').languageName('pl')).toBe('Polnisch');
  });
});

describe('language names', () => {
  it('capitalises a Polish name only where it stands alone', () => {
    const polish = createInterfaceFormat('pl');
    expect(polish.languageName('de')).toBe('niemiecki');
    expect(polish.languageName('de', 'standalone')).toBe('Niemiecki');
    expect(createInterfaceFormat('de').languageName('pl', 'standalone')).toBe(
      'Polnisch'
    );
  });

  it('returns a code it cannot name unchanged, so callers can fall back', () => {
    expect(createInterfaceFormat('pl').languageName('xx', 'standalone')).toBe(
      'xx'
    );
  });
});

describe('interface language negotiation', () => {
  it('prefers a saved choice and ignores an invalid one', () => {
    expect(negotiateInterfaceLanguage('de', 'pl')).toBe('de');
    expect(negotiateInterfaceLanguage('fr', 'pl')).toBe('pl');
  });

  it('follows the browser by weight, ignoring regions and zero weights', () => {
    expect(
      negotiateInterfaceLanguage(undefined, 'de-AT;q=0.9, pl;q=0.95')
    ).toBe('pl');
    expect(negotiateInterfaceLanguage(undefined, 'pl;q=0, de-CH')).toBe('de');
    expect(negotiateInterfaceLanguage(undefined, 'fr-FR, it')).toBe('en');
    expect(negotiateInterfaceLanguage(undefined, '')).toBe('en');
  });
});
