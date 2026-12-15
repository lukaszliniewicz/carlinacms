import { describe, expect, it } from 'vitest';
import { interfaceLanguages } from '../../packages/cms-sveltekit/src/i18n/interface-languages';
import {
  isInterfaceText,
  pluralCategoriesFor,
  textPlaceholders,
  type InterfaceText,
  type TextValue
} from '../../packages/cms-sveltekit/src/i18n/interface-text';

/**
 * Every interface catalogue in the packages, found by its `*.text.ts` name,
 * keyed as `<file>#<export>`.
 */
const modules = import.meta.glob<Record<string, unknown>>(
  '../../packages/**/src/**/*.text.ts',
  { eager: true }
);

const catalogues: [string, InterfaceText<string>][] = Object.entries(
  modules
).flatMap(([file, exports]) =>
  Object.entries(exports)
    .filter(([, value]) => isInterfaceText(value))
    .map(
      ([name, value]) =>
        [
          `${file.replace('../../packages/', '')}#${name}`,
          value as InterfaceText<string>
        ] as [string, InterfaceText<string>]
    )
);

/**
 * Developer words an editor must not meet (docs/interface-language.md).
 * Matched as whole words in English text, case-insensitively.
 */
const developerWords = [
  'slug',
  'locale',
  'bcp 47',
  'schema',
  'payload',
  'lock version',
  'lockversion',
  'implementation',
  'surface',
  'json',
  'uuid',
  'source page',
  'h1',
  'mcp',
  'oauth'
];

/**
 * Messages allowed to use one of those words, with the reason. Keys are
 * `<catalogue>:<message key>`; a whole catalogue may be listed as
 * `<catalogue>:*`.
 */
const developerWordExceptions: Readonly<Record<string, string>> = {
  // The engine's exact default label for the `color.surface` theme token.
  // "surface" here means a raised area in the colour scheme, not an
  // editable section, and the entry must match the engine default word
  // for word or the label would never be recognised as the default.
  'cms-sveltekit/src/i18n/server/labels.text.ts#labelServerText:theme.token.color_surface':
    'Exact engine-default theme token label',
  'cms-sveltekit/src/i18n/server/labels.text.ts#labelServerText:theme.token.color_surface_description':
    'Exact engine-default theme token description',
  'cms-sveltekit/src/i18n/server/labels.text.ts#labelServerText:theme.token.typography_body_font_description':
    'Exact engine-default theme token description',
  'cms-sveltekit/src/i18n/server/labels.text.ts#labelServerText:theme.token.typography_heading_font_description':
    'Exact engine-default theme token description'
};

function forms(value: TextValue): string[] {
  return typeof value === 'string' ? [value] : Object.values(value);
}

function excepted(catalogue: string, key: string): boolean {
  return (
    `${catalogue}:${key}` in developerWordExceptions ||
    `${catalogue}:*` in developerWordExceptions
  );
}

describe('interface text catalogues', () => {
  it('finds the catalogues', () => {
    expect(catalogues.length).toBeGreaterThan(0);
  });

  describe.each(catalogues)('%s', (name, text) => {
    const keys = Object.keys(text.en).sort();

    it('has the same messages in every language', () => {
      for (const language of interfaceLanguages) {
        expect(Object.keys(text[language]).sort(), language).toEqual(keys);
      }
    });

    it('fills the same placeholders in every language', () => {
      for (const key of keys) {
        const english = textPlaceholders(text.en[key]!);
        for (const language of interfaceLanguages) {
          expect(
            textPlaceholders(text[language][key]!),
            `${language}.${key}`
          ).toEqual(english);
        }
      }
    });

    it('gives each plural message the forms its language uses', () => {
      for (const language of interfaceLanguages) {
        const categories = pluralCategoriesFor(language);
        for (const key of keys) {
          const value = text[language][key]!;
          if (typeof value === 'string') continue;
          expect(Object.keys(value).sort(), `${language}.${key}`).toEqual(
            [...categories].sort()
          );
        }
      }
    });

    it('has no empty, padded or unfinished text', () => {
      for (const language of interfaceLanguages) {
        for (const key of keys) {
          for (const form of forms(text[language][key]!)) {
            const where = `${language}.${key}`;
            expect(form.trim(), where).not.toBe('');
            expect(form, where).toBe(form.trim());
            expect(form, where).not.toContain('...');
            expect(form, where).not.toContain('"');
            // A spaced en dash in every language (docs/interface-language.md).
            expect(form, where).not.toContain('—');
          }
        }
      }
    });

    it('uses Polish and German quotation marks', () => {
      for (const key of keys) {
        for (const form of forms(text.pl[key]!)) {
          expect(form, `pl.${key}`).not.toMatch(/[“]/u);
        }
        for (const form of forms(text.de[key]!)) {
          expect(form, `de.${key}`).not.toMatch(/[”]/u);
        }
      }
    });

    it('shows editors no developer vocabulary', () => {
      for (const key of keys) {
        if (excepted(name, key)) continue;
        for (const form of forms(text.en[key]!)) {
          const lower = form.toLowerCase();
          const found = developerWords.filter((word) =>
            new RegExp(
              `(^|[^\\p{L}\\p{N}])${word}($|[^\\p{L}\\p{N}])`,
              'u'
            ).test(lower)
          );
          expect(found, `en.${key}: ${form}`).toEqual([]);
        }
      }
    });
  });

  it('lists only exceptions that still exist', () => {
    const names = new Set(catalogues.map(([name]) => name));
    for (const entry of Object.keys(developerWordExceptions)) {
      const [catalogue = '', key = ''] = entry.split(':');
      expect(names.has(catalogue), entry).toBe(true);
      if (key === '*') continue;
      const text = catalogues.find(([name]) => name === catalogue)?.[1];
      expect(text && key in text.en, entry).toBe(true);
    }
  });
});
