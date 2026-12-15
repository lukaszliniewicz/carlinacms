import {
  interfaceLanguages,
  type InterfaceLanguage
} from './interface-languages';

/**
 * Interface text catalogues. Each catalogue sits next to the components that
 * use it, in a file named `*.text.ts`, and carries every message in English,
 * Polish and German; `docs/interface-language.md` has the writing rules and
 * the glossary.
 */

type PluralCategory = Intl.LDMLPluralRule;

/**
 * A message whose wording depends on a number. The language's plural rules
 * choose a form from the `count` parameter; `other` is always required, and
 * each language supplies the forms its rules use (Polish: one, few, many).
 */
export type PluralText = Readonly<
  Partial<Record<Exclude<PluralCategory, 'other'>, string>> & {
    other: string;
  }
>;

export type TextValue = string | PluralText;

/** Values for `{name}` placeholders. Numbers are formatted for the language. */
export type TextParams = Readonly<Record<string, string | number>>;

export type TextEntries<Key extends string> = Readonly<Record<Key, TextValue>>;

export interface InterfaceText<Key extends string> {
  readonly en: TextEntries<Key>;
  readonly pl: TextEntries<Key>;
  readonly de: TextEntries<Key>;
}

export type Translate<Key extends string> = (
  key: Key,
  params?: TextParams
) => string;

/** The keys of a catalogue, for props that take one of its messages. */
export type InterfaceTextKey<Text> =
  Text extends InterfaceText<infer Key> ? Key : never;

/**
 * Declares a catalogue. English defines the keys; Polish and German must have
 * exactly the same ones, which the type checker enforces.
 */
export function defineInterfaceText<
  const English extends Record<string, TextValue>
>(text: {
  readonly en: English;
  readonly pl: { readonly [Key in keyof English]: TextValue };
  readonly de: { readonly [Key in keyof English]: TextValue };
}): InterfaceText<Extract<keyof English, string>> {
  return Object.freeze({
    en: Object.freeze({ ...text.en }),
    pl: Object.freeze({ ...text.pl }),
    de: Object.freeze({ ...text.de })
  }) as InterfaceText<Extract<keyof English, string>>;
}

const pluralRules = new Map<InterfaceLanguage, Intl.PluralRules>();
const numberFormats = new Map<InterfaceLanguage, Intl.NumberFormat>();

function rulesFor(language: InterfaceLanguage): Intl.PluralRules {
  let rules = pluralRules.get(language);
  if (!rules) {
    rules = new Intl.PluralRules(language);
    pluralRules.set(language, rules);
  }
  return rules;
}

function numberFormatFor(language: InterfaceLanguage): Intl.NumberFormat {
  let format = numberFormats.get(language);
  if (!format) {
    format = new Intl.NumberFormat(language);
    numberFormats.set(language, format);
  }
  return format;
}

function selectPluralForm(
  value: PluralText,
  language: InterfaceLanguage,
  params: TextParams | undefined
): string {
  const count = params?.count;
  if (typeof count !== 'number') return value.other;
  const category = rulesFor(language).select(count);
  return (category === 'other' ? undefined : value[category]) ?? value.other;
}

const PLACEHOLDER = /\{(\w+)\}/gu;

function interpolate(
  template: string,
  language: InterfaceLanguage,
  params: TextParams | undefined
): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number'
      ? numberFormatFor(language).format(value)
      : value;
  });
}

/** One message in one language, with plural form and placeholders filled. */
export function translateInterfaceText<Key extends string>(
  text: InterfaceText<Key>,
  language: InterfaceLanguage,
  key: Key,
  params?: TextParams
): string {
  const value = text[language][key] ?? text.en[key];
  const template =
    typeof value === 'string'
      ? value
      : selectPluralForm(value, language, params);
  return interpolate(template, language, params);
}

export function createTranslate<Key extends string>(
  text: InterfaceText<Key>,
  language: InterfaceLanguage
): Translate<Key> {
  return (key, params) => translateInterfaceText(text, language, key, params);
}

/** The placeholder names a message uses, in every plural form. */
export function textPlaceholders(value: TextValue): string[] {
  const forms = typeof value === 'string' ? [value] : Object.values(value);
  const names = new Set<string>();
  for (const form of forms) {
    for (const match of form.matchAll(PLACEHOLDER)) names.add(match[1]!);
  }
  return [...names].sort();
}

/** The plural forms a language's rules can select, for catalogue checks. */
export function pluralCategoriesFor(
  language: InterfaceLanguage
): readonly PluralCategory[] {
  return rulesFor(language).resolvedOptions().pluralCategories;
}

export function isInterfaceText(
  value: unknown
): value is InterfaceText<string> {
  if (!value || typeof value !== 'object') return false;
  return interfaceLanguages.every((language) => {
    const entries = (value as Record<string, unknown>)[language];
    return Boolean(entries) && typeof entries === 'object';
  });
}

/** Dates, lists and language names in the interface language. */
export interface InterfaceFormat {
  readonly language: InterfaceLanguage;
  date(
    value: Date | string | number,
    options?: Intl.DateTimeFormatOptions
  ): string;
  number(value: number, options?: Intl.NumberFormatOptions): string;
  list(items: readonly string[], type?: 'conjunction' | 'disjunction'): string;
  /**
   * A content language's name in the interface language, from its code.
   * Polish writes language names in lower case within a sentence; a name
   * that stands alone, as an option or a button, starts with a capital.
   */
  languageName(code: string, use?: 'inline' | 'standalone'): string;
}

export function createInterfaceFormat(
  language: InterfaceLanguage
): InterfaceFormat {
  return {
    language,
    date(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return new Intl.DateTimeFormat(language, options).format(date);
    },
    number(value, options) {
      return options
        ? new Intl.NumberFormat(language, options).format(value)
        : numberFormatFor(language).format(value);
    },
    list(items, type = 'conjunction') {
      return new Intl.ListFormat(language, { style: 'long', type }).format(
        items
      );
    },
    languageName(code, use = 'inline') {
      let name: string;
      try {
        name =
          new Intl.DisplayNames(language, { type: 'language' }).of(code) ??
          code;
      } catch {
        return code;
      }
      // A bare code means Intl cannot name the language; callers detect that
      // by comparing with the code, so it is never capitalised.
      if (name === code) return code;
      return use === 'standalone'
        ? name.charAt(0).toLocaleUpperCase(language) + name.slice(1)
        : name;
    }
  };
}
