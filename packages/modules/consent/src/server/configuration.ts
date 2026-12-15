import { createHmac } from 'node:crypto';
import type { ConsentSubjectTokenProtector } from './contracts';
import type { ConsentCatalogueCode } from '../types';
import {
  createPublicProtocolBoundCsrfProtector,
  type PublicProtocolBoundCsrfProtector,
  type PublicProtocolKeyedProtector,
  type PublicProtocolKeyPurpose
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';

const KEY_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;
const POLICY_CODE = /^[a-z][a-z0-9-]{0,63}$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const MINIMUM_KEY_BYTES = 32;
const MAXIMUM_KEY_BYTES = 64;
const MINIMUM_TOKEN_BYTES = 32;
const MAXIMUM_TOKEN_BYTES = 128;
const MAX_ENVIRONMENT_VALUE_LENGTH = 4096;
const MAX_CSRF_KEYS = 4;
const CONSENT_CSRF_TTL_SECONDS = 60 * 60;
const CONSENT_SUBJECT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

interface SecretKey {
  readonly id: string;
  readonly secret: Buffer;
}
type SubjectTokenKey = SecretKey;

interface ConsentCookieOptions {
  readonly name: string;
  readonly path: '/';
  readonly secure: boolean;
  readonly httpOnly: true;
  readonly sameSite: 'lax';
  readonly maxAge: number;
}

export interface ConsentConfiguration {
  /** Controller-owned policy code; the module never invents a legal basis. */
  readonly legalHoldReasonCode: ConsentCatalogueCode;
  readonly subjectTokenProtector: ConsentSubjectTokenProtector;
  readonly boundCsrfProtector: PublicProtocolBoundCsrfProtector;
  readonly publicProtocolKeyedProtector: PublicProtocolKeyedProtector;
  readonly canonicalOrigin: string;
  readonly allowLoopbackHttpDevelopment: boolean;
  readonly subjectCookie: ConsentCookieOptions;
}

function configurationError(message: string): never {
  throw new Error(`Consent configuration is invalid: ${message}`);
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

function decodeCanonicalBase64url(
  value: string,
  name: string,
  minimumBytes: number,
  maximumBytes: number
): Buffer {
  if (!BASE64URL.test(value)) {
    configurationError(`${name} must be unpadded base64url.`);
  }
  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length < minimumBytes ||
    decoded.length > maximumBytes ||
    decoded.toString('base64url') !== value
  ) {
    configurationError(
      `${name} must encode ${minimumBytes}-${maximumBytes} random bytes.`
    );
  }
  return decoded;
}

function rejectLegacySubjectTokenEnvironment(
  source: Readonly<Record<string, string | undefined>>
): void {
  if (
    source.CONSENT_SUBJECT_TOKEN_KEY_ID !== undefined ||
    source.CONSENT_SUBJECT_TOKEN_HMAC_KEY !== undefined
  ) {
    configurationError(
      'CONSENT_SUBJECT_TOKEN_KEY_ID and CONSENT_SUBJECT_TOKEN_HMAC_KEY are no longer supported; ' +
        'migrate to CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID and CONSENT_SUBJECT_TOKEN_KEYS_JSON.'
    );
  }
}

function parseSubjectTokenKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly SubjectTokenKey[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(required(source, 'CONSENT_SUBJECT_TOKEN_KEYS_JSON'));
  } catch {
    configurationError('CONSENT_SUBJECT_TOKEN_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_CSRF_KEYS
  ) {
    configurationError(
      `CONSENT_SUBJECT_TOKEN_KEYS_JSON must contain between one and ${MAX_CSRF_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      Object.keys(entry).length !== 2 ||
      typeof (entry as { id?: unknown }).id !== 'string' ||
      typeof (entry as { key?: unknown }).key !== 'string' ||
      !KEY_ID.test((entry as { id: string }).id)
    ) {
      configurationError(
        `CONSENT_SUBJECT_TOKEN_KEYS_JSON entry ${index + 1} is invalid.`
      );
    }
    return Object.freeze({
      id: (entry as { id: string }).id,
      secret: decodeCanonicalBase64url(
        (entry as { key: string }).key,
        `CONSENT_SUBJECT_TOKEN_KEYS_JSON entry ${index + 1}`,
        MINIMUM_KEY_BYTES,
        MAXIMUM_KEY_BYTES
      )
    });
  });
  if (
    new Set(keys.map((key) => key.id)).size !== keys.length ||
    keys.some((key, index) =>
      keys.slice(index + 1).some((other) => other.secret.equals(key.secret))
    )
  ) {
    configurationError(
      'CONSENT_SUBJECT_TOKEN_KEYS_JSON keys must have unique ids and material.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID must identify a configured key.'
    );
  }
  return Object.freeze(keys);
}

function parseCsrfKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly SecretKey[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(required(source, 'CONSENT_CSRF_KEYS_JSON'));
  } catch {
    configurationError('CONSENT_CSRF_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_CSRF_KEYS
  ) {
    configurationError(
      `CONSENT_CSRF_KEYS_JSON must contain between one and ${MAX_CSRF_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      Object.keys(entry).length !== 2 ||
      typeof (entry as { id?: unknown }).id !== 'string' ||
      typeof (entry as { key?: unknown }).key !== 'string' ||
      !KEY_ID.test((entry as { id: string }).id)
    ) {
      configurationError(
        `CONSENT_CSRF_KEYS_JSON entry ${index + 1} is invalid.`
      );
    }
    return Object.freeze({
      id: (entry as { id: string }).id,
      secret: decodeCanonicalBase64url(
        (entry as { key: string }).key,
        `CONSENT_CSRF_KEYS_JSON entry ${index + 1}`,
        MINIMUM_KEY_BYTES,
        MAXIMUM_KEY_BYTES
      )
    });
  });
  if (
    new Set(keys.map((key) => key.id)).size !== keys.length ||
    keys.some((key, index) =>
      keys.slice(index + 1).some((other) => other.secret.equals(key.secret))
    )
  ) {
    configurationError(
      'CONSENT_CSRF_KEYS_JSON keys must have unique ids and material.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'CONSENT_CSRF_ACTIVE_KEY_ID must identify a configured key.'
    );
  }
  return Object.freeze(keys);
}

function canonicalOrigin(
  source: Readonly<Record<string, string | undefined>>
): {
  readonly origin: string;
  readonly loopbackHttp: boolean;
} {
  const value = required(source, 'ORIGIN');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    configurationError('ORIGIN must be a valid canonical origin.');
  }
  const loopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';
  const loopbackHttp = parsed.protocol === 'http:' && loopback;
  if (
    (parsed.protocol !== 'https:' && !loopbackHttp) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    configurationError(
      'ORIGIN must use HTTPS except for explicit loopback HTTP development.'
    );
  }
  return Object.freeze({ origin: parsed.origin, loopbackHttp });
}

function cookieOptions(
  name: string,
  secure: boolean,
  maxAge: number
): ConsentCookieOptions {
  return Object.freeze({
    name,
    path: '/',
    secure,
    httpOnly: true,
    sameSite: 'lax',
    maxAge
  });
}

function publicProtocolKeyedProtector(
  key: Buffer
): PublicProtocolKeyedProtector {
  return Object.freeze({
    digest(value: string, purpose: PublicProtocolKeyPurpose): string {
      if (
        typeof value !== 'string' ||
        value.length === 0 ||
        value.length > 1_024
      ) {
        throw new TypeError('Public-protocol protector input is invalid.');
      }
      return createHmac('sha256', key)
        .update(
          `carlinacms.consent.public-protocol.v1\u0000${purpose}\u0000${value}`,
          'utf8'
        )
        .digest('hex');
    }
  });
}

function tokenProtector(
  activeKeyId: string,
  keys: readonly SubjectTokenKey[]
): ConsentSubjectTokenProtector {
  const active = keys.find((key) => key.id === activeKeyId);
  if (!active) {
    configurationError(
      'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID must identify a configured key.'
    );
  }
  const protectOne = (rawToken: string, key: SubjectTokenKey) =>
    Object.freeze({
      tokenHash: createHmac('sha256', key.secret)
        .update(
          `carlinacms.consent.subject-token.v1\u0000${key.id}\u0000${rawToken}`,
          'utf8'
        )
        .digest('hex'),
      tokenKeyId: key.id
    });
  const validateRawToken = (rawToken: string): void => {
    if (typeof rawToken !== 'string') {
      configurationError(
        'anonymous subject tokens must be canonical base64url.'
      );
    }
    decodeCanonicalBase64url(
      rawToken,
      'anonymous subject token',
      MINIMUM_TOKEN_BYTES,
      MAXIMUM_TOKEN_BYTES
    );
  };
  const protect: ConsentSubjectTokenProtector['protect'] = async (rawToken) => {
    validateRawToken(rawToken);
    return protectOne(rawToken, active);
  };
  const protectForLookup = async (rawToken: string) => {
    validateRawToken(rawToken);
    return Object.freeze([
      protectOne(rawToken, active),
      ...keys
        .filter((key) => key.id !== active.id)
        .map((key) => protectOne(rawToken, key))
    ]);
  };
  return Object.freeze({ protect, protectForLookup });
}

/**
 * Parse the installation's server-only Consent secrets without ever exporting
 * their values. Claimed key material is reported to the composition so one
 * key cannot be reused by another domain.
 */
export function readConsentConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void
): ConsentConfiguration {
  const configuredLegalHoldReasonCode = required(
    environment,
    'CONSENT_LEGAL_HOLD_REASON_CODE'
  );
  if (!POLICY_CODE.test(configuredLegalHoldReasonCode)) {
    configurationError(
      'CONSENT_LEGAL_HOLD_REASON_CODE must be lowercase kebab-case.'
    );
  }
  const legalHoldReasonCode =
    configuredLegalHoldReasonCode as ConsentCatalogueCode;
  rejectLegacySubjectTokenEnvironment(environment);
  const subjectTokenActiveKeyId = required(
    environment,
    'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID'
  );
  if (!KEY_ID.test(subjectTokenActiveKeyId)) {
    configurationError('CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID is invalid.');
  }
  const subjectTokenKeys = parseSubjectTokenKeys(
    environment,
    subjectTokenActiveKeyId
  );
  const csrfActiveKeyId = required(environment, 'CONSENT_CSRF_ACTIVE_KEY_ID');
  if (!KEY_ID.test(csrfActiveKeyId)) {
    configurationError('CONSENT_CSRF_ACTIVE_KEY_ID is invalid.');
  }
  const csrfKeys = parseCsrfKeys(environment, csrfActiveKeyId);
  const publicProtocolKey = decodeCanonicalBase64url(
    required(environment, 'CONSENT_PUBLIC_PROTOCOL_HMAC_KEY'),
    'CONSENT_PUBLIC_PROTOCOL_HMAC_KEY',
    MINIMUM_KEY_BYTES,
    MAXIMUM_KEY_BYTES
  );
  const consentKeys = [
    ...subjectTokenKeys.map((key) => key.secret),
    publicProtocolKey,
    ...csrfKeys.map((key) => key.secret)
  ];
  if (
    consentKeys.some((key, index) =>
      consentKeys.slice(index + 1).some((other) => other.equals(key))
    )
  ) {
    configurationError(
      'Consent key material must be distinct across every key domain.'
    );
  }
  const origin = canonicalOrigin(environment);
  const subjectCookieName = origin.loopbackHttp
    ? 'carlinacms_consent_subject'
    : '__Host-carlinacms_consent_subject';
  const csrfCookieName = origin.loopbackHttp
    ? 'carlinacms_consent_csrf'
    : '__Host-carlinacms_consent_csrf';
  const subjectCookie = cookieOptions(
    subjectCookieName,
    !origin.loopbackHttp,
    CONSENT_SUBJECT_MAX_AGE_SECONDS
  );
  const csrfCookie = cookieOptions(
    csrfCookieName,
    !origin.loopbackHttp,
    CONSENT_CSRF_TTL_SECONDS
  );
  const activeCsrfKey = csrfKeys.find((key) => key.id === csrfActiveKeyId)!;
  const boundCsrfProtector = createPublicProtocolBoundCsrfProtector({
    activeKey: { id: activeCsrfKey.id, secret: activeCsrfKey.secret },
    verificationKeys: csrfKeys
      .filter((key) => key.id !== activeCsrfKey.id)
      .map((key) => ({ id: key.id, secret: key.secret })),
    ttlSeconds: CONSENT_CSRF_TTL_SECONDS,
    cookie: csrfCookie
  });
  claimKeys?.(
    'consent.subject-token',
    subjectTokenKeys.map((key) => key.secret)
  );
  claimKeys?.(
    'consent.csrf',
    csrfKeys.map((key) => key.secret)
  );
  claimKeys?.('consent.public-protocol', [publicProtocolKey]);
  return Object.freeze({
    legalHoldReasonCode,
    subjectTokenProtector: tokenProtector(
      subjectTokenActiveKeyId,
      subjectTokenKeys
    ),
    boundCsrfProtector,
    publicProtocolKeyedProtector:
      publicProtocolKeyedProtector(publicProtocolKey),
    canonicalOrigin: origin.origin,
    allowLoopbackHttpDevelopment: origin.loopbackHttp,
    subjectCookie
  });
}
