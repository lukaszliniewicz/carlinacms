import type { Cookies } from '@sveltejs/kit';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { guardPublicProtocolRequest } from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  bookingPublicReservationLegalFieldName
} from '../public';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  type BookingPublicReservationRuntime
} from './contribution';
import { plainObject } from './public-booking-form';
import {
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from './public-reservation-resume';
import type {
  BookingLegalDocumentReader,
  BookingPublicFlowSite
} from './public-route-options';

/**
 * The booking page's request gate: the resume cookie, the installed locale and
 * the localized legal policy, and the public-protocol guard every booking
 * action goes through. The statuses, the policies and the cookie handling are
 * the protocol and change only through a package upgrade.
 */

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;

/** The site seams the guard reads per request. */
export type BookingPublicGuardSite = Pick<
  BookingPublicFlowSite,
  'composition' | 'contribution' | 'database' | 'operationRegistry'
>;

/** The proof kinds a booking action's operation can hand the guard. */
export type BookingPublicGuardProofKind =
  | typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
  | typeof BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
  | typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND;

export function validLocale(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= BOOKING_PUBLIC_RESERVATION_BOUNDS.localeCharacters &&
    value.trim() === value &&
    LOCALE.test(value)
  );
}

export function bookingPath(locale: string): string {
  return `/${encodeURIComponent(locale)}/booking`;
}

export function paymentPath(locale: string): string {
  return `${bookingPath(locale)}/payment`;
}

function legalHref(
  locale: string,
  document: { readonly documentCode: string; readonly versionLabel: string }
): string {
  return `/${encodeURIComponent(locale)}/privacy-documents/${encodeURIComponent(document.documentCode)}/${encodeURIComponent(document.versionLabel)}`;
}

function legalDocuments(
  locale: string,
  policy: {
    readonly requiredLegalDocuments: readonly {
      readonly requirementCode: (typeof BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS)[number];
      readonly documentCode: string;
      readonly versionLabel: string;
      readonly locale: string;
      readonly kind: 'acknowledged' | 'presented';
    }[];
  }
) {
  if (
    policy.requiredLegalDocuments.length !==
    BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.length
  ) {
    throw new Error('Booking legal policy is incomplete.');
  }
  const documents = policy.requiredLegalDocuments.map((document) => {
    const expectedKind =
      document.requirementCode === 'terms' ? 'acknowledged' : 'presented';
    if (
      document.locale !== locale ||
      !BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.includes(
        document.requirementCode
      ) ||
      document.kind !== expectedKind
    ) {
      throw new Error('Booking legal policy is not localized.');
    }
    return {
      requirementCode: document.requirementCode,
      documentCode: document.documentCode,
      versionLabel: document.versionLabel,
      locale: document.locale,
      kind: document.kind,
      href: legalHref(locale, document),
      fields: Object.fromEntries(
        BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.map((part) => [
          part,
          bookingPublicReservationLegalFieldName(document.requirementCode, part)
        ])
      )
    };
  });
  const codes = new Set(documents.map((document) => document.requirementCode));
  if (
    codes.size !== documents.length ||
    BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.some(
      (code) => !codes.has(code)
    )
  ) {
    throw new Error('Booking legal policy contains duplicate requirements.');
  }
  return Object.freeze(documents);
}

/**
 * Every document the policy names must be published in exactly its configured
 * code, version and locale; the site reads them through the factory's port.
 */
export async function publishedBookingLegalDocuments(
  locale: string,
  runtime: BookingPublicReservationRuntime,
  read: BookingLegalDocumentReader
) {
  const legal = legalDocuments(locale, runtime.configuration.policy);
  for (const document of legal) {
    const published = await read({
      documentCode: document.documentCode,
      versionLabel: document.versionLabel,
      locale: document.locale
    });
    if (
      !published ||
      published.documentCode !== document.documentCode ||
      published.versionLabel !== document.versionLabel ||
      published.locale !== document.locale
    ) {
      throw new Error(
        'A configured Booking legal document is not publicly readable.'
      );
    }
  }
  return legal;
}

/**
 * POST must enforce the same installed-locale and localized-policy boundary as
 * GET before a guarded operation can create a quote, hold, or resume flow.
 */
export async function configuredBookingActionLocale(
  locale: string,
  runtime: BookingPublicReservationRuntime,
  read: BookingLegalDocumentReader
): Promise<boolean> {
  const siteLocale = await getSiteLocale(locale);
  if (!siteLocale) return false;
  // This throws when the policy belongs to another locale or an exact legal
  // version is no longer public; the caller returns the same bounded 503 as
  // GET before any quote, hold, flow, CRM, Consent, Booking, Payments, or Stripe Checkout write occurs.
  await publishedBookingLegalDocuments(locale, runtime, read);
  return true;
}

export function clearResumeCookie(
  cookies: Pick<Cookies, 'set'>,
  runtime: BookingPublicReservationRuntime
) {
  const cookie = runtime.configuration.publicResume.cookie;
  cookies.set(cookie.name, '', { ...cookie, maxAge: 0 });
}

export function resumeTokenFromRequest(
  request: Request,
  runtime: BookingPublicReservationRuntime
) {
  const cookie = readUniquePublicProtocolCookie(
    request.headers.get('cookie'),
    runtime.configuration.publicResume.cookie.name
  );
  if (cookie.kind === 'absent') return undefined;
  if (cookie.kind !== 'present') return null;
  return runtime.configuration.publicResume.protect(cookie.value) ?? null;
}

export function successfulBookingResult(
  value: unknown
): value is { readonly ok: true; readonly data: unknown } {
  return (
    plainObject(value) && value.ok === true && Object.hasOwn(value, 'data')
  );
}

export function resumeCarrier(
  value: unknown
): BookingPublicReservationResumeCarrier | undefined {
  return isBookingPublicReservationResumeCarrier(value) ? value : undefined;
}

export function durableProof(
  value: unknown,
  kind:
    | typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    | typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
) {
  return plainObject(value) &&
    typeof value.id === 'string' &&
    value.kind === kind
    ? Object.freeze({ id: value.id, kind })
    : undefined;
}

/**
 * A lookup that could not answer says nothing about the guest's flow, so it
 * must cost them neither the resume cookie nor their claim.
 */
export function bookingLookupUnavailable(result: unknown): boolean {
  return !plainObject(result) || result.status === 503;
}

export type ReplayResumeCookie =
  | { readonly kind: 'match'; readonly token: string }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'unavailable' };

/**
 * A replay correlation is deterministic under every retained key. Resolve
 * every bounded candidate and reissue only the one that maps to the durable
 * active flow. This avoids silently replacing an old-key bearer with the
 * active key after key rotation.
 */
export async function replayResumeCookie(
  runtime: BookingPublicReservationRuntime,
  locale: string,
  correlationId: string
): Promise<ReplayResumeCookie> {
  let match: string | undefined;
  try {
    for (const candidate of runtime.configuration.publicResume.candidates(
      correlationId
    )) {
      const resolved = await runtime.resume.resolvePublicReservationResume(
        Object.freeze({ keyId: candidate.keyId, hash: candidate.hash }),
        locale
      );
      if (successfulBookingResult(resolved)) {
        if (match !== undefined) return Object.freeze({ kind: 'rejected' });
        match = candidate.token;
        continue;
      }
      if (bookingLookupUnavailable(resolved))
        return Object.freeze({ kind: 'unavailable' });
    }
  } catch {
    return Object.freeze({ kind: 'unavailable' });
  }
  return match === undefined
    ? Object.freeze({ kind: 'rejected' })
    : Object.freeze({ kind: 'match', token: match });
}

export async function publicBookingGuard(
  site: BookingPublicGuardSite,
  event: { readonly request: Request; getClientAddress(): string },
  runtime: BookingPublicReservationRuntime,
  operationId: string,
  maxBodyBytes: number,
  proofKind: BookingPublicGuardProofKind
) {
  const services = site.composition.services(site.contribution);
  const abuse = bookingAbuseProtection(services);
  const csrfCookie = runtime.configuration.publicCsrfProtector.cookieOptions();
  const databasePorts = createDatabaseBackedPublicProtocolGuardPorts({
    database: site.database() as unknown as PublicProtocolDatabase,
    canonicalOrigin: runtime.configuration.publicCanonicalOrigin,
    allowLoopbackHttpDevelopment:
      runtime.configuration.publicAllowsLoopbackHttpDevelopment,
    policies: {
      [operationId]: {
        windowSeconds: 60,
        maxRequests: 20,
        idempotencyTtlSeconds: 24 * 60 * 60,
        maxRetryAfterSeconds: 60
      }
    },
    keyedProtector: runtime.configuration.publicProtocolKeyedProtector,
    durableHandoffVerifier: ({ proof, protocolId, correlationId }) => {
      if (proof.kind === BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND) {
        return services.intake.verifyPublicReservationHandoff(
          {
            proofId: proof.id,
            proofKind: proof.kind,
            protocolId,
            correlationId
          },
          runtime.configuration.systemActor
        );
      }
      if (
        proof.kind ===
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
      ) {
        // Read here, not when the guard is built, so a flow without payments
        // never asks Booking for a payment repository.
        const payments = bookingPaymentRepository(services);
        return payments.verifyPublicPaymentDetailsHandoff({
          proofId: proof.id,
          proofKind: proof.kind,
          protocolId,
          correlationId
        });
      }
      return (
        proof.kind === proofKind &&
        runtime.resume.verifyPublicReservationResumeHandoff(
          {
            proofId: proof.id,
            proofKind: proof.kind,
            protocolId,
            correlationId
          },
          runtime.configuration.systemActor
        )
      );
    }
  });
  const clientAddress = event.getClientAddress();
  return guardPublicProtocolRequest(
    {
      request: event.request,
      operationId,
      registry: site.operationRegistry(),
      partition: `ip:${clientAddress}`,
      maxBodyBytes,
      acceptedContentTypes: ['application/x-www-form-urlencoded'],
      cookieAuthenticated: false
    },
    {
      ...databasePorts,
      abuseProof: abuse.proofVerifier,
      csrf: {
        validate: ({ request, submittedToken }) => {
          const csrf = readUniquePublicProtocolCookie(
            request.headers.get('cookie'),
            csrfCookie.name
          );
          return (
            csrf.kind === 'present' &&
            runtime.configuration.publicCsrfProtector.validate(
              csrf.value,
              submittedToken
            )
          );
        }
      }
    }
  );
}
