import type { SiteLocale } from '@carlinacms/core/content-types';
import type { PageFieldFallback } from '@carlinacms/core/page-fields';

/**
 * The hero, search and sharing panels serve both the admin editor and the
 * in-place editor. Each takes its values and reports a change as a patch;
 * the editor holding the draft applies it. Their inputs carry the save
 * action's field names, so the admin editor's native form posts them as
 * they are.
 */

export interface HeroPanelValue {
  mediaId: string | null;
  src?: string;
  variant: 'split' | 'overlay';
  alt: string;
  decorative: boolean;
  focalX: number;
  focalY: number;
}

export interface SearchPanelValue {
  seoTitle: string;
  metaDescription: string;
  excludeFromSearch: boolean;
}

export interface SharingPanelValue {
  socialTitle: string;
  socialDescription: string;
  socialMediaId: string | null;
  socialSrc?: string;
  socialImageAlt: string;
}

/** What the page uses for an empty field, by the field it falls back to. */
export type PanelFallbacks = Partial<Record<PageFieldFallback, string>>;

/** The messages a refused save left, by the save's field name. */
export type PanelIssues = (field: string) => readonly string[];

export interface PanelMediaOptions {
  locale: string;
  sourceLocale: string;
  locales?: readonly SiteLocale[];
  /**
   * Where the media library opens: inside the panel, where it has room, or
   * in a dialog of its own, from a narrow side panel.
   */
  picker: 'inline' | 'dialog';
}
