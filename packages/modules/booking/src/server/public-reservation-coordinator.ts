import {
  isBookingReservationSecurityDeposit,
  type BookingReservationSecurityDeposit
} from './reservation-policy';
import { createHash } from 'node:crypto';
import {
  type LegalReceiptContract,
  type LegalReceiptSnapshot,
  type PartyDirectoryContract
} from '@carlinacms/core/private-domain-capabilities';
import {
  isBookingPublicCommercialTerms,
  type BookingPublicCommercialTerms
} from '../public/commercial-terms';
import {
  BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE,
  type BookingPublicReservationIntent,
  type BookingPublicReservationOfferIntent,
  type BookingPublicReservationPolicy
} from '../public/contracts';
import {
  type BookingPublicReservationCommandContext,
  type BookingPublicReservationConfirmResult,
  type BookingPublicReservationConfirmSubmitter,
  type BookingPublicReservationPreparePaymentDetailsResult,
  type BookingPublicReservationPreparePaymentDetailsSubmitter,
  type BookingPublicReservationOfferResult,
  type BookingPublicReservationOfferSubmitter,
  type BookingPublicReservationSubmitResult,
  type BookingPublicReservationSubmitter
} from './public-operation';
import type {
  BookingPublicReservationPreparationService,
  BookingPublicReservationPreparation,
  BookingPublicReservationResumeService,
  BookingReservationIntakeDetail,
  BookingReservationIntakeService,
  BookingSystemActor
} from './contracts';
import {
  createBookingGuestSnapshot,
  createBookingLegalReceiptSnapshot,
  type BookingLegalReceiptSnapshot
} from './reservation-intake';
import type { BookingPublicPaymentDetailsPreparationRequest } from './payment-domain';
import {
  createBookingPublicReservationOfferHandoffProof,
  createBookingPublicReservationPaymentDetailsHandoffProof,
  isBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from './public-reservation-resume';

/**
 * Server-selected only. A public form never chooses a Booking resource.
 * A later route may resolve this from a profile, but the browser must not be
 * able to influence the result.
 */
export interface BookingPublicReservationResourceResolver {
  resolveResourceId(): Promise<string> | string;
}

export interface BookingPublicReservationCoordinatorOptions {
  readonly policy: BookingPublicReservationPolicy;
  readonly resourceResolver: BookingPublicReservationResourceResolver;
  readonly partyDirectory: PartyDirectoryContract;
  readonly legalReceipts: LegalReceiptContract;
  readonly preparation: BookingPublicReservationPreparationService;
  readonly intake: BookingReservationIntakeService;
  readonly systemActor: BookingSystemActor;
  /** The Phase 5C confirmation route must bind the durable proof to its own protocol. */
  readonly confirmationProtocolId?: typeof BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID;
}

interface BookingPublicReservationResumeTokenIssuer {
  issue(correlationId: string): Readonly<{
    readonly token: string;
    readonly keyId: string;
    readonly hash: string;
  }>;
}

export interface BookingPublicReservationOfferCoordinatorOptions {
  readonly resourceResolver: BookingPublicReservationResourceResolver;
  readonly resume: BookingPublicReservationResumeService;
  readonly resumeTokenIssuer: BookingPublicReservationResumeTokenIssuer;
}

export interface BookingPublicReservationConfirmCoordinatorOptions {
  readonly policy: BookingPublicReservationPolicy;
  readonly resourceResolver: BookingPublicReservationResourceResolver;
  readonly partyDirectory: PartyDirectoryContract;
  readonly legalReceipts: LegalReceiptContract;
  readonly resume: BookingPublicReservationResumeService;
  readonly intake: BookingReservationIntakeService;
  readonly systemActor: BookingSystemActor;
}

/** The installation can only prepare details through Booking's atomic seam. */
export interface BookingPublicReservationPaymentDetailsCoordinatorOptions {
  readonly policy: BookingPublicReservationPolicy;
  readonly resourceResolver: BookingPublicReservationResourceResolver;
  readonly partyDirectory: PartyDirectoryContract;
  readonly legalReceipts: LegalReceiptContract;
  readonly resume: BookingPublicReservationResumeService;
  readonly paymentRepository: Pick<
    {
      preparePublicPaymentDetails(
        request: BookingPublicPaymentDetailsPreparationRequest
      ): Promise<unknown>;
    },
    'preparePublicPaymentDetails'
  >;
}

/**
 * Deliberately installation-owned safe SSR projection.  Keep this structural
 * contract here rather than importing Booking's internal resume view: packed
 * module consumers only need the validated public fields that the generated
 * route is allowed to serialize.
 */
export interface BookingPublicReservationResumeReview {
  readonly commercialTerms?: BookingPublicCommercialTerms;
  readonly securityDeposit?: BookingReservationSecurityDeposit;
  readonly state: 'active';
  readonly expiresAt: string;
  readonly locale: string;
  /** Closed route choice; it is not payment/provider data. */
  readonly nextAction: 'confirm' | 'provide-payment-details' | 'begin-payment';
  readonly stay: Readonly<{
    readonly arrival: string;
    readonly departure: string;
    readonly adults: number;
    readonly children: number;
    readonly pets: number;
  }>;
  readonly quote: Readonly<{
    readonly currency: string;
    readonly accommodationTotalMinor: number;
    readonly mandatoryFeesTotalMinor: number;
    readonly discountTotalMinor: number;
    readonly grandTotalMinor: number;
  }>;
}

const SOURCE = 'booking.public-reservation.v1';
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
// eslint-disable-next-line no-control-regex -- Intentional C0, DEL, and C1 exclusion from opaque reservation values.
const OPAQUE = /^[^\u0000-\u001f\u007f-\u009f]+$/u;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const ROUTE_CODE = /^[a-z][a-z0-9-]*$/u;

/**
 * The public operation adapter may hand only this authenticated, opaque cause
 * to the installation retry protocol.  A WeakSet brand keeps an arbitrary
 * thrown object (including one supplied by a provider) from opting into retry.
 */
const transientCauses = new WeakSet<object>();

function throwTransientFailure(): never {
  const cause = Object.freeze(Object.create(null)) as object;
  transientCauses.add(cause);
  throw cause;
}

export function isBookingPublicReservationTransientFailure(
  cause: unknown
): boolean {
  return (
    typeof cause === 'object' && cause !== null && transientCauses.has(cause)
  );
}

function plain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const expected = new Set(keys);
  const actual = Object.keys(value);
  return (
    actual.length === expected.size && actual.every((key) => expected.has(key))
  );
}

function closedWithOptional(
  value: Record<string, unknown>,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[]
): boolean {
  const allowed = new Set([...requiredKeys, ...optionalKeys]);
  return (
    requiredKeys.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => allowed.has(key))
  );
}

function opaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    OPAQUE.test(value)
  );
}

function canonicalTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    UTC.test(value) &&
    !Number.isNaN(new Date(value).getTime()) &&
    new Date(value).toISOString() === value
  );
}

/** Stable unkeyed identifiers; they are command names, never bearer secrets. */
function digest(
  purpose: string,
  correlationId: string,
  requirementCode?: string
): string {
  return createHash('sha256')
    .update(
      `carlinacms.installation.booking-public-reservation.v1\u0000${purpose}\u0000${requirementCode ?? ''}\u0000${correlationId}`,
      'utf8'
    )
    .digest('hex');
}

function uuid(
  purpose: string,
  correlationId: string,
  requirementCode?: string
): string {
  const hex = digest(purpose, correlationId, requirementCode);
  const bytes = Buffer.from(hex.slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = bytes.toString('hex');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function requestId(
  purpose: string,
  correlationId: string,
  requirementCode?: string
): string {
  return `booking-public-${purpose}-${digest(purpose, correlationId, requirementCode)}`;
}

function failure(): BookingPublicReservationSubmitResult {
  return Object.freeze({ ok: false as const });
}

function invalidForm(): BookingPublicReservationSubmitResult {
  return Object.freeze({
    ok: false as const,
    fields: Object.freeze({ form: 'invalid' as const })
  });
}

function validPolicy(value: unknown): value is BookingPublicReservationPolicy {
  if (
    !plain(value) ||
    !exact(value, ['policyVersion', 'requiredLegalDocuments']) ||
    !opaque(value.policyVersion, 64) ||
    !Array.isArray(value.requiredLegalDocuments) ||
    value.requiredLegalDocuments.length !==
      BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.length
  )
    return false;
  return value.requiredLegalDocuments.every(
    (requirement, index) =>
      plain(requirement) &&
      exact(requirement, [
        'requirementCode',
        'documentCode',
        'versionLabel',
        'locale',
        'kind'
      ]) &&
      requirement.requirementCode ===
        BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS[index] &&
      opaque(requirement.documentCode, 128) &&
      ROUTE_CODE.test(requirement.documentCode) &&
      opaque(requirement.versionLabel, 64) &&
      opaque(requirement.locale, 35) &&
      LOCALE.test(requirement.locale) &&
      ((requirement.requirementCode === 'terms' &&
        requirement.kind === 'acknowledged') ||
        (requirement.requirementCode === 'privacy' &&
          requirement.kind === 'presented'))
  );
}

function validIntent(
  intent: unknown,
  policy: BookingPublicReservationPolicy
): intent is BookingPublicReservationIntent {
  if (
    !plain(intent) ||
    !closedWithOptional(
      intent,
      [
        'locale',
        'arrival',
        'departure',
        'adults',
        'children',
        'pets',
        'givenName',
        'familyName',
        'email',
        'phone',
        'address',
        'legalDocuments'
      ],
      ['specialWishes']
    ) ||
    !opaque(intent.locale, 35) ||
    !LOCALE.test(intent.locale) ||
    !opaque(intent.arrival, 10) ||
    !opaque(intent.departure, 10) ||
    !Number.isSafeInteger(intent.adults) ||
    !Number.isSafeInteger(intent.children) ||
    !Number.isSafeInteger(intent.pets) ||
    !opaque(intent.givenName, 120) ||
    !opaque(intent.familyName, 120) ||
    !opaque(intent.email, 320) ||
    !opaque(intent.phone, 16) ||
    !plain(intent.address) ||
    !closedWithOptional(
      intent.address,
      ['streetAddress', 'postalCode', 'locality', 'countryCode'],
      ['region']
    ) ||
    !opaque(intent.address.streetAddress, 255) ||
    !opaque(intent.address.postalCode, 32) ||
    !opaque(intent.address.locality, 120) ||
    (intent.address.region !== undefined &&
      !opaque(intent.address.region, 120)) ||
    !opaque(intent.address.countryCode, 2) ||
    !Array.isArray(intent.legalDocuments) ||
    intent.legalDocuments.length !== policy.requiredLegalDocuments.length ||
    (intent.specialWishes !== undefined && !opaque(intent.specialWishes, 4_000))
  )
    return false;
  return intent.legalDocuments.every((submitted, index) => {
    const requirement = policy.requiredLegalDocuments[index];
    return (
      plain(submitted) &&
      exact(submitted, [
        'requirementCode',
        'documentCode',
        'versionLabel',
        'locale',
        'kind'
      ]) &&
      submitted.requirementCode === requirement.requirementCode &&
      submitted.documentCode === requirement.documentCode &&
      submitted.versionLabel === requirement.versionLabel &&
      submitted.locale === requirement.locale &&
      submitted.locale === intent.locale &&
      submitted.kind === requirement.kind
    );
  });
}

function validContext(
  value: unknown
): value is BookingPublicReservationCommandContext {
  return (
    plain(value) &&
    exact(value, ['correlationId', 'idempotencyKey', 'receivedAt']) &&
    typeof value.correlationId === 'string' &&
    CORRELATION.test(value.correlationId) &&
    opaque(value.idempotencyKey, 120) &&
    canonicalTimestamp(value.receivedAt)
  );
}

function validSystemActor(value: unknown): value is BookingSystemActor {
  return (
    plain(value) &&
    exact(value, ['surface', 'systemActorId']) &&
    value.surface === 'system' &&
    opaque(value.systemActorId, 36)
  );
}

function validResourceId(value: unknown): value is string {
  return opaque(value, 36);
}

function positiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function nonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function safeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function validIntake(value: unknown): value is BookingReservationIntakeDetail {
  return (
    plain(value) &&
    opaque(value.id, 36) &&
    opaque(value.resourceId, 36) &&
    opaque(value.holdId, 36) &&
    opaque(value.quoteId, 36) &&
    typeof value.quoteSnapshotHash === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.quoteSnapshotHash) &&
    opaque(value.arrival, 10) &&
    opaque(value.departure, 10) &&
    value.privacyState === 'active' &&
    positiveSafeInteger(value.version) &&
    (value.state === 'draft' ||
      value.state === 'prepared' ||
      value.state === 'confirmed')
  );
}

type ActivePreparationProgress = {
  readonly state: 'draft' | 'prepared';
  readonly intake: BookingReservationIntakeDetail;
  readonly hold: {
    readonly id: string;
    readonly version: number;
    readonly expiresAt: string;
  };
};

function validActivePreparationProgress(
  value: unknown,
  resourceId: string,
  intent: BookingPublicReservationIntent,
  receivedAt: string
): value is ActivePreparationProgress {
  if (
    !plain(value) ||
    !exact(value, ['state', 'intake', 'hold']) ||
    (value.state !== 'draft' && value.state !== 'prepared') ||
    !validIntake(value.intake) ||
    value.intake.state !== value.state ||
    value.intake.resourceId !== resourceId ||
    value.intake.arrival !== intent.arrival ||
    value.intake.departure !== intent.departure ||
    !plain(value.hold) ||
    !exact(value.hold, ['id', 'version', 'expiresAt']) ||
    !opaque(value.hold.id, 36) ||
    value.hold.id !== value.intake.holdId ||
    !positiveSafeInteger(value.hold.version) ||
    !canonicalTimestamp(value.hold.expiresAt) ||
    value.hold.expiresAt <= receivedAt
  )
    return false;
  if (value.state === 'draft') {
    return (
      value.intake.partyId === undefined &&
      value.intake.partyVersion === undefined
    );
  }
  return (
    opaque(value.intake.partyId, 120) &&
    positiveSafeInteger(value.intake.partyVersion)
  );
}

function validPreparedIntake(
  value: unknown,
  original: BookingReservationIntakeDetail,
  partyId: string,
  partyVersion: number
): value is BookingReservationIntakeDetail {
  return (
    validIntake(value) &&
    value.state === 'prepared' &&
    value.id === original.id &&
    value.resourceId === original.resourceId &&
    value.holdId === original.holdId &&
    value.quoteId === original.quoteId &&
    value.quoteSnapshotHash === original.quoteSnapshotHash &&
    value.arrival === original.arrival &&
    value.departure === original.departure &&
    value.partyId === partyId &&
    value.partyVersion === partyVersion
  );
}

type ActiveResumePreparation = Extract<
  BookingPublicReservationPreparation,
  { readonly state: 'draft' | 'prepared' }
>;

function activeResumePreparation(
  value: unknown
): ActiveResumePreparation | undefined {
  if (
    !plain(value) ||
    !exact(value, ['state', 'intake', 'hold']) ||
    (value.state !== 'draft' && value.state !== 'prepared') ||
    !validIntake(value.intake) ||
    value.intake.state !== value.state ||
    !plain(value.hold) ||
    !exact(value.hold, ['id', 'version', 'expiresAt']) ||
    !opaque(value.hold.id, 36) ||
    value.hold.id !== value.intake.holdId ||
    !positiveSafeInteger(value.hold.version) ||
    !canonicalTimestamp(value.hold.expiresAt)
  )
    return undefined;
  const hold = Object.freeze({
    id: value.hold.id,
    version: value.hold.version,
    expiresAt: value.hold.expiresAt
  });
  if (value.state === 'draft') {
    if (
      value.intake.partyId !== undefined ||
      value.intake.partyVersion !== undefined
    )
      return undefined;
    return Object.freeze({
      state: 'draft' as const,
      intake: value.intake,
      hold
    });
  }
  if (
    !opaque(value.intake.partyId, 120) ||
    !positiveSafeInteger(value.intake.partyVersion)
  )
    return undefined;
  return Object.freeze({
    state: 'prepared' as const,
    intake: value.intake,
    hold
  });
}

/**
 * Construct the only Booking review data allowed to cross into SSR page data.
 * It intentionally excludes the nominal carrier and intake preparation.
 */
export function projectBookingPublicReservationResumeReview(
  value: unknown
): BookingPublicReservationResumeReview | undefined {
  if (
    !plain(value) ||
    !exact(value, [
      'state',
      'expiresAt',
      'locale',
      'nextAction',
      'stay',
      'quote',
      ...(Object.hasOwn(value, 'commercialTerms') ? ['commercialTerms'] : []),
      ...(Object.hasOwn(value, 'securityDeposit') ? ['securityDeposit'] : [])
    ]) ||
    value.state !== 'active' ||
    !canonicalTimestamp(value.expiresAt) ||
    !opaque(value.locale, 35) ||
    !LOCALE.test(value.locale) ||
    (value.nextAction !== 'confirm' &&
      value.nextAction !== 'provide-payment-details' &&
      value.nextAction !== 'begin-payment') ||
    (Object.hasOwn(value, 'securityDeposit') &&
      !isBookingReservationSecurityDeposit(value.securityDeposit)) ||
    (Object.hasOwn(value, 'commercialTerms') &&
      !isBookingPublicCommercialTerms(value.commercialTerms))
  )
    return undefined;
  const stay = value.stay;
  const quote = value.quote;
  const adults = plain(stay) ? stay.adults : undefined;
  const children = plain(stay) ? stay.children : undefined;
  const pets = plain(stay) ? stay.pets : undefined;
  const accommodationTotalMinor = plain(quote)
    ? quote.accommodationTotalMinor
    : undefined;
  const mandatoryFeesTotalMinor = plain(quote)
    ? quote.mandatoryFeesTotalMinor
    : undefined;
  const discountTotalMinor = plain(quote)
    ? quote.discountTotalMinor
    : undefined;
  const grandTotalMinor = plain(quote) ? quote.grandTotalMinor : undefined;
  if (
    !plain(stay) ||
    !exact(stay, ['arrival', 'departure', 'adults', 'children', 'pets']) ||
    !opaque(stay.arrival, 10) ||
    !opaque(stay.departure, 10) ||
    !positiveSafeInteger(adults) ||
    !nonNegativeSafeInteger(children) ||
    !nonNegativeSafeInteger(pets) ||
    !plain(quote) ||
    !exact(quote, [
      'currency',
      'accommodationTotalMinor',
      'mandatoryFeesTotalMinor',
      'discountTotalMinor',
      'grandTotalMinor'
    ]) ||
    typeof quote.currency !== 'string' ||
    !/^[A-Z]{3}$/u.test(quote.currency) ||
    !nonNegativeSafeInteger(accommodationTotalMinor) ||
    !nonNegativeSafeInteger(mandatoryFeesTotalMinor) ||
    !safeInteger(discountTotalMinor) ||
    !nonNegativeSafeInteger(grandTotalMinor) ||
    (isBookingPublicCommercialTerms(value.commercialTerms) &&
      (value.commercialTerms.currency !== quote.currency ||
        value.commercialTerms.totalMinor !== grandTotalMinor))
  )
    return undefined;
  return Object.freeze({
    state: 'active' as const,
    ...(isBookingPublicCommercialTerms(value.commercialTerms)
      ? {
          commercialTerms: Object.freeze({
            ...value.commercialTerms,
            balanceDue: Object.freeze({ ...value.commercialTerms.balanceDue }),
            cancellation:
              value.commercialTerms.cancellation.mode === 'tiered'
                ? Object.freeze({
                    ...value.commercialTerms.cancellation,
                    tiers: Object.freeze(
                      value.commercialTerms.cancellation.tiers.map((tier) =>
                        Object.freeze({ ...tier })
                      )
                    )
                  })
                : Object.freeze({ ...value.commercialTerms.cancellation })
          })
        }
      : {}),
    ...(Object.hasOwn(value, 'securityDeposit')
      ? {
          securityDeposit: Object.freeze({
            ...(value.securityDeposit as BookingReservationSecurityDeposit)
          })
        }
      : {}),
    expiresAt: value.expiresAt,
    locale: value.locale,
    nextAction: value.nextAction,
    stay: Object.freeze({
      arrival: stay.arrival,
      departure: stay.departure,
      adults,
      children,
      pets
    }),
    quote: Object.freeze({
      currency: quote.currency,
      accommodationTotalMinor,
      mandatoryFeesTotalMinor,
      discountTotalMinor,
      grandTotalMinor
    })
  });
}

/** A resume resolution is the only source permitted to authorize this fast path. */
function preparedResumeIntake(
  value: unknown
): BookingReservationIntakeDetail | undefined {
  if (
    !plain(value) ||
    !exact(value, ['state', 'intake', 'hold']) ||
    value.state !== 'prepared' ||
    !validIntake(value.intake) ||
    value.intake.state !== 'prepared' ||
    !opaque(value.intake.partyId, 120) ||
    !positiveSafeInteger(value.intake.partyVersion) ||
    !plain(value.hold) ||
    !exact(value.hold, ['id', 'version', 'expiresAt']) ||
    value.hold.id !== value.intake.holdId ||
    !positiveSafeInteger(value.hold.version) ||
    !canonicalTimestamp(value.hold.expiresAt)
  )
    return undefined;
  return value.intake;
}

function validProof(value: unknown): value is {
  readonly id: string;
  readonly kind: typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND;
} {
  return (
    plain(value) &&
    exact(value, ['id', 'kind']) &&
    typeof value.id === 'string' &&
    UUID_V4.test(value.id) &&
    value.kind === BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
  );
}

function bookingSuccess(value: unknown): value is {
  readonly ok: true;
  readonly status: 200 | 201;
  readonly replayed: boolean;
  readonly data: unknown;
} {
  return (
    plain(value) &&
    exact(value, ['ok', 'status', 'replayed', 'data']) &&
    value.ok === true &&
    (value.status === 200 || value.status === 201) &&
    typeof value.replayed === 'boolean' &&
    Object.hasOwn(value, 'data')
  );
}

/**
 * Booking providers use one closed 503 envelope for infrastructure failure.
 * Keep this check strict so malformed, conflict, expired, unavailable-date,
 * or otherwise terminal provider responses cannot become durable retries.
 */
function retryableBookingFailure(value: unknown): boolean {
  return (
    plain(value) &&
    exact(value, ['ok', 'status', 'code', 'message']) &&
    value.ok === false &&
    value.status === 503 &&
    value.code === 'unavailable' &&
    opaque(value.message, 256)
  );
}

function partySuccess(
  value: unknown
): value is { readonly ok: true; readonly value: unknown } {
  return (
    plain(value) &&
    exact(value, ['ok', 'value']) &&
    value.ok === true &&
    Object.hasOwn(value, 'value')
  );
}

function retryablePartyFailure(value: unknown, correlationId: string): boolean {
  return (
    plain(value) &&
    exact(value, ['ok', 'error']) &&
    value.ok === false &&
    plain(value.error) &&
    exact(value.error, ['code', 'retryable', 'correlationId']) &&
    value.error.code === 'unavailable' &&
    value.error.retryable === true &&
    value.error.correlationId === correlationId
  );
}

function legalReceiptSuccess(value: unknown): value is {
  readonly ok: true;
  readonly outcome: 'recorded' | 'replayed';
  readonly value: unknown;
} {
  return (
    plain(value) &&
    exact(value, ['ok', 'outcome', 'value']) &&
    value.ok === true &&
    (value.outcome === 'recorded' || value.outcome === 'replayed') &&
    Object.hasOwn(value, 'value')
  );
}

function retryableLegalReceiptFailure(
  value: unknown,
  correlationId: string
): boolean {
  return (
    plain(value) &&
    exact(value, ['ok', 'error']) &&
    value.ok === false &&
    plain(value.error) &&
    exact(value.error, ['code', 'retryable', 'correlationId']) &&
    value.error.code === 'unavailable' &&
    value.error.retryable === true &&
    value.error.correlationId === correlationId
  );
}

function confirmedPreparation(value: unknown): value is {
  readonly state: 'confirmed';
  readonly confirmation: { readonly durableHandoffProof: unknown };
} {
  return (
    plain(value) &&
    exact(value, ['state', 'confirmation']) &&
    value.state === 'confirmed' &&
    plain(value.confirmation) &&
    exact(value.confirmation, ['reservation', 'durableHandoffProof']) &&
    Object.hasOwn(value.confirmation, 'durableHandoffProof')
  );
}

function completion(proof: unknown): BookingPublicReservationSubmitResult {
  if (!validProof(proof)) return failure();
  return Object.freeze({
    ok: true as const,
    data: Object.freeze({
      code: BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
      durableHandoffProof: Object.freeze({ id: proof.id, kind: proof.kind })
    })
  });
}

function validReceiptSnapshot(
  value: unknown,
  request: {
    readonly subjectId: string;
    readonly partyId: string;
    readonly receiptId: string;
    readonly documentCode: string;
    readonly versionLabel: string;
    readonly locale: string;
    readonly kind: 'presented' | 'acknowledged';
    readonly requestId: string;
    readonly occurredAt: string;
    readonly correlationId: string;
  }
): value is LegalReceiptSnapshot {
  return (
    plain(value) &&
    exact(value, [
      'receiptId',
      'subjectId',
      'partyId',
      'documentCode',
      'versionLabel',
      'locale',
      'contentHash',
      'kind',
      'channel',
      'requestId',
      'occurredAt',
      'recordedAt',
      'correlationId'
    ]) &&
    value.receiptId === request.receiptId &&
    value.subjectId === request.subjectId &&
    value.partyId === request.partyId &&
    value.documentCode === request.documentCode &&
    value.versionLabel === request.versionLabel &&
    value.locale === request.locale &&
    typeof value.contentHash === 'string' &&
    /^[a-f0-9]{64}$/u.test(value.contentHash) &&
    value.kind === request.kind &&
    value.channel === 'web' &&
    value.requestId === request.requestId &&
    value.occurredAt === request.occurredAt &&
    canonicalTimestamp(value.recordedAt) &&
    value.correlationId === request.correlationId
  );
}

type PreparedPublicDetails = Readonly<{
  partyId: string;
  partyVersion: number;
  legalReceipts: readonly BookingLegalReceiptSnapshot[];
}>;

/**
 * CRM and Consent writes are shared by confirmation and payment preparation.
 * The caller chooses the Booking persistence boundary afterwards: the legacy
 * no-payment flow prepares then confirms, whereas a payment quote atomically
 * records these snapshots with the durable details marker.
 */
async function preparePublicDetails(
  options: Pick<
    BookingPublicReservationCoordinatorOptions,
    'policy' | 'partyDirectory' | 'legalReceipts'
  >,
  intent: BookingPublicReservationIntent,
  context: BookingPublicReservationCommandContext,
  intake: BookingReservationIntakeDetail
): Promise<PreparedPublicDetails | undefined> {
  const correlationId = context.correlationId;
  let party: unknown;
  try {
    party = await options.partyDirectory.upsertBySourceKey({
      source: SOURCE,
      sourceKey: digest('crm-source-key', correlationId),
      kind: 'person',
      names: Object.freeze([
        Object.freeze({
          given: intent.givenName,
          family: intent.familyName,
          display: `${intent.givenName} ${intent.familyName}`
        })
      ]),
      contactPoints: Object.freeze([
        Object.freeze({ kind: 'email' as const, value: intent.email }),
        Object.freeze({ kind: 'phone' as const, value: intent.phone })
      ]),
      addresses: Object.freeze([
        Object.freeze({
          label: 'booking',
          street: intent.address.streetAddress,
          postalCode: intent.address.postalCode,
          locality: intent.address.locality,
          ...(intent.address.region === undefined
            ? {}
            : { region: intent.address.region }),
          countryCode: intent.address.countryCode
        })
      ]),
      correlationId
    });
  } catch {
    return undefined;
  }
  if (retryablePartyFailure(party, correlationId))
    return throwTransientFailure();
  if (
    !partySuccess(party) ||
    !plain(party.value) ||
    !exact(party.value, [
      'outcome',
      'partyId',
      'version',
      'source',
      'sourceKey',
      'correlationId'
    ]) ||
    party.value.source !== SOURCE ||
    party.value.sourceKey !== digest('crm-source-key', correlationId) ||
    party.value.correlationId !== correlationId ||
    !opaque(party.value.partyId, 120) ||
    !positiveSafeInteger(party.value.version)
  )
    return undefined;
  if (
    intake.state === 'prepared' &&
    (intake.partyId !== party.value.partyId ||
      intake.partyVersion !== party.value.version)
  )
    return undefined;

  const receipts: BookingLegalReceiptSnapshot[] = [];
  for (const requirement of options.policy.requiredLegalDocuments) {
    const receiptId = uuid(
      'legal-receipt-id',
      correlationId,
      requirement.requirementCode
    );
    const legalRequestId = requestId(
      'legal-receipt',
      correlationId,
      requirement.requirementCode
    );
    let receipt: unknown;
    try {
      receipt = await options.legalReceipts.recordReceipt({
        subjectId: intake.id,
        partyId: party.value.partyId,
        receiptId,
        documentCode: requirement.documentCode,
        versionLabel: requirement.versionLabel,
        locale: requirement.locale,
        kind: requirement.kind,
        channel: 'web',
        requestId: legalRequestId,
        occurredAt: new Date(context.receivedAt),
        correlationId
      });
    } catch {
      return undefined;
    }
    if (retryableLegalReceiptFailure(receipt, correlationId))
      return throwTransientFailure();
    if (
      !legalReceiptSuccess(receipt) ||
      !validReceiptSnapshot(receipt.value, {
        subjectId: intake.id,
        partyId: party.value.partyId,
        receiptId,
        documentCode: requirement.documentCode,
        versionLabel: requirement.versionLabel,
        locale: requirement.locale,
        kind: requirement.kind,
        requestId: legalRequestId,
        occurredAt: context.receivedAt,
        correlationId
      })
    )
      return undefined;
    try {
      receipts.push(
        createBookingLegalReceiptSnapshot({
          requirementCode: requirement.requirementCode,
          receipt: receipt.value
        })
      );
    } catch {
      return undefined;
    }
  }
  return Object.freeze({
    partyId: party.value.partyId,
    partyVersion: party.value.version,
    legalReceipts: Object.freeze(receipts)
  });
}

/** A trusted single-resource resolver suitable for the first booking profile. */
export function createFixedBookingPublicReservationResourceResolver(
  resourceId: string
): BookingPublicReservationResourceResolver {
  if (!validResourceId(resourceId))
    throw new TypeError('A trusted Booking public resource id is required.');
  return Object.freeze({ resolveResourceId: () => resourceId });
}

/**
 * Installation coordinator for the generated profile's lazily bound public
 * operation. It does not register or activate a route; the later route owns
 * the shared guard and durable retry response.
 */
export function createBookingPublicReservationCoordinator(
  options: BookingPublicReservationCoordinatorOptions
): BookingPublicReservationSubmitter {
  if (
    !plain(options) ||
    !closedWithOptional(
      options,
      [
        'policy',
        'resourceResolver',
        'partyDirectory',
        'legalReceipts',
        'preparation',
        'intake',
        'systemActor'
      ],
      ['confirmationProtocolId']
    ) ||
    !validPolicy(options.policy) ||
    !options.resourceResolver ||
    typeof options.resourceResolver.resolveResourceId !== 'function' ||
    !options.partyDirectory ||
    typeof options.partyDirectory.upsertBySourceKey !== 'function' ||
    !options.legalReceipts ||
    typeof options.legalReceipts.recordReceipt !== 'function' ||
    !options.preparation ||
    typeof options.preparation.preparePublicReservation !== 'function' ||
    !options.intake ||
    typeof options.intake.prepareReservationIntake !== 'function' ||
    typeof options.intake.confirmPublicReservation !== 'function' ||
    (options.confirmationProtocolId !== undefined &&
      options.confirmationProtocolId !==
        BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID) ||
    !validSystemActor(options.systemActor)
  ) {
    throw new TypeError(
      'Booking public reservation coordinator configuration is invalid.'
    );
  }
  const policy = Object.freeze({
    policyVersion: options.policy.policyVersion,
    requiredLegalDocuments: Object.freeze(
      options.policy.requiredLegalDocuments.map((document) =>
        Object.freeze({ ...document })
      )
    )
  }) satisfies BookingPublicReservationPolicy;

  return Object.freeze({
    async submit(
      intent,
      context
    ): Promise<BookingPublicReservationSubmitResult> {
      if (!validContext(context)) return failure();
      if (!validIntent(intent, policy)) return invalidForm();
      // The guard validates this transport token. This seam must never persist,
      // log, return, or derive any identity from it.
      void context.idempotencyKey;
      let resourceId: string;
      try {
        resourceId = await options.resourceResolver.resolveResourceId();
      } catch {
        return failure();
      }
      if (!validResourceId(resourceId)) return failure();

      const correlationId = context.correlationId;
      let progress: unknown;
      try {
        progress = await options.preparation.preparePublicReservation({
          resourceId,
          correlationId,
          arrival: intent.arrival,
          departure: intent.departure,
          adults: intent.adults,
          children: intent.children,
          pets: intent.pets
        });
      } catch {
        return failure();
      }
      if (!bookingSuccess(progress)) {
        if (retryableBookingFailure(progress)) return throwTransientFailure();
        return failure();
      }
      if (confirmedPreparation(progress.data))
        return completion(progress.data.confirmation.durableHandoffProof);
      if (
        !validActivePreparationProgress(
          progress.data,
          resourceId,
          intent,
          context.receivedAt
        )
      )
        return failure();
      const intake = progress.data.intake;

      const details = await preparePublicDetails(
        {
          policy,
          partyDirectory: options.partyDirectory,
          legalReceipts: options.legalReceipts
        },
        intent,
        context,
        intake
      );
      if (!details) return failure();

      let preparedIntake = intake;
      if (progress.data.state === 'draft') {
        let prepared: unknown;
        try {
          prepared = await options.intake.prepareReservationIntake(
            {
              intakeId: intake.id,
              lockVersion: intake.version,
              partyId: details.partyId,
              partyVersion: details.partyVersion,
              guestSnapshot: {
                partyId: details.partyId,
                partyVersion: details.partyVersion,
                preferredLocale: intent.locale,
                givenName: intent.givenName,
                familyName: intent.familyName,
                email: intent.email,
                phone: intent.phone,
                address: intent.address
              },
              legalReceipts: details.legalReceipts,
              ...(intent.specialWishes === undefined
                ? {}
                : { specialWishes: intent.specialWishes })
            },
            requestId('intake-prepare', correlationId),
            options.systemActor
          );
        } catch {
          return failure();
        }
        if (!bookingSuccess(prepared)) {
          if (retryableBookingFailure(prepared)) return throwTransientFailure();
          return failure();
        }
        if (
          !validPreparedIntake(
            prepared.data,
            intake,
            details.partyId,
            details.partyVersion
          )
        )
          return failure();
        preparedIntake = prepared.data;
      }

      let confirmed: unknown;
      try {
        confirmed = await options.intake.confirmPublicReservation(
          {
            intakeId: preparedIntake.id,
            lockVersion: preparedIntake.version,
            correlationId,
            ...(options.confirmationProtocolId === undefined
              ? {}
              : { protocolId: options.confirmationProtocolId })
          },
          requestId('reservation-confirm', correlationId),
          options.systemActor
        );
      } catch {
        return failure();
      }
      if (retryableBookingFailure(confirmed)) return throwTransientFailure();
      return bookingSuccess(confirmed) &&
        plain(confirmed.data) &&
        exact(confirmed.data, ['reservation', 'durableHandoffProof'])
        ? completion(confirmed.data.durableHandoffProof)
        : failure();
    }
  } satisfies BookingPublicReservationSubmitter);
}

function validOfferIntent(
  intent: unknown
): intent is BookingPublicReservationOfferIntent {
  return (
    plain(intent) &&
    exact(intent, [
      'locale',
      'arrival',
      'departure',
      'adults',
      'children',
      'pets'
    ]) &&
    opaque(intent.locale, 35) &&
    LOCALE.test(intent.locale) &&
    opaque(intent.arrival, 10) &&
    opaque(intent.departure, 10) &&
    Number.isSafeInteger(intent.adults) &&
    Number.isSafeInteger(intent.children) &&
    Number.isSafeInteger(intent.pets)
  );
}

function validResumeTokenIssuer(
  value: unknown
): value is BookingPublicReservationResumeTokenIssuer {
  return plain(value) && typeof value.issue === 'function';
}

function offerCompletion(
  carrier: BookingPublicReservationResumeCarrier
): BookingPublicReservationOfferResult {
  try {
    return Object.freeze({
      ok: true as const,
      data: Object.freeze({
        code: BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE,
        durableHandoffProof:
          createBookingPublicReservationOfferHandoffProof(carrier)
      })
    });
  } catch {
    return Object.freeze({ ok: false as const });
  }
}

/**
 * Phase 5C's stay-only command. The raw deterministic bearer is deliberately
 * consumed here only to produce purpose-separated hash material; it is never
 * returned through the operation result or persisted by this coordinator.
 */
export function createBookingPublicReservationOfferCoordinator(
  options: BookingPublicReservationOfferCoordinatorOptions
): BookingPublicReservationOfferSubmitter {
  if (
    !plain(options) ||
    !exact(options, ['resourceResolver', 'resume', 'resumeTokenIssuer']) ||
    !options.resourceResolver ||
    typeof options.resourceResolver.resolveResourceId !== 'function' ||
    !options.resume ||
    typeof options.resume.preparePublicReservationResume !== 'function' ||
    typeof options.resume.resolvePublicReservationResume !== 'function' ||
    typeof options.resume.revokePublicReservationResume !== 'function' ||
    !validResumeTokenIssuer(options.resumeTokenIssuer)
  ) {
    throw new TypeError(
      'Booking public reservation offer coordinator configuration is invalid.'
    );
  }

  return Object.freeze({
    async submit(
      intent,
      context,
      previousCarrier
    ): Promise<BookingPublicReservationOfferResult> {
      if (!validContext(context) || !validOfferIntent(intent))
        return Object.freeze({ ok: false as const });
      let resourceId: string;
      try {
        resourceId = await options.resourceResolver.resolveResourceId();
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (!validResourceId(resourceId))
        return Object.freeze({ ok: false as const });

      if (previousCarrier !== undefined) {
        let revoked: unknown;
        try {
          revoked = await options.resume.revokePublicReservationResume(
            previousCarrier,
            requestId('resume-revoke', context.correlationId)
          );
        } catch {
          return Object.freeze({ ok: false as const });
        }
        if (!bookingSuccess(revoked)) {
          if (retryableBookingFailure(revoked)) return throwTransientFailure();
          // A missing flow after the route resolved a nominal carrier is a
          // concurrent replacement/terminal race. Continuing could leave two
          // newly created holds active, so only the successful revoker may
          // create the replacement.
          return Object.freeze({ ok: false as const });
        }
      }

      let issued: Readonly<{
        readonly token: string;
        readonly keyId: string;
        readonly hash: string;
      }>;
      try {
        issued = options.resumeTokenIssuer.issue(context.correlationId);
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (
        !opaque(issued.token, 256) ||
        !opaque(issued.keyId, 64) ||
        !/^[a-f0-9]{64}$/u.test(issued.hash)
      ) {
        return Object.freeze({ ok: false as const });
      }

      let prepared: unknown;
      try {
        prepared = await options.resume.preparePublicReservationResume({
          resourceId,
          correlationId: context.correlationId,
          arrival: intent.arrival,
          departure: intent.departure,
          adults: intent.adults,
          children: intent.children,
          pets: intent.pets,
          resumeToken: Object.freeze({
            keyId: issued.keyId,
            hash: issued.hash
          }),
          resumeLocale: intent.locale
        });
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (!bookingSuccess(prepared)) {
        if (retryableBookingFailure(prepared)) return throwTransientFailure();
        return Object.freeze({ ok: false as const });
      }

      let resolved: unknown;
      try {
        resolved = await options.resume.resolvePublicReservationResume(
          Object.freeze({ keyId: issued.keyId, hash: issued.hash }),
          intent.locale
        );
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (!bookingSuccess(resolved)) {
        if (retryableBookingFailure(resolved)) return throwTransientFailure();
        return Object.freeze({ ok: false as const });
      }
      if (!plain(resolved.data) || !Object.hasOwn(resolved.data, 'carrier')) {
        return Object.freeze({ ok: false as const });
      }
      return offerCompletion(
        resolved.data.carrier as BookingPublicReservationResumeCarrier
      );
    }
  } satisfies BookingPublicReservationOfferSubmitter);
}

/**
 * Phase 5C's details command re-resolves the server-only carrier before it
 * delegates to the established CRM/Consent/Booking coordinator. This keeps
 * the public page projection out of the confirmation authority boundary.
 */
export function createBookingPublicReservationConfirmCoordinator(
  options: BookingPublicReservationConfirmCoordinatorOptions
): BookingPublicReservationConfirmSubmitter {
  if (
    !plain(options) ||
    !exact(options, [
      'policy',
      'resourceResolver',
      'partyDirectory',
      'legalReceipts',
      'resume',
      'intake',
      'systemActor'
    ]) ||
    !validPolicy(options.policy) ||
    !options.resume ||
    typeof options.resume.resolvePublicReservationResumeCarrier !== 'function'
  ) {
    throw new TypeError(
      'Booking public reservation confirm coordinator configuration is invalid.'
    );
  }

  return Object.freeze({
    async submit(
      intent,
      context,
      carrier
    ): Promise<BookingPublicReservationConfirmResult> {
      if (!validContext(context) || !plain(intent))
        return Object.freeze({ ok: false as const });
      let resolution: unknown;
      try {
        resolution = await options.resume.resolvePublicReservationResumeCarrier(
          carrier,
          intent.locale
        );
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (!bookingSuccess(resolution)) {
        if (retryableBookingFailure(resolution)) return throwTransientFailure();
        return Object.freeze({ ok: false as const });
      }
      if (!plain(resolution.data)) {
        return Object.freeze({ ok: false as const });
      }
      const review = projectBookingPublicReservationResumeReview(
        resolution.data.review
      );
      const preparation = activeResumePreparation(resolution.data.preparation);
      // Route choice is a Booking-owned immutable-policy decision. Do not let
      // a crafted confirmation POST bypass the payment-details/payment path.
      if (!review || review.nextAction !== 'confirm' || !preparation) {
        return Object.freeze({ ok: false as const });
      }
      const alreadyPrepared = preparedResumeIntake(preparation);
      if (alreadyPrepared) {
        // CRM identity, legal receipts, and the guest snapshot are already
        // atomically bound to this intake. Replaying them with a new command
        // correlation could fail after an unrelated Party version change.
        let confirmed: unknown;
        try {
          confirmed = await options.intake.confirmPublicReservation(
            {
              intakeId: alreadyPrepared.id,
              lockVersion: alreadyPrepared.version,
              correlationId: context.correlationId,
              protocolId: BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
            },
            requestId('reservation-confirm', context.correlationId),
            options.systemActor
          );
        } catch {
          return Object.freeze({ ok: false as const });
        }
        if (retryableBookingFailure(confirmed)) return throwTransientFailure();
        return bookingSuccess(confirmed) &&
          plain(confirmed.data) &&
          exact(confirmed.data, ['reservation', 'durableHandoffProof'])
          ? (completion(
              confirmed.data.durableHandoffProof
            ) as BookingPublicReservationConfirmResult)
          : Object.freeze({ ok: false as const });
      }
      const stay = review.stay;
      const fullIntent = Object.freeze({
        ...intent,
        arrival: stay.arrival,
        departure: stay.departure,
        adults: stay.adults,
        children: stay.children,
        pets: stay.pets
      });
      const established = createBookingPublicReservationCoordinator({
        policy: options.policy,
        resourceResolver: options.resourceResolver,
        partyDirectory: options.partyDirectory,
        legalReceipts: options.legalReceipts,
        preparation: Object.freeze({
          preparePublicReservation: async () =>
            Object.freeze({
              ok: true as const,
              status: 200 as const,
              replayed: false,
              data: preparation
            })
        }),
        intake: options.intake,
        systemActor: options.systemActor,
        confirmationProtocolId: BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
      });
      return established.submit(
        fullIntent,
        context
      ) as Promise<BookingPublicReservationConfirmResult>;
    }
  } satisfies BookingPublicReservationConfirmSubmitter);
}

/**
 * Payment quotes prepare CRM/Consent evidence and the Booking intake in one
 * Booking-owned transaction. This is intentionally not confirmation: the
 * next public action is the server-only payment handoff.
 */
export function createBookingPublicReservationPreparePaymentDetailsCoordinator(
  options: BookingPublicReservationPaymentDetailsCoordinatorOptions
): BookingPublicReservationPreparePaymentDetailsSubmitter {
  if (
    !plain(options) ||
    !exact(options, [
      'policy',
      'resourceResolver',
      'partyDirectory',
      'legalReceipts',
      'resume',
      'paymentRepository'
    ]) ||
    !validPolicy(options.policy) ||
    !options.resourceResolver ||
    typeof options.resourceResolver.resolveResourceId !== 'function' ||
    !options.partyDirectory ||
    typeof options.partyDirectory.upsertBySourceKey !== 'function' ||
    !options.legalReceipts ||
    typeof options.legalReceipts.recordReceipt !== 'function' ||
    !options.resume ||
    typeof options.resume.resolvePublicReservationResumeCarrier !==
      'function' ||
    !options.paymentRepository ||
    typeof options.paymentRepository.preparePublicPaymentDetails !== 'function'
  ) {
    throw new TypeError(
      'Booking public payment-details coordinator configuration is invalid.'
    );
  }
  const policy = Object.freeze({
    policyVersion: options.policy.policyVersion,
    requiredLegalDocuments: Object.freeze(
      options.policy.requiredLegalDocuments.map((document) =>
        Object.freeze({ ...document })
      )
    )
  }) satisfies BookingPublicReservationPolicy;

  return Object.freeze({
    async submit(
      intent,
      context,
      carrier
    ): Promise<BookingPublicReservationPreparePaymentDetailsResult> {
      if (
        !validContext(context) ||
        !plain(intent) ||
        !isBookingPublicReservationResumeCarrier(carrier)
      ) {
        return Object.freeze({ ok: false as const });
      }
      let resolution: unknown;
      try {
        resolution = await options.resume.resolvePublicReservationResumeCarrier(
          carrier,
          intent.locale
        );
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (!bookingSuccess(resolution)) {
        if (retryableBookingFailure(resolution)) return throwTransientFailure();
        return Object.freeze({ ok: false as const });
      }
      if (!plain(resolution.data)) return Object.freeze({ ok: false as const });
      const review = projectBookingPublicReservationResumeReview(
        resolution.data.review
      );
      const preparation = activeResumePreparation(resolution.data.preparation);
      const currentCarrier = isBookingPublicReservationResumeCarrier(
        resolution.data.carrier
      )
        ? resolution.data.carrier
        : undefined;
      if (
        !review ||
        review.nextAction !== 'provide-payment-details' ||
        !preparation ||
        preparation.state !== 'draft' ||
        !currentCarrier
      ) {
        return Object.freeze({ ok: false as const });
      }
      const fullIntent = Object.freeze({
        ...intent,
        arrival: review.stay.arrival,
        departure: review.stay.departure,
        adults: review.stay.adults,
        children: review.stay.children,
        pets: review.stay.pets
      });
      if (!validIntent(fullIntent, policy))
        return Object.freeze({ ok: false as const });
      const details = await preparePublicDetails(
        {
          policy,
          partyDirectory: options.partyDirectory,
          legalReceipts: options.legalReceipts
        },
        fullIntent,
        context,
        preparation.intake
      );
      if (!details) return Object.freeze({ ok: false as const });
      let guestSnapshot;
      try {
        guestSnapshot = createBookingGuestSnapshot({
          snapshotId: uuid('guest-snapshot-id', context.correlationId),
          partyId: details.partyId,
          partyVersion: details.partyVersion,
          preferredLocale: fullIntent.locale,
          givenName: fullIntent.givenName,
          familyName: fullIntent.familyName,
          email: fullIntent.email,
          phone: fullIntent.phone,
          address: fullIntent.address
        });
      } catch {
        return Object.freeze({ ok: false as const });
      }
      let prepared: unknown;
      try {
        prepared = await options.paymentRepository.preparePublicPaymentDetails({
          carrier: currentCarrier,
          detailsCorrelationId: context.correlationId,
          partyId: details.partyId,
          partyVersion: details.partyVersion,
          guestSnapshot,
          legalReceipts: details.legalReceipts,
          ...(fullIntent.specialWishes === undefined
            ? {}
            : { specialWishes: fullIntent.specialWishes })
        });
      } catch {
        return Object.freeze({ ok: false as const });
      }
      if (
        !plain(prepared) ||
        (prepared.kind !== 'created' && prepared.kind !== 'replayed')
      ) {
        return Object.freeze({ ok: false as const });
      }
      try {
        return Object.freeze({
          ok: true as const,
          data: Object.freeze({
            code: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
            durableHandoffProof:
              createBookingPublicReservationPaymentDetailsHandoffProof(
                currentCarrier
              )
          })
        });
      } catch {
        return Object.freeze({ ok: false as const });
      }
    }
  } satisfies BookingPublicReservationPreparePaymentDetailsSubmitter);
}
