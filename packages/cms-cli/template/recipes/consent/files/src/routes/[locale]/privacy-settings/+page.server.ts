import { randomBytes, randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ConsentPreferenceCatalogueModel } from '@carlinacms/module-consent/public';
import { consentPreferenceMessageKeys } from '@carlinacms/module-consent';
import {
  consentNoticePathTemplate,
  isConsentNoticeDocumentCode,
  isConsentNoticeVersionLabel,
  isConsentPreferencePresentationReady
} from '@carlinacms/module-consent/server/presentation-readiness';
import { readUniquePublicProtocolCookie } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '$lib/site/consent-preference-policy';
import { siteComposition } from '$lib/site/server/composition';
import { consent } from '$lib/site/server/selected-contributions';

function randomSubjectToken(): string {
  return randomBytes(32).toString('base64url');
}

function isCanonicalSubjectToken(value: string): boolean {
  if (
    value.length < 43 ||
    value.length > 171 ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    return false;
  }
  const decoded = Buffer.from(value, 'base64url');
  return (
    decoded.length >= 32 &&
    decoded.length <= 128 &&
    decoded.toString('base64url') === value
  );
}

function preferencePath(locale: string): string {
  return `/${encodeURIComponent(locale)}/privacy-settings`;
}

function localizedInstallationPath(
  locale: string,
  validatedPath: string
): string {
  return `/${encodeURIComponent(locale)}${validatedPath}`;
}

function presentationReady(): boolean {
  return isConsentPreferencePresentationReady(
    consentPreferencePolicy,
    consentPreferencePresentation
  );
}

function optionalPurposeLinks(locale: string): {
  readonly policyHref: string;
  readonly noticeTemplates: ReadonlyMap<string, string>;
} {
  if (!presentationReady()) {
    throw error(503, 'Consent preferences are unavailable.');
  }
  const policyHref = localizedInstallationPath(
    locale,
    consentPreferencePresentation.globalPolicyPath!
  );
  const noticeTemplates = new Map<string, string>();
  for (const purpose of consentPreferencePolicy.optionalPurposes) {
    const configuredTemplate =
      consentPreferencePresentation.noticePathTemplates[
        purpose.noticeDocumentCode
      ];
    if (configuredTemplate !== consentNoticePathTemplate) {
      throw error(503, 'Consent preferences are unavailable.');
    }
    noticeTemplates.set(purpose.noticeDocumentCode, consentNoticePathTemplate);
  }
  return { policyHref, noticeTemplates };
}

function versionPinnedNoticeHref(
  locale: string,
  template: string,
  notice: {
    readonly documentCode: string;
    readonly versionLabel: string;
    readonly locale: string;
  }
): string | undefined {
  if (
    notice.locale !== locale ||
    !isConsentNoticeDocumentCode(notice.documentCode) ||
    !isConsentNoticeVersionLabel(notice.versionLabel)
  ) {
    return undefined;
  }
  return localizedInstallationPath(
    locale,
    template
      .replace('{documentCode}', encodeURIComponent(notice.documentCode))
      .replace('{versionLabel}', encodeURIComponent(notice.versionLabel))
  );
}

/** The request cookie header is deliberately parsed once with strict duplicate handling. */
function consentCookies(
  header: string | null,
  subjectName: string,
  csrfName: string
) {
  const subject = readUniquePublicProtocolCookie(header, subjectName);
  const csrf = readUniquePublicProtocolCookie(header, csrfName);
  if (subject.kind === 'malformed' || csrf.kind === 'malformed') {
    throw error(400, 'Invalid consent request.');
  }
  return { subject, csrf };
}

export const load = (async ({ params, request, cookies, url }) => {
  const locale = params.locale;

  // This profile intentionally creates no anonymous subject or preference UI.
  if (consentPreferencePolicy.optionalPurposes.length === 0) {
    return {
      necessaryOnly: true as const,
      saved: false,
      messageKeys: consentPreferenceMessageKeys
    };
  }

  if (!presentationReady()) {
    throw error(503, 'Consent preferences are unavailable.');
  }
  const links = optionalPurposeLinks(locale);
  const services = siteComposition.services(consent);
  const { protocol } = services;
  const rawCookies = consentCookies(
    request.headers.get('cookie'),
    protocol.subjectCookie.name,
    protocol.boundCsrfProtector.cookieOptions().name
  );
  const rawSubject =
    rawCookies.subject.kind === 'present'
      ? rawCookies.subject.value
      : randomSubjectToken();
  if (!isCanonicalSubjectToken(rawSubject)) {
    throw error(400, 'Invalid consent request.');
  }
  if (rawCookies.subject.kind === 'absent') {
    cookies.set(
      protocol.subjectCookie.name,
      rawSubject,
      protocol.subjectCookie
    );
  }
  const protectedTokenCandidates =
    await protocol.subjectTokenProtector.protectForLookup(rawSubject);
  const protectedToken = protectedTokenCandidates[0];
  if (!protectedToken) {
    throw error(503, 'Consent preferences are unavailable.');
  }
  const catalogueResult = await services.preferenceService.readPublicCatalogue({
    protectedToken,
    protectedTokenCandidates,
    locale
  });
  if (!catalogueResult.ok) {
    throw error(503, 'Consent preferences are unavailable.');
  }
  if (catalogueResult.data.locale !== locale) {
    throw error(503, 'Consent preferences are unavailable.');
  }
  const catalogue: ConsentPreferenceCatalogueModel = {
    policyVersion: catalogueResult.data.policyVersion,
    locale: catalogueResult.data.locale,
    purposes: catalogueResult.data.purposes.map((purpose) => {
      const expectedNoticeDocumentCode =
        consentPreferencePolicy.optionalPurposes.find(
          (entry) => entry.purposeCode === purpose.purposeCode
        )?.noticeDocumentCode;
      if (expectedNoticeDocumentCode !== purpose.notice.documentCode) {
        throw error(503, 'Consent preferences are unavailable.');
      }
      const template = links.noticeTemplates.get(purpose.notice.documentCode);
      const noticeHref = template
        ? versionPinnedNoticeHref(locale, template, purpose.notice)
        : undefined;
      if (!noticeHref) throw error(503, 'Consent preferences are unavailable.');
      return {
        purposeCode: purpose.purposeCode,
        categoryCode: purpose.categoryCode,
        labelMessageKey: purpose.labelMessageKey,
        descriptionMessageKey: purpose.descriptionMessageKey,
        notice: {
          href: noticeHref,
          labelMessageKey: consentPreferenceMessageKeys.purposeNotice,
          documentCode: purpose.notice.documentCode,
          versionLabel: purpose.notice.versionLabel,
          locale: purpose.notice.locale
        },
        selected: purpose.selected === true
      };
    })
  };
  const csrfToken = protocol.boundCsrfProtector.issue(rawSubject);
  cookies.set(
    protocol.boundCsrfProtector.cookieOptions().name,
    csrfToken,
    protocol.boundCsrfProtector.cookieOptions()
  );

  return {
    necessaryOnly: false as const,
    // Presentation-only PRG hint: durable catalogue state is authoritative.
    saved: url.searchParams.get('saved') === '1',
    catalogue,
    form: {
      action: `${preferencePath(locale)}/submit`,
      csrfToken,
      idempotencyKey: randomUUID()
    },
    links: {
      policy: {
        href: links.policyHref,
        labelMessageKey: consentPreferenceMessageKeys.policyLink
      }
    },
    messageKeys: consentPreferenceMessageKeys
  };
}) satisfies PageServerLoad;
