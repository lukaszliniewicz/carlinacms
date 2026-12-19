import { z } from 'zod';

/** True when `value` contains a C0 control character or DEL. */
export function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * A required string of at most `maximum` characters that is already trimmed
 * and contains no control characters.
 */
export function opaqueString(maximum: number) {
  return z
    .string()
    .min(1)
    .max(maximum)
    .refine(
      (value) => value.trim() === value && !containsControlCharacters(value)
    );
}

const uuidV4Source =
  '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

/** UUID version 4 in lower-case hexadecimal. */
export const uuidV4 = new RegExp(uuidV4Source, 'u');

/** UUID version 4 accepting either case, for callers that do not normalise ids. */
export const uuidV4CaseInsensitive = new RegExp(uuidV4Source, 'iu');

/** A bounded identifier token: an alphanumeric start, then letters, digits, `.`, `_`, `:` or `-`. */
export const tokenPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;

/** A UTC timestamp with an optional fractional second, matched lexically. */
export const utcTimestampPattern =
  /^(?:[1-9]\d{3})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/u;
