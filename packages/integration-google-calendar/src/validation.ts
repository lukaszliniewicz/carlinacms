import {
  GoogleCalendarIntegrationError,
  googleCalendarBounds
} from './contracts';

// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._~+:/=-]*$/u;

export function invalidConfig(): never {
  throw new GoogleCalendarIntegrationError('invalid-config', false);
}

export function invalidRequest(): never {
  throw new GoogleCalendarIntegrationError('invalid-request', false);
}

export function plainRecord(
  value: unknown,
  config = false
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return config ? invalidConfig() : invalidRequest();
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return config ? invalidConfig() : invalidRequest();
  }
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string')) {
    return config ? invalidConfig() : invalidRequest();
  }
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || descriptor.get || descriptor.set) {
      return config ? invalidConfig() : invalidRequest();
    }
  }
  return value as Record<string, unknown>;
}

export function exactKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  required: ReadonlySet<string>,
  config = false
): void {
  const keys = Object.keys(value);
  if (
    keys.some((key) => !allowed.has(key)) ||
    [...required].some((key) => !(key in value))
  ) {
    if (config) invalidConfig();
    invalidRequest();
  }
}

export function boundedString(
  value: unknown,
  maximum: number,
  options: {
    readonly minimum?: number;
    readonly token?: boolean;
    readonly config?: boolean;
  } = {}
): string {
  const minimum = options.minimum ?? 1;
  if (
    typeof value !== 'string' ||
    value.length < minimum ||
    value.length > maximum ||
    value.trim() !== value ||
    CONTROL.test(value) ||
    (options.token === true && !TOKEN.test(value))
  ) {
    return options.config ? invalidConfig() : invalidRequest();
  }
  return value;
}

export function isoInstant(value: unknown, config = false): string {
  const text = boundedString(value, 64, { config });
  const date = new Date(text);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== text) {
    return config ? invalidConfig() : invalidRequest();
  }
  return text;
}

export function civilDate(value: unknown): string {
  const text = boundedString(value, 10);
  const match = DATE_ONLY.exec(text);
  if (!match) invalidRequest();
  const date = new Date(`${text}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text
  )
    invalidRequest();
  return text;
}

export function compareCivilDates(startDate: string, endDate: string): void {
  if (startDate >= endDate) invalidRequest();
}

export function positiveInteger(value: unknown, maximum: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    invalidRequest();
  }
  return value;
}

export function redirectUri(value: unknown): string {
  const text = boundedString(value, 2_048, { config: true });
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    invalidConfig();
  }
  const loopback =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]';
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== ''
  )
    invalidConfig();
  return url.href;
}

export function publicHttpsUrl(value: unknown): string {
  const text = boundedString(value, 2_048);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    invalidRequest();
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== '' ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.local') ||
    /^\[.*\]$/u.test(url.hostname) ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(url.hostname)
  )
    invalidRequest();
  return url.href;
}

export function timeoutMilliseconds(value: unknown): number {
  if (value === undefined) return 15_000;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > googleCalendarBounds.timeoutMilliseconds
  )
    invalidConfig();
  return value;
}
