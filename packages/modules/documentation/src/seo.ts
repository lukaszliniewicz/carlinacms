import type { CorePageContent } from '@carlinacms/core/content-types';
import type { DocumentationLocaleMessages } from './messages';
import type {
  DocumentationConfiguration,
  DocumentationEntryMetadata,
  DocumentationPage
} from './types';
import { documentationIndexPath } from './paths';

const epoch = '1970-01-01T00:00:00.000Z';

export function buildDocumentationIndexSeoPage(options: {
  locale: string;
  slug: string;
  messages: DocumentationLocaleMessages;
  updatedAt?: string;
}): CorePageContent<'documentation-index'> {
  const href = documentationIndexPath(options.locale, options.slug);
  return {
    id: `documentation-index:${options.locale}`,
    seedKey: 'documentation:index',
    pageGroupId: 'documentation:index',
    locale: options.locale,
    slug: options.slug,
    href,
    kind: 'documentation-index',
    status: 'published',
    translationStatus: 'current',
    h1: options.messages.documentation,
    introduction: options.messages.documentationIntroduction,
    bodyHtml: '',
    seo: {
      title: options.messages.documentation,
      description: options.messages.documentationIntroduction,
      socialTitle: options.messages.documentation,
      socialDescription: options.messages.documentationIntroduction,
      socialImageAlt: options.messages.documentation,
      excludeFromSearch: false,
      breadcrumbs: [
        {
          name: options.messages.documentation,
          path: href
        }
      ],
      structuredData: {
        type: 'CollectionPage',
        idSuffix: 'documentation-index',
        nameProperty: 'name',
        isPartOfWebsite: true,
        mainEntityOfPage: true
      }
    },
    updatedAt: options.updatedAt ?? epoch,
    lockVersion: 1
  };
}

export function decorateDocumentationPage(
  page: CorePageContent<'documentation'>,
  metadata: DocumentationEntryMetadata,
  configuration: DocumentationConfiguration,
  breadcrumbs: Array<{ name: string; path: string }>,
  messages: DocumentationLocaleMessages
): DocumentationPage {
  const href = breadcrumbs.at(-1)?.path ?? page.href ?? '';
  const {
    pageGroupId: _metadataPageGroupId,
    lockVersion: documentationLockVersion,
    createdAt: _metadataCreatedAt,
    updatedAt: _metadataUpdatedAt,
    ...presentationMetadata
  } = metadata;
  return {
    ...page,
    ...presentationMetadata,
    href,
    documentationSlug: configuration.slug,
    documentationLockVersion,
    documentationMetadata: metadata,
    seo: {
      ...page.seo,
      openGraph: {
        type: 'article',
        publishedTime: page.publishedAt,
        modifiedTime: page.updatedAt
      },
      breadcrumbs: [
        {
          name: messages.documentation,
          path: breadcrumbs[0]?.path ?? href
        },
        ...breadcrumbs.slice(1)
      ],
      structuredData: {
        type: 'TechArticle',
        idSuffix: 'documentation',
        nameProperty: 'headline',
        datePublished: page.publishedAt,
        dateModified: page.updatedAt,
        publisherOrganization: true,
        mainEntityOfPage: true,
        image: page.hero
      }
    }
  };
}
