/**
 * Browser-safe contracts for Booking's first public reservation protocol.
 *
 * This surface intentionally contains no resource, quote, hold, party,
 * request, correlation, or payment identity. Those values are resolved by the
 * installation after the guarded protocol has accepted the form.
 */

export const BOOKING_PUBLIC_RESERVATION_OPERATION_ID =
  'booking.public-reservation.submit' as const;

/** Phase 5C's first, stay-only public command. */
export const BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID =
  'booking.public-reservation.offer' as const;

/** Phase 5C's second, details-and-evidence-only public command. */
export const BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID =
  'booking.public-reservation.confirm' as const;

/** Provider-neutral payment-start command for a server-owned resume flow. */
export const BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID =
  'booking.public-reservation.payment' as const;

/** Details preparation precedes provider-neutral payment start. */
export const BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID =
  'booking.public-reservation.prepare-payment-details' as const;

/** Exact durable-proof discriminator accepted by the public protocol guard. */
export const BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND =
  'booking-public-reservation-v1' as const;

/** Durable handoff proof discriminator for the quote/hold/resume offer. */
export const BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND =
  'booking-public-reservation-offer-v1' as const;

/** Durable handoff proof discriminator for payment preparation. */
export const BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND =
  'booking-public-reservation-payment-v1' as const;

/** Durable proof that immutable payment details were prepared, not confirmed. */
export const BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND =
  'booking-public-reservation-payment-details-v1' as const;

/** Phase 5A exposes one deliberately small successful public result. */
export const BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE =
  'reservation_confirmed' as const;

/** A successful offer never means a reservation was confirmed. */
export const BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE =
  'offer_ready' as const;

/** Payment preparation never means that the reservation was confirmed. */
export const BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE =
  'payment_ready' as const;

/** Payment details are durable, but no payment or reservation has started. */
export const BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE =
  'payment_details_ready' as const;

export type BookingPublicReservationCompletionCode =
  typeof BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE;

export type BookingPublicReservationOfferCompletionCode =
  typeof BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE;

export type BookingPublicReservationPaymentCompletionCode =
  typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE;

export type BookingPublicReservationPaymentDetailsCompletionCode =
  typeof BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE;

/** Reserved transport names are stripped by the shared public-protocol guard. */
export const BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS = Object.freeze({
  csrf: 'booking_csrf_token',
  idempotencyKey: 'booking_idempotency_key',
  honeypot: 'booking_contact_company',
  abuseProof: 'booking_abuse_proof'
} as const);

/** The only domain fields the offer form may submit. */
export const BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS = Object.freeze({
  locale: 'locale',
  arrival: 'arrival',
  departure: 'departure',
  adults: 'adults',
  children: 'children',
  pets: 'pets'
} as const);

/** The only domain fields the confirmation-details form may submit. */
export const BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS = Object.freeze({
  locale: 'locale',
  givenName: 'given_name',
  familyName: 'family_name',
  email: 'email',
  phone: 'phone',
  streetAddress: 'street_address',
  postalCode: 'postal_code',
  locality: 'locality',
  region: 'region',
  countryCode: 'country_code',
  specialWishes: 'special_wishes',
  legalPrefix: 'legal.'
} as const);

/**
 * Browser-safe input ceilings shared by the native form and the server parser.
 * Keeping these values on the public contract prevents generated forms from
 * drifting into accepting values that the guarded operation will reject.
 */
export const BOOKING_PUBLIC_RESERVATION_BOUNDS = Object.freeze({
  localeCharacters: 35,
  nameCharacters: 120,
  emailCharacters: 320,
  phoneCharacters: 16,
  streetAddressCharacters: 255,
  postalCodeCharacters: 32,
  localityCharacters: 120,
  regionCharacters: 120,
  specialWishesCharacters: 4_000,
  specialWishesBytes: 16 * 1024,
  adults: 100,
  children: 100,
  pets: 2,
  maximumGuests: 1_000,
  maximumNights: 3_660,
  documentCodeCharacters: 128,
  versionLabelCharacters: 64
} as const);

/**
 * Conservative whole-body ceiling for the URL-encoded browser form. It covers
 * worst-case percent encoding of every bounded UTF-8 value plus field names
 * and transport tokens, while remaining far below the platform's 1 MiB cap.
 */
export const BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES = 128 * 1024;

/** Operation-specific ceilings used by mounted routes and generated forms. */
export const BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES = 16 * 1024;
/** @alias BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES */
export const BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES =
  BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES;

/** Stable, closed names for the public reservation's domain fields. */
export const BOOKING_PUBLIC_RESERVATION_FORM_FIELDS = Object.freeze({
  locale: 'locale',
  arrival: 'arrival',
  departure: 'departure',
  adults: 'adults',
  children: 'children',
  pets: 'pets',
  givenName: 'given_name',
  familyName: 'family_name',
  email: 'email',
  phone: 'phone',
  streetAddress: 'street_address',
  postalCode: 'postal_code',
  locality: 'locality',
  region: 'region',
  countryCode: 'country_code',
  specialWishes: 'special_wishes',
  legalPrefix: 'legal.'
} as const);

export const BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS = Object.freeze([
  'terms',
  'privacy'
] as const);

export type BookingPublicReservationLegalRequirement =
  (typeof BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS)[number];

/** The evidence kind is resolved by the installation's controller policy. */
export type BookingPublicReservationLegalKind = 'presented' | 'acknowledged';

export const BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS = Object.freeze([
  'document_code',
  'version_label',
  'locale',
  'evidence'
] as const);

export type BookingPublicReservationLegalFieldPart =
  (typeof BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS)[number];

/**
 * Canonical field names for one policy-owned legal-document tuple. The
 * requirement code is deliberately limited to the two required documents in
 * Phase 5A; optional consent is a separate Consent protocol.
 */
export function bookingPublicReservationLegalFieldName(
  requirement: BookingPublicReservationLegalRequirement,
  part: BookingPublicReservationLegalFieldPart
): string {
  if (!BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.includes(requirement)) {
    throw new TypeError('Unknown Booking public legal requirement.');
  }
  if (!BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.includes(part)) {
    throw new TypeError('Unknown Booking public legal field part.');
  }
  return `${BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix}${requirement}.${part}`;
}

export interface BookingPublicReservationLegalDocumentRequirement {
  readonly requirementCode: BookingPublicReservationLegalRequirement;
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
  /** `terms` normally uses acknowledged; privacy normally uses presented. */
  readonly kind: BookingPublicReservationLegalKind;
}

export interface BookingPublicReservationPolicy {
  /** Installation/controller policy revision, not a browser-selected value. */
  readonly policyVersion: string;
  readonly requiredLegalDocuments: readonly BookingPublicReservationLegalDocumentRequirement[];
}

export interface BookingPublicReservationAddress {
  readonly streetAddress: string;
  readonly postalCode: string;
  readonly locality: string;
  readonly region?: string;
  readonly countryCode: string;
}

export interface BookingPublicReservationLegalDocument {
  readonly requirementCode: BookingPublicReservationLegalRequirement;
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
  readonly kind: BookingPublicReservationLegalKind;
}

/** The normalized, server-safe payload passed to an installation callback. */
export interface BookingPublicReservationIntent {
  readonly locale: string;
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly givenName: string;
  readonly familyName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: BookingPublicReservationAddress;
  readonly specialWishes?: string;
  readonly legalDocuments: readonly BookingPublicReservationLegalDocument[];
}

export type BookingPublicReservationFieldErrorCode =
  | 'required'
  | 'invalid'
  | 'out-of-range'
  | 'unknown-field'
  | 'duplicate'
  | 'mismatch'
  | 'control-character';

export type BookingPublicReservationParseResult =
  | { readonly ok: true; readonly value: BookingPublicReservationIntent }
  | {
      readonly ok: false;
      readonly fields: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

/** Normalized stay facts accepted by the Phase 5C offer operation. */
export interface BookingPublicReservationOfferIntent {
  readonly locale: string;
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
}

/** Normalized details accepted by the Phase 5C confirmation operation. */
export interface BookingPublicReservationConfirmIntent {
  readonly locale: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: BookingPublicReservationAddress;
  readonly specialWishes?: string;
  readonly legalDocuments: readonly BookingPublicReservationLegalDocument[];
}

export type BookingPublicReservationOfferParseResult =
  | { readonly ok: true; readonly value: BookingPublicReservationOfferIntent }
  | {
      readonly ok: false;
      readonly fields: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };

export type BookingPublicReservationConfirmParseResult =
  | { readonly ok: true; readonly value: BookingPublicReservationConfirmIntent }
  | {
      readonly ok: false;
      readonly fields: Readonly<
        Record<string, BookingPublicReservationFieldErrorCode>
      >;
    };
