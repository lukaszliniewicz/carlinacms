import type {
  DocumentationConfiguration,
  StoredDocumentationConfiguration
} from './types';
import {
  DEFAULT_DOCUMENTATION_SLUG,
  normalizeDocumentationSlug
} from './paths';

export const defaultDocumentationConfiguration = Object.freeze({
  enabled: true,
  slug: DEFAULT_DOCUMENTATION_SLUG
}) satisfies DocumentationConfiguration;

export function readDocumentationConfiguration(
  value:
    | Partial<DocumentationConfiguration & { lockVersion: number }>
    | null
    | undefined
): StoredDocumentationConfiguration {
  return {
    enabled:
      typeof value?.enabled === 'boolean'
        ? value.enabled
        : defaultDocumentationConfiguration.enabled,
    slug: normalizeDocumentationSlug(
      value?.slug ?? defaultDocumentationConfiguration.slug
    ),
    lockVersion:
      Number.isInteger(value?.lockVersion) && Number(value?.lockVersion) > 0
        ? Number(value?.lockVersion)
        : 1
  };
}
