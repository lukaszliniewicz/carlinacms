import type { PageContent, SiteLocale } from '@carlinacms/core/content-types';

export type HeaderLanguageMode = 'single' | 'pill' | 'menu';

export function headerLanguageMode(
  publishedVariantCount: number
): HeaderLanguageMode {
  if (publishedVariantCount <= 1) return 'single';
  if (publishedVariantCount === 2) return 'pill';
  return 'menu';
}

export function orderPublishedVariants(
  variants: readonly PageContent[],
  locales: readonly SiteLocale[]
) {
  const order = new Map(
    locales.map((locale) => [locale.code, locale.sortOrder])
  );
  return [...variants].sort(
    (a, b) =>
      (order.get(a.locale) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.locale) ?? Number.MAX_SAFE_INTEGER)
  );
}
