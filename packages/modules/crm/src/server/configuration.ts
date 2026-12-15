import { createHmac } from 'node:crypto';
import type { CrmLookupProtector } from './contracts';
import type { CrmPrivacyRectificationFingerprintProtector } from './privacy-contracts';
import { parseCrmPhoneCountryCode } from './normalizers';

const KEY_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const MINIMUM_KEY_BYTES = 32;
const MAXIMUM_KEY_BYTES = 64;
const MAX_LOOKUP_KEYS = 4;
const MAX_ENVIRONMENT_VALUE_LENGTH = 4096;

interface LookupKey {
  readonly id: string;
  readonly secret: Buffer;
}

export interface CrmConfiguration {
  readonly defaultPhoneCountry: ReturnType<typeof parseCrmPhoneCountryCode>;
  readonly lookupProtector: CrmLookupProtector;
  readonly rectificationFingerprintProtector: CrmPrivacyRectificationFingerprintProtector;
}

function configurationError(message: string): never {
  throw new Error(`CRM configuration is invalid: ${message}`);
}

function required(
  source: Readonly<Record<string, string | undefined>>,
  name: string
): string {
  const value = source[name];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_ENVIRONMENT_VALUE_LENGTH ||
    value.trim() !== value
  ) {
    configurationError(`${name} must be configured.`);
  }
  return value;
}

function decodeKey(value: unknown, name: string): Buffer {
  if (typeof value !== 'string' || !BASE64URL.test(value)) {
    configurationError(`${name} must be unpadded base64url.`);
  }
  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length < MINIMUM_KEY_BYTES ||
    decoded.length > MAXIMUM_KEY_BYTES ||
    decoded.toString('base64url') !== value
  ) {
    configurationError(
      `${name} must encode ${MINIMUM_KEY_BYTES}-${MAXIMUM_KEY_BYTES} random bytes.`
    );
  }
  return decoded;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseLookupKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly LookupKey[] {
  const raw = required(source, 'CRM_LOOKUP_KEYS_JSON');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    configurationError('CRM_LOOKUP_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_LOOKUP_KEYS
  ) {
    configurationError(
      `CRM_LOOKUP_KEYS_JSON must contain between one and ${MAX_LOOKUP_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      Object.keys(entry).length !== 2 ||
      !Object.hasOwn(entry, 'id') ||
      !Object.hasOwn(entry, 'key') ||
      typeof entry.id !== 'string' ||
      !KEY_ID.test(entry.id)
    ) {
      configurationError(`CRM_LOOKUP_KEYS_JSON entry ${index + 1} is invalid.`);
    }
    return {
      id: entry.id,
      secret: decodeKey(entry.key, `CRM_LOOKUP_KEYS_JSON entry ${index + 1}`)
    };
  });
  if (new Set(keys.map((key) => key.id)).size !== keys.length) {
    configurationError('CRM_LOOKUP_KEYS_JSON key ids must be unique.');
  }
  if (
    keys.some((key, index) =>
      keys
        .slice(index + 1)
        .some((candidate) => key.secret.equals(candidate.secret))
    )
  ) {
    configurationError(
      'CRM_LOOKUP_KEYS_JSON lookup key material must be unique.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'CRM_LOOKUP_ACTIVE_KEY_ID must identify a configured lookup key.'
    );
  }
  return keys;
}

function protectedLookup(
  activeKeyId: string,
  keys: readonly LookupKey[]
): CrmLookupProtector {
  const active = keys.find((key) => key.id === activeKeyId);
  if (!active)
    configurationError(
      'CRM_LOOKUP_ACTIVE_KEY_ID must identify a configured lookup key.'
    );
  const protection = (key: LookupKey, namespace: string, value: string) =>
    createHmac('sha256', key.secret)
      .update(
        `carlinacms.crm.lookup.v1\u0000${key.id}\u0000${namespace}\u0000${value}`,
        'utf8'
      )
      .digest('hex');
  const protect: CrmLookupProtector['protect'] = async ({ namespace, value }) =>
    Object.freeze({
      currentKey: protection(active, namespace, value),
      activeKeys: Object.freeze([
        protection(active, namespace, value),
        ...keys
          .filter((key) => key.id !== active.id)
          .map((key) => protection(key, namespace, value))
      ])
    });
  return Object.freeze({ protect });
}

function rectificationProtector(
  key: Buffer
): CrmPrivacyRectificationFingerprintProtector {
  const protect: CrmPrivacyRectificationFingerprintProtector['protect'] =
    async (canonicalRequest) =>
      createHmac('sha256', key)
        .update(
          `carlinacms.crm.privacy.rectification.v1\u0000${canonicalRequest}`,
          'utf8'
        )
        .digest('hex');
  return Object.freeze({ protect });
}

/**
 * Parse the installation's server-only CRM secrets without ever exporting
 * their values. Claimed key material is reported to the composition so one
 * key cannot be reused by another domain.
 */
export function readCrmConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void
): CrmConfiguration {
  const activeKeyId = required(environment, 'CRM_LOOKUP_ACTIVE_KEY_ID');
  if (!KEY_ID.test(activeKeyId)) {
    configurationError('CRM_LOOKUP_ACTIVE_KEY_ID is invalid.');
  }
  const keys = parseLookupKeys(environment, activeKeyId);
  const rectificationKey = decodeKey(
    required(environment, 'CRM_RECTIFICATION_HMAC_KEY'),
    'CRM_RECTIFICATION_HMAC_KEY'
  );
  if (keys.some((key) => key.secret.equals(rectificationKey))) {
    configurationError(
      'CRM_RECTIFICATION_HMAC_KEY must differ from every lookup key.'
    );
  }
  let defaultPhoneCountry: ReturnType<typeof parseCrmPhoneCountryCode>;
  try {
    defaultPhoneCountry = parseCrmPhoneCountryCode(
      required(environment, 'CRM_DEFAULT_PHONE_COUNTRY')
    );
  } catch {
    configurationError(
      'CRM_DEFAULT_PHONE_COUNTRY must be a supported uppercase country code.'
    );
  }
  claimKeys?.(
    'crm.lookup',
    keys.map((key) => key.secret)
  );
  claimKeys?.('crm.rectification', [rectificationKey]);
  return Object.freeze({
    defaultPhoneCountry,
    lookupProtector: protectedLookup(activeKeyId, keys),
    rectificationFingerprintProtector: rectificationProtector(rectificationKey)
  });
}
