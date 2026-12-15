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
import type { ConsentPreferenceOperationContract } from '@carlinacms/module-consent/server/public-operation';
import { CONSENT_PREFERENCE_FORM_FIELDS } from '@carlinacms/module-consent/public';
import {
  isConsentNoticeDocumentCode,
  isConsentNoticeVersionLabel,
  isConsentPreferencePresentationReady
} from '@carlinacms/module-consent/server/presentation-readiness';
import {
  consentPreferencePolicy,
  consentPreferencePresentation
} from '$lib/site/consent-preference-policy';
import { siteComposition } from '$lib/site/server/composition';
import { getOperationRegistry } from '$lib/site/server/operations';
import { consent } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import type { RequestHandler } from './$types';

function preferencePath(locale: string): string {
  return `/${encodeURIComponent(locale)}/privacy-settings`;
}

function savedRedirect(request: Request, locale: string): Response {
  const destination = new URL(preferencePath(locale), request.url);
  destination.searchParams.set('saved', '1');
  return Response.redirect(destination, 303);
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

export const POST: RequestHandler = async (event) => {
  // A necessary-only profile has no subject or preference transaction surface.
  if (consentPreferencePolicy.optionalPurposes.length === 0) {
    return new Response(null, { status: 404 });
  }
  if (
    !isConsentPreferencePresentationReady(
      consentPreferencePolicy,
      consentPreferencePresentation
    )
  ) {
    return new Response(null, { status: 503 });
  }

  const services = siteComposition.services(consent);
  const { protocol } = services;
  const csrfCookieName = protocol.boundCsrfProtector.cookieOptions().name;
  const databasePorts = createDatabaseBackedPublicProtocolGuardPorts({
    database: getSiteDatabase() as unknown as PublicProtocolDatabase,
    canonicalOrigin: protocol.canonicalOrigin,
    allowLoopbackHttpDevelopment: protocol.allowLoopbackHttpDevelopment,
    policies: {
      [consentPreferencePolicy.publicProtocolId]: {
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
      operationId: consentPreferencePolicy.publicProtocolId,
      registry: getOperationRegistry(),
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
};
