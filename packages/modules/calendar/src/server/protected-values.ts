import { createHash } from 'node:crypto';

export const CALENDAR_PROTECTED_VALUE_MAX_CIPHERTEXT_BYTES = 16_384;
export const CALENDAR_PROTECTED_VALUE_MAX_PLAINTEXT_BYTES = 4_096;

export type CalendarProtectedValuePurpose =
  'sync-cursor' | 'provider-event-reference' | 'ical-uid' | 'provider-etag';

/** Opaque envelope stored by Calendar. It contains no decryptable key material. */
export interface CalendarProtectedValue {
  readonly keyId: string;
  readonly ciphertext: string;
  readonly fingerprint: string;
}

/** Installation-owned encryption boundary; modules never receive its keys. */
export interface CalendarProtectedValueCodec {
  protect(
    purpose: CalendarProtectedValuePurpose,
    plaintext: string
  ): Promise<CalendarProtectedValue>;
  unprotect(
    purpose: CalendarProtectedValuePurpose,
    value: CalendarProtectedValue
  ): Promise<string>;
}

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[a-f0-9]{64}$/u;

function exactRecord(value: object, keys: readonly string[]): boolean {
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string')
    ) {
      return false;
    }
    const expected = [...keys].sort();
    const actual = (ownKeys as string[]).sort();
    return (
      actual.every((key, index) => key === expected[index]) &&
      actual.every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor?.enumerable === true &&
          descriptor.get === undefined &&
          descriptor.set === undefined
        );
      })
    );
  } catch {
    return false;
  }
}

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

export function calendarProtectedValueFingerprint(
  purpose: CalendarProtectedValuePurpose,
  plaintext: string
): string {
  if (
    typeof plaintext !== 'string' ||
    plaintext.length === 0 ||
    utf8Bytes(plaintext) > CALENDAR_PROTECTED_VALUE_MAX_PLAINTEXT_BYTES ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000]/u.test(plaintext)
  ) {
    throw new TypeError('Calendar protected plaintext is invalid.');
  }
  return createHash('sha256')
    .update(`carlinacms-calendar:${purpose}:`, 'utf8')
    .update(plaintext, 'utf8')
    .digest('hex');
}

export function isValidCalendarProtectedValue(
  value: unknown
): value is CalendarProtectedValue {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactRecord(value, ['ciphertext', 'fingerprint', 'keyId'])
  )
    return false;
  const candidate = value as Partial<CalendarProtectedValue>;
  return (
    typeof candidate.keyId === 'string' &&
    candidate.keyId.length > 0 &&
    candidate.keyId.length <= 64 &&
    TOKEN.test(candidate.keyId) &&
    typeof candidate.ciphertext === 'string' &&
    candidate.ciphertext.length > 0 &&
    utf8Bytes(candidate.ciphertext) <=
      CALENDAR_PROTECTED_VALUE_MAX_CIPHERTEXT_BYTES &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000]/u.test(candidate.ciphertext) &&
    typeof candidate.fingerprint === 'string' &&
    HASH.test(candidate.fingerprint)
  );
}

export function normalizeCalendarProtectedValue(
  value: unknown
): CalendarProtectedValue {
  if (!isValidCalendarProtectedValue(value)) {
    throw new TypeError('Calendar protected value is invalid.');
  }
  return Object.freeze({
    keyId: value.keyId,
    ciphertext: value.ciphertext,
    fingerprint: value.fingerprint
  });
}
