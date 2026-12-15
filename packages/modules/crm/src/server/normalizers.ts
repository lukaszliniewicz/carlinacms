import { randomUUID } from 'node:crypto';
import { domainToASCII } from 'node:url';
import {
  getCountries,
  parsePhoneNumberFromString,
  type CountryCode
} from 'libphonenumber-js/max';
import {
  privateDomainBounds,
  type FindPartyCandidatesRequest,
  type PartyAddressSnapshot,
  type PartyContactPointSnapshot,
  type PartyNameSnapshot,
  type UpsertPartyBySourceKeyRequest
} from '@carlinacms/core/private-domain-capabilities';
import type {
  CrmLookupProtector,
  CrmNormalizedAddress,
  CrmNormalizedContactPoint,
  CrmNormalizedName,
  CrmNormalizedPartySnapshot,
  CrmProtectedLookup
} from './contracts';

const MAX_LOOKUP_KEY = 191;
const MAX_ACTIVE_LOOKUP_KEYS = 4;
// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;
const EMAIL_ATOM = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/u;
const EMAIL_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;
export const CORRELATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;

export class CrmInputError extends Error {
  readonly code = 'invalid-input' as const;

  constructor(message = 'Invalid CRM input.') {
    super(message);
    this.name = 'CrmInputError';
  }
}

export class CrmProtectorError extends Error {
  constructor(message = 'The configured CRM lookup protector failed.') {
    super(message);
    this.name = 'CrmProtectorError';
  }
}

const supportedPhoneCountries = new Set<string>(getCountries());

/**
 * Parse installation configuration without leaking libphonenumber-js types
 * or validation responsibility into every CarlinaCMS implementation.
 */
export function parseCrmPhoneCountryCode(value: unknown): CountryCode {
  if (
    typeof value !== 'string' ||
    !/^[A-Z]{2}$/u.test(value) ||
    !supportedPhoneCountries.has(value)
  ) {
    throw new CrmInputError(
      'Default phone country must be a supported uppercase country code.'
    );
  }
  return value as CountryCode;
}

function characterLength(value: string): number {
  return Array.from(value).length;
}

function normalizedText(
  value: unknown,
  field: string,
  max: number,
  options: { required?: boolean; collapseWhitespace?: boolean } = {}
): string | undefined {
  if (value === undefined || value === null) {
    if (options.required) throw new CrmInputError(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== 'string')
    throw new CrmInputError(`${field} must be text.`);
  const normalized = value.normalize('NFC').trim();
  const result = options.collapseWhitespace
    ? normalized.replace(/\s+/gu, ' ')
    : normalized;
  if (!result) {
    if (options.required) throw new CrmInputError(`${field} is required.`);
    return undefined;
  }
  if (CONTROL_CHARACTERS.test(result)) {
    throw new CrmInputError(`${field} contains control characters.`);
  }
  if (characterLength(result) > max) {
    throw new CrmInputError(`${field} exceeds its maximum length.`);
  }
  return result;
}

function optionalField(
  value: unknown,
  field: string,
  max: number
): string | undefined {
  return normalizedText(value, field, max, { collapseWhitespace: true });
}

export function requireOpaqueToken(
  value: unknown,
  field: string,
  max: number
): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim() !== value
  ) {
    throw new CrmInputError(
      `${field} must be a nonblank, already-trimmed token.`
    );
  }
  if (CONTROL_CHARACTERS.test(value) || characterLength(value) > max) {
    throw new CrmInputError(
      `${field} is invalid or exceeds its maximum length.`
    );
  }
  return value;
}

function positiveInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new CrmInputError(`${field} must be a positive integer.`);
  }
  return Number(value);
}

function validateProtectedLookup(
  value: CrmProtectedLookup
): CrmProtectedLookup {
  if (!value || typeof value !== 'object') {
    throw new CrmInputError('The lookup protector returned invalid material.');
  }
  const currentKey = requireOpaqueToken(
    value.currentKey,
    'lookup key',
    MAX_LOOKUP_KEY
  );
  if (
    !Array.isArray(value.activeKeys) ||
    value.activeKeys.length < 1 ||
    value.activeKeys.length > MAX_ACTIVE_LOOKUP_KEYS
  ) {
    throw new CrmInputError(
      'The lookup protector returned an invalid active-key set.'
    );
  }
  const activeKeys = value.activeKeys.map((key) =>
    requireOpaqueToken(key, 'active lookup key', MAX_LOOKUP_KEY)
  );
  if (
    !activeKeys.includes(currentKey) ||
    new Set(activeKeys).size !== activeKeys.length
  ) {
    throw new CrmInputError(
      'The lookup protector active-key set must include distinct current material.'
    );
  }
  return Object.freeze({ currentKey, activeKeys: Object.freeze(activeKeys) });
}

/** Stable, component-preserving material for address lookup protection. */
export function addressLookupMaterial(
  components: readonly (string | undefined)[]
): string {
  return JSON.stringify(components);
}

export interface CrmContactOrderValue {
  readonly kind: 'email' | 'phone';
  readonly value: string;
  readonly preferred: boolean;
  readonly verified: boolean;
  readonly id?: string;
}

export function compareStableText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Preferred-first, locale-independent contact order shared by all projections. */
export function compareContactOrder(
  left: CrmContactOrderValue,
  right: CrmContactOrderValue
): number {
  return (
    Number(right.preferred) - Number(left.preferred) ||
    compareStableText(
      `${left.kind}\u0000${left.value}\u0000${Number(left.verified)}`,
      `${right.kind}\u0000${right.value}\u0000${Number(right.verified)}`
    ) ||
    compareStableText(left.id ?? '', right.id ?? '')
  );
}

export function requireCorrelationId(value: unknown): string {
  if (typeof value !== 'string' || !CORRELATION_ID_PATTERN.test(value)) {
    throw new CrmInputError('Correlation id must be a non-secret identifier.');
  }
  return value;
}

export function safeCorrelationId(value: unknown): string {
  return typeof value === 'string' && CORRELATION_ID_PATTERN.test(value)
    ? value
    : '';
}

export interface CrmContactLookupIdentity {
  readonly kind: 'email' | 'phone';
  readonly canonicalValue: string;
  readonly lookup: Pick<CrmProtectedLookup, 'currentKey'>;
}

export function validateDistinctContactIdentities(
  contacts: readonly CrmContactLookupIdentity[]
): void {
  const canonicalValues = new Set<string>();
  const lookupValues = new Map<string, string>();
  for (const contact of contacts) {
    const canonicalKey = `${contact.kind}:${contact.canonicalValue}`;
    if (canonicalValues.has(canonicalKey)) {
      throw new CrmInputError(
        'The snapshot contains duplicate contact identity.'
      );
    }
    canonicalValues.add(canonicalKey);
    const lookupKey = `${contact.kind}:${contact.lookup.currentKey}`;
    const previousCanonical = lookupValues.get(lookupKey);
    if (
      previousCanonical !== undefined &&
      previousCanonical !== contact.canonicalValue
    ) {
      throw new CrmProtectorError();
    }
    lookupValues.set(lookupKey, contact.canonicalValue);
  }
}

export async function protectLookup(
  protector: CrmLookupProtector,
  namespace: Parameters<CrmLookupProtector['protect']>[0]['namespace'],
  value: string
): Promise<CrmProtectedLookup> {
  try {
    return validateProtectedLookup(
      await protector.protect({ namespace, value })
    );
  } catch (failure) {
    if (failure instanceof CrmProtectorError) throw failure;
    throw new CrmProtectorError();
  }
}

export function normalizeEmail(value: unknown): {
  display: string;
  canonical: string;
} {
  const display = normalizedText(value, 'email', 500);
  if (!display || CONTROL_CHARACTERS.test(display)) {
    throw new CrmInputError('Email must be a supported address.');
  }
  const at = display.lastIndexOf('@');
  if (at < 1 || at !== display.indexOf('@') || at === display.length - 1) {
    throw new CrmInputError(
      'Email must contain one local part and one domain.'
    );
  }
  const local = display.slice(0, at);
  const domain = display.slice(at + 1);
  if (/[\u0080-\uffff]/u.test(local)) {
    throw new CrmInputError(
      'Internationalized email local parts are not supported.'
    );
  }
  if (
    characterLength(local) > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..')
  ) {
    throw new CrmInputError('Email local part is invalid.');
  }
  if (!local.split('.').every((part) => EMAIL_ATOM.test(part))) {
    throw new CrmInputError('Email local part is invalid.');
  }
  const asciiDomain = domainToASCII(domain);
  if (
    !asciiDomain ||
    characterLength(asciiDomain) > 253 ||
    asciiDomain.includes('..')
  ) {
    throw new CrmInputError('Email domain is invalid.');
  }
  const labels = asciiDomain.split('.');
  if (labels.length < 2 || !labels.every((label) => EMAIL_LABEL.test(label))) {
    throw new CrmInputError('Email domain is invalid.');
  }
  return { display, canonical: `${local}@${asciiDomain.toLowerCase()}` };
}

export function normalizePhone(
  value: unknown,
  defaultCountry?: CountryCode
): { display: string; canonical: string } {
  const display = normalizedText(value, 'phone', 500);
  if (!display) throw new CrmInputError('Phone is required.');
  if (/[x;]/iu.test(display) || /\bext(?:ension)?\.?\s*\d+/iu.test(display)) {
    throw new CrmInputError(
      'Phone extensions are not supported in CRM identity material.'
    );
  }
  if (!display.startsWith('+') && !defaultCountry) {
    throw new CrmInputError(
      'A default country is required for national phone numbers.'
    );
  }
  const parsed = parsePhoneNumberFromString(display, {
    defaultCountry,
    extract: false
  });
  if (!parsed || parsed.ext || !parsed.isPossible() || !parsed.isValid()) {
    throw new CrmInputError('Phone must be a valid E.164 number.');
  }
  return { display, canonical: parsed.number };
}

export function normalizeName(
  value: PartyNameSnapshot,
  index: number
): CrmNormalizedName {
  if (!value || typeof value !== 'object')
    throw new CrmInputError('Name is invalid.');
  const name: CrmNormalizedName = {
    given: optionalField(value.given, 'given name', 120),
    family: optionalField(value.family, 'family name', 120),
    organization: optionalField(value.organization, 'organization name', 180),
    display: optionalField(value.display, 'display name', 240),
    purpose: 'display',
    preferred: index === 0,
    sortOrder: index
  };
  if (!name.given && !name.family && !name.organization && !name.display) {
    throw new CrmInputError('Each name must contain a nonblank field.');
  }
  return name;
}

export function normalizeAddress(
  value: PartyAddressSnapshot,
  index: number
): Omit<CrmNormalizedAddress, 'lookup'> {
  if (!value || typeof value !== 'object')
    throw new CrmInputError('Address is invalid.');
  const countryCode = requireOpaqueToken(value.countryCode, 'country code', 2);
  if (!/^[A-Z]{2}$/u.test(countryCode)) {
    throw new CrmInputError(
      'Country code must be two uppercase ASCII letters.'
    );
  }
  const normalized = {
    line1: normalizedText(value.street, 'street', 255, {
      required: true,
      collapseWhitespace: true
    })!,
    line2: undefined,
    locality: optionalField(value.locality, 'locality', 120),
    region: optionalField(value.region, 'region', 120),
    postalCode: optionalField(value.postalCode, 'postal code', 32),
    countryCode,
    role: 'other' as const,
    label: optionalField(value.label, 'address label', 120),
    preferred: index === 0,
    sortOrder: index
  };
  return {
    ...normalized,
    canonicalValue: addressLookupMaterial([
      normalized.line1,
      normalized.line2,
      normalized.locality,
      normalized.region,
      normalized.postalCode,
      normalized.countryCode
    ])
  };
}

export function normalizeContact(
  value: PartyContactPointSnapshot,
  defaultPhoneCountry?: CountryCode,
  index = 0
): Omit<CrmNormalizedContactPoint, 'lookup'> {
  if (
    !value ||
    typeof value !== 'object' ||
    (value.kind !== 'email' && value.kind !== 'phone')
  ) {
    throw new CrmInputError('Contact point kind is invalid.');
  }
  if (value.verified !== undefined && typeof value.verified !== 'boolean') {
    throw new CrmInputError('Contact point verification state is invalid.');
  }
  const normalized =
    value.kind === 'email'
      ? normalizeEmail(value.value)
      : normalizePhone(value.value, defaultPhoneCountry);
  return {
    kind: value.kind,
    value: normalized.display,
    canonicalValue: normalized.canonical,
    label: undefined,
    preferred: index === 0,
    verified: value.verified ?? false
  };
}

function validateCollection<T>(
  value: readonly T[] | undefined,
  field: string,
  max: number
): readonly T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    throw new CrmInputError(`${field} must be an array.`);
  if (value.length > max)
    throw new CrmInputError(`${field} exceeds its maximum size.`);
  return value;
}

function validateRequiredCollection<T>(
  value: readonly T[] | undefined,
  field: string,
  max: number
): readonly T[] {
  if (value === undefined)
    throw new CrmInputError(`${field} must be an array.`);
  return validateCollection(value, field, max);
}

export async function normalizePartySnapshot(
  request: UpsertPartyBySourceKeyRequest,
  protector: CrmLookupProtector,
  defaultPhoneCountry?: CountryCode,
  auditCorrelationId: string = randomUUID()
): Promise<CrmNormalizedPartySnapshot> {
  if (!request || typeof request !== 'object')
    throw new CrmInputError('Party request is invalid.');
  if (request.kind !== 'person' && request.kind !== 'organization') {
    throw new CrmInputError('Party kind is invalid.');
  }
  const names = validateRequiredCollection(
    request.names,
    'names',
    privateDomainBounds.partyNames
  ).map((item, index) => normalizeName(item, index));
  const rawContacts = validateRequiredCollection(
    request.contactPoints,
    'contact points',
    privateDomainBounds.contactPoints
  );
  const contacts = await Promise.all(
    rawContacts.map(async (item, index) => {
      const normalized = normalizeContact(item, defaultPhoneCountry, index);
      return {
        ...normalized,
        lookup: await protectLookup(
          protector,
          normalized.kind === 'email' ? 'contact-email' : 'contact-phone',
          normalized.canonicalValue
        )
      };
    })
  );
  validateDistinctContactIdentities(contacts);
  contacts.sort(compareContactOrder);
  const rawAddresses = validateRequiredCollection(
    request.addresses,
    'addresses',
    privateDomainBounds.addresses
  );
  const addresses = await Promise.all(
    rawAddresses.map(async (item, index) => {
      const normalized = normalizeAddress(item, index);
      return {
        ...normalized,
        lookup: await protectLookup(
          protector,
          'address',
          normalized.canonicalValue
        )
      };
    })
  );
  const addressCanonicalValues = new Set<string>();
  const addressLookupValues = new Map<string, string>();
  for (const address of addresses) {
    if (addressCanonicalValues.has(address.canonicalValue)) {
      throw new CrmInputError(
        'The snapshot contains duplicate address identity.'
      );
    }
    addressCanonicalValues.add(address.canonicalValue);
    const previousCanonical = addressLookupValues.get(
      address.lookup.currentKey
    );
    if (
      previousCanonical !== undefined &&
      previousCanonical !== address.canonicalValue
    ) {
      throw new CrmProtectorError();
    }
    addressLookupValues.set(address.lookup.currentKey, address.canonicalValue);
  }
  const expectedVersion =
    request.expectedVersion === undefined
      ? undefined
      : positiveInteger(request.expectedVersion, 'expectedVersion');
  return {
    kind: request.kind,
    names,
    contactPoints: contacts,
    addresses,
    source: requireOpaqueToken(
      request.source,
      'source',
      privateDomainBounds.sourceCharacters
    ),
    sourceKey: requireOpaqueToken(
      request.sourceKey,
      'sourceKey',
      privateDomainBounds.sourceKeyCharacters
    ),
    correlationId: requireCorrelationId(request.correlationId),
    auditCorrelationId: requireCorrelationId(auditCorrelationId),
    expectedVersion
  };
}

export function validateCandidateRequest(
  request: FindPartyCandidatesRequest
): void {
  if (!request || typeof request !== 'object')
    throw new CrmInputError('Candidate request is invalid.');
  if (
    request.kind !== undefined &&
    request.kind !== 'person' &&
    request.kind !== 'organization'
  ) {
    throw new CrmInputError('Party kind is invalid.');
  }
  if (
    !Number.isInteger(request.limit) ||
    request.limit < 1 ||
    request.limit > privateDomainBounds.candidateResults
  ) {
    throw new CrmInputError('Candidate limit is outside the published bound.');
  }
  const names = validateCollection(
    request.names,
    'names',
    privateDomainBounds.partyNames
  );
  const contacts = validateCollection(
    request.contactPoints,
    'contact points',
    privateDomainBounds.contactPoints
  );
  const addresses = validateCollection(
    request.addresses,
    'addresses',
    privateDomainBounds.addresses
  );
  if (names.length > 0 || addresses.length > 0) {
    throw new CrmInputError(
      'Only exact source-key, email, and phone matching is supported.'
    );
  }
  if (contacts.some((contact) => !contact || typeof contact !== 'object')) {
    throw new CrmInputError('Contact point is invalid.');
  }
  requireCorrelationId(request.correlationId);
  if (
    request.provenance !== undefined &&
    (!request.provenance || typeof request.provenance !== 'object')
  ) {
    throw new CrmInputError('Provenance is invalid.');
  }
  if (request.provenance) {
    requireOpaqueToken(
      request.provenance.source,
      'source',
      privateDomainBounds.sourceCharacters
    );
    requireOpaqueToken(
      request.provenance.sourceKey,
      'sourceKey',
      privateDomainBounds.sourceKeyCharacters
    );
  }
}
