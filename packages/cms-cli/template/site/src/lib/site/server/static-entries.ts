import { siteContent } from '../content';
import { siteDefinition } from '../definition';

/** The published pages of the active locales, as route parameters. */
export function staticPageEntries() {
  const active = new Set<string>(
    siteDefinition.localization.locales
      .filter((locale) => locale.status === 'active')
      .map((locale) => locale.code)
  );
  return siteContent.pages
    .filter((page) => page.status === 'published' && active.has(page.locale))
    .map((page) => ({ locale: page.locale, slug: page.slug }));
}
