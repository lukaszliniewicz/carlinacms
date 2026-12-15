import { createHash } from 'node:crypto';
import {
  privateDomainBounds,
  type LegalReceiptSnapshot
} from '@carlinacms/core/private-domain-capabilities';

/** Closed snapshot versions. Changing one of these is a storage/rehydration change. */
export const BOOKING_GUEST_SNAPSHOT_VERSION =
  'booking-guest-snapshot-v1' as const;
export const BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION =
  'booking-legal-receipt-snapshot-v1' as const;
export const BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION =
  'booking-reservation-intake-v1' as const;

/** Domain separators are intentionally distinct for every persisted snapshot type. */
export const BOOKING_GUEST_SNAPSHOT_HASH_DOMAIN =
  'carlinacms.booking.guest.snapshot.v1\u0000';
export const BOOKING_LEGAL_RECEIPT_SNAPSHOT_HASH_DOMAIN =
  'carlinacms.booking.legal-receipt.snapshot.v1\u0000';
export const BOOKING_RESERVATION_INTAKE_SNAPSHOT_HASH_DOMAIN =
  'carlinacms.booking.reservation-intake.snapshot.v1\u0000';
export const BOOKING_SPECIAL_WISHES_HASH_DOMAIN =
  'carlinacms.booking.special-wishes.v1\u0000';

// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const SPECIAL_WISHES_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const ROUTE_SAFE_CODE = /^[a-z][a-z0-9-]*$/u;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const E164 = /^\+[1-9][0-9]{1,14}$/u;
const EMAIL_ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]";
const EMAIL = new RegExp(
  `^${EMAIL_ATOM}+(?:\\.${EMAIL_ATOM}+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$`,
  'u'
);
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const GREGORIAN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const MAX_DATABASE_INTEGER = 2_147_483_647;
const MAX_ADDRESS_FIELD = privateDomainBounds.displayTextCharacters;
const MAX_SNAPSHOT_BYTES = 64 * 1024;
const TEXT_ENCODER = new TextEncoder();

export interface BookingPostalAddressSnapshot {
  readonly streetAddress: string;
  readonly postalCode: string;
  readonly locality: string;
  readonly region?: string;
  readonly countryCode: string;
}

export interface BookingGuestSnapshot {
  readonly snapshotVersion: typeof BOOKING_GUEST_SNAPSHOT_VERSION;
  readonly snapshotId: string;
  readonly partyId: string;
  readonly partyVersion: number;
  readonly preferredLocale: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: BookingPostalAddressSnapshot;
}

/**
 * Trusted coordinator input before Booking assigns a private random snapshot
 * identity. The caller cannot choose the salt used by the persisted guest
 * snapshot commitment.
 */
export interface BookingGuestIntakeInput {
  readonly partyId: string;
  readonly partyVersion: number;
  readonly preferredLocale: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: BookingPostalAddressSnapshot;
}

export interface BookingLegalReceiptSnapshot {
  readonly snapshotVersion: typeof BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION;
  readonly requirementCode: string;
  readonly receipt: LegalReceiptSnapshot;
}

export interface BookingReservationIntakeLegalReceiptReference {
  readonly requirementCode: string;
  readonly receiptId: string;
  readonly requestId: string;
  readonly snapshotHash: string;
}

export interface BookingReservationIntakeSnapshot {
  readonly snapshotVersion: typeof BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION;
  readonly id: string;
  readonly resourceId: string;
  readonly holdId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly partyId: string;
  readonly partyVersion: number;
  readonly guestSnapshotHash: string;
  readonly legalReceiptReferences: readonly BookingReservationIntakeLegalReceiptReference[];
}

export interface BookingReservationIntakeBookingIdentity {
  readonly id: string;
  readonly resourceId: string;
  readonly holdId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly partyId: string;
  readonly partyVersion: number;
}

export interface BookingReservationIntakeBundleInput extends BookingReservationIntakeBookingIdentity {
  readonly guestSnapshot: BookingGuestSnapshot;
  readonly legalReceipts: readonly BookingLegalReceiptSnapshot[];
}

export interface BookingSnapshotSerialization {
  readonly json: string;
  readonly hash: string;
}

export interface BookingReservationIntakeBundle {
  readonly root: BookingReservationIntakeSnapshot;
  readonly guest: BookingGuestSnapshot;
  readonly legalReceipts: readonly BookingLegalReceiptSnapshot[];
  readonly serializations: {
    readonly root: BookingSnapshotSerialization;
    readonly guest: BookingSnapshotSerialization;
    readonly legalReceipts: readonly BookingSnapshotSerialization[];
  };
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

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function opaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value)
  );
}

function display(value: unknown): value is string {
  return opaque(value, MAX_ADDRESS_FIELD);
}

function partyVersion(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_DATABASE_INTEGER
  );
}

function canonicalGregorianDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = GREGORIAN_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leap ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ][month - 1];
  return day <= daysInMonth;
}

function canonicalUtcIso(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_ISO.test(value)) return false;
  try {
    return (
      value >= '1000-01-01T00:00:00.000Z' &&
      value <= '9999-12-31T23:59:59.999Z' &&
      new Date(value).toISOString() === value
    );
  } catch {
    return false;
  }
}

function locale(value: unknown): value is string {
  return (
    opaque(value, privateDomainBounds.legalDocumentLocaleCharacters) &&
    LOCALE.test(value)
  );
}

function validAddress(value: unknown): value is BookingPostalAddressSnapshot {
  if (
    !plain(value) ||
    (!exact(value, [
      'streetAddress',
      'postalCode',
      'locality',
      'countryCode'
    ]) &&
      !exact(value, [
        'streetAddress',
        'postalCode',
        'locality',
        'region',
        'countryCode'
      ]))
  )
    return false;
  return (
    hasOwn(value, 'streetAddress') &&
    hasOwn(value, 'postalCode') &&
    hasOwn(value, 'locality') &&
    hasOwn(value, 'countryCode') &&
    display(value.streetAddress) &&
    display(value.postalCode) &&
    display(value.locality) &&
    (!hasOwn(value, 'region') || display(value.region)) &&
    typeof value.countryCode === 'string' &&
    /^[A-Z]{2}$/u.test(value.countryCode)
  );
}

export function isBookingGuestIntakeInput(
  value: unknown
): value is BookingGuestIntakeInput {
  return (
    plain(value) &&
    exact(value, [
      'partyId',
      'partyVersion',
      'preferredLocale',
      'givenName',
      'familyName',
      'email',
      'phone',
      'address'
    ]) &&
    opaque(value.partyId, privateDomainBounds.legalReceiptPartyIdCharacters) &&
    partyVersion(value.partyVersion) &&
    locale(value.preferredLocale) &&
    display(value.givenName) &&
    display(value.familyName) &&
    typeof value.email === 'string' &&
    value.email.length >= 3 &&
    value.email.length <= 320 &&
    !CONTROL.test(value.email) &&
    EMAIL.test(value.email) &&
    typeof value.phone === 'string' &&
    E164.test(value.phone) &&
    validAddress(value.address)
  );
}

export function isBookingGuestSnapshot(
  value: unknown
): value is BookingGuestSnapshot {
  if (
    !plain(value) ||
    !exact(value, [
      'snapshotVersion',
      'snapshotId',
      'partyId',
      'partyVersion',
      'preferredLocale',
      'givenName',
      'familyName',
      'email',
      'phone',
      'address'
    ]) ||
    value.snapshotVersion !== BOOKING_GUEST_SNAPSHOT_VERSION ||
    !opaque(
      value.snapshotId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    )
  )
    return false;
  const {
    snapshotVersion: _snapshotVersion,
    snapshotId: _snapshotId,
    ...guest
  } = value;
  return isBookingGuestIntakeInput(guest);
}

const LEGAL_RECEIPT_KEYS = [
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
] as const;

function validLegalReceipt(value: unknown): value is LegalReceiptSnapshot {
  return (
    plain(value) &&
    exact(value, LEGAL_RECEIPT_KEYS) &&
    opaque(value.receiptId, privateDomainBounds.legalReceiptIdCharacters) &&
    opaque(
      value.subjectId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    opaque(value.partyId, privateDomainBounds.legalReceiptPartyIdCharacters) &&
    opaque(
      value.documentCode,
      privateDomainBounds.legalDocumentCodeCharacters
    ) &&
    ROUTE_SAFE_CODE.test(value.documentCode) &&
    opaque(
      value.versionLabel,
      privateDomainBounds.legalDocumentVersionLabelCharacters
    ) &&
    locale(value.locale) &&
    typeof value.contentHash === 'string' &&
    SHA256.test(value.contentHash) &&
    (value.kind === 'presented' || value.kind === 'acknowledged') &&
    (value.channel === 'web' ||
      value.channel === 'admin' ||
      value.channel === 'api' ||
      value.channel === 'email' ||
      value.channel === 'sms' ||
      value.channel === 'system' ||
      value.channel === 'import') &&
    opaque(
      value.requestId,
      privateDomainBounds.legalReceiptRequestIdCharacters
    ) &&
    canonicalUtcIso(value.occurredAt) &&
    canonicalUtcIso(value.recordedAt) &&
    value.recordedAt >= value.occurredAt &&
    opaque(value.correlationId, privateDomainBounds.correlationIdCharacters)
  );
}

export function isBookingLegalReceiptSnapshot(
  value: unknown
): value is BookingLegalReceiptSnapshot {
  return (
    plain(value) &&
    exact(value, ['snapshotVersion', 'requirementCode', 'receipt']) &&
    value.snapshotVersion === BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION &&
    opaque(value.requirementCode, privateDomainBounds.fieldCodeCharacters) &&
    ROUTE_SAFE_CODE.test(value.requirementCode) &&
    validLegalReceipt(value.receipt)
  );
}

function validReceiptReference(
  value: unknown
): value is BookingReservationIntakeLegalReceiptReference {
  return (
    plain(value) &&
    exact(value, [
      'requirementCode',
      'receiptId',
      'requestId',
      'snapshotHash'
    ]) &&
    opaque(value.requirementCode, privateDomainBounds.fieldCodeCharacters) &&
    ROUTE_SAFE_CODE.test(value.requirementCode) &&
    opaque(value.receiptId, privateDomainBounds.legalReceiptIdCharacters) &&
    opaque(
      value.requestId,
      privateDomainBounds.legalReceiptRequestIdCharacters
    ) &&
    typeof value.snapshotHash === 'string' &&
    SHA256.test(value.snapshotHash)
  );
}

function validReservationIdentity(value: Record<string, unknown>): boolean {
  return (
    opaque(value.id, privateDomainBounds.legalReceiptSubjectIdCharacters) &&
    opaque(
      value.resourceId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    opaque(value.holdId, privateDomainBounds.legalReceiptSubjectIdCharacters) &&
    opaque(
      value.quoteId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    typeof value.quoteSnapshotHash === 'string' &&
    SHA256.test(value.quoteSnapshotHash) &&
    canonicalGregorianDate(value.arrival) &&
    canonicalGregorianDate(value.departure) &&
    value.arrival < value.departure &&
    opaque(value.partyId, privateDomainBounds.legalReceiptPartyIdCharacters) &&
    partyVersion(value.partyVersion)
  );
}

export function isBookingReservationIntakeSnapshot(
  value: unknown
): value is BookingReservationIntakeSnapshot {
  if (
    !plain(value) ||
    !exact(value, [
      'snapshotVersion',
      'id',
      'resourceId',
      'holdId',
      'quoteId',
      'quoteSnapshotHash',
      'arrival',
      'departure',
      'partyId',
      'partyVersion',
      'guestSnapshotHash',
      'legalReceiptReferences'
    ]) ||
    value.snapshotVersion !== BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION ||
    !validReservationIdentity(value) ||
    typeof value.guestSnapshotHash !== 'string' ||
    !SHA256.test(value.guestSnapshotHash) ||
    !Array.isArray(value.legalReceiptReferences) ||
    value.legalReceiptReferences.length < 1 ||
    value.legalReceiptReferences.length > 8 ||
    !value.legalReceiptReferences.every(validReceiptReference)
  )
    return false;
  const codes = new Set(
    value.legalReceiptReferences.map((reference) => reference.requirementCode)
  );
  const receiptIds = new Set(
    value.legalReceiptReferences.map((reference) => reference.receiptId)
  );
  const requestIds = new Set(
    value.legalReceiptReferences.map((reference) => reference.requestId)
  );
  return (
    codes.size === value.legalReceiptReferences.length &&
    receiptIds.size === value.legalReceiptReferences.length &&
    requestIds.size === value.legalReceiptReferences.length
  );
}

function utf8Size(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

/** Canonical recursive JSON: sorted object keys, preserved array order, no implicit JSON coercions. */
function canonicalizeValue(
  value: unknown,
  maximumBytes = MAX_SNAPSHOT_BYTES
): string {
  const seen = new WeakSet<object>();
  const chunks: string[] = [];
  let bytes = 0;
  const append = (chunk: string): void => {
    bytes += utf8Size(chunk);
    if (bytes > maximumBytes) throw new Error('snapshot too large');
    chunks.push(chunk);
  };
  const encodeString = (current: string): void =>
    append(JSON.stringify(current));
  const encode = (current: unknown): void => {
    if (current === null) return append('null');
    if (typeof current === 'string') return encodeString(current);
    if (typeof current === 'boolean') return append(current ? 'true' : 'false');
    if (typeof current === 'number') {
      if (!Number.isFinite(current))
        throw new Error('unsupported snapshot value');
      return append(JSON.stringify(current));
    }
    if (typeof current !== 'object' || current === undefined)
      throw new Error('unsupported snapshot value');
    if (seen.has(current)) throw new Error('cyclic snapshot value');
    seen.add(current);
    if (Array.isArray(current)) {
      append('[');
      for (let index = 0; index < current.length; index += 1) {
        if (!(index in current)) throw new Error('sparse snapshot array');
        if (index > 0) append(',');
        encode(current[index]);
      }
      append(']');
    } else if (plain(current)) {
      append('{');
      Object.keys(current)
        .sort()
        .forEach((key, index) => {
          if (index > 0) append(',');
          encodeString(key);
          append(':');
          encode(current[key]);
        });
      append('}');
    } else {
      throw new Error('unsupported snapshot value');
    }
    seen.delete(current);
  };
  encode(value);
  return chunks.join('');
}

function freezeDeep<T>(value: T, seen = new WeakSet<object>()): T {
  if (value && typeof value === 'object') {
    const object = value as object;
    if (seen.has(object)) return value;
    seen.add(object);
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>))
      freezeDeep(child, seen);
  }
  return value;
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as T;
  if (plain(value)) {
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value))
      copy[key] = cloneValue(child);
    return copy as T;
  }
  return value;
}

function hash(domain: string, json: string): string {
  return createHash('sha256')
    .update(domain, 'utf8')
    .update(json, 'utf8')
    .digest('hex');
}

function serialize(
  value: unknown,
  domain: string
): BookingSnapshotSerialization {
  const json = canonicalizeValue(value);
  return Object.freeze({ json, hash: hash(domain, json) });
}

/** Exposed for deterministic tests and trusted integrations that need the same JSON rules. */
export function canonicalizeBookingReservationIntakeValue(
  value: unknown
): string {
  return canonicalizeValue(value);
}

export function canonicalizeBookingGuestSnapshot(value: unknown): string {
  if (!isBookingGuestSnapshot(value)) throw new Error('invalid guest snapshot');
  return canonicalizeValue(value);
}

export function bookingGuestSnapshotHash(value: BookingGuestSnapshot): string {
  return hash(
    BOOKING_GUEST_SNAPSHOT_HASH_DOMAIN,
    canonicalizeBookingGuestSnapshot(value)
  );
}

export function createBookingGuestSnapshot(
  input: Omit<BookingGuestSnapshot, 'snapshotVersion'>
): BookingGuestSnapshot {
  const candidate = {
    ...input,
    snapshotVersion: BOOKING_GUEST_SNAPSHOT_VERSION
  };
  if (!isBookingGuestSnapshot(candidate))
    throw new Error('invalid guest snapshot');
  return freezeDeep({ ...candidate, address: { ...candidate.address } });
}

export function serializeBookingGuestSnapshot(
  snapshot: BookingGuestSnapshot
): BookingSnapshotSerialization {
  if (!isBookingGuestSnapshot(snapshot))
    throw new Error('invalid guest snapshot');
  return serialize(snapshot, BOOKING_GUEST_SNAPSHOT_HASH_DOMAIN);
}

export function rehydrateBookingGuestSnapshot(
  raw: unknown,
  expectedHash: string
): BookingGuestSnapshot {
  if (!isBookingGuestSnapshot(raw) || !SHA256.test(expectedHash))
    throw new Error('corrupt guest snapshot');
  const serialized = serializeBookingGuestSnapshot(raw);
  if (serialized.hash !== expectedHash)
    throw new Error('guest snapshot hash mismatch');
  return freezeDeep(cloneValue(raw));
}

export function canonicalizeBookingLegalReceiptSnapshot(
  value: unknown
): string {
  if (!isBookingLegalReceiptSnapshot(value))
    throw new Error('invalid legal receipt snapshot');
  return canonicalizeValue(value);
}

export function bookingLegalReceiptSnapshotHash(
  value: BookingLegalReceiptSnapshot
): string {
  return hash(
    BOOKING_LEGAL_RECEIPT_SNAPSHOT_HASH_DOMAIN,
    canonicalizeBookingLegalReceiptSnapshot(value)
  );
}

export function createBookingLegalReceiptSnapshot(
  input: Omit<BookingLegalReceiptSnapshot, 'snapshotVersion'>
): BookingLegalReceiptSnapshot {
  const candidate = {
    ...input,
    snapshotVersion: BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION
  };
  if (!isBookingLegalReceiptSnapshot(candidate))
    throw new Error('invalid legal receipt snapshot');
  return freezeDeep({ ...candidate, receipt: { ...candidate.receipt } });
}

export function serializeBookingLegalReceiptSnapshot(
  snapshot: BookingLegalReceiptSnapshot
): BookingSnapshotSerialization {
  if (!isBookingLegalReceiptSnapshot(snapshot))
    throw new Error('invalid legal receipt snapshot');
  return serialize(snapshot, BOOKING_LEGAL_RECEIPT_SNAPSHOT_HASH_DOMAIN);
}

export function rehydrateBookingLegalReceiptSnapshot(
  raw: unknown,
  expectedHash: string
): BookingLegalReceiptSnapshot {
  if (!isBookingLegalReceiptSnapshot(raw) || !SHA256.test(expectedHash))
    throw new Error('corrupt legal receipt snapshot');
  const serialized = serializeBookingLegalReceiptSnapshot(raw);
  if (serialized.hash !== expectedHash)
    throw new Error('legal receipt snapshot hash mismatch');
  return freezeDeep(cloneValue(raw));
}

export function canonicalizeBookingReservationIntakeSnapshot(
  value: unknown
): string {
  if (!isBookingReservationIntakeSnapshot(value))
    throw new Error('invalid reservation intake snapshot');
  return canonicalizeValue(value);
}

export function bookingReservationIntakeSnapshotHash(
  value: BookingReservationIntakeSnapshot
): string {
  return hash(
    BOOKING_RESERVATION_INTAKE_SNAPSHOT_HASH_DOMAIN,
    canonicalizeBookingReservationIntakeSnapshot(value)
  );
}

export function createBookingReservationIntakeSnapshot(
  input: Omit<BookingReservationIntakeSnapshot, 'snapshotVersion'>
): BookingReservationIntakeSnapshot {
  const candidate = {
    ...input,
    snapshotVersion: BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION
  };
  if (!isBookingReservationIntakeSnapshot(candidate))
    throw new Error('invalid reservation intake snapshot');
  return freezeDeep({
    ...candidate,
    legalReceiptReferences: candidate.legalReceiptReferences.map(
      (reference) => ({ ...reference })
    )
  });
}

export function serializeBookingReservationIntakeSnapshot(
  snapshot: BookingReservationIntakeSnapshot
): BookingSnapshotSerialization {
  if (!isBookingReservationIntakeSnapshot(snapshot))
    throw new Error('invalid reservation intake snapshot');
  return serialize(snapshot, BOOKING_RESERVATION_INTAKE_SNAPSHOT_HASH_DOMAIN);
}

export function rehydrateBookingReservationIntakeSnapshot(
  raw: unknown,
  expectedHash: string
): BookingReservationIntakeSnapshot {
  if (!isBookingReservationIntakeSnapshot(raw) || !SHA256.test(expectedHash))
    throw new Error('corrupt reservation intake snapshot');
  const serialized = serializeBookingReservationIntakeSnapshot(raw);
  if (serialized.hash !== expectedHash)
    throw new Error('reservation intake snapshot hash mismatch');
  return freezeDeep(cloneValue(raw));
}

/**
 * Compose trusted children into the root. The root's legal references and
 * child hashes are always derived here; callers cannot assert them.
 */
export function createBookingReservationIntakeBundle(
  input: BookingReservationIntakeBundleInput
): BookingReservationIntakeBundle {
  const inputRecord = input as unknown as Record<string, unknown>;
  if (
    !plain(inputRecord) ||
    !exact(inputRecord, [
      'id',
      'resourceId',
      'holdId',
      'quoteId',
      'quoteSnapshotHash',
      'arrival',
      'departure',
      'partyId',
      'partyVersion',
      'guestSnapshot',
      'legalReceipts'
    ])
  )
    throw new Error('invalid reservation intake bundle input');
  if (
    !isBookingGuestSnapshot(input.guestSnapshot) ||
    !validReservationIdentity(inputRecord) ||
    input.guestSnapshot.partyId !== input.partyId ||
    input.guestSnapshot.partyVersion !== input.partyVersion ||
    !Array.isArray(input.legalReceipts) ||
    input.legalReceipts.length < 1 ||
    input.legalReceipts.length > 8 ||
    !input.legalReceipts.every(isBookingLegalReceiptSnapshot)
  ) {
    throw new Error('invalid reservation intake bundle input');
  }
  const correlationId = input.legalReceipts[0].receipt.correlationId;
  const seenCodes = new Set<string>();
  const seenReceiptIds = new Set<string>();
  const seenRequestIds = new Set<string>();
  const legalReceipts = input.legalReceipts.map((legalReceipt) => {
    const receipt = legalReceipt.receipt;
    if (
      receipt.subjectId !== input.id ||
      receipt.partyId !== input.partyId ||
      receipt.correlationId !== correlationId ||
      seenCodes.has(legalReceipt.requirementCode) ||
      seenReceiptIds.has(receipt.receiptId) ||
      seenRequestIds.has(receipt.requestId)
    ) {
      throw new Error('invalid reservation intake legal evidence');
    }
    seenCodes.add(legalReceipt.requirementCode);
    seenReceiptIds.add(receipt.receiptId);
    seenRequestIds.add(receipt.requestId);
    return createBookingLegalReceiptSnapshot({
      requirementCode: legalReceipt.requirementCode,
      receipt
    });
  });
  const guest = createBookingGuestSnapshot({
    snapshotId: input.guestSnapshot.snapshotId,
    partyId: input.guestSnapshot.partyId,
    partyVersion: input.guestSnapshot.partyVersion,
    preferredLocale: input.guestSnapshot.preferredLocale,
    givenName: input.guestSnapshot.givenName,
    familyName: input.guestSnapshot.familyName,
    email: input.guestSnapshot.email,
    phone: input.guestSnapshot.phone,
    address: { ...input.guestSnapshot.address }
  });
  const guestSerialized = serializeBookingGuestSnapshot(guest);
  const legalSerializations = legalReceipts.map((legalReceipt) =>
    serializeBookingLegalReceiptSnapshot(legalReceipt)
  );
  const root = createBookingReservationIntakeSnapshot({
    id: input.id,
    resourceId: input.resourceId,
    holdId: input.holdId,
    quoteId: input.quoteId,
    quoteSnapshotHash: input.quoteSnapshotHash,
    arrival: input.arrival,
    departure: input.departure,
    partyId: input.partyId,
    partyVersion: input.partyVersion,
    guestSnapshotHash: guestSerialized.hash,
    legalReceiptReferences: legalReceipts.map((legalReceipt, index) => ({
      requirementCode: legalReceipt.requirementCode,
      receiptId: legalReceipt.receipt.receiptId,
      requestId: legalReceipt.receipt.requestId,
      snapshotHash: legalSerializations[index].hash
    }))
  });
  const rootSerialized = serializeBookingReservationIntakeSnapshot(root);
  return freezeDeep({
    root,
    guest,
    legalReceipts,
    serializations: {
      root: rootSerialized,
      guest: guestSerialized,
      legalReceipts: legalSerializations
    }
  });
}

/** Normalize separately stored trusted special wishes; these never enter the intake root. */
export function normalizeBookingSpecialWishes(value: unknown): string {
  if (typeof value !== 'string') throw new Error('invalid special wishes');
  const normalized = value.replace(/\r\n?/gu, '\n').trim();
  if (
    normalized.length < 1 ||
    SPECIAL_WISHES_CONTROL.test(normalized) ||
    normalized.length > 4_000 ||
    utf8Size(normalized) > 16 * 1024
  )
    throw new Error('invalid special wishes');
  return normalized;
}

export function canonicalizeBookingSpecialWishes(value: unknown): string {
  return JSON.stringify(normalizeBookingSpecialWishes(value));
}

export function bookingSpecialWishesHash(value: unknown): string {
  return hash(
    BOOKING_SPECIAL_WISHES_HASH_DOMAIN,
    canonicalizeBookingSpecialWishes(value)
  );
}

export function serializeBookingSpecialWishes(
  value: unknown
): BookingSnapshotSerialization {
  const json = canonicalizeBookingSpecialWishes(value);
  return Object.freeze({
    json,
    hash: hash(BOOKING_SPECIAL_WISHES_HASH_DOMAIN, json)
  });
}
