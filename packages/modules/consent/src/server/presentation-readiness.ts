import type { ConsentPreferencePolicy } from './contracts';

/**
 * The one installation route for immutable localized notices. Controllers may
 * enable optional purposes only after publishing the matching catalogue
 * records and reviewing this exact renderer contract.
 */
export const consentNoticePathTemplate =
  '/privacy-documents/{documentCode}/{versionLabel}' as const;

/** Values carried by the fixed route must remain one canonical URL segment. */
export function isConsentNoticeDocumentCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[a-z][a-z0-9-]*$/u.test(value)
  );
}

export function isConsentNoticeVersionLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(value)
  );
}

/** Installation-owned link destinations for the consent preference surface. */
export interface ConsentPreferencePresentationPaths {
  readonly globalPolicyPath: string | null;
  readonly noticePathTemplates: Readonly<Record<string, string>>;
}

/**
 * Optional consent may be mounted only when every linked installation page is
 * actually configured. Paths are deliberately locale-relative and narrowly
 * canonical: the route adapter only prefixes a validated path with its locale.
 * Notice templates pin both public document identity parts as full segments.
 */
export function isConsentPreferencePresentationReady(
  policy: ConsentPreferencePolicy,
  presentation: ConsentPreferencePresentationPaths
): boolean {
  if (!policy || !Array.isArray(policy.optionalPurposes)) return false;
  if (policy.optionalPurposes.length === 0) return true;
  const canonicalPath = (value: unknown): value is string =>
    typeof value === 'string' &&
    /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u.test(value);
  const canonicalNoticeTemplate = (value: unknown): value is string => {
    if (
      typeof value !== 'string' ||
      !value.startsWith('/') ||
      value.startsWith('//')
    )
      return false;
    const segments = value.slice(1).split('/');
    if (
      segments.length === 0 ||
      segments.some((segment) => segment.length === 0)
    )
      return false;
    const documentCodeCount = segments.filter(
      (segment) => segment === '{documentCode}'
    ).length;
    const versionLabelCount = segments.filter(
      (segment) => segment === '{versionLabel}'
    ).length;
    return (
      documentCodeCount === 1 &&
      versionLabelCount === 1 &&
      segments.every(
        (segment) =>
          segment === '{documentCode}' ||
          segment === '{versionLabel}' ||
          /^[A-Za-z0-9_-]+$/u.test(segment)
      )
    );
  };
  if (!canonicalPath(presentation?.globalPolicyPath)) return false;
  return policy.optionalPurposes.every((purpose) => {
    const template =
      presentation?.noticePathTemplates?.[purpose.noticeDocumentCode];
    return (
      template === consentNoticePathTemplate &&
      canonicalNoticeTemplate(template)
    );
  });
}
