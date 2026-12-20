import { randomBytes, randomUUID } from 'node:crypto';
import { error, isHttpError, isRedirect, type Cookies } from '@sveltejs/kit';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  SiteComposition,
  SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import {
  completePublicProtocolRequest,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  parsePublicProtocolFormBody
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { consentPreferenceMessageKeys } from '../messages';
import { CONSENT_PREFERENCE_FORM_FIELDS } from '../public';
import type { ConsentPreferenceCatalogueModel } from '../public';
import type { ConsentCatalogueCode } from '../types';
import type { ConsentPreferencePolicy } from './contracts';
import type { ConsentServices } from './contribution';
import type { ConsentPreferenceOperationContract } from './public-operation';
import {
  consentNoticePathTemplate,
  isConsentNoticeDocumentCode,
  isConsentNoticeVersionLabel,
  isConsentPreferencePresentationReady,
  type ConsentPreferencePresentationPaths
} from './presentation-readiness';

/**
 * Route factories for the public consent surface. A site mounts one by
 * calling it from its route file and re-exporting the handler; a site that
 * wants its own handler simply does not call it. Pages, copy and layout stay
 * in the site. The status codes, redirects, cookies and messages below are
 * the protocol and change only through a package upgrade.
 */

/** What every consent route factory needs from the site. */
export interface ConsentRouteSite {
  readonly composition: Pick<SiteComposition, 'services'>;
  /** The site's selected consent contribution. */
  readonly contribution: SiteContribution<unknown, ConsentServices>;
}

/** The installation's policy and link destinations, as its policy file exports them. */
export interface ConsentRoutePolicy {
  readonly policy: ConsentPreferencePolicy;
  readonly presentation: ConsentPreferencePresentationPaths;
}

/**
 * The policy is read on each request, as the routes always did, so a site may
 * return the exports of its policy module directly.
 */
export interface ConsentRoutePolicySource {
  readonly preferences: () => ConsentRoutePolicy;
}

export interface ConsentPreferenceSubmitOptions
  extends ConsentRouteSite, ConsentRoutePolicySource {
  /** The installation database, read on each submission. */
  readonly database: () => unknown;
  /** The site's operation registry, read on each submission. */
  readonly operationRegistry: () => ServerOperationRegistry;
}

export interface ConsentPreferenceSubmitEvent {
  readonly request: Request;
  readonly params: { readonly locale: string };
  getClientAddress(): string;
}

function preferencePath(locale: string): string {
  return `/${encodeURIComponent(locale)}/privacy-settings`;
}

function savedRedirect(request: Request, locale: string): Response {
  const destination = new URL(preferencePath(locale), request.url);
  destination.searchParams.set('saved', '1');
  // A fresh response, not `Response.redirect`, so the site handle may set headers on it.
  return new Response(null, {
    status: 303,
    headers: { location: destination.href }
  });
}

function responseIsSafeSuccess(response: Response): boolean {
  return response.status >= 200 && response.status <= 299;
}

function noticeRouteValuesAreRenderable(
  entries: readonly { readonly name: string; readonly value: string }[]
): boolean {
  const prefix = CONSENT_PREFERENCE_FORM_FIELDS.noticePrefix;
  return entries.every((entry) => {
    if (!entry.name.startsWith(prefix)) return true;
    if (entry.name.endsWith('.document_code')) {
      return isConsentNoticeDocumentCode(entry.value);
    }
    if (entry.name.endsWith('.version_label')) {
      return isConsentNoticeVersionLabel(entry.value);
    }
    return true;
  });
}

type ConsentPreferenceReplaceResult =
  ConsentPreferenceOperationContract['consent.preference.replace']['result'];

function hasCompletedPreferenceProof(
  result: ConsentPreferenceReplaceResult
): result is Extract<ConsentPreferenceReplaceResult, { readonly ok: true }> {
  const proof = result.ok === true ? result.data.proof : undefined;
  return (
    proof?.kind === 'consent-preference-replacement-v1' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      proof.id
    )
  );
}

const ROUTE_LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;

/**
 * Everything after the policy checks. The caller bounds any failure of the
 * site settings, composition, guard ports or database to an empty 503.
 */
async function submitPreferences(
  options: ConsentPreferenceSubmitOptions,
  event: ConsentPreferenceSubmitEvent,
  policy: ConsentPreferencePolicy
): Promise<Response> {
  const locale = event.params.locale;
  if (!ROUTE_LOCALE.test(locale) || !(await getSiteLocale(locale))) {
    return new Response(null, { status: 404 });
  }
  const services = options.composition.services(options.contribution);
  const { protocol } = services;
  const csrfCookieName = protocol.boundCsrfProtector.cookieOptions().name;
  const databasePorts = createDatabaseBackedPublicProtocolGuardPorts({
    database: options.database() as unknown as PublicProtocolDatabase,
    canonicalOrigin: protocol.canonicalOrigin,
    allowLoopbackHttpDevelopment: protocol.allowLoopbackHttpDevelopment,
    policies: {
      [policy.publicProtocolId]: {
        windowSeconds: 60,
        maxRequests: 20,
        idempotencyTtlSeconds: 24 * 60 * 60,
        maxRetryAfterSeconds: 60
      }
    },
    keyedProtector: protocol.publicProtocolKeyedProtector,
    durableHandoffVerifier: ({ proof, protocolId, correlationId }) =>
      services.preferenceRepository.verifyPreferenceHandoff({
        proofId: proof.id,
        protocolId,
        correlationId
      })
  });
  const ports = {
    ...databasePorts,
    csrf: {
      validate: ({
        request,
        submittedToken
      }: {
        readonly request: Request;
        readonly submittedToken: string;
      }) => {
        const header = request.headers.get('cookie');
        const subject = readUniquePublicProtocolCookie(
          header,
          protocol.subjectCookie.name
        );
        const csrf = readUniquePublicProtocolCookie(header, csrfCookieName);
        return (
          subject.kind === 'present' &&
          csrf.kind === 'present' &&
          protocol.boundCsrfProtector.validate(
            subject.value,
            csrf.value,
            submittedToken
          )
        );
      }
    }
  };
  const guarded = await guardPublicProtocolRequest(
    {
      request: event.request,
      operationId: policy.publicProtocolId,
      registry: options.operationRegistry(),
      partition: `ip:${event.getClientAddress()}`,
      maxBodyBytes: 16 * 1024,
      acceptedContentTypes: ['application/x-www-form-urlencoded'],
      cookieAuthenticated: false
    },
    ports
  );
  if (!guarded.ok) {
    return guarded.replayed && responseIsSafeSuccess(guarded.response)
      ? savedRedirect(event.request, event.params.locale)
      : guarded.response;
  }
  const form = await parsePublicProtocolFormBody(guarded);
  if (!form.ok) return form.response;
  if (!noticeRouteValuesAreRenderable(form.value)) {
    return completePublicProtocolRequest(guarded, { ok: false });
  }

  const subject = readUniquePublicProtocolCookie(
    event.request.headers.get('cookie'),
    protocol.subjectCookie.name
  );
  if (subject.kind !== 'present') {
    return completePublicProtocolRequest(guarded, { ok: false });
  }
  const protectedTokenCandidates =
    await protocol.subjectTokenProtector.protectForLookup(subject.value);
  const protectedToken = protectedTokenCandidates[0];
  if (!protectedToken) {
    return completePublicProtocolRequest(guarded, { ok: false });
  }
  const result =
    await invokeGuardedPublicProtocolOperation<ConsentPreferenceReplaceResult>(
      guarded,
      { protectedToken, protectedTokenCandidates, entries: form.value }
    );
  if (!hasCompletedPreferenceProof(result)) {
    return completePublicProtocolRequest(guarded, { ok: false });
  }
  const completed = await completePublicProtocolRequest(guarded, {
    ok: true,
    response: {
      status: 200,
      body: {
        result: { code: 'preferences_saved', reference: result.data.proof.id }
      }
    },
    durableHandoffProof: result.data.proof
  });
  return responseIsSafeSuccess(completed)
    ? savedRedirect(event.request, event.params.locale)
    : completed;
}

/**
 * `POST /[locale]/privacy-settings/submit`: the guarded browser form that
 * replaces the visitor's consent preferences, then redirects to `?saved=1`.
 */
export function createConsentPreferenceSubmit(
  options: ConsentPreferenceSubmitOptions
): (event: ConsentPreferenceSubmitEvent) => Promise<Response> {
  return async (event) => {
    const { policy, presentation } = options.preferences();
    // A necessary-only profile has no subject or preference transaction surface.
    if (policy.optionalPurposes.length === 0) {
      return new Response(null, { status: 404 });
    }
    if (!isConsentPreferencePresentationReady(policy, presentation)) {
      return new Response(null, { status: 503 });
    }

    try {
      return await submitPreferences(options, event, policy);
    } catch {
      return new Response(null, { status: 503 });
    }
  };
}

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

function localizedInstallationPath(
  locale: string,
  validatedPath: string
): string {
  return `/${encodeURIComponent(locale)}${validatedPath}`;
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

export interface ConsentPreferencePageEvent {
  readonly params: { readonly locale: string };
  readonly request: Request;
  readonly cookies: Pick<Cookies, 'set'>;
  readonly url: URL;
}

/**
 * `GET /[locale]/privacy-settings`: the preference page's data, with the
 * subject and CSRF cookies it needs. The site renders it.
 */
export function createConsentPreferencePage(
  options: ConsentRouteSite & ConsentRoutePolicySource
) {
  function optionalPurposeLinks(
    { policy, presentation }: ConsentRoutePolicy,
    locale: string
  ): {
    readonly policyHref: string;
    readonly noticeTemplates: ReadonlyMap<string, string>;
  } {
    if (!isConsentPreferencePresentationReady(policy, presentation)) {
      throw error(503, 'Consent preferences are unavailable.');
    }
    const policyHref = localizedInstallationPath(
      locale,
      presentation.globalPolicyPath!
    );
    const noticeTemplates = new Map<string, string>();
    for (const purpose of policy.optionalPurposes) {
      const configuredTemplate =
        presentation.noticePathTemplates[purpose.noticeDocumentCode];
      if (configuredTemplate !== consentNoticePathTemplate) {
        throw error(503, 'Consent preferences are unavailable.');
      }
      noticeTemplates.set(
        purpose.noticeDocumentCode,
        consentNoticePathTemplate
      );
    }
    return { policyHref, noticeTemplates };
  }

  async function loadPreferencePage({
    params,
    request,
    cookies,
    url
  }: ConsentPreferencePageEvent) {
    const locale = params.locale;
    const preferences = options.preferences();
    const { policy, presentation } = preferences;

    // This profile intentionally creates no anonymous subject or preference UI.
    if (policy.optionalPurposes.length === 0) {
      return {
        necessaryOnly: true as const,
        saved: false,
        messageKeys: consentPreferenceMessageKeys
      };
    }

    if (!isConsentPreferencePresentationReady(policy, presentation)) {
      throw error(503, 'Consent preferences are unavailable.');
    }
    const links = optionalPurposeLinks(preferences, locale);
    const services = options.composition.services(options.contribution);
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
    const catalogueResult =
      await services.preferenceService.readPublicCatalogue({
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
        const expectedNoticeDocumentCode = policy.optionalPurposes.find(
          (entry) => entry.purposeCode === purpose.purposeCode
        )?.noticeDocumentCode;
        if (expectedNoticeDocumentCode !== purpose.notice.documentCode) {
          throw error(503, 'Consent preferences are unavailable.');
        }
        const template = links.noticeTemplates.get(purpose.notice.documentCode);
        const noticeHref = template
          ? versionPinnedNoticeHref(locale, template, purpose.notice)
          : undefined;
        if (!noticeHref) {
          throw error(503, 'Consent preferences are unavailable.');
        }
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
  }

  return async function load(event: ConsentPreferencePageEvent) {
    try {
      return await loadPreferencePage(event);
    } catch (cause) {
      // An invalid site configuration would otherwise be an unhandled 500.
      // The route's own answers and redirects pass through unchanged.
      if (isHttpError(cause) || isRedirect(cause)) throw cause;
      throw error(503, 'Consent is temporarily unavailable.');
    }
  };
}

function validRouteSegment(
  value: unknown,
  pattern: RegExp,
  maxLength: number
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
    !/[\u0000-\u001f\u007f]/u.test(value) &&
    pattern.test(value)
  );
}

function notFound(): never {
  throw error(404, 'Not found.');
}

export interface ConsentDocumentPageEvent {
  readonly params: {
    readonly locale: string;
    readonly documentCode: string;
    readonly versionLabel: string;
  };
}

/**
 * `GET /[locale]/privacy-documents/[documentCode]/[versionLabel]`: one
 * published, immutable document localization. Draft, future, retired, missing
 * and unavailable localizations all answer the same 404.
 */
export function createConsentDocumentPage(options: ConsentRouteSite) {
  return async function load({ params }: ConsentDocumentPageEvent) {
    const locale = params.locale;
    const documentCode = params.documentCode;
    const versionLabel = params.versionLabel;

    if (
      !validRouteSegment(locale, /^[a-z][a-z0-9-]{0,34}$/u, 35) ||
      !isConsentNoticeDocumentCode(documentCode) ||
      !isConsentNoticeVersionLabel(versionLabel)
    ) {
      return notFound();
    }

    try {
      const result = await options.composition
        .services(options.contribution)
        .evidence.readPublishedDocumentVersion({
          documentCode: documentCode as ConsentCatalogueCode,
          versionLabel,
          locale
        });

      if (!result.ok) {
        // A storage failure is the only condition that may disclose an operational
        // error. Draft, future, retired, missing, and unavailable localizations
        // all deliberately have the same public 404 response.
        if (result.status === 503 && result.code === 'unavailable') {
          throw error(503, 'Legal document storage is unavailable.');
        }
        return notFound();
      }

      if (
        result.data.documentCode !== documentCode ||
        result.data.versionLabel !== versionLabel ||
        result.data.locale !== locale
      ) {
        return notFound();
      }

      return {
        document: {
          documentCode: result.data.documentCode,
          versionLabel: result.data.versionLabel,
          locale: result.data.locale,
          title: result.data.title,
          bodyHtml: result.data.bodyHtml
        }
      };
    } catch (cause) {
      // An invalid site configuration would otherwise be an unhandled 500.
      // The route's own answers and redirects pass through unchanged.
      if (isHttpError(cause) || isRedirect(cause)) throw cause;
      throw error(503, 'Consent is temporarily unavailable.');
    }
  };
}
