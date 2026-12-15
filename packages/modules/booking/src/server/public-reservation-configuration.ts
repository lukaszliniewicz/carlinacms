import { createHmac } from 'node:crypto';
import type { BookingPublicReservationPolicy } from '../public/contracts';
import type {
  BookingPublicReservationPricingPaymentMode,
  BookingSystemActor
} from './contracts';
import {
  createPublicProtocolCsrfProtector,
  type PublicProtocolCsrfProtector,
  type PublicProtocolKeyPurpose,
  type PublicProtocolKeyedProtector
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  createFixedBookingPublicReservationResourceResolver,
  type BookingPublicReservationResourceResolver
} from './public-reservation-coordinator';

export interface BookingPublicReservationConfiguration {
  readonly policy: BookingPublicReservationPolicy;
  readonly configuredLocales: readonly string[];
  /**
   * Selects immutable legal-document evidence for one installation locale.
   * Without BOOKING_PUBLIC_RESERVATION_LOCALES every locale receives the base
   * policy, whose documents stay in their configured locale; with the list, a
   * locale outside it gives undefined.
   */
  policyForLocale(locale: string): BookingPublicReservationPolicy | undefined;
  readonly resourceResolver: BookingPublicReservationResourceResolver;
  readonly systemActor: BookingSystemActor;
  readonly pricingPaymentMode: BookingPublicReservationPricingPaymentMode;
  readonly publicHoldDurationSeconds: number;
  readonly publicProtocolKeyedProtector: PublicProtocolKeyedProtector;
  readonly publicCsrfProtector: PublicProtocolCsrfProtector;
  /** Server-only bearer material for the short-lived quote-review flow. */
  readonly publicResume: {
    readonly ttlSeconds: number;
    readonly cookie: {
      readonly name: string;
      readonly path: '/';
      readonly secure: boolean;
      readonly httpOnly: true;
      /**
       * Lax only where a hosted payment page returns the guest by
       * cross-site top-level navigation.
       */
      readonly sameSite: 'strict' | 'lax';
      readonly maxAge: number;
    };
    issue(correlationId: string): {
      readonly token: string;
      readonly keyId: string;
      readonly hash: string;
    };
    /**
     * Server-only bounded derivations used solely to restore a retained-key
     * replay cookie. The route resolves each keyed hash before choosing one.
     */
    candidates(correlationId: string): readonly {
      readonly token: string;
      readonly keyId: string;
      readonly hash: string;
    }[];
    protect(
      token: string
    ): { readonly keyId: string; readonly hash: string } | undefined;
  };
  readonly publicCanonicalOrigin: string;
  readonly publicAllowsLoopbackHttpDevelopment: boolean;
  /**
   * Review/support destinations used when a guest cannot solve the abuse
   * challenge: one local path per installation locale.
   */
  readonly abuseFallbackUrls: Readonly<Record<string, string>>;
}

interface SecretKey {
  readonly id: string;
  readonly secret: Buffer;
}

const CODE = /^[a-z][a-z0-9-]*$/u;
const KEY_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const MINIMUM_KEY_BYTES = 32;
const MAXIMUM_KEY_BYTES = 64;
const MAX_BOOKING_PUBLIC_CSRF_KEYS = 4;
const MAX_BOOKING_PUBLIC_RESUME_KEYS = 4;
const MAX_ENVIRONMENT_VALUE_LENGTH = 4_096;
const BOOKING_PUBLIC_CSRF_TTL_SECONDS = 60 * 60;
const MAX_BOOKING_PUBLIC_RESERVATION_LOCALES = 12;
// eslint-disable-next-line no-control-regex -- Intentional C0, DEL, and C1 exclusion from opaque reservation values.
const OPAQUE = /^[^\u0000-\u001f\u007f-\u009f]+$/u;
// eslint-disable-next-line no-control-regex -- Intentional C0 and DEL rejection in local redirect paths.
const ABUSE_FALLBACK_LOCAL_PATH = /^\/(?!\/)[^\u0000-\u001f\u007f]{1,510}$/u;
// eslint-disable-next-line no-control-regex -- Intentional C0 and DEL rejection in validation values.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/u;

function configurationError(message: string): never {
  throw new Error(
    `Booking public reservation configuration is invalid: ${message}`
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
    value.length > MAX_ENVIRONMENT_VALUE_LENGTH ||
    value.trim() !== value
  ) {
    configurationError(`${name} must be configured.`);
  }
  return value;
}

function opaque(value: string, maximum: number): boolean {
  return (
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    OPAQUE.test(value)
  );
}

function configuredLocales(
  source: Readonly<Record<string, string | undefined>>,
  fallbackLocale: string
): readonly string[] {
  const raw = source.BOOKING_PUBLIC_RESERVATION_LOCALES;
  if (raw === undefined) return Object.freeze([fallbackLocale]);
  if (raw.length === 0 || raw.length > 512 || raw.trim() !== raw) {
    configurationError('BOOKING_PUBLIC_RESERVATION_LOCALES is invalid.');
  }
  const locales = raw.split(',');
  if (
    locales.length === 0 ||
    locales.length > MAX_BOOKING_PUBLIC_RESERVATION_LOCALES ||
    locales.some(
      (locale) => !LOCALE.test(locale) || locale.trim() !== locale
    ) ||
    new Set(locales).size !== locales.length ||
    !locales.includes(fallbackLocale)
  ) {
    configurationError(
      'BOOKING_PUBLIC_RESERVATION_LOCALES must be a unique comma-separated locale list containing the configured legal locale.'
    );
  }
  return Object.freeze(locales);
}

/** One installation locale's review/support destination; a local path only. */
function readAbuseFallbackUrls(
  source: Readonly<Record<string, string | undefined>>
): Readonly<Record<string, string>> {
  const raw = source.BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON;
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_ENVIRONMENT_VALUE_LENGTH ||
    raw.trim() !== raw ||
    CONTROL_CHARACTER.test(raw)
  ) {
    configurationError('fallback URLs must be valid JSON.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    configurationError('fallback URLs must be valid JSON.');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    Object.getPrototypeOf(parsed) !== Object.prototype
  ) {
    configurationError('fallback URLs must be an object.');
  }
  const entries = Object.entries(parsed);
  if (entries.length === 0 || entries.length > 16) {
    configurationError('fallback URLs must contain 1-16 locales.');
  }
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const [locale, value] of entries) {
    if (
      !LOCALE.test(locale) ||
      typeof value !== 'string' ||
      !ABUSE_FALLBACK_LOCAL_PATH.test(value)
    ) {
      configurationError('fallback URL entry is invalid.');
    }
    result[locale] = value;
  }
  return Object.freeze(result);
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
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function parsePublicCsrfKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly SecretKey[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(required(source, 'BOOKING_PUBLIC_CSRF_KEYS_JSON'));
  } catch {
    configurationError('BOOKING_PUBLIC_CSRF_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_BOOKING_PUBLIC_CSRF_KEYS
  ) {
    configurationError(
      `BOOKING_PUBLIC_CSRF_KEYS_JSON must contain between one and ${MAX_BOOKING_PUBLIC_CSRF_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      Object.keys(entry).length !== 2 ||
      typeof entry.id !== 'string' ||
      !KEY_ID.test(entry.id) ||
      typeof entry.key !== 'string'
    ) {
      configurationError(
        `BOOKING_PUBLIC_CSRF_KEYS_JSON entry ${index + 1} is invalid.`
      );
    }
    return Object.freeze({
      id: entry.id,
      secret: decodeKey(
        entry.key,
        `BOOKING_PUBLIC_CSRF_KEYS_JSON entry ${index + 1}`
      )
    });
  });
  if (
    new Set(keys.map((key) => key.id)).size !== keys.length ||
    keys.some((key, index) =>
      keys
        .slice(index + 1)
        .some((candidate) => key.secret.equals(candidate.secret))
    )
  ) {
    configurationError(
      'BOOKING_PUBLIC_CSRF_KEYS_JSON keys must have unique ids and material.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID must identify a configured key.'
    );
  }
  return Object.freeze(keys);
}

function parsePublicResumeKeys(
  source: Readonly<Record<string, string | undefined>>,
  activeKeyId: string
): readonly SecretKey[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(required(source, 'BOOKING_PUBLIC_RESUME_KEYS_JSON'));
  } catch {
    configurationError('BOOKING_PUBLIC_RESUME_KEYS_JSON must be valid JSON.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > MAX_BOOKING_PUBLIC_RESUME_KEYS
  ) {
    configurationError(
      `BOOKING_PUBLIC_RESUME_KEYS_JSON must contain between one and ${MAX_BOOKING_PUBLIC_RESUME_KEYS} keys.`
    );
  }
  const keys = parsed.map((entry, index) => {
    if (
      !isPlainObject(entry) ||
      Object.keys(entry).length !== 2 ||
      typeof entry.id !== 'string' ||
      !KEY_ID.test(entry.id) ||
      typeof entry.key !== 'string'
    ) {
      configurationError(
        `BOOKING_PUBLIC_RESUME_KEYS_JSON entry ${index + 1} is invalid.`
      );
    }
    return Object.freeze({
      id: entry.id,
      secret: decodeKey(
        entry.key,
        `BOOKING_PUBLIC_RESUME_KEYS_JSON entry ${index + 1}`
      )
    });
  });
  if (
    new Set(keys.map((key) => key.id)).size !== keys.length ||
    keys.some((key, index) =>
      keys
        .slice(index + 1)
        .some((candidate) => key.secret.equals(candidate.secret))
    )
  ) {
    configurationError(
      'BOOKING_PUBLIC_RESUME_KEYS_JSON keys must have unique ids and material.'
    );
  }
  if (!keys.some((key) => key.id === activeKeyId)) {
    configurationError(
      'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID must identify a configured key.'
    );
  }
  return Object.freeze(keys);
}

function rejectSharedPublicKeys(
  publicProtocolKey: Buffer,
  csrfKeys: readonly SecretKey[],
  resumeKeys: readonly SecretKey[]
): void {
  const bookingPublicKeys = [
    publicProtocolKey,
    ...csrfKeys.map((key) => key.secret),
    ...resumeKeys.map((key) => key.secret)
  ];
  if (
    bookingPublicKeys.some((key, index) =>
      bookingPublicKeys.slice(index + 1).some((other) => key.equals(other))
    )
  ) {
    configurationError(
      'Booking public protocol, CSRF, and resume key material must be distinct.'
    );
  }
}

function publicResume(
  activeKeyId: string,
  keys: readonly SecretKey[],
  ttlSeconds: number,
  loopbackHttp: boolean,
  sameSite: 'strict' | 'lax'
): BookingPublicReservationConfiguration['publicResume'] {
  const active = keys.find((key) => key.id === activeKeyId);
  if (!active)
    configurationError(
      'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID must identify a configured key.'
    );
  const cookie = Object.freeze({
    name: loopbackHttp
      ? 'carlinacms_booking_resume'
      : '__Host-carlinacms_booking_resume',
    path: '/' as const,
    secure: !loopbackHttp,
    httpOnly: true as const,
    sameSite,
    maxAge: ttlSeconds
  });
  const correlation = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
  const tokenFor = (key: SecretKey, correlationId: string): string =>
    `${key.id}.${createHmac('sha256', key.secret)
      .update(
        `carlinacms.booking.public-resume.v1\u0000issue\u0000${correlationId}`,
        'utf8'
      )
      .digest('base64url')}`;
  const protect = (
    token: string
  ): { readonly keyId: string; readonly hash: string } | undefined => {
    if (typeof token !== 'string' || token.length < 3 || token.length > 160)
      return undefined;
    const separator = token.indexOf('.');
    if (separator < 1 || separator !== token.lastIndexOf('.')) return undefined;
    const keyId = token.slice(0, separator);
    const mac = token.slice(separator + 1);
    if (!KEY_ID.test(keyId) || !BASE64URL.test(mac) || mac.length !== 43)
      return undefined;
    const key = keys.find((candidate) => candidate.id === keyId);
    if (!key) return undefined;
    return Object.freeze({
      keyId,
      hash: createHmac('sha256', key.secret)
        .update(
          `carlinacms.booking.public-resume.v1\u0000store\u0000${token}`,
          'utf8'
        )
        .digest('hex')
    });
  };
  const candidates = (correlationId: string) => {
    if (typeof correlationId !== 'string' || !correlation.test(correlationId)) {
      throw new TypeError('Booking public resume correlation is invalid.');
    }
    return Object.freeze(
      keys.map((key) => {
        const token = tokenFor(key, correlationId);
        const material = protect(token);
        if (!material || material.keyId !== key.id) {
          throw new Error('Booking public resume token generation failed.');
        }
        return Object.freeze({ token, ...material });
      })
    );
  };
  return Object.freeze({
    ttlSeconds,
    cookie,
    candidates,
    issue(correlationId: string) {
      const candidate = candidates(correlationId).find(
        (value) => value.keyId === active.id
      );
      if (!candidate)
        throw new Error('Booking public resume active key is unavailable.');
      return candidate;
    },
    protect
  });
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

function createPublicProtocolKeyedProtector(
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
          `carlinacms.booking.public-protocol.v1\u0000${purpose}\u0000${value}`,
          'utf8'
        )
        .digest('hex');
    }
  });
}

/** Read public Booking credentials only when the guarded public seam invokes them. */
export function readBookingPublicReservationConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  claimKeys?: (domain: string, keys: readonly Uint8Array[]) => void,
  options?: { readonly resumeCookieSameSite?: 'strict' | 'lax' }
): BookingPublicReservationConfiguration {
  const resumeCookieSameSite = options?.resumeCookieSameSite;
  if (
    resumeCookieSameSite !== undefined &&
    resumeCookieSameSite !== 'strict' &&
    resumeCookieSameSite !== 'lax'
  ) {
    configurationError('The resume cookie SameSite policy is invalid.');
  }
  const sameSite = resumeCookieSameSite ?? 'strict';
  const policyVersion = required(
    environment,
    'BOOKING_PUBLIC_RESERVATION_POLICY_VERSION'
  );
  const resourceId = required(
    environment,
    'BOOKING_PUBLIC_RESERVATION_RESOURCE_ID'
  );
  const systemActorId = required(
    environment,
    'BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID'
  );
  if (
    !opaque(policyVersion, 64) ||
    !opaque(resourceId, 36) ||
    !opaque(systemActorId, 36)
  ) {
    configurationError(
      'Booking public reservation identifiers exceed their published bounds.'
    );
  }
  const payment = required(
    environment,
    'BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE'
  );
  const duration = Number(
    required(environment, 'BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS')
  );
  if (
    (payment !== 'deposit' && payment !== 'full') ||
    !Number.isSafeInteger(duration) ||
    duration < 60 ||
    duration > 900
  ) {
    configurationError(
      'Booking public reservation configuration has an invalid payment or hold policy.'
    );
  }
  const terms = document(environment, 'terms', 'acknowledged');
  const privacy = document(environment, 'privacy', 'presented');
  if (terms.locale !== privacy.locale) {
    configurationError(
      'Booking public reservation legal documents must use one configured locale.'
    );
  }
  const explicitLocales =
    environment.BOOKING_PUBLIC_RESERVATION_LOCALES !== undefined;
  const locales = configuredLocales(environment, terms.locale);
  const documentPolicy = (locale: string): BookingPublicReservationPolicy =>
    Object.freeze({
      policyVersion,
      requiredLegalDocuments: Object.freeze([
        Object.freeze({ ...terms, locale }),
        Object.freeze({ ...privacy, locale })
      ])
    });
  const policy = documentPolicy(terms.locale);
  const policyForLocale = (
    locale: string
  ): BookingPublicReservationPolicy | undefined => {
    if (locale === terms.locale) return policy;
    if (locales.includes(locale)) return documentPolicy(locale);
    // Without a locale list the installation serves one legal locale, so the
    // base policy answers every requested locale.
    return explicitLocales ? undefined : policy;
  };

  const publicProtocolKey = decodeKey(
    required(environment, 'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY'),
    'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY'
  );
  const csrfActiveKeyId = required(
    environment,
    'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID'
  );
  if (!KEY_ID.test(csrfActiveKeyId)) {
    configurationError('BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID is invalid.');
  }
  const csrfKeys = parsePublicCsrfKeys(environment, csrfActiveKeyId);
  const resumeActiveKeyId = required(
    environment,
    'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID'
  );
  if (!KEY_ID.test(resumeActiveKeyId)) {
    configurationError('BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID is invalid.');
  }
  const resumeKeys = parsePublicResumeKeys(environment, resumeActiveKeyId);
  const resumeTtlSeconds = Number(
    required(environment, 'BOOKING_PUBLIC_RESUME_TTL_SECONDS')
  );
  if (
    !Number.isSafeInteger(resumeTtlSeconds) ||
    resumeTtlSeconds < 60 ||
    resumeTtlSeconds > 900
  ) {
    configurationError(
      'BOOKING_PUBLIC_RESUME_TTL_SECONDS must be an integer between 60 and 900.'
    );
  }
  rejectSharedPublicKeys(publicProtocolKey, csrfKeys, resumeKeys);
  const origin = canonicalOrigin(environment);
  const abuseFallbackUrls = readAbuseFallbackUrls(environment);
  const csrfCookieName = origin.loopbackHttp
    ? 'carlinacms_booking_csrf'
    : '__Host-carlinacms_booking_csrf';
  const activeCsrfKey = csrfKeys.find((key) => key.id === csrfActiveKeyId)!;
  const publicCsrfProtector = createPublicProtocolCsrfProtector({
    activeKey: { id: activeCsrfKey.id, secret: activeCsrfKey.secret },
    verificationKeys: csrfKeys
      .filter((key) => key.id !== activeCsrfKey.id)
      .map((key) => ({ id: key.id, secret: key.secret })),
    ttlSeconds: BOOKING_PUBLIC_CSRF_TTL_SECONDS,
    cookie: {
      name: csrfCookieName,
      path: '/',
      secure: !origin.loopbackHttp,
      httpOnly: true,
      sameSite: 'strict',
      maxAge: BOOKING_PUBLIC_CSRF_TTL_SECONDS
    }
  });
  // Everything that can still refuse the configuration runs before the
  // claims, so a refused configuration claims nothing.
  const resourceResolver =
    createFixedBookingPublicReservationResourceResolver(resourceId);
  const publicProtocolKeyedProtector =
    createPublicProtocolKeyedProtector(publicProtocolKey);
  const resume = publicResume(
    resumeActiveKeyId,
    resumeKeys,
    resumeTtlSeconds,
    origin.loopbackHttp,
    sameSite
  );
  claimKeys?.('booking.public-protocol', [publicProtocolKey]);
  claimKeys?.(
    'booking.public-csrf',
    csrfKeys.map((key) => key.secret)
  );
  claimKeys?.(
    'booking.public-resume',
    resumeKeys.map((key) => key.secret)
  );
  return Object.freeze({
    policy,
    configuredLocales: locales,
    policyForLocale,
    resourceResolver,
    systemActor: Object.freeze({ surface: 'system' as const, systemActorId }),
    pricingPaymentMode: payment,
    publicHoldDurationSeconds: duration,
    publicProtocolKeyedProtector,
    publicCsrfProtector,
    publicResume: resume,
    publicCanonicalOrigin: origin.origin,
    publicAllowsLoopbackHttpDevelopment: origin.loopbackHttp,
    abuseFallbackUrls
  });
}

function document(
  source: Readonly<Record<string, string | undefined>>,
  requirementCode: 'terms' | 'privacy',
  kind: 'acknowledged' | 'presented'
) {
  const prefix = `BOOKING_PUBLIC_RESERVATION_${requirementCode.toUpperCase()}`;
  const documentCode = required(source, `${prefix}_DOCUMENT_CODE`);
  const versionLabel = required(source, `${prefix}_VERSION_LABEL`);
  const locale = required(source, `${prefix}_LOCALE`);
  if (
    !CODE.test(documentCode) ||
    !opaque(versionLabel, 64) ||
    !LOCALE.test(locale)
  ) {
    configurationError(
      'Booking public reservation configuration has an invalid legal document.'
    );
  }
  return Object.freeze({
    requirementCode,
    documentCode,
    versionLabel,
    locale,
    kind
  });
}
