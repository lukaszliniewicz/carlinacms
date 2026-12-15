import type { Locale } from '@carlinacms/core/content-types';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';

export interface NewsConfiguration {
  enabled: boolean;
  slug: string;
}

export interface LegacyNewsConfigurationFields {
  newsEnabled: boolean;
  newsSlug: string;
}

export type NewsPageKind = 'article';

export type NewsAttributionMode = 'none' | 'byline' | 'profile';

export interface NewsAuthorAttribution {
  profileId?: string;
  displayName: string;
  biographyHtml?: string;
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  alt?: string;
  credit?: string;
  url?: string;
}

export interface NewsAuthorLocalization {
  locale: Locale;
  displayName: string;
  biographyHtml?: string;
  portraitAlt?: string;
}

export interface NewsAuthorProfile {
  id: string;
  portraitMediaId?: string;
  portrait?: string;
  portraitWidth?: number;
  portraitHeight?: number;
  portraitCredit?: string;
  personReference?: string;
  lockVersion: number;
  localizations: NewsAuthorLocalization[];
  isOwnProfile?: boolean;
}

/**
 * Public, module-neutral person record that a site may resolve from an
 * optional People module or another identity directory.
 */
export interface NewsPersonRecord {
  reference: string;
  locale: Locale;
  displayName: string;
  biographyHtml?: string;
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  alt?: string;
  credit?: string;
  url?: string;
}

/**
 * Site-supplied bridge. News intentionally does not import the People module.
 */
export interface NewsPersonProvider {
  resolve(
    reference: string,
    locale: Locale
  ): Promise<NewsPersonRecord | undefined>;
  list?(locale: Locale): Promise<readonly NewsPersonRecord[]>;
}

export interface NewsPageMetadata {
  contentType?: 'page' | 'article';
  attributionMode?: NewsAttributionMode;
  authorName?: string;
  author?: NewsAuthorAttribution;
  firstPublishedAt?: string;
  publishedAt?: string;
  featured?: boolean;
  archivedAt?: string;
  newsSlug?: string;
}

export interface ArticleSummary {
  id: string;
  pageGroupId: string;
  locale: Locale;
  slug: string;
  title: string;
  introduction: string;
  hero?: string;
  heroMedia?: ResponsiveImageSource;
  heroAlt?: string;
  attributionMode?: NewsAttributionMode;
  authorName?: string;
  author?: NewsAuthorAttribution;
  firstPublishedAt: string;
  publishedAt: string;
  featured: boolean;
}
