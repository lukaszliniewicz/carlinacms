import type { BookingPublicCommercialTerms } from '../public/commercial-terms';
import {
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
} from '../public/contracts';
import { evaluateBookingPublicReservationNoPaymentEligibility } from './public-reservation';
import type { BookingReservationSecurityDeposit } from './reservation-policy';

/**
 * Server-only contracts for a short-lived public quote-review bearer flow.
 * Browser routes receive the review projection only.  The carrier is issued
 * by this module after a database lookup and cannot be reconstructed from
 * JSON or a structural TypeScript cast.
 */

const carrierBrand = new WeakSet<object>();
const HASH = /^[0-9a-f]{64}$/u;
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u;
const LOCALE = /^[A-Za-z][A-Za-z0-9-]{0,34}$/u;
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;

export type BookingPublicReservationResumeFlowState =
  'active' | 'completed' | 'expired' | 'revoked';

/**
 * Closed public routing projection for an offer-review flow. It deliberately
 * reveals neither the payment policy nor any protocol, intake, or provider
 * identity.
 */
export type BookingPublicReservationNextAction =
  'confirm' | 'provide-payment-details' | 'begin-payment';

export interface BookingPublicReservationResumeTokenMaterial {
  readonly keyId: string;
  /** Purpose-separated keyed hash; raw bearer tokens never enter Booking. */
  readonly hash: string;
}

export interface BookingPublicReservationResumeReview {
  readonly state: 'active';
  readonly commercialTerms?: BookingPublicCommercialTerms;
  readonly expiresAt: string;
  readonly locale: string;
  /** Closed routing state only; no intake, correlation, or payment identity. */
  readonly nextAction: BookingPublicReservationNextAction;
  /** Separate damage security terms from the accepted quote; absent on legacy policies. */
  readonly securityDeposit?: BookingReservationSecurityDeposit;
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

export interface BookingPublicReservationResumeCarrier {
  readonly flowId: string;
  readonly resourceId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly holdId: string;
  readonly intakeId: string;
  readonly correlationId: string;
  readonly locale: string;
  readonly lockVersion: number;
}

/**
 * Closed, provider-neutral payment-stage projection.  It deliberately carries
 * no payment, provider, reservation, or collection identity.
 */
export type BookingPublicReservationPaymentStatus =
  | Readonly<{
      readonly state: 'awaiting-payment' | 'processing';
      readonly expiresAt: string;
    }>
  | Readonly<{ readonly state: 'confirmed' | 'expired' | 'needs-assistance' }>;

export interface BookingPublicReservationOfferHandoffProof {
  readonly id: string;
  readonly kind: typeof BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND;
}

export interface BookingPublicReservationPaymentHandoffProof {
  readonly id: string;
  readonly kind: typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND;
}

export interface BookingPublicReservationPaymentDetailsHandoffProof {
  readonly id: string;
  readonly kind: typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND;
}

function opaque(value: unknown, maximum: number): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximum ||
    value.trim() !== value ||
    CONTROL.test(value)
  )
    throw new TypeError('Invalid Booking resume flow value.');
  return value;
}

export function normalizeBookingPublicReservationResumeTokenMaterial(
  value: unknown
): BookingPublicReservationResumeTokenMaterial {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('Invalid Booking resume token material.');
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== 2 ||
    !Object.hasOwn(record, 'keyId') ||
    !Object.hasOwn(record, 'hash')
  ) {
    throw new TypeError('Invalid Booking resume token material.');
  }
  const keyId = opaque(record.keyId, 64);
  const hash = opaque(record.hash, 64);
  if (!KEY_ID.test(keyId) || !HASH.test(hash))
    throw new TypeError('Invalid Booking resume token material.');
  return Object.freeze({ keyId, hash });
}

export function normalizeBookingPublicReservationResumeLocale(
  value: unknown
): string {
  const locale = opaque(value, 35);
  if (!LOCALE.test(locale))
    throw new TypeError('Invalid Booking resume locale.');
  return locale;
}

/**
 * Select the public route solely from the rehydrated immutable quote policy.
 * A details marker is intentionally treated as an opaque boolean here; its
 * exact carrier/correlation binding is verified by the payment-domain seam.
 * Corrupt policy or marker state has no safe public continuation.
 */
export function resolveBookingPublicReservationNextAction(
  payment: unknown,
  reservationPolicy: unknown,
  detailsPublicProtocolCorrelationId: unknown
): BookingPublicReservationNextAction | null {
  const eligibility =
    evaluateBookingPublicReservationNoPaymentEligibility(reservationPolicy);
  if (!eligibility.ok) {
    if (eligibility.code === 'invalid-policy') return null;
    if (payment !== 'deposit' && payment !== 'full') return null;
  } else {
    // Existing no-payment policy always continues through public confirmation.
    // Accept `none` explicitly too, should a later immutable quote version
    // persist it rather than the current pricing selection.
    if (payment === 'none' || payment === 'deposit' || payment === 'full')
      return 'confirm';
    return null;
  }
  if (
    typeof detailsPublicProtocolCorrelationId === 'undefined' ||
    detailsPublicProtocolCorrelationId === null
  ) {
    return 'provide-payment-details';
  }
  return typeof detailsPublicProtocolCorrelationId === 'string' &&
    CORRELATION.test(detailsPublicProtocolCorrelationId)
    ? 'begin-payment'
    : null;
}

/** Issue a nominal server capability after repository validation. */
export function issueBookingPublicReservationResumeCarrier(
  value: BookingPublicReservationResumeCarrier
): BookingPublicReservationResumeCarrier {
  const carrier = Object.freeze({
    flowId: opaque(value.flowId, 36),
    resourceId: opaque(value.resourceId, 36),
    quoteId: opaque(value.quoteId, 36),
    quoteSnapshotHash: (() => {
      const hash = opaque(value.quoteSnapshotHash, 64);
      if (!HASH.test(hash))
        throw new TypeError('Invalid Booking resume carrier.');
      return hash;
    })(),
    holdId: opaque(value.holdId, 36),
    intakeId: opaque(value.intakeId, 36),
    correlationId: opaque(value.correlationId, 120),
    locale: normalizeBookingPublicReservationResumeLocale(value.locale),
    lockVersion: (() => {
      if (!Number.isSafeInteger(value.lockVersion) || value.lockVersion < 1)
        throw new TypeError('Invalid Booking resume carrier.');
      return value.lockVersion;
    })()
  });
  carrierBrand.add(carrier);
  return carrier;
}

export function isBookingPublicReservationResumeCarrier(
  value: unknown
): value is BookingPublicReservationResumeCarrier {
  return typeof value === 'object' && value !== null && carrierBrand.has(value);
}

/** The persisted flow UUID is the opaque durable offer handoff proof. */
export function createBookingPublicReservationOfferHandoffProof(
  carrier: BookingPublicReservationResumeCarrier
): BookingPublicReservationOfferHandoffProof {
  if (!isBookingPublicReservationResumeCarrier(carrier))
    throw new TypeError('Invalid Booking resume carrier.');
  return Object.freeze({
    id: carrier.flowId,
    kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
  });
}

/** The persisted flow UUID is the opaque durable payment handoff proof. */
export function createBookingPublicReservationPaymentHandoffProof(
  carrier: BookingPublicReservationResumeCarrier
): BookingPublicReservationPaymentHandoffProof {
  if (!isBookingPublicReservationResumeCarrier(carrier))
    throw new TypeError('Invalid Booking resume carrier.');
  return Object.freeze({
    id: carrier.flowId,
    kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
  });
}

/** The flow UUID is opaque; verifier binds its exact prepared-details lineage. */
export function createBookingPublicReservationPaymentDetailsHandoffProof(
  carrier: BookingPublicReservationResumeCarrier
): BookingPublicReservationPaymentDetailsHandoffProof {
  if (!isBookingPublicReservationResumeCarrier(carrier))
    throw new TypeError('Invalid Booking resume carrier.');
  return Object.freeze({
    id: carrier.flowId,
    kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
  });
}
