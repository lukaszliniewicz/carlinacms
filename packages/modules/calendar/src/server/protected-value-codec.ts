import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual
} from 'node:crypto';

import {
  CALENDAR_PROTECTED_VALUE_MAX_CIPHERTEXT_BYTES,
  CALENDAR_PROTECTED_VALUE_MAX_PLAINTEXT_BYTES,
  calendarProtectedValueFingerprint,
  normalizeCalendarProtectedValue,
  type CalendarProtectedValueCodec,
  type CalendarProtectedValuePurpose
} from './protected-values';

const KEY_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const MAXIMUM_KEYS = 4;
const MAXIMUM_ENVIRONMENT_BYTES = 4_096;

interface ProtectedKey {
  readonly id: string;
  readonly secret: Buffer;
}

function configurationError(message: string): never {
  throw new Error(
    `Calendar protected-value configuration is invalid: ${message}`
  );
}

function required(
  source: Readonly<Record<string, string | undefined>>,
  name: string
): string {
  const value = source[name];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > MAXIMUM_ENVIRONMENT_BYTES ||
    value.trim() !== value
  )
    configurationError(`${name} must be configured.`);
  return value;
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function parseKeys(
  source: Readonly<Record<string, string | undefined>>
): readonly ProtectedKey[] {
  let value: unknown;
  try {
    value = JSON.parse(required(source, 'CALENDAR_PROTECTED_KEYS_JSON'));
  } catch {
    configurationError('CALENDAR_PROTECTED_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MAXIMUM_KEYS
  ) {
    configurationError(
      `CALENDAR_PROTECTED_KEYS_JSON must contain 1-${MAXIMUM_KEYS} keys.`
    );
  }
  const ids = new Set<string>();
  return Object.freeze(
    value.map((entry, index) => {
      if (
        !plainRecord(entry) ||
        Object.keys(entry).sort().join(',') !== 'id,key' ||
        typeof entry.id !== 'string' ||
        !KEY_ID.test(entry.id) ||
        ids.has(entry.id) ||
        typeof entry.key !== 'string' ||
        !BASE64URL.test(entry.key)
      ) {
        configurationError(
          `CALENDAR_PROTECTED_KEYS_JSON entry ${index + 1} is invalid.`
        );
      }
      const secret = Buffer.from(entry.key, 'base64url');
      if (secret.length !== 32 || secret.toString('base64url') !== entry.key) {
        configurationError(
          `CALENDAR_PROTECTED_KEYS_JSON entry ${index + 1} must encode 32 random bytes.`
        );
      }
      ids.add(entry.id);
      return Object.freeze({ id: entry.id, secret });
    })
  );
}

function canonicalPart(
  value: string,
  minimumBytes: number,
  maximumBytes: number
): Buffer {
  if (!BASE64URL.test(value))
    throw new TypeError('Calendar protected value is invalid.');
  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length < minimumBytes ||
    decoded.length > maximumBytes ||
    decoded.toString('base64url') !== value
  ) {
    throw new TypeError('Calendar protected value is invalid.');
  }
  return decoded;
}

function aad(purpose: CalendarProtectedValuePurpose, keyId: string): Buffer {
  return Buffer.from(
    `carlinacms-calendar-protected-v1\0${purpose}\0${keyId}`,
    'utf8'
  );
}

function validPlaintext(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    Buffer.byteLength(value, 'utf8') <=
      CALENDAR_PROTECTED_VALUE_MAX_PLAINTEXT_BYTES &&
    !value.includes('\u0000')
  );
}

/** Build the installation-owned codec that guards Calendar protected values. */
export function createCalendarProtectedValueCodec(
  environment: Readonly<Record<string, string | undefined>>,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void
): CalendarProtectedValueCodec {
  const activeKeyId = required(environment, 'CALENDAR_PROTECTED_ACTIVE_KEY_ID');
  if (!KEY_ID.test(activeKeyId))
    configurationError('CALENDAR_PROTECTED_ACTIVE_KEY_ID is invalid.');
  const keys = parseKeys(environment);
  const active = keys.find((key) => key.id === activeKeyId);
  if (!active)
    configurationError(
      'CALENDAR_PROTECTED_ACTIVE_KEY_ID is not in the key ring.'
    );
  claimKeys?.(
    'calendar.protected-values',
    keys.map((key) => key.secret)
  );
  const byId = new Map(keys.map((key) => [key.id, key]));

  return Object.freeze({
    async protect(purpose: CalendarProtectedValuePurpose, plaintext: string) {
      if (!validPlaintext(plaintext))
        throw new TypeError('Calendar protected plaintext is invalid.');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', active.secret, iv);
      cipher.setAAD(aad(purpose, active.id));
      const encrypted = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final()
      ]);
      const ciphertext = [
        'v1',
        iv.toString('base64url'),
        encrypted.toString('base64url'),
        cipher.getAuthTag().toString('base64url')
      ].join('.');
      if (
        Buffer.byteLength(ciphertext, 'utf8') >
        CALENDAR_PROTECTED_VALUE_MAX_CIPHERTEXT_BYTES
      ) {
        throw new TypeError('Calendar protected value is too large.');
      }
      return Object.freeze({
        keyId: active.id,
        ciphertext,
        fingerprint: calendarProtectedValueFingerprint(purpose, plaintext)
      });
    },

    async unprotect(
      purpose: CalendarProtectedValuePurpose,
      value: Parameters<CalendarProtectedValueCodec['unprotect']>[1]
    ) {
      const normalized = normalizeCalendarProtectedValue(value);
      const key = byId.get(normalized.keyId);
      if (!key)
        throw new TypeError('Calendar protected value key is unavailable.');
      const parts = normalized.ciphertext.split('.');
      if (parts.length !== 4 || parts[0] !== 'v1') {
        throw new TypeError('Calendar protected value is invalid.');
      }
      const iv = canonicalPart(parts[1]!, 12, 12);
      const encrypted = canonicalPart(
        parts[2]!,
        1,
        CALENDAR_PROTECTED_VALUE_MAX_PLAINTEXT_BYTES + 16
      );
      const tag = canonicalPart(parts[3]!, 16, 16);
      let plaintext: string;
      try {
        const decipher = createDecipheriv('aes-256-gcm', key.secret, iv);
        decipher.setAAD(aad(purpose, key.id));
        decipher.setAuthTag(tag);
        plaintext = Buffer.concat([
          decipher.update(encrypted),
          decipher.final()
        ]).toString('utf8');
      } catch {
        throw new TypeError('Calendar protected value is invalid.');
      }
      if (!validPlaintext(plaintext))
        throw new TypeError('Calendar protected value is invalid.');
      const expected = Buffer.from(
        calendarProtectedValueFingerprint(purpose, plaintext),
        'hex'
      );
      const actual = Buffer.from(normalized.fingerprint, 'hex');
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        throw new TypeError('Calendar protected value is invalid.');
      }
      return plaintext;
    }
  });
}
