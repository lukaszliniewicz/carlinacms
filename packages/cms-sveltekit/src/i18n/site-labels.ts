/**
 * Site-declared editor wording in the interface language. Surfaces, fields,
 * enum options, collection items, data blocks and page-creation choices may
 * carry translations beside their default wording (`labels` beside `label`,
 * `descriptions` beside `description`, `itemLabels` beside `itemLabel`). This
 * returns a copy of a definition, or of a list of them, whose default wording
 * is replaced wherever a translation for `language` exists, so editor
 * components can go on reading `label` and `description`. Anything else is
 * returned unchanged.
 */
const translatedKeys = [
  ['label', 'labels'],
  ['description', 'descriptions'],
  ['itemLabel', 'itemLabels']
] as const;

function plainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function translation(
  translations: unknown,
  language: string
): string | undefined {
  if (!plainObject(translations)) return undefined;
  const exact = translations[language];
  if (typeof exact === 'string' && exact.trim()) return exact;
  const base = translations[language.split('-')[0]!];
  return typeof base === 'string' && base.trim() ? base : undefined;
}

export function localizeSiteLabels<T>(value: T, language: string): T {
  if (Array.isArray(value)) {
    return value.map((entry) => localizeSiteLabels(entry, language)) as T;
  }
  if (!plainObject(value)) return value;
  const localized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    localized[key] =
      Array.isArray(entry) || plainObject(entry)
        ? localizeSiteLabels(entry, language)
        : entry;
  }
  for (const [defaultKey, translationsKey] of translatedKeys) {
    // Translations may stand without a default (a description is optional),
    // but never replace a default that is not text.
    if (
      value[defaultKey] !== undefined &&
      typeof value[defaultKey] !== 'string'
    )
      continue;
    const translated = translation(value[translationsKey], language);
    if (translated) localized[defaultKey] = translated;
  }
  return localized as T;
}
