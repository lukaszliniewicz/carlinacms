import { randomUUID } from 'node:crypto';
import { error, fail, isRedirect, redirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  parsePublicProtocolFormBody,
  publicProtocolBrowserRetryKey,
  publicProtocolReplayCorrelationId,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
  bookingPublicReservationLegalFieldName,
  type BookingPublicReservationFieldErrorCode
} from '@carlinacms/module-booking/public';
import { bookingPublicReservationMessageKeys } from '@carlinacms/module-booking';
import type {
  BookingPublicReservationConfirmResult,
  BookingPublicReservationOfferResult,
  BookingPublicReservationPreparePaymentDetailsResult
} from '@carlinacms/module-booking/server/public-operation';
import { createBookingPublicAvailabilityPageService } from '@carlinacms/module-booking/server/public-availability';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from '@carlinacms/module-booking/server/public-reservation-resume';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import {
  isBookingPublicReservationTransientFailure,
  projectBookingPublicReservationResumeReview
} from '@carlinacms/module-booking/server/public-reservation-coordinator';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import { booking, consent } from '$lib/site/server/selected-contributions';
import { getSiteDatabase } from '$lib/site/server/site-database';
import { getOperationRegistry } from '$lib/site/server/operations';

const LOCALE = /^[a-z][a-z0-9-]{0,34}$/u;
const MACHINE_CODE = /^[a-z][a-z0-9._-]{0,63}$/u;
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u;
// eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
const MULTILINE_CONTROL =
  // eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

const visibleFieldBounds = new Map<string, number>([
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.arrival, 10],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.departure, 10],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.adults, 3],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.children, 3],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.pets, 1],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.givenName,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.familyName,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.email,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.emailCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.phone,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.phoneCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.streetAddress,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.streetAddressCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.postalCode,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.postalCodeCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locality,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.localityCharacters
  ],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.region,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.regionCharacters
  ],
  [BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.countryCode, 2],
  [
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.specialWishes,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesCharacters
  ]
]);
const termsEvidenceField = bookingPublicReservationLegalFieldName(
  'terms',
  'evidence'
);
const visibleErrorFields = new Set([
  ...visibleFieldBounds.keys(),
  termsEvidenceField
]);

function validLocale(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= BOOKING_PUBLIC_RESERVATION_BOUNDS.localeCharacters &&
    value.trim() === value &&
    LOCALE.test(value)
  );
}

function bookingPath(locale: string): string {
  return `/${encodeURIComponent(locale)}/booking`;
}

function paymentPath(locale: string): string {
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

async function publishedBookingLegalDocuments(
  locale: string,
  runtime: BookingPublicReservationRuntime
) {
  const legal = legalDocuments(locale, runtime.configuration.policy);
  const evidence = siteComposition.services(consent).evidence;
  for (const document of legal) {
    const published = await evidence.readPublishedDocumentVersion({
      documentCode: document.documentCode as ConsentCatalogueCode,
      versionLabel: document.versionLabel,
      locale: document.locale
    });
    if (
      !published.ok ||
      published.data.documentCode !== document.documentCode ||
      published.data.versionLabel !== document.versionLabel ||
      published.data.locale !== document.locale
    ) {
      throw new Error(
        'A configured Booking legal document is not publicly readable.'
      );
    }
  }
  return legal;
}

function routeLocaleMatches(
  entries: readonly { readonly name: string; readonly value: string }[],
  locale: string
): boolean {
  const matches = entries.filter(
    (entry) => entry.name === BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locale
  );
  return matches.length === 1 && matches[0]?.value === locale;
}

function responseIsSafeSuccess(response: Response): boolean {
  return response.status >= 200 && response.status <= 299;
}

function preservedFormPresentation(
  entries: readonly { readonly name: string; readonly value: string }[]
): {
  readonly values: Readonly<Record<string, string>>;
  readonly termsAcknowledged: boolean;
} {
  const values: Record<string, string> = {};
  const duplicates = new Set<string>();
  let termsAcknowledged = false;
  for (const entry of entries) {
    if (entry.name === termsEvidenceField && entry.value === 'acknowledged') {
      termsAcknowledged = true;
      continue;
    }
    const maximum = visibleFieldBounds.get(entry.name);
    if (maximum === undefined || duplicates.has(entry.name)) continue;
    if (Object.prototype.hasOwnProperty.call(values, entry.name)) {
      delete values[entry.name];
      duplicates.add(entry.name);
      continue;
    }
    const control =
      entry.name === BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.specialWishes
        ? MULTILINE_CONTROL
        : CONTROL;
    if (entry.value.length <= maximum && !control.test(entry.value)) {
      values[entry.name] = entry.value;
    }
  }
  return Object.freeze({ values: Object.freeze(values), termsAcknowledged });
}

function plain(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

async function disclosedFieldErrors(
  response: Response
): Promise<
  Readonly<Record<string, BookingPublicReservationFieldErrorCode>> | undefined
> {
  if (response.status !== 422) return undefined;
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return undefined;
  }
  if (
    !plain(body) ||
    !plain(body.error) ||
    body.error.code !== 'validation_failed' ||
    !plain(body.error.fields)
  )
    return undefined;
  const fields: Record<string, BookingPublicReservationFieldErrorCode> = {};
  let undisclosedField = false;
  for (const [field, code] of Object.entries(body.error.fields)) {
    if (
      !FIELD_NAME.test(field) ||
      typeof code !== 'string' ||
      !MACHINE_CODE.test(code)
    ) {
      return undefined;
    }
    if (!visibleErrorFields.has(field)) {
      undisclosedField = true;
      continue;
    }
    fields[field] = code as BookingPublicReservationFieldErrorCode;
  }
  return undisclosedField || Object.keys(fields).length === 0
    ? undefined
    : Object.freeze(fields);
}

function genericActionFailure(
  status: 400 | 429 | 503,
  presentation?: {
    readonly values: Readonly<Record<string, string>>;
    readonly termsAcknowledged: boolean;
  },
  retryIdempotencyKey?: string
) {
  return fail(status, {
    success: false as const,
    formError: status === 400 ? ('rejected' as const) : ('temporary' as const),
    ...(presentation ? presentation : {}),
    ...(retryIdempotencyKey ? { retryIdempotencyKey } : {})
  });
}

function reportPublicActionUnavailable(
  stage: 'configuration' | 'guard-ports' | 'client-address' | 'guard'
) {
  // Fixed operational metadata only: never log the exception, request,
  // address, tokens, correlation, configuration values, or form fields.
  console.error(`[carlinacms.booking.public] unavailable at ${stage}`);
  return genericActionFailure(503);
}

function boundedRetryAfter(response: Response): string | undefined {
  const value = response.headers.get('retry-after');
  if (!value || !/^[1-9][0-9]{0,4}$/u.test(value)) return undefined;
  const seconds = Number(value);
  return seconds <= 86_400 ? String(seconds) : undefined;
}

async function publicProtocolActionFailure(
  response: Response,
  presentation?: {
    readonly values: Readonly<Record<string, string>>;
    readonly termsAcknowledged: boolean;
  },
  setHeaders?: (headers: Record<string, string>) => void,
  retryIdempotencyKey?: string
) {
  const fieldErrors = await disclosedFieldErrors(response);
  if (fieldErrors) {
    return fail(422, {
      success: false as const,
      fieldErrors,
      ...(presentation ? presentation : {})
    });
  }
  if (response.status === 429) {
    const retryAfter = boundedRetryAfter(response);
    if (retryAfter && setHeaders) setHeaders({ 'retry-after': retryAfter });
    return genericActionFailure(429, presentation);
  }
  return genericActionFailure(
    response.status === 503 ? 503 : 400,
    presentation,
    response.status === 503 ? retryIdempotencyKey : undefined
  );
}

function clearResumeCookie(
  cookies: Pick<Cookies, 'set'>,
  runtime: BookingPublicReservationRuntime
) {
  const cookie = runtime.configuration.publicResume.cookie;
  cookies.set(cookie.name, '', { ...cookie, maxAge: 0 });
}

function resumeTokenFromRequest(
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

function successfulBookingResult(
  value: unknown
): value is { readonly ok: true; readonly data: unknown } {
  return plain(value) && value.ok === true && Object.hasOwn(value, 'data');
}

function resumeCarrier(
  value: unknown
): BookingPublicReservationResumeCarrier | undefined {
  return isBookingPublicReservationResumeCarrier(value) ? value : undefined;
}

function durableProof(
  value: unknown,
  kind:
    | typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    | typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
) {
  return plain(value) && typeof value.id === 'string' && value.kind === kind
    ? Object.freeze({ id: value.id, kind })
    : undefined;
}

type ReplayResumeCookie =
  | { readonly kind: 'match'; readonly token: string }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'unavailable' };

/**
 * A replay correlation is deterministic under every retained key. Resolve
 * every bounded candidate and reissue only the one that maps to the durable
 * active flow. This avoids silently replacing an old-key bearer with the
 * active key after key rotation.
 */
async function replayResumeCookie(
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
      if (!plain(resolved) || resolved.status === 503)
        return Object.freeze({ kind: 'unavailable' });
    }
  } catch {
    return Object.freeze({ kind: 'unavailable' });
  }
  return match === undefined
    ? Object.freeze({ kind: 'rejected' })
    : Object.freeze({ kind: 'match', token: match });
}

/**
 * POST must enforce the same installed-locale and localized-policy boundary as
 * GET before a guarded operation can create a quote, hold, or resume flow.
 */
async function configuredBookingActionLocale(
  locale: string,
  runtime: BookingPublicReservationRuntime
): Promise<boolean> {
  const siteLocale = await getSiteLocale(locale);
  if (!siteLocale) return false;
  // This throws when the policy belongs to another locale or an exact legal
  // version is no longer public; the caller returns the same bounded 503 as
  // GET before any quote, hold, flow, CRM, Consent, Booking, Payments, or Stripe Checkout write occurs.
  await publishedBookingLegalDocuments(locale, runtime);
  return true;
}

async function publicBookingGuard(
  event: { readonly request: Request; getClientAddress(): string },
  runtime: BookingPublicReservationRuntime,
  operationId: string,
  maxBodyBytes: number,
  proofKind:
    | typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    | typeof BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
    | typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
) {
  const services = siteComposition.services(booking);
  const abuse = bookingAbuseProtection(services);
  const paymentRepository = bookingPaymentRepository(services);
  const csrfCookie = runtime.configuration.publicCsrfProtector.cookieOptions();
  const databasePorts = createDatabaseBackedPublicProtocolGuardPorts({
    database: getSiteDatabase() as unknown as PublicProtocolDatabase,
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
        return paymentRepository.verifyPublicPaymentDetailsHandoff({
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
      registry: getOperationRegistry(),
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

/** GET is a read-only resume projection; it never materializes or changes a flow. */
export const load = (async ({ params, cookies, request, setHeaders, url }) => {
  setHeaders({ 'cache-control': 'no-store' });
  const locale = params.locale;
  if (!validLocale(locale)) throw error(404, 'Not found.');
  let siteLocale;
  try {
    siteLocale = await getSiteLocale(locale);
  } catch {
    throw error(503, 'Booking is temporarily unavailable.');
  }
  if (!siteLocale) throw error(404, 'Not found.');

  try {
    const runtime = bookingPublicReservationRuntime(
      siteComposition.services(booking),
      locale
    );
    const abuse = bookingAbuseProtection(siteComposition.services(booking));
    const legal = await publishedBookingLegalDocuments(locale, runtime);
    const resourceId =
      await runtime.configuration.resourceResolver.resolveResourceId();
    const publicAvailability = await createBookingPublicAvailabilityPageService(
      {
        database: getSiteDatabase() as unknown as BookingDatabase,
        includeNightlyRates: true
      }
    ).read(resourceId);
    if (!publicAvailability.ok) {
      throw new Error('Public Booking availability is unavailable.');
    }
    const csrfCookie =
      runtime.configuration.publicCsrfProtector.cookieOptions();
    const csrfToken = runtime.configuration.publicCsrfProtector.issue();
    cookies.set(csrfCookie.name, csrfToken, csrfCookie);

    let review:
      | NonNullable<
          ReturnType<typeof projectBookingPublicReservationResumeReview>
        >
      | undefined;
    const token = resumeTokenFromRequest(request, runtime);
    if (token === null) clearResumeCookie(cookies, runtime);
    if (token !== undefined && token !== null) {
      const resolved = await runtime.resume.resolvePublicReservationResume(
        token,
        locale
      );
      const projected =
        successfulBookingResult(resolved) && plain(resolved.data)
          ? projectBookingPublicReservationResumeReview(resolved.data.review)
          : undefined;
      if (projected) {
        // Deliberately destructure only this safe projection. Carrier and intake
        // preparation stay server-only even though the resolver has them.
        review = projected;
      } else {
        clearResumeCookie(cookies, runtime);
      }
    }
    if (review?.nextAction === 'begin-payment') {
      redirect(303, paymentPath(locale));
    }
    return review === undefined
      ? {
          submitted: url.searchParams.get('submitted') === '1',
          stage: 'offer' as const,
          action: '?/offer',
          locale,
          csrfToken,
          idempotencyKey: randomUUID(),
          legal,
          messageKeys: bookingPublicReservationMessageKeys,
          fields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
          today: publicAvailability.data.today,
          availability: publicAvailability.data.availability,
          transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
          bounds: BOOKING_PUBLIC_RESERVATION_BOUNDS,
          operationId: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
          abuseChallengeUrl: abuse.challengeUrl(
            locale,
            BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
          ),
          abuseFallbackHref: abuse.fallbackHref(locale)
        }
      : {
          submitted: false,
          stage: 'review' as const,
          action:
            review.nextAction === 'provide-payment-details'
              ? '?/prepare-payment-details'
              : '?/confirm',
          offerAction: '?/offer',
          locale,
          csrfToken,
          idempotencyKey: randomUUID(),
          offerIdempotencyKey: randomUUID(),
          legal,
          serverNow: new Date().toISOString(),
          messageKeys: bookingPublicReservationMessageKeys,
          fields: BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
          offerFields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
          today: publicAvailability.data.today,
          availability: publicAvailability.data.availability,
          transportFields: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
          bounds: BOOKING_PUBLIC_RESERVATION_BOUNDS,
          operationId:
            review.nextAction === 'provide-payment-details'
              ? BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
              : BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
          abuseChallengeUrl: abuse.challengeUrl(
            locale,
            review.nextAction === 'provide-payment-details'
              ? BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
              : BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
          ),
          offerAbuseChallengeUrl: abuse.challengeUrl(
            locale,
            BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
          ),
          abuseFallbackHref: abuse.fallbackHref(locale),
          review
        };
  } catch (cause) {
    if (isRedirect(cause)) throw cause;
    throw error(503, 'Booking is temporarily unavailable.');
  }
}) satisfies PageServerLoad;

export const actions = {
  offer: async (event) => {
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    let runtime: BookingPublicReservationRuntime;
    let guarded;
    try {
      runtime = bookingPublicReservationRuntime(
        siteComposition.services(booking),
        locale
      );
      if (!(await configuredBookingActionLocale(locale, runtime))) {
        return genericActionFailure(400);
      }
      guarded = await publicBookingGuard(
        event,
        runtime,
        BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
        BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES,
        BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
      );
    } catch {
      return reportPublicActionUnavailable('guard');
    }
    if (!guarded.ok) {
      if (guarded.replayed && responseIsSafeSuccess(guarded.response)) {
        const correlationId = publicProtocolReplayCorrelationId(guarded);
        if (!correlationId)
          return publicProtocolActionFailure(
            guarded.response,
            undefined,
            event.setHeaders
          );
        const reissued = await replayResumeCookie(
          runtime,
          locale,
          correlationId
        );
        if (reissued.kind === 'match') {
          event.cookies.set(
            runtime.configuration.publicResume.cookie.name,
            reissued.token,
            runtime.configuration.publicResume.cookie
          );
          event.setHeaders({ 'cache-control': 'no-store' });
          redirect(303, bookingPath(locale));
        }
        clearResumeCookie(event.cookies, runtime);
        return genericActionFailure(
          reissued.kind === 'unavailable' ? 503 : 400
        );
      }
      return publicProtocolActionFailure(
        guarded.response,
        undefined,
        event.setHeaders
      );
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok)
      return publicProtocolActionFailure(
        form.response,
        undefined,
        event.setHeaders
      );
    const presentation = preservedFormPresentation(form.value);
    if (!routeLocaleMatches(form.value, locale)) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }

    let previousCarrier;
    const previousToken = resumeTokenFromRequest(event.request, runtime);
    if (previousToken === null) clearResumeCookie(event.cookies, runtime);
    if (previousToken !== undefined && previousToken !== null) {
      const previous = await runtime.resume.resolvePublicReservationResume(
        previousToken,
        locale
      );
      if (successfulBookingResult(previous) && plain(previous.data)) {
        previousCarrier = resumeCarrier(previous.data.carrier);
      } else {
        clearResumeCookie(event.cookies, runtime);
      }
    }

    let result: BookingPublicReservationOfferResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationOfferResult>(
          guarded,
          {
            entries: form.value,
            ...(previousCarrier === undefined ? {} : { previousCarrier })
          }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return publicProtocolActionFailure(
          retried,
          presentation,
          event.setHeaders,
          retryIdempotencyKey
        );
      }
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
    ) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false,
        ...(result?.ok === false && result.fields
          ? { fieldErrors: result.fields }
          : {})
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (!responseIsSafeSuccess(completed))
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    let issuedToken: string;
    try {
      issuedToken = runtime.configuration.publicResume.issue(
        guarded.correlationId
      ).token;
    } catch {
      return reportPublicActionUnavailable('configuration');
    }
    event.cookies.set(
      runtime.configuration.publicResume.cookie.name,
      issuedToken,
      runtime.configuration.publicResume.cookie
    );
    event.setHeaders({ 'cache-control': 'no-store' });
    redirect(303, bookingPath(locale));
  },

  'prepare-payment-details': async (event) => {
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    let runtime: BookingPublicReservationRuntime;
    let guarded;
    try {
      runtime = bookingPublicReservationRuntime(
        siteComposition.services(booking),
        locale
      );
      if (!(await configuredBookingActionLocale(locale, runtime)))
        return genericActionFailure(400);
      guarded = await publicBookingGuard(
        event,
        runtime,
        BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
        BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
      );
    } catch {
      return reportPublicActionUnavailable('guard');
    }
    if (!guarded.ok) {
      if (guarded.replayed && responseIsSafeSuccess(guarded.response)) {
        event.setHeaders({ 'cache-control': 'no-store' });
        redirect(303, paymentPath(locale));
      }
      return publicProtocolActionFailure(
        guarded.response,
        undefined,
        event.setHeaders
      );
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok)
      return publicProtocolActionFailure(
        form.response,
        undefined,
        event.setHeaders
      );
    const presentation = preservedFormPresentation(form.value);
    const token = resumeTokenFromRequest(event.request, runtime);
    if (
      !routeLocaleMatches(form.value, locale) ||
      token === undefined ||
      token === null
    ) {
      if (token === null) clearResumeCookie(event.cookies, runtime);
      return publicProtocolActionFailure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation,
        event.setHeaders
      );
    }
    const active = await runtime.resume.resolvePublicReservationResume(
      token,
      locale
    );
    const carrier =
      successfulBookingResult(active) && plain(active.data)
        ? resumeCarrier(active.data.carrier)
        : undefined;
    if (!carrier) {
      clearResumeCookie(event.cookies, runtime);
      return publicProtocolActionFailure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation,
        event.setHeaders
      );
    }

    // First repair a process loss after Booking atomically persisted the
    // details marker. The verifier binds flow, operation, and this exact guard
    // correlation, so CRM/Consent writes never run a second time.
    let recovered: boolean;
    try {
      const paymentRepository = bookingPaymentRepository(
        siteComposition.services(booking)
      );
      recovered = await paymentRepository.verifyPublicPaymentDetailsHandoff({
        proofId: carrier.flowId,
        proofKind:
          BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
        protocolId:
          BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
        correlationId: guarded.correlationId
      });
    } catch {
      return reportPublicActionUnavailable('guard');
    }
    if (recovered) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: true,
        response: {
          status: 200,
          body: {
            result: {
              code: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE
            }
          }
        },
        durableHandoffProof: {
          id: carrier.flowId,
          kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
        }
      });
      if (responseIsSafeSuccess(completed)) {
        event.setHeaders({ 'cache-control': 'no-store' });
        redirect(303, paymentPath(locale));
      }
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }

    let result: BookingPublicReservationPreparePaymentDetailsResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationPreparePaymentDetailsResult>(
          guarded,
          {
            entries: form.value,
            carrier
          }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return publicProtocolActionFailure(
          retried,
          presentation,
          event.setHeaders,
          retryIdempotencyKey
        );
      }
      return publicProtocolActionFailure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation,
        event.setHeaders
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.code !==
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
    ) {
      return publicProtocolActionFailure(
        await completePublicProtocolRequest(guarded, {
          ok: false,
          ...(result?.ok === false && result.fields
            ? { fieldErrors: result.fields }
            : {})
        }),
        presentation,
        event.setHeaders
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (responseIsSafeSuccess(completed)) {
      event.setHeaders({ 'cache-control': 'no-store' });
      redirect(303, paymentPath(locale));
    }
    return publicProtocolActionFailure(
      completed,
      presentation,
      event.setHeaders
    );
  },

  confirm: async (event) => {
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    let runtime: BookingPublicReservationRuntime;
    let guarded;
    try {
      runtime = bookingPublicReservationRuntime(
        siteComposition.services(booking),
        locale
      );
      if (!(await configuredBookingActionLocale(locale, runtime))) {
        return genericActionFailure(400);
      }
      guarded = await publicBookingGuard(
        event,
        runtime,
        BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
        BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
      );
    } catch {
      return reportPublicActionUnavailable('guard');
    }

    const token = resumeTokenFromRequest(event.request, runtime);
    if (token === null) clearResumeCookie(event.cookies, runtime);
    if (!guarded.ok) {
      if (
        guarded.replayed &&
        responseIsSafeSuccess(guarded.response) &&
        token !== undefined &&
        token !== null
      ) {
        const correlationId = publicProtocolReplayCorrelationId(guarded);
        if (correlationId) {
          const recovered =
            await runtime.resume.recoverPublicReservationResumeCompletion(
              token,
              locale,
              correlationId
            );
          if (successfulBookingResult(recovered)) {
            clearResumeCookie(event.cookies, runtime);
            event.setHeaders({ 'cache-control': 'no-store' });
            redirect(303, `${bookingPath(locale)}?submitted=1`);
          }
        }
      }
      return publicProtocolActionFailure(
        guarded.response,
        undefined,
        event.setHeaders
      );
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok)
      return publicProtocolActionFailure(
        form.response,
        undefined,
        event.setHeaders
      );
    const presentation = preservedFormPresentation(form.value);
    if (
      !routeLocaleMatches(form.value, locale) ||
      token === undefined ||
      token === null
    ) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }

    // First make an exact recovery attempt. This is the only path allowed to
    // repair a confirmation committed before its browser response was stored.
    const recovered =
      await runtime.resume.recoverPublicReservationResumeCompletion(
        token,
        locale,
        guarded.correlationId
      );
    if (successfulBookingResult(recovered)) {
      const proof = durableProof(
        plain(recovered.data) ? recovered.data.durableHandoffProof : undefined,
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
      );
      if (!proof) {
        const completed = await completePublicProtocolRequest(guarded, {
          ok: false
        });
        return publicProtocolActionFailure(
          completed,
          presentation,
          event.setHeaders
        );
      }
      const completed = await completePublicProtocolRequest(guarded, {
        ok: true,
        response: {
          status: 200,
          body: { result: { code: 'reservation_confirmed' } }
        },
        durableHandoffProof: proof
      });
      if (responseIsSafeSuccess(completed)) {
        clearResumeCookie(event.cookies, runtime);
        event.setHeaders({ 'cache-control': 'no-store' });
        redirect(303, `${bookingPath(locale)}?submitted=1`);
      }
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    if (!plain(recovered) || recovered.status === 503) {
      const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
      const retried = await retryPublicProtocolRequest(
        guarded,
        createPublicProtocolTransientFailure()
      );
      return publicProtocolActionFailure(
        retried,
        presentation,
        event.setHeaders,
        retryIdempotencyKey
      );
    }

    const active = await runtime.resume.resolvePublicReservationResume(
      token,
      locale
    );
    const carrier =
      successfulBookingResult(active) && plain(active.data)
        ? resumeCarrier(active.data.carrier)
        : undefined;
    if (!carrier) {
      clearResumeCookie(event.cookies, runtime);
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    let result: BookingPublicReservationConfirmResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationConfirmResult>(
          guarded,
          {
            entries: form.value,
            carrier
          }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return publicProtocolActionFailure(
          retried,
          presentation,
          event.setHeaders,
          retryIdempotencyKey
        );
      }
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    ) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: false,
        ...(result?.ok === false && result.fields
          ? { fieldErrors: result.fields }
          : {})
      });
      return publicProtocolActionFailure(
        completed,
        presentation,
        event.setHeaders
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (responseIsSafeSuccess(completed)) {
      clearResumeCookie(event.cookies, runtime);
      event.setHeaders({ 'cache-control': 'no-store' });
      redirect(303, `${bookingPath(locale)}?submitted=1`);
    }
    return publicProtocolActionFailure(
      completed,
      presentation,
      event.setHeaders
    );
  }
} satisfies Actions;
