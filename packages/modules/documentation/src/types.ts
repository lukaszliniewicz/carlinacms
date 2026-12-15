import type { CorePageContent } from '@carlinacms/core/content-types';

export const documentationAudienceValues = [
  'new_user',
  'operator',
  'developer',
  'administrator'
] as const;

export type DocumentationAudience =
  (typeof documentationAudienceValues)[number];

export interface DocumentationConfiguration {
  enabled: boolean;
  slug: string;
}

export interface StoredDocumentationConfiguration extends DocumentationConfiguration {
  lockVersion: number;
}

export interface DocumentationEntryMetadata {
  pageGroupId: string;
  parentPageGroupId?: string;
  sortOrder: number;
  navigationHidden: boolean;
  audiences: DocumentationAudience[];
  minimumVersion?: string;
  relatedTools: string[];
  lockVersion: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface DocumentationRecord {
  page: CorePageContent<'documentation'>;
  metadata: DocumentationEntryMetadata;
}

export type DocumentationPage = CorePageContent<'documentation'> &
  Omit<
    DocumentationEntryMetadata,
    'pageGroupId' | 'lockVersion' | 'createdAt' | 'updatedAt'
  > & {
    documentationSlug: string;
    documentationLockVersion: number;
    documentationMetadata: DocumentationEntryMetadata;
  };

export interface DocumentationTreeNode {
  id: string;
  pageGroupId: string;
  pageId: string;
  parentPageGroupId?: string;
  locale: string;
  slug: string;
  title: string;
  introduction: string;
  href: string;
  status: 'draft' | 'published';
  translationStatus: CorePageContent['translationStatus'];
  needsReview: boolean;
  navigationHidden: boolean;
  audiences: DocumentationAudience[];
  minimumVersion?: string;
  relatedTools: string[];
  sortOrder: number;
  lockVersion: number;
  children: DocumentationTreeNode[];
}

export interface DocumentationHeading {
  id: string;
  level: 2 | 3;
  text: string;
}

export interface DocumentationSearchResult {
  pageGroupId: string;
  title: string;
  introduction: string;
  href: string;
  breadcrumbs: string[];
  audiences: DocumentationAudience[];
  minimumVersion?: string;
  score: number;
}

export interface DocumentationPageData {
  page: DocumentationPage;
  tree: DocumentationTreeNode[];
  breadcrumbs: Array<{ name: string; path: string }>;
  tableOfContents: DocumentationHeading[];
  previous?: DocumentationTreeNode;
  next?: DocumentationTreeNode;
  variants: DocumentationPage[];
}

export interface DocumentationIndexData {
  kind: 'documentation-index';
  locale: string;
  configuration: StoredDocumentationConfiguration;
  messages: import('./messages').DocumentationLocaleMessages;
  tree: DocumentationTreeNode[];
  searchQuery: string;
  searchResults: DocumentationSearchResult[];
  seoPage: CorePageContent<'documentation-index'>;
  seoVariants: CorePageContent<'documentation-index'>[];
  editMode: boolean;
  /** Editor-only: the signed-in editor's interface language, for edit-view chrome. */
  interfaceLanguage?: string;
}
