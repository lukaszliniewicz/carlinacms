import type {
  LocaleCode,
  TranslationStatus
} from '@carlinacms/core/content-types';
import type { ResponsiveImageSource } from '@carlinacms/core/media-derivatives';

export interface PersonRecord {
  id: string;
  translationGroupId?: string;
  sourceMemberId?: string;
  locale: LocaleCode;
  name: string;
  summary: string;
  biographyHtml: string;
  image: string;
  imageMedia?: ResponsiveImageSource;
  imageWidth: number;
  imageHeight: number;
  alt: string;
  credit?: string;
  creditPending?: boolean;
  needsReview?: boolean;
  translationStatus?: TranslationStatus;
  sourceContentHash?: string;
  sourceSnapshot?: {
    name: string;
    summary: string;
    biographyHtml: string;
    portraitAlt: string;
  };
  order: number;
  portraitMediaId?: string;
  /** Legacy presentation extension retained for existing site homepage data. */
  appearanceOverride?: string;
  lockVersion?: number;
  status?: 'draft' | 'published';
}
