/**
 * The languages the editing and administration interface ships in. They are
 * independent of a site's content languages: a site in English and German can
 * be edited in Polish.
 */
export const interfaceLanguages = ['en', 'pl', 'de'] as const;

export type InterfaceLanguage = (typeof interfaceLanguages)[number];

export const defaultInterfaceLanguage: InterfaceLanguage = 'en';

/** Remembers a person's explicit choice in this browser. */
export const interfaceLanguageCookie = 'carlinacms_interface_language';

/** Each language's name in itself, as a language menu shows it. */
export const interfaceLanguageNames: Readonly<
  Record<InterfaceLanguage, string>
> = Object.freeze({
  en: 'English',
  pl: 'Polski',
  de: 'Deutsch'
});

export function isInterfaceLanguage(
  value: unknown
): value is InterfaceLanguage {
  return (
    typeof value === 'string' &&
    (interfaceLanguages as readonly string[]).includes(value)
  );
}

interface WeightedTag {
  readonly language: string;
  readonly weight: number;
  readonly order: number;
}

function acceptedLanguages(header: string): WeightedTag[] {
  const tags: WeightedTag[] = [];
  header.split(',').forEach((part, order) => {
    const [range = '', ...parameters] = part.trim().split(';');
    const language = range.trim().toLowerCase().split('-')[0] ?? '';
    if (!language || language === '*') return;
    let weight = 1;
    for (const parameter of parameters) {
      const [name, value] = parameter.trim().split('=');
      if (name?.trim() !== 'q') continue;
      const parsed = Number(value);
      weight = Number.isFinite(parsed) ? parsed : 0;
    }
    if (weight > 0) tags.push({ language, weight, order });
  });
  return tags.sort(
    (left, right) => right.weight - left.weight || left.order - right.order
  );
}

/**
 * The interface language for a request: the person's saved choice, then the
 * first language their browser accepts that the interface ships in, then
 * English.
 */
export function negotiateInterfaceLanguage(
  choice: string | null | undefined,
  acceptLanguage: string | null | undefined
): InterfaceLanguage {
  if (isInterfaceLanguage(choice)) return choice;
  for (const { language } of acceptedLanguages(acceptLanguage ?? '')) {
    if (isInterfaceLanguage(language)) return language;
  }
  return defaultInterfaceLanguage;
}
