import type { PublicProtocolFormEntry } from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  privateDomainBounds,
  type LegalReceiptSnapshot
} from '@carlinacms/core/private-domain-capabilities';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
  type BookingPublicReservationAddress,
  type BookingPublicReservationConfirmIntent,
  type BookingPublicReservationConfirmParseResult,
  type BookingPublicReservationFieldErrorCode,
  type BookingPublicReservationLegalDocument,
  type BookingPublicReservationLegalDocumentRequirement,
  type BookingPublicReservationLegalFieldPart,
  type BookingPublicReservationPolicy,
  type BookingPublicReservationOfferIntent,
  type BookingPublicReservationOfferParseResult,
  type BookingPublicReservationParseResult,
  type BookingPublicReservationLegalRequirement
} from '../public/contracts';
import {
  isBookingReservationPolicySnapshot,
  type BookingReservationPolicySnapshot
} from './reservation-policy';

export { BOOKING_PUBLIC_RESERVATION_BOUNDS };

// Keep the public browser contract no broader than the platform's legal
// evidence ceiling. A platform ceiling change must therefore be deliberate.
if (
  BOOKING_PUBLIC_RESERVATION_BOUNDS.localeCharacters !==
    privateDomainBounds.legalDocumentLocaleCharacters ||
  BOOKING_PUBLIC_RESERVATION_BOUNDS.documentCodeCharacters !==
    privateDomainBounds.legalDocumentCodeCharacters ||
  BOOKING_PUBLIC_RESERVATION_BOUNDS.versionLabelCharacters !==
    privateDomainBounds.legalDocumentVersionLabelCharacters
) {
  throw new Error(
    'Booking public reservation legal bounds drifted from the platform contract.'
  );
}

// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
const SPECIAL_WISHES_CONTROL =
  // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const ROUTE_SAFE_CODE = /^[a-z][a-z0-9-]*$/u;
const E164 = /^\+[1-9][0-9]{1,14}$/u;
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const DECIMAL_INTEGER = /^(?:0|[1-9][0-9]*)$/u;
const TEXT_ENCODER = new TextEncoder();

type LegalFields = Record<
  BookingPublicReservationLegalFieldPart,
  string | undefined
>;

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

function invalidFields(
  field: string,
  code: BookingPublicReservationFieldErrorCode
): {
  readonly ok: false;
  readonly fields: Readonly<
    Record<string, BookingPublicReservationFieldErrorCode>
  >;
} {
  return Object.freeze({
    ok: false,
    fields: Object.freeze({ [field]: code })
  });
}

function invalid(
  field: string,
  code: BookingPublicReservationFieldErrorCode
): BookingPublicReservationParseResult {
  return invalidFields(field, code);
}

function validText(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value) &&
    TEXT_ENCODER.encode(value).byteLength <= maximum * 4
  );
}

function normalizedText(
  value: unknown,
  maximum: number,
  options: {
    readonly allowEmpty?: boolean;
    readonly specialWishes?: boolean;
  } = {}
): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  if (value === undefined && options.allowEmpty) return {};
  if (value === undefined) return { error: 'required' };
  if (typeof value !== 'string') return { error: 'invalid' };
  const normalized = options.specialWishes
    ? value.normalize('NFC').replace(/\r\n?/gu, '\n').trim()
    : value.normalize('NFC').trim();
  if (!normalized && options.allowEmpty) return {};
  if (!normalized) return { error: 'required' };
  const control = options.specialWishes ? SPECIAL_WISHES_CONTROL : CONTROL;
  if (control.test(normalized)) return { error: 'control-character' };
  if (normalized.length > maximum) return { error: 'out-of-range' };
  return { value: normalized };
}

function localeValue(value: unknown): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  const normalized = normalizedText(
    value,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.localeCharacters
  );
  if (normalized.error || normalized.value === undefined) return normalized;
  return LOCALE.test(normalized.value) ? normalized : { error: 'invalid' };
}

function countValue(
  value: unknown,
  maximum: number,
  minimum = 0,
  required = true
): {
  readonly value?: number;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  if (value === undefined) return { error: 'required' };
  if (typeof value !== 'string') return { error: 'invalid' };
  if (!value && !required) return {};
  if (!DECIMAL_INTEGER.test(value)) return { error: 'invalid' };
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    return { error: 'out-of-range' };
  }
  return { value: parsed };
}

function dateValue(value: unknown): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  if (value === undefined) return { error: 'required' };
  if (typeof value !== 'string') return { error: 'invalid' };
  const match = DATE.exec(value);
  if (!match) return { error: 'invalid' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1_000 || year > 9_999 || month < 1 || month > 12 || day < 1) {
    return { error: 'invalid' };
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ];
  return day <= days ? { value } : { error: 'invalid' };
}

function dateDayNumber(value: string): number {
  const match = DATE.exec(value)!;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Howard Hinnant's civil-date algorithm, using integer arithmetic so this
  // parser has no timezone or DST dependency.
  const adjustedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const dayOfYear =
    Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146_097 + dayOfEra;
}

function emailValue(value: unknown): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  const normalized = normalizedText(
    value,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.emailCharacters
  );
  if (normalized.error || normalized.value === undefined) return normalized;
  if (!EMAIL.test(normalized.value)) return { error: 'invalid' };
  const at = normalized.value.lastIndexOf('@');
  // Domain labels are case-insensitive. Keep the local part unchanged: an
  // email local part may be case-sensitive and the protocol must not guess.
  return {
    value: `${normalized.value.slice(0, at)}@${normalized.value.slice(at + 1).toLowerCase()}`
  };
}

function phoneValue(value: unknown): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  const normalized = normalizedText(
    value,
    BOOKING_PUBLIC_RESERVATION_BOUNDS.phoneCharacters
  );
  if (normalized.error || normalized.value === undefined) return normalized;
  return E164.test(normalized.value) ? normalized : { error: 'invalid' };
}

function countryValue(value: unknown): {
  readonly value?: string;
  readonly error?: BookingPublicReservationFieldErrorCode;
} {
  const normalized = normalizedText(value, 2);
  if (normalized.error || normalized.value === undefined) return normalized;
  const country = normalized.value.toUpperCase();
  return /^[A-Z]{2}$/u.test(country)
    ? { value: country }
    : { error: 'invalid' };
}

function validPolicy(value: unknown): value is BookingPublicReservationPolicy {
  if (
    !plain(value) ||
    !exact(value, ['policyVersion', 'requiredLegalDocuments']) ||
    !validText(value.policyVersion, 64) ||
    !Array.isArray(value.requiredLegalDocuments) ||
    value.requiredLegalDocuments.length !==
      BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.length
  ) {
    return false;
  }
  const seen = new Set<string>();
  return (
    value.requiredLegalDocuments.every(
      (
        document
      ): document is BookingPublicReservationLegalDocumentRequirement => {
        if (
          !plain(document) ||
          !exact(document, [
            'requirementCode',
            'documentCode',
            'versionLabel',
            'locale',
            'kind'
          ]) ||
          !BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.includes(
            document.requirementCode as BookingPublicReservationLegalRequirement
          ) ||
          seen.has(document.requirementCode as string) ||
          !validText(
            document.documentCode,
            BOOKING_PUBLIC_RESERVATION_BOUNDS.documentCodeCharacters
          ) ||
          !ROUTE_SAFE_CODE.test(document.documentCode as string) ||
          !validText(
            document.versionLabel,
            BOOKING_PUBLIC_RESERVATION_BOUNDS.versionLabelCharacters
          ) ||
          !localeValue(document.locale).value ||
          (document.kind !== 'presented' && document.kind !== 'acknowledged')
        ) {
          return false;
        }
        // Phase 5A has one explicit contractual checkbox (terms) and one exact
        // presentation receipt (privacy). Any other mapping is configuration
        // drift, not a reason to weaken the public legal boundary.
        if (
          (document.requirementCode === 'terms' &&
            document.kind !== 'acknowledged') ||
          (document.requirementCode === 'privacy' &&
            document.kind !== 'presented')
        )
          return false;
        seen.add(document.requirementCode as string);
        return true;
      }
    ) &&
    BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.every((code) =>
      seen.has(code)
    )
  );
}

function legalFieldParts(): LegalFields {
  return {
    document_code: undefined,
    version_label: undefined,
    locale: undefined,
    evidence: undefined
  };
}

function legalFieldName(
  requirement: BookingPublicReservationLegalRequirement,
  part: BookingPublicReservationLegalFieldPart
): string {
  return `${BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix}${requirement}.${part}`;
}

/**
 * Parse only the ordered domain entries returned by the public-protocol guard.
 * Transport fields are not accepted here and therefore cannot enter the
 * normalized DTO or its callback seam.
 */
export function parseBookingPublicReservationForm(
  entries: readonly PublicProtocolFormEntry[],
  policy: BookingPublicReservationPolicy
): BookingPublicReservationParseResult {
  if (!Array.isArray(entries) || !validPolicy(policy))
    return invalid('form', 'invalid');

  const values = new Map<string, string>();
  const legal = new Map<
    BookingPublicReservationLegalRequirement,
    LegalFields
  >();
  const knownFields = new Set<string>([
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locale,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.arrival,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.departure,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.adults,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.children,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.pets,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.givenName,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.familyName,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.email,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.phone,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.streetAddress,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.postalCode,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locality,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.region,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.countryCode,
    BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.specialWishes
  ]);
  for (const requirement of BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS) {
    for (const part of BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS) {
      knownFields.add(legalFieldName(requirement, part));
    }
  }

  for (const entry of entries) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.name !== 'string' ||
      typeof entry.value !== 'string'
    ) {
      return invalid('form', 'invalid');
    }
    if (!validText(entry.name, 128) || CONTROL.test(entry.name))
      return invalid('form', 'invalid');
    if (
      entry.name.startsWith(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix)
    ) {
      if (!knownFields.has(entry.name)) return invalid('form', 'unknown-field');
      const remainder = entry.name.slice(
        BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix.length
      );
      const separator = remainder.lastIndexOf('.');
      const requirement = remainder.slice(
        0,
        separator
      ) as BookingPublicReservationLegalRequirement;
      const part = remainder.slice(
        separator + 1
      ) as BookingPublicReservationLegalFieldPart;
      if (
        !BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.includes(requirement) ||
        !BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.includes(part)
      ) {
        return invalid('form', 'unknown-field');
      }
      const fields = legal.get(requirement) ?? legalFieldParts();
      if (fields[part] !== undefined) return invalid(entry.name, 'duplicate');
      fields[part] = entry.value;
      legal.set(requirement, fields);
      continue;
    }
    if (!knownFields.has(entry.name)) return invalid('form', 'unknown-field');
    if (values.has(entry.name)) return invalid(entry.name, 'duplicate');
    values.set(entry.name, entry.value);
  }

  const field = BOOKING_PUBLIC_RESERVATION_FORM_FIELDS;
  const locale = localeValue(values.get(field.locale));
  if (locale.error || locale.value === undefined)
    return invalid(field.locale, locale.error ?? 'required');
  const arrival = dateValue(values.get(field.arrival));
  if (arrival.error || arrival.value === undefined)
    return invalid(field.arrival, arrival.error ?? 'required');
  const departure = dateValue(values.get(field.departure));
  if (departure.error || departure.value === undefined)
    return invalid(field.departure, departure.error ?? 'required');
  if (dateDayNumber(arrival.value) >= dateDayNumber(departure.value))
    return invalid(field.departure, 'invalid');
  if (
    dateDayNumber(departure.value) - dateDayNumber(arrival.value) >
    BOOKING_PUBLIC_RESERVATION_BOUNDS.maximumNights
  ) {
    return invalid(field.departure, 'out-of-range');
  }

  const adults = countValue(
    values.get(field.adults),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.adults,
    1
  );
  if (adults.error || adults.value === undefined)
    return invalid(field.adults, adults.error ?? 'required');
  const children = countValue(
    values.get(field.children),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.children
  );
  if (children.error || children.value === undefined)
    return invalid(field.children, children.error ?? 'required');
  const pets = countValue(
    values.get(field.pets),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.pets
  );
  if (pets.error || pets.value === undefined)
    return invalid(field.pets, pets.error ?? 'required');
  if (
    adults.value + children.value >
    BOOKING_PUBLIC_RESERVATION_BOUNDS.maximumGuests
  ) {
    return invalid(field.children, 'out-of-range');
  }

  const givenName = normalizedText(
    values.get(field.givenName),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  );
  if (givenName.error || givenName.value === undefined)
    return invalid(field.givenName, givenName.error ?? 'required');
  const familyName = normalizedText(
    values.get(field.familyName),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  );
  if (familyName.error || familyName.value === undefined)
    return invalid(field.familyName, familyName.error ?? 'required');
  const email = emailValue(values.get(field.email));
  if (email.error || email.value === undefined)
    return invalid(field.email, email.error ?? 'required');
  const phone = phoneValue(values.get(field.phone));
  if (phone.error || phone.value === undefined)
    return invalid(field.phone, phone.error ?? 'required');
  const streetAddress = normalizedText(
    values.get(field.streetAddress),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.streetAddressCharacters
  );
  if (streetAddress.error || streetAddress.value === undefined)
    return invalid(field.streetAddress, streetAddress.error ?? 'required');
  const postalCode = normalizedText(
    values.get(field.postalCode),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.postalCodeCharacters
  );
  if (postalCode.error || postalCode.value === undefined)
    return invalid(field.postalCode, postalCode.error ?? 'required');
  const locality = normalizedText(
    values.get(field.locality),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.localityCharacters
  );
  if (locality.error || locality.value === undefined)
    return invalid(field.locality, locality.error ?? 'required');
  const region = normalizedText(
    values.get(field.region),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.regionCharacters,
    { allowEmpty: true }
  );
  if (region.error) return invalid(field.region, region.error);
  const countryCode = countryValue(values.get(field.countryCode));
  if (countryCode.error || countryCode.value === undefined)
    return invalid(field.countryCode, countryCode.error ?? 'required');
  const specialWishes = normalizedText(
    values.get(field.specialWishes),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesCharacters,
    { allowEmpty: true, specialWishes: true }
  );
  if (specialWishes.error)
    return invalid(field.specialWishes, specialWishes.error);
  if (
    specialWishes.value !== undefined &&
    TEXT_ENCODER.encode(specialWishes.value).byteLength >
      BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesBytes
  ) {
    return invalid(field.specialWishes, 'out-of-range');
  }

  const legalDocuments: BookingPublicReservationLegalDocument[] = [];
  for (const requirement of policy.requiredLegalDocuments) {
    const fields = legal.get(requirement.requirementCode);
    if (!fields)
      return invalid(
        legalFieldName(requirement.requirementCode, 'evidence'),
        'required'
      );
    for (const part of BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS) {
      if (!fields[part])
        return invalid(
          legalFieldName(requirement.requirementCode, part),
          'required'
        );
    }
    if (fields.document_code !== requirement.documentCode) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'document_code'),
        'mismatch'
      );
    }
    if (fields.version_label !== requirement.versionLabel) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'version_label'),
        'mismatch'
      );
    }
    if (
      fields.locale !== requirement.locale ||
      fields.locale !== locale.value
    ) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'locale'),
        'mismatch'
      );
    }
    if (fields.evidence !== requirement.kind) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'evidence'),
        'mismatch'
      );
    }
    const document: BookingPublicReservationLegalDocument = {
      requirementCode: requirement.requirementCode,
      documentCode: fields.document_code,
      versionLabel: fields.version_label,
      locale: fields.locale,
      kind: requirement.kind
    };
    legalDocuments.push(document);
  }

  const address: BookingPublicReservationAddress = {
    streetAddress: streetAddress.value,
    postalCode: postalCode.value,
    locality: locality.value,
    ...(region.value !== undefined ? { region: region.value } : {}),
    countryCode: countryCode.value
  };
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      locale: locale.value,
      arrival: arrival.value,
      departure: departure.value,
      adults: adults.value,
      children: children.value,
      pets: pets.value,
      givenName: givenName.value,
      familyName: familyName.value,
      email: email.value,
      phone: phone.value,
      address: Object.freeze(address),
      ...(specialWishes.value !== undefined
        ? { specialWishes: specialWishes.value }
        : {}),
      legalDocuments: Object.freeze(
        legalDocuments.map((document) => Object.freeze(document))
      )
    })
  });
}

interface StrictCollectedForm {
  readonly values: ReadonlyMap<string, string>;
  readonly legal: ReadonlyMap<
    BookingPublicReservationLegalRequirement,
    LegalFields
  >;
}

type StrictCollectedFormResult =
  | { readonly ok: true; readonly value: StrictCollectedForm }
  | {
      readonly ok: false;
      readonly result: {
        readonly ok: false;
        readonly fields: Readonly<
          Record<string, BookingPublicReservationFieldErrorCode>
        >;
      };
    };

/**
 * Collect a closed browser form without permitting transport fields, duplicate
 * names, inherited objects, or extra properties on an entry. The existing
 * one-shot parser intentionally remains separate for compatibility; the
 * Phase 5C parsers use this stricter collection path.
 */
function collectStrictFormEntries(
  entries: readonly PublicProtocolFormEntry[],
  knownFields: ReadonlySet<string>,
  legalFields: boolean
): StrictCollectedFormResult {
  if (!Array.isArray(entries))
    return { ok: false, result: invalidFields('form', 'invalid') };
  const values = new Map<string, string>();
  const legal = new Map<
    BookingPublicReservationLegalRequirement,
    LegalFields
  >();
  for (const entry of entries) {
    if (
      !plain(entry) ||
      !exact(entry, ['name', 'value']) ||
      typeof entry.name !== 'string' ||
      typeof entry.value !== 'string'
    ) {
      return { ok: false, result: invalidFields('form', 'invalid') };
    }
    if (!validText(entry.name, 128) || CONTROL.test(entry.name)) {
      return { ok: false, result: invalidFields('form', 'invalid') };
    }
    if (
      entry.name.startsWith(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix)
    ) {
      if (!legalFields || !knownFields.has(entry.name)) {
        return { ok: false, result: invalidFields('form', 'unknown-field') };
      }
      const remainder = entry.name.slice(
        BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix.length
      );
      const separator = remainder.lastIndexOf('.');
      const requirement = remainder.slice(
        0,
        separator
      ) as BookingPublicReservationLegalRequirement;
      const part = remainder.slice(
        separator + 1
      ) as BookingPublicReservationLegalFieldPart;
      if (
        !BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS.includes(requirement) ||
        !BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS.includes(part)
      ) {
        return { ok: false, result: invalidFields('form', 'unknown-field') };
      }
      const fields = legal.get(requirement) ?? legalFieldParts();
      if (fields[part] !== undefined) {
        return { ok: false, result: invalidFields(entry.name, 'duplicate') };
      }
      fields[part] = entry.value;
      legal.set(requirement, fields);
      continue;
    }
    if (!knownFields.has(entry.name)) {
      return { ok: false, result: invalidFields('form', 'unknown-field') };
    }
    if (values.has(entry.name)) {
      return { ok: false, result: invalidFields(entry.name, 'duplicate') };
    }
    values.set(entry.name, entry.value);
  }
  return {
    ok: true,
    value: Object.freeze({
      values,
      legal
    })
  };
}

/** Parse only the six stay facts accepted by the Phase 5C offer operation. */
export function parseBookingPublicReservationOfferForm(
  entries: readonly PublicProtocolFormEntry[]
): BookingPublicReservationOfferParseResult {
  const field = BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS;
  const collected = collectStrictFormEntries(
    entries,
    new Set(Object.values(field)),
    false
  );
  if (!collected.ok) return collected.result;
  const { values } = collected.value;
  const locale = localeValue(values.get(field.locale));
  if (locale.error || locale.value === undefined)
    return invalid(field.locale, locale.error ?? 'required');
  const arrival = dateValue(values.get(field.arrival));
  if (arrival.error || arrival.value === undefined)
    return invalid(field.arrival, arrival.error ?? 'required');
  const departure = dateValue(values.get(field.departure));
  if (departure.error || departure.value === undefined)
    return invalid(field.departure, departure.error ?? 'required');
  if (dateDayNumber(arrival.value) >= dateDayNumber(departure.value)) {
    return invalid(field.departure, 'invalid');
  }
  if (
    dateDayNumber(departure.value) - dateDayNumber(arrival.value) >
    BOOKING_PUBLIC_RESERVATION_BOUNDS.maximumNights
  ) {
    return invalid(field.departure, 'out-of-range');
  }
  const adults = countValue(
    values.get(field.adults),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.adults,
    1
  );
  if (adults.error || adults.value === undefined)
    return invalid(field.adults, adults.error ?? 'required');
  const children = countValue(
    values.get(field.children),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.children
  );
  if (children.error || children.value === undefined)
    return invalid(field.children, children.error ?? 'required');
  const pets = countValue(
    values.get(field.pets),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.pets
  );
  if (pets.error || pets.value === undefined)
    return invalid(field.pets, pets.error ?? 'required');
  if (
    adults.value + children.value >
    BOOKING_PUBLIC_RESERVATION_BOUNDS.maximumGuests
  ) {
    return invalid(field.children, 'out-of-range');
  }
  const value: BookingPublicReservationOfferIntent = {
    locale: locale.value,
    arrival: arrival.value,
    departure: departure.value,
    adults: adults.value,
    children: children.value,
    pets: pets.value
  };
  return Object.freeze({ ok: true, value: Object.freeze(value) });
}

/** Parse only confirmation details and exact policy-owned legal evidence. */
export function parseBookingPublicReservationConfirmForm(
  entries: readonly PublicProtocolFormEntry[],
  policy: BookingPublicReservationPolicy
): BookingPublicReservationConfirmParseResult {
  if (!validPolicy(policy)) return invalid('form', 'invalid');
  const field = BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS;
  const knownFields = new Set<string>([
    field.locale,
    field.givenName,
    field.familyName,
    field.email,
    field.phone,
    field.streetAddress,
    field.postalCode,
    field.locality,
    field.region,
    field.countryCode,
    field.specialWishes
  ]);
  for (const requirement of BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS) {
    for (const part of BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS) {
      knownFields.add(legalFieldName(requirement, part));
    }
  }
  const collected = collectStrictFormEntries(entries, knownFields, true);
  if (!collected.ok) return collected.result;
  const { values, legal } = collected.value;
  const locale = localeValue(values.get(field.locale));
  if (locale.error || locale.value === undefined)
    return invalid(field.locale, locale.error ?? 'required');
  const givenName = normalizedText(
    values.get(field.givenName),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  );
  if (givenName.error || givenName.value === undefined)
    return invalid(field.givenName, givenName.error ?? 'required');
  const familyName = normalizedText(
    values.get(field.familyName),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.nameCharacters
  );
  if (familyName.error || familyName.value === undefined)
    return invalid(field.familyName, familyName.error ?? 'required');
  const email = emailValue(values.get(field.email));
  if (email.error || email.value === undefined)
    return invalid(field.email, email.error ?? 'required');
  const phone = phoneValue(values.get(field.phone));
  if (phone.error || phone.value === undefined)
    return invalid(field.phone, phone.error ?? 'required');
  const streetAddress = normalizedText(
    values.get(field.streetAddress),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.streetAddressCharacters
  );
  if (streetAddress.error || streetAddress.value === undefined)
    return invalid(field.streetAddress, streetAddress.error ?? 'required');
  const postalCode = normalizedText(
    values.get(field.postalCode),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.postalCodeCharacters
  );
  if (postalCode.error || postalCode.value === undefined)
    return invalid(field.postalCode, postalCode.error ?? 'required');
  const locality = normalizedText(
    values.get(field.locality),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.localityCharacters
  );
  if (locality.error || locality.value === undefined)
    return invalid(field.locality, locality.error ?? 'required');
  const region = normalizedText(
    values.get(field.region),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.regionCharacters,
    { allowEmpty: true }
  );
  if (region.error) return invalid(field.region, region.error);
  const countryCode = countryValue(values.get(field.countryCode));
  if (countryCode.error || countryCode.value === undefined)
    return invalid(field.countryCode, countryCode.error ?? 'required');
  const specialWishes = normalizedText(
    values.get(field.specialWishes),
    BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesCharacters,
    { allowEmpty: true, specialWishes: true }
  );
  if (specialWishes.error)
    return invalid(field.specialWishes, specialWishes.error);
  if (
    specialWishes.value !== undefined &&
    TEXT_ENCODER.encode(specialWishes.value).byteLength >
      BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesBytes
  ) {
    return invalid(field.specialWishes, 'out-of-range');
  }

  const legalDocuments: BookingPublicReservationLegalDocument[] = [];
  for (const requirement of policy.requiredLegalDocuments) {
    const fields = legal.get(requirement.requirementCode);
    if (!fields)
      return invalid(
        legalFieldName(requirement.requirementCode, 'evidence'),
        'required'
      );
    for (const part of BOOKING_PUBLIC_RESERVATION_LEGAL_FIELD_PARTS) {
      if (!fields[part])
        return invalid(
          legalFieldName(requirement.requirementCode, part),
          'required'
        );
    }
    if (fields.document_code !== requirement.documentCode) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'document_code'),
        'mismatch'
      );
    }
    if (fields.version_label !== requirement.versionLabel) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'version_label'),
        'mismatch'
      );
    }
    if (
      fields.locale !== requirement.locale ||
      fields.locale !== locale.value
    ) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'locale'),
        'mismatch'
      );
    }
    if (fields.evidence !== requirement.kind) {
      return invalid(
        legalFieldName(requirement.requirementCode, 'evidence'),
        'mismatch'
      );
    }
    legalDocuments.push({
      requirementCode: requirement.requirementCode,
      documentCode: fields.document_code,
      versionLabel: fields.version_label,
      locale: fields.locale,
      kind: requirement.kind
    });
  }
  const address: BookingPublicReservationAddress = {
    streetAddress: streetAddress.value,
    postalCode: postalCode.value,
    locality: locality.value,
    ...(region.value !== undefined ? { region: region.value } : {}),
    countryCode: countryCode.value
  };
  const value: BookingPublicReservationConfirmIntent = {
    locale: locale.value,
    givenName: givenName.value,
    familyName: familyName.value,
    email: email.value,
    phone: phone.value,
    address: Object.freeze(address),
    ...(specialWishes.value !== undefined
      ? { specialWishes: specialWishes.value }
      : {}),
    legalDocuments: Object.freeze(
      legalDocuments.map((document) => Object.freeze(document))
    )
  };
  return Object.freeze({ ok: true, value: Object.freeze(value) });
}

function deeplyFrozen(value: unknown, seen = new WeakSet<object>()): boolean {
  if (!value || typeof value !== 'object') return true;
  if (seen.has(value)) return true;
  if (!Object.isFrozen(value)) return false;
  seen.add(value);
  return Object.values(value as Record<string, unknown>).every((child) =>
    deeplyFrozen(child, seen)
  );
}

export type BookingPublicReservationNoPaymentEligibility =
  | { readonly ok: true; readonly paymentMode: 'none' }
  | {
      readonly ok: false;
      readonly code: 'invalid-policy' | 'payment-required';
    };

/**
 * Pure gate for Phase 5A. It validates an immutable policy snapshot and does
 * no database work. `full`/`deposit` are not public choices; a policy that
 * requires either is rejected before any confirmation can be attempted.
 */
export function evaluateBookingPublicReservationNoPaymentEligibility(
  policy: unknown
): BookingPublicReservationNoPaymentEligibility {
  if (!isBookingReservationPolicySnapshot(policy) || !deeplyFrozen(policy)) {
    return Object.freeze({ ok: false, code: 'invalid-policy' });
  }
  return policy.deposit.mode === 'none'
    ? Object.freeze({ ok: true, paymentMode: 'none' as const })
    : Object.freeze({ ok: false, code: 'payment-required' as const });
}

/** Boolean convenience for installations that already handle the failure code. */
export function isBookingPublicReservationNoPaymentEligible(
  policy: unknown
): boolean {
  return evaluateBookingPublicReservationNoPaymentEligibility(policy).ok;
}

/**
 * Retain the neutral type import in generated declaration output for consumers
 * that use the legal-receipt capability next to this parser. No receipt is
 * accepted from the browser and no provider is imported here.
 */
export type BookingPublicReservationLegalReceiptInput = Pick<
  LegalReceiptSnapshot,
  'documentCode' | 'versionLabel' | 'locale' | 'kind'
>;

// Keep the server-side policy type discoverable without widening the parser's
// accepted contract to the mutable/internal reservation-policy implementation.
export type { BookingReservationPolicySnapshot };
