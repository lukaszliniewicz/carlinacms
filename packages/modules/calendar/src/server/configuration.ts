import { createHash } from 'node:crypto';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[a-f0-9]{64}$/u;
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/u;
// eslint-disable-next-line no-control-regex -- Intentional C0 and DEL rejection in Calendar control validation.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const MAXIMUM_JSON_BYTES = 131_072;
const MAXIMUM_CHANNELS = 50;

export type CalendarConfiguredChannel =
  CalendarGoogleChannel | CalendarICalendarChannel;

interface CalendarChannelBase {
  readonly code: string;
  readonly label: string;
  readonly credentialReference: string;
  readonly resourceReference: string;
  readonly direction: 'import' | 'export' | 'bidirectional';
  readonly timezone: string;
  readonly stalenessThresholdSeconds: number;
}

/** Configured Google channel authority; the credential itself is separate. */
export interface CalendarGoogleChannel extends CalendarChannelBase {
  readonly provider: 'google';
  readonly calendarId: string;
  readonly permissionProfile: 'owned' | 'shared';
  readonly publicationSummary: string;
}

/** Configured inbound iCalendar feed channel. */
export interface CalendarICalendarChannel extends CalendarChannelBase {
  readonly provider: 'icalendar';
  readonly direction: 'import';
  readonly eventSelection?: 'all-events' | 'airbnb-reservations';
}

export type CalendarConfiguredCredential =
  | {
      readonly reference: string;
      readonly provider: 'google';
      readonly refreshToken: string;
    }
  | {
      readonly reference: string;
      readonly provider: 'icalendar';
      readonly feedUrl: string;
      readonly allowedOrigins: readonly string[];
    };

export interface CalendarICalendarExport {
  readonly tokenHash: string;
  readonly resourceReference: string;
  readonly sourceCode: string;
  readonly productId: string;
  readonly uidDomain: string;
  readonly summary: string;
  readonly rangePastDays: number;
  readonly rangeFutureDays: number;
}

/** Normalised Calendar configuration read from an installation's environment. */
export interface CalendarConfiguration {
  readonly channels: readonly CalendarConfiguredChannel[];
  readonly credentials: readonly CalendarConfiguredCredential[];
  readonly iCalendarExports: readonly CalendarICalendarExport[];
  readonly google?: {
    readonly clientId: string;
    readonly clientSecret: string;
    readonly redirectUri: string;
  };
}

function configurationError(message: string): never {
  throw new Error(`Calendar configuration is invalid: ${message}`);
}

function required(
  source: Readonly<Record<string, string | undefined>>,
  name: string,
  maximum = MAXIMUM_JSON_BYTES
): string {
  const value = source[name];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > maximum ||
    value.trim() !== value ||
    value.includes('\u0000')
  ) {
    configurationError(`${name} must be configured.`);
  }
  return value;
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  label: string
): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (
    actual.length !== wanted.length ||
    actual.some((key, index) => key !== wanted[index])
  ) {
    configurationError(`${label} has unsupported fields.`);
  }
}

function parseArray(
  source: Readonly<Record<string, string | undefined>>,
  name: string
): readonly unknown[] {
  let value: unknown;
  try {
    value = JSON.parse(required(source, name));
  } catch {
    configurationError(`${name} must be valid JSON.`);
  }
  if (!Array.isArray(value) || value.length > MAXIMUM_CHANNELS) {
    configurationError(
      `${name} must contain at most ${MAXIMUM_CHANNELS} entries.`
    );
  }
  return value;
}

function bounded(value: unknown, maximum: number, label: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximum ||
    value.trim() !== value ||
    CONTROL.test(value)
  )
    configurationError(`${label} is invalid.`);
  return value;
}

function token(value: unknown, maximum: number, label: string): string {
  const result = bounded(value, maximum, label);
  if (!TOKEN.test(result)) configurationError(`${label} is invalid.`);
  return result;
}

function integer(
  value: unknown,
  minimum: number,
  maximum: number,
  label: string
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  )
    configurationError(`${label} is invalid.`);
  return value;
}

function timezone(value: unknown, label: string): string {
  const result = bounded(value, 64, label);
  try {
    if (
      new Intl.DateTimeFormat('en', { timeZone: result }).resolvedOptions()
        .timeZone !== result
    ) {
      configurationError(`${label} must be a canonical IANA timezone.`);
    }
  } catch {
    configurationError(`${label} must be a canonical IANA timezone.`);
  }
  return result;
}

function publicHttpsUrl(value: unknown, label: string): string {
  const raw = bounded(value, 2_048, label);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    configurationError(`${label} must be an HTTPS URL.`);
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    parsed.hostname === 'localhost' ||
    parsed.hostname.endsWith('.localhost') ||
    parsed.hostname.endsWith('.local')
  ) {
    configurationError(`${label} must be a public HTTPS URL.`);
  }
  return parsed.href;
}

function oauthRedirectUri(value: unknown, label: string): string {
  const raw = bounded(value, 2_048, label);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    configurationError(
      `${label} must be an HTTPS URL or an HTTP loopback URL.`
    );
  }
  const rawAuthority =
    raw
      .slice(raw.indexOf(':') + 1)
      .replace(/^[\\/]+/u, '')
      .split(/[/?#\\]/u, 1)[0] ?? '';
  if (
    parsed.username ||
    parsed.password ||
    rawAuthority.includes('@') ||
    raw.includes('#')
  ) {
    configurationError(`${label} must not contain userinfo or a fragment.`);
  }
  if (
    parsed.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  ) {
    return parsed.href;
  }
  return publicHttpsUrl(raw, label);
}

function channelBase(
  input: Record<string, unknown>,
  index: number
): CalendarChannelBase {
  const label = `CALENDAR_CHANNELS_JSON entry ${index + 1}`;
  const direction = input.direction;
  if (
    direction !== 'import' &&
    direction !== 'export' &&
    direction !== 'bidirectional'
  ) {
    configurationError(`${label} direction is invalid.`);
  }
  return Object.freeze({
    code: token(input.code, 64, `${label} code`),
    label: bounded(input.label, 255, `${label} label`),
    credentialReference: token(
      input.credentialReference,
      128,
      `${label} credentialReference`
    ),
    resourceReference: token(
      input.resourceReference,
      120,
      `${label} resourceReference`
    ),
    direction,
    timezone: timezone(input.timezone, `${label} timezone`),
    stalenessThresholdSeconds: integer(
      input.stalenessThresholdSeconds,
      300,
      2_592_000,
      `${label} stalenessThresholdSeconds`
    )
  });
}

function parseChannels(
  source: Readonly<Record<string, string | undefined>>
): readonly CalendarConfiguredChannel[] {
  const values = parseArray(source, 'CALENDAR_CHANNELS_JSON');
  const codes = new Set<string>();
  return Object.freeze(
    values.map((value, index) => {
      if (!plainRecord(value))
        configurationError(
          `CALENDAR_CHANNELS_JSON entry ${index + 1} is invalid.`
        );
      const base = channelBase(value, index);
      if (codes.has(base.code))
        configurationError('CALENDAR_CHANNELS_JSON contains duplicate codes.');
      codes.add(base.code);
      if (value.provider === 'google') {
        exactKeys(
          value,
          [
            'calendarId',
            'code',
            'credentialReference',
            'direction',
            'label',
            'permissionProfile',
            'provider',
            'publicationSummary',
            'resourceReference',
            'stalenessThresholdSeconds',
            'timezone'
          ],
          `CALENDAR_CHANNELS_JSON entry ${index + 1}`
        );
        if (
          value.permissionProfile !== 'owned' &&
          value.permissionProfile !== 'shared'
        ) {
          configurationError(
            `CALENDAR_CHANNELS_JSON entry ${index + 1} permissionProfile is invalid.`
          );
        }
        const calendarId = bounded(
          value.calendarId,
          1_024,
          `CALENDAR_CHANNELS_JSON entry ${index + 1} calendarId`
        );
        if (calendarId === 'primary')
          configurationError(
            'Google Calendar channels require an exact calendar ID.'
          );
        return Object.freeze({
          ...base,
          provider: 'google' as const,
          calendarId,
          permissionProfile: value.permissionProfile,
          publicationSummary: bounded(
            value.publicationSummary,
            100,
            `CALENDAR_CHANNELS_JSON entry ${index + 1} publicationSummary`
          )
        });
      }
      if (value.provider === 'icalendar') {
        exactKeys(
          value,
          [
            'code',
            'credentialReference',
            'direction',
            ...(value.eventSelection === undefined ? [] : ['eventSelection']),
            'label',
            'provider',
            'resourceReference',
            'stalenessThresholdSeconds',
            'timezone'
          ],
          `CALENDAR_CHANNELS_JSON entry ${index + 1}`
        );
        if (base.direction !== 'import') {
          configurationError(
            'iCalendar feed connections are inbound; configure outbound feeds separately.'
          );
        }
        if (
          value.eventSelection !== undefined &&
          value.eventSelection !== 'all-events' &&
          value.eventSelection !== 'airbnb-reservations'
        )
          configurationError('iCalendar eventSelection is invalid.');
        return Object.freeze({
          ...base,
          provider: 'icalendar' as const,
          direction: 'import' as const,
          ...(value.eventSelection === undefined
            ? {}
            : { eventSelection: value.eventSelection })
        });
      }
      configurationError(
        `CALENDAR_CHANNELS_JSON entry ${index + 1} provider is invalid.`
      );
    })
  );
}

function parseCredentials(
  source: Readonly<Record<string, string | undefined>>
): readonly CalendarConfiguredCredential[] {
  const values = parseArray(source, 'CALENDAR_CREDENTIALS_JSON');
  const references = new Set<string>();
  return Object.freeze(
    values.map((value, index) => {
      const label = `CALENDAR_CREDENTIALS_JSON entry ${index + 1}`;
      if (!plainRecord(value)) configurationError(`${label} is invalid.`);
      const reference = token(value.reference, 128, `${label} reference`);
      if (references.has(reference))
        configurationError(
          'CALENDAR_CREDENTIALS_JSON contains duplicate references.'
        );
      references.add(reference);
      if (value.provider === 'google') {
        exactKeys(value, ['provider', 'reference', 'refreshToken'], label);
        return Object.freeze({
          reference,
          provider: 'google' as const,
          refreshToken: bounded(
            value.refreshToken,
            4_096,
            `${label} refreshToken`
          )
        });
      }
      if (value.provider === 'icalendar') {
        exactKeys(
          value,
          ['allowedOrigins', 'feedUrl', 'provider', 'reference'],
          label
        );
        if (
          !Array.isArray(value.allowedOrigins) ||
          value.allowedOrigins.length === 0 ||
          value.allowedOrigins.length > 8
        )
          configurationError(`${label} allowedOrigins is invalid.`);
        const allowedOrigins = Object.freeze(
          value.allowedOrigins.map((origin, originIndex) => {
            const url = new URL(
              publicHttpsUrl(
                origin,
                `${label} allowedOrigins ${originIndex + 1}`
              )
            );
            if (url.href !== `${url.origin}/`)
              configurationError(
                `${label} allowedOrigins must contain origins only.`
              );
            return url.origin;
          })
        );
        const feedUrl = publicHttpsUrl(value.feedUrl, `${label} feedUrl`);
        if (!allowedOrigins.includes(new URL(feedUrl).origin)) {
          configurationError(`${label} feedUrl origin is not allowlisted.`);
        }
        return Object.freeze({
          reference,
          provider: 'icalendar' as const,
          feedUrl,
          allowedOrigins
        });
      }
      configurationError(`${label} provider is invalid.`);
    })
  );
}

function parseExports(
  source: Readonly<Record<string, string | undefined>>
): readonly CalendarICalendarExport[] {
  const values = parseArray(source, 'CALENDAR_ICALENDAR_EXPORTS_JSON');
  const hashes = new Set<string>();
  return Object.freeze(
    values.map((value, index) => {
      const label = `CALENDAR_ICALENDAR_EXPORTS_JSON entry ${index + 1}`;
      if (!plainRecord(value)) configurationError(`${label} is invalid.`);
      exactKeys(
        value,
        [
          'productId',
          'rangeFutureDays',
          'rangePastDays',
          'resourceReference',
          'sourceCode',
          'summary',
          'tokenHash',
          'uidDomain'
        ],
        label
      );
      if (typeof value.tokenHash !== 'string' || !HASH.test(value.tokenHash)) {
        configurationError(`${label} tokenHash is invalid.`);
      }
      if (hashes.has(value.tokenHash))
        configurationError(
          'CALENDAR_ICALENDAR_EXPORTS_JSON contains duplicate token hashes.'
        );
      hashes.add(value.tokenHash);
      const productId = bounded(value.productId, 255, `${label} productId`);
      if (!/^[\x20-\x7e]+$/u.test(productId))
        configurationError(`${label} productId is invalid.`);
      const uidDomain = bounded(value.uidDomain, 253, `${label} uidDomain`);
      if (uidDomain !== uidDomain.toLowerCase() || !DOMAIN.test(uidDomain)) {
        configurationError(`${label} uidDomain is invalid.`);
      }
      return Object.freeze({
        tokenHash: value.tokenHash,
        resourceReference: token(
          value.resourceReference,
          120,
          `${label} resourceReference`
        ),
        sourceCode: token(value.sourceCode, 64, `${label} sourceCode`),
        productId,
        uidDomain,
        summary: bounded(value.summary, 100, `${label} summary`),
        rangePastDays: integer(
          value.rangePastDays,
          0,
          366,
          `${label} rangePastDays`
        ),
        rangeFutureDays: integer(
          value.rangeFutureDays,
          1,
          1_095,
          `${label} rangeFutureDays`
        )
      });
    })
  );
}

export function configuredCalendarProviderKey(
  channel: CalendarConfiguredChannel,
  credential: CalendarConfiguredCredential
): string {
  if (
    credential.reference !== channel.credentialReference ||
    credential.provider !== channel.provider
  ) {
    configurationError(
      `Channel ${channel.code} has no matching provider credential.`
    );
  }
  const authority =
    channel.provider === 'google'
      ? channel.calendarId
      : credential.provider === 'icalendar'
        ? credential.feedUrl
        : configurationError(
            `Channel ${channel.code} has an invalid credential.`
          );
  const namespace =
    channel.provider === 'google' ? 'google-calendar' : 'icalendar-feed';
  return createHash('sha256')
    .update(`${namespace}\0${authority}`, 'utf8')
    .digest('hex');
}

/**
 * Parse server-only Calendar configuration from an installation's environment.
 * It reads no Google variable unless a Google channel is configured.
 */
export function readCalendarConfiguration(
  environment: Readonly<Record<string, string | undefined>>
): CalendarConfiguration {
  const channels = parseChannels(environment);
  const credentials = parseCredentials(environment);
  for (const channel of channels) {
    const credential = credentials.find(
      (candidate) => candidate.reference === channel.credentialReference
    );
    if (!credential || credential.provider !== channel.provider) {
      configurationError(
        `Channel ${channel.code} has no matching provider credential.`
      );
    }
  }
  const google = channels.some((channel) => channel.provider === 'google')
    ? Object.freeze({
        clientId: required(environment, 'GOOGLE_CALENDAR_CLIENT_ID', 512),
        clientSecret: required(
          environment,
          'GOOGLE_CALENDAR_CLIENT_SECRET',
          512
        ),
        redirectUri: oauthRedirectUri(
          required(environment, 'GOOGLE_CALENDAR_REDIRECT_URI', 2_048),
          'GOOGLE_CALENDAR_REDIRECT_URI'
        )
      })
    : undefined;
  return Object.freeze({
    channels,
    credentials,
    iCalendarExports: parseExports(environment),
    ...(google ? { google } : {})
  });
}

export function hashCalendarBearerToken(tokenValue: string): string {
  if (
    typeof tokenValue !== 'string' ||
    tokenValue.length < 43 ||
    tokenValue.length > 128 ||
    !/^[A-Za-z0-9_-]+$/u.test(tokenValue)
  )
    return '';
  return createHash('sha256')
    .update(`carlinacms-calendar-feed-v1\0${tokenValue}`, 'utf8')
    .digest('hex');
}
