/**
 * Provider-neutral collection choice committed to an immutable Booking
 * schedule. Installations map browser choices to this nominal server value;
 * raw form data is never accepted as collection policy evidence.
 */

import { createHash } from 'node:crypto';

export type BookingPaymentCollectionMethod = 'hosted-online' | 'bank-transfer';

export const BOOKING_PAYMENT_COLLECTION_HOLD_MINIMUM_SECONDS = 30 * 60;
export const BOOKING_PAYMENT_COLLECTION_HOLD_MAXIMUM_SECONDS = 7 * 24 * 60 * 60;

export interface BookingPaymentCollectionEvidence {
  readonly method: BookingPaymentCollectionMethod;
  readonly policyId: string;
  readonly policyVersion: number;
  readonly policyHash: string;
  readonly paymentHoldDurationSeconds: number;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public type extension point retained for declaration merging.
export interface BookingPaymentCollectionSelection extends BookingPaymentCollectionEvidence {}

const selectionBrand = new WeakSet<object>();
// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const HASH = /^[0-9a-f]{64}$/u;
const MAX_POLICY_ID = 128;
const MAX_POLICY_VERSION = 2_147_483_647;

function exactRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Object.keys(value).length === 5 &&
    [
      'method',
      'policyId',
      'policyVersion',
      'policyHash',
      'paymentHoldDurationSeconds'
    ].every((key) => Object.hasOwn(value, key))
  );
}

function validEvidence(
  value: unknown
): value is BookingPaymentCollectionEvidence {
  return (
    exactRecord(value) &&
    (value.method === 'hosted-online' || value.method === 'bank-transfer') &&
    typeof value.policyId === 'string' &&
    value.policyId.length > 0 &&
    value.policyId.length <= MAX_POLICY_ID &&
    value.policyId.trim() === value.policyId &&
    !CONTROL.test(value.policyId) &&
    Number.isSafeInteger(value.policyVersion) &&
    Number(value.policyVersion) >= 1 &&
    Number(value.policyVersion) <= MAX_POLICY_VERSION &&
    typeof value.policyHash === 'string' &&
    HASH.test(value.policyHash) &&
    Number.isSafeInteger(value.paymentHoldDurationSeconds) &&
    Number(value.paymentHoldDurationSeconds) >=
      BOOKING_PAYMENT_COLLECTION_HOLD_MINIMUM_SECONDS &&
    Number(value.paymentHoldDurationSeconds) <=
      BOOKING_PAYMENT_COLLECTION_HOLD_MAXIMUM_SECONDS
  );
}

export function normalizeBookingPaymentCollectionEvidence(
  value: unknown
): BookingPaymentCollectionEvidence {
  if (!validEvidence(value))
    throw new TypeError('Booking payment collection evidence is invalid.');
  return Object.freeze({
    method: value.method,
    policyId: value.policyId,
    policyVersion: value.policyVersion,
    policyHash: value.policyHash,
    paymentHoldDurationSeconds: value.paymentHoldDurationSeconds
  });
}

/** Issue the server-only nominal value used at the public-operation boundary. */
export function issueBookingPaymentCollectionSelection(
  value: BookingPaymentCollectionEvidence
): BookingPaymentCollectionSelection {
  const selection = normalizeBookingPaymentCollectionEvidence(value);
  selectionBrand.add(selection);
  return selection;
}

export function isBookingPaymentCollectionSelection(
  value: unknown
): value is BookingPaymentCollectionSelection {
  return (
    typeof value === 'object' && value !== null && selectionBrand.has(value)
  );
}

export function bookingPaymentCollectionEvidenceFromSelection(
  selection: BookingPaymentCollectionSelection
): BookingPaymentCollectionEvidence {
  if (!isBookingPaymentCollectionSelection(selection)) {
    throw new TypeError('Booking payment collection selection is invalid.');
  }
  return normalizeBookingPaymentCollectionEvidence(selection);
}

/** The policy fields a collection selection's hash covers, in hash order. */
export interface BookingPaymentCollectionPolicy {
  readonly method: BookingPaymentCollectionEvidence['method'];
  readonly policyId: string;
  readonly policyVersion: number;
  readonly paymentHoldDurationSeconds: number;
}

/**
 * Issue the selection for an installation's collection policy. The hash is
 * the one the starter has always computed, over the four policy fields in
 * this order, so selections issued before and after the move are equal.
 */
export function issueBookingPaymentCollectionSelectionForPolicy(
  policy: BookingPaymentCollectionPolicy
): BookingPaymentCollectionSelection {
  const { method, policyId, policyVersion, paymentHoldDurationSeconds } =
    policy;
  const ordered = Object.freeze({
    method,
    policyId,
    policyVersion,
    paymentHoldDurationSeconds
  });
  return issueBookingPaymentCollectionSelection({
    ...ordered,
    policyHash: createHash('sha256')
      .update('carlinacms.booking.collection-policy.v1\u0000', 'utf8')
      .update(JSON.stringify(ordered), 'utf8')
      .digest('hex')
  });
}
