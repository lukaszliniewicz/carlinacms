import { siteDefinition } from '#lib/site/definition.ts';

/** The site's active languages, in its order, for a list of choices. */
export const localeChoices = () =>
  [...siteDefinition.localization.locales]
    .filter((locale) => locale.status === 'active')
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map(({ code, nativeName, englishName }) => ({
      code,
      nativeName,
      englishName
    }));
