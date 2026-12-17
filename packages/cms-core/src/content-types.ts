import type {
  ResolvedReference,
  StructuredContentPayload
} from './editable-surfaces';
import type { ResponsiveImageSource } from './media-derivatives';

export type LocaleCode = string;
/** @deprecated Prefer LocaleCode. Kept as a compatibility alias while localized components migrate. */
export type Locale = LocaleCode;
export type TextDirection = 'ltr' | 'rtl';
export type LocaleStatus = 'draft' | 'active';
export type TranslationReviewPolicy = 'open' | 'advisory' | 'required';

export interface SiteLocale {
  code: LocaleCode;
  englishName: string;
  nativeName: string;
  direction: TextDirection;
  ogLocale: string;
  status: LocaleStatus;
  sortOrder: number;
  lockVersion?: number;
}

export interface CoreSiteConfiguration {
  primaryLocale: LocaleCode;
  translationReviewPolicy: TranslationReviewPolicy;
  lockVersion: number;
}

export type TranslationStatus =
  'missing' | 'in_progress' | 'needs_review' | 'current' | 'outdated';
export type TranslationUnitStatus =
  'copied' | 'translated' | 'reviewed' | 'outdated' | 'missing';
export type HeroVariant = 'split' | 'overlay';
export type TranslationBlockState = Record<
  string,
  {
    sourceBlockId: string;
    sourceHash?: string;
    sourceSnapshot?: string;
    acknowledgeSource?: boolean;
    status: TranslationUnitStatus;
  }
>;
/**
 * Stable page or schema-derived structured-field address.
 *
 * The historical page keys remain valid persisted addresses. Structured
 * fields use canonical paths derived from their editable-surface schema.
 */
export type TranslationFieldPath = string;
/** @deprecated Prefer TranslationFieldPath. */
export type TranslationFieldKey = TranslationFieldPath;
export type TranslationFieldState = Partial<
  Record<
    TranslationFieldPath,
    {
      sourceHash?: string;
      sourceSnapshot?: string;
      acknowledgeSource?: boolean;
      status: TranslationUnitStatus;
    }
  >
>;

export type CorePageKind = 'standard';

export interface SeoFields {
  title: string;
  description: string;
  socialTitle?: string;
  socialDescription?: string;
  socialImage?: string;
  /**
   * Canonical media id behind `socialImage`. Additive and optional: revision
   * snapshots taken before it existed simply lack it, and readers derive the
   * id from `socialImage` instead.
   */
  socialMediaId?: string;
  socialImageAlt: string;
  excludeFromSearch?: boolean;
  openGraph?: {
    type: string;
    publishedTime?: string;
    modifiedTime?: string;
    author?: string;
  };
  breadcrumbs?: Array<{
    name: string;
    path: string;
  }>;
  structuredData?: {
    type: string;
    idSuffix: string;
    nameProperty?: string;
    datePublished?: string;
    dateModified?: string;
    author?: {
      name: string;
      url?: string;
      image?: string;
      description?: string;
    };
    /** Compatible name-only author projection. */
    authorName?: string;
    publisherOrganization?: boolean;
    aboutOrganization?: boolean;
    isPartOfWebsite?: boolean;
    primaryImageOfPage?: boolean;
    mainEntityOfPage?: boolean;
    image?: string;
  };
}

export interface CorePageContent<Kind extends string = string> {
  id: string;
  seedKey: string;
  pageGroupId: string;
  locale: Locale;
  slug: string;
  /** Application-resolved public path for content types with custom routing. */
  href?: string;
  kind: Kind;
  status: 'draft' | 'published';
  needsReview?: boolean;
  translationStatus: TranslationStatus;
  sourcePageId?: string;
  sourceRevisionNumber?: number;
  translationBlockState?: TranslationBlockState;
  translationFieldState?: TranslationFieldState;
  h1: string;
  eyebrow?: string;
  introduction: string;
  bodyHtml: string;
  structuredContent?: StructuredContentPayload;
  hero?: string;
  /** Request-time projection of derivative rows for safe responsive output. */
  heroMedia?: ResponsiveImageSource;
  /**
   * Request-time projection of derivative rows for images that data blocks
   * in the body reference, keyed by media ID.
   */
  blockMedia?: Readonly<Record<string, ResponsiveImageSource>>;
  /**
   * Published targets of the page's reference fields, from its structured
   * content and data blocks, keyed by `referenceKey`. Present only when the
   * page stores at least one reference.
   */
  references?: Readonly<Record<string, ResolvedReference | null>>;
  heroVariant?: HeroVariant;
  heroAlt?: string;
  heroDecorative?: boolean;
  heroFocalX?: number;
  heroFocalY?: number;
  seo: SeoFields;
  updatedAt: string;
  publishedAt?: string;
  lockVersion: number;
  isLive?: boolean;
  hasUnpublishedChanges?: boolean;
}

/** Open content shape used by generic renderers and protocol adapters. */
export type PageContent = CorePageContent<string>;

/**
 * Generic renderers only depend on presentation defaults. Applications may
 * extend this record through their own settings namespace.
 */
export interface CoreSiteSettings {
  readonly defaultSocialImage?: string;
  readonly defaultHeroVariant?: HeroVariant;
  readonly [key: string]: unknown;
}

export interface NavItem {
  id: string;
  moduleId?: string;
  translationGroupId?: string;
  locale: Locale;
  /** Stable implementation-declared menu location. */
  area: string;
  label: string;
  href: string;
  hreflang?: Locale;
  external?: boolean;
  order: number;
}
