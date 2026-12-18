import type {
  CorePageContent,
  LocaleCode,
  NavItem
} from '@carlinacms/core/content-types';

export interface ContentFallbackProvider {
  readonly pages: readonly CorePageContent<string>[];
  readonly navigation: readonly NavItem[];
  readonly settings: Readonly<Record<string, object>>;
  pageByKind(
    locale: LocaleCode,
    kind: string
  ): CorePageContent<string> | undefined;
  pageBySlug(
    locale: LocaleCode,
    slug: string
  ): CorePageContent<string> | undefined;
}

let activeProvider: ContentFallbackProvider | undefined;

/**
 * Installs the deployment-owned seed fallback used when persistent content is
 * unavailable. Engine packages deliberately do not ship a branded seed.
 */
export function configureContentFallbackProvider(
  provider: ContentFallbackProvider
): ContentFallbackProvider {
  if (activeProvider && activeProvider !== provider) {
    throw new Error('The CMS content fallback provider is already configured.');
  }
  activeProvider = provider;
  return provider;
}

export function getContentFallbackProvider(): ContentFallbackProvider {
  if (!activeProvider) {
    throw new Error(
      'The CMS content fallback provider is not configured. Import the site application bootstrap before reading fallback content.'
    );
  }
  return activeProvider;
}
