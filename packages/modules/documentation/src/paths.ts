export const DEFAULT_DOCUMENTATION_SLUG = 'docs';
export const DOCUMENTATION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const decodeDocumentationSegment = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return '__invalid_encoded_segment__';
  }
};

export const normalizeDocumentationSlug = (value: unknown) => {
  const slug = String(value ?? '')
    .trim()
    .toLowerCase();
  return DOCUMENTATION_SLUG_PATTERN.test(slug) && slug.length <= 180
    ? slug
    : DEFAULT_DOCUMENTATION_SLUG;
};

export const normalizeDocumentationSegments = (
  segments: string | readonly string[] | null | undefined
) => {
  const values = Array.isArray(segments)
    ? segments
    : String(segments ?? '').split('/');
  return values
    .map((segment) =>
      decodeDocumentationSegment(String(segment)).trim().toLowerCase()
    )
    .filter(Boolean);
};

export const documentationIndexPath = (
  locale: string,
  documentationSlug = DEFAULT_DOCUMENTATION_SLUG
) => `/${locale}/${normalizeDocumentationSlug(documentationSlug)}`;

export const documentationPagePath = (
  locale: string,
  segments: string | readonly string[],
  documentationSlug = DEFAULT_DOCUMENTATION_SLUG
) => {
  const path = normalizeDocumentationSegments(segments).join('/');
  return `${documentationIndexPath(locale, documentationSlug)}${
    path ? `/${path}` : ''
  }`;
};

export const isDocumentationModulePath = (
  href: string,
  locale: string,
  documentationSlug = DEFAULT_DOCUMENTATION_SLUG
) => {
  const configured = documentationIndexPath(locale, documentationSlug);
  const defaultPath = documentationIndexPath(
    locale,
    DEFAULT_DOCUMENTATION_SLUG
  );
  return [configured, defaultPath].some(
    (prefix) => href === prefix || href.startsWith(`${prefix}/`)
  );
};
