/** The longest environment value a configuration reader accepts. */
export const MAXIMUM_ENVIRONMENT_VALUE_LENGTH = 4_096;

const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const DEFAULT_MINIMUM_KEY_BYTES = 32;
const DEFAULT_MAXIMUM_KEY_BYTES = 64;

/** Byte bounds for a decoded key; when omitted, 32 to 64 bytes. */
export interface KeyBounds {
  readonly minimumBytes?: number;
  readonly maximumBytes?: number;
}

export interface ConfigurationReader {
  /** Throw the reader's error, prefixed with its owner's name. */
  fail(message: string): never;
  /** A configured, trimmed, non-empty value of bounded length. */
  required(
    source: Readonly<Record<string, string | undefined>>,
    name: string
  ): string;
  /** A canonical unpadded base64url key within the byte bounds. */
  decodeKey(value: unknown, name: string, bounds?: KeyBounds): Buffer;
  isPlainObject(value: unknown): value is Record<string, unknown>;
}

/**
 * Build the small readers an installation configuration parser shares. Each
 * module names itself in `label`, so its errors keep their own prefix, and
 * passes its own bounds where a key is not the default size.
 */
export function createConfigurationReader(label: string): ConfigurationReader {
  function fail(message: string): never {
    throw new Error(`${label} configuration is invalid: ${message}`);
  }
  return {
    fail,
    required(source, name) {
      const value = source[name];
      if (
        typeof value !== 'string' ||
        value.length === 0 ||
        value.length > MAXIMUM_ENVIRONMENT_VALUE_LENGTH ||
        value.trim() !== value
      ) {
        fail(`${name} must be configured.`);
      }
      return value;
    },
    decodeKey(value, name, bounds = {}) {
      const minimumBytes = bounds.minimumBytes ?? DEFAULT_MINIMUM_KEY_BYTES;
      const maximumBytes = bounds.maximumBytes ?? DEFAULT_MAXIMUM_KEY_BYTES;
      if (typeof value !== 'string' || !BASE64URL.test(value)) {
        fail(`${name} must be unpadded base64url.`);
      }
      const decoded = Buffer.from(value, 'base64url');
      if (
        decoded.length < minimumBytes ||
        decoded.length > maximumBytes ||
        decoded.toString('base64url') !== value
      ) {
        fail(
          `${name} must encode ${minimumBytes}-${maximumBytes} random bytes.`
        );
      }
      return decoded;
    },
    isPlainObject(value): value is Record<string, unknown> {
      return (
        value !== null && typeof value === 'object' && !Array.isArray(value)
      );
    }
  };
}
