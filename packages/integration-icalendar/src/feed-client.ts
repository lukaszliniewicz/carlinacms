import {
  ICalendarIntegrationError,
  iCalendarAvailabilityBounds,
  type ICalendarFeedClient,
  type ICalendarFeedClientConfig,
  type ICalendarFeedReadRequest,
  type ICalendarEventSelection
} from './contracts';
import { parseICalendarAvailabilityFeed } from './parser';

// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const CONFIG_KEYS = new Set([
  'allowedOrigins',
  'eventSelection',
  'feedUrl',
  'fetch',
  'maximumBytes',
  'timeoutMilliseconds',
  'userAgent'
]);
const REQUEST_KEYS = new Set(['etag', 'lastModified']);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

interface NormalizedFeedConfig {
  readonly eventSelection: ICalendarEventSelection;
  readonly feedUrl: URL;
  readonly allowedOrigins: ReadonlySet<string>;
  readonly fetch: typeof fetch;
  readonly maximumBytes: number;
  readonly timeoutMilliseconds: number;
  readonly userAgent?: string;
}

function invalidConfig(): never {
  throw new ICalendarIntegrationError('invalid-config', false);
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalidConfig();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalidConfig();
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string'))
    invalidConfig();
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || descriptor.get || descriptor.set)
      invalidConfig();
  }
  return value as Record<string, unknown>;
}

function knownKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>
): void {
  if (Object.keys(value).some((key) => !allowed.has(key))) invalidConfig();
}

function publicHttpsUrl(value: unknown): URL {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > iCalendarAvailabilityBounds.urlCharacters ||
    value.trim() !== value
  )
    invalidConfig();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    invalidConfig();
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
    invalidConfig();
  return url;
}

function positiveBound(
  value: unknown,
  fallback: number,
  maximum: number
): number {
  if (value === undefined) return fallback;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  )
    invalidConfig();
  return value;
}

function optionalHeader(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > iCalendarAvailabilityBounds.headerCharacters ||
    CONTROL.test(value) ||
    value.trim() !== value
  )
    invalidConfig();
  return value;
}

function normalizeConfig(
  value: ICalendarFeedClientConfig
): NormalizedFeedConfig {
  const input = record(value);
  knownKeys(input, CONFIG_KEYS);
  if (
    !Array.isArray(input.allowedOrigins) ||
    input.allowedOrigins.length === 0 ||
    input.allowedOrigins.length > iCalendarAvailabilityBounds.allowedOrigins
  )
    invalidConfig();
  const origins = new Set<string>();
  for (const candidate of input.allowedOrigins) {
    const url = publicHttpsUrl(candidate);
    if (url.href !== `${url.origin}/`) invalidConfig();
    origins.add(url.origin);
  }
  if (origins.size !== input.allowedOrigins.length) invalidConfig();
  const feedUrl = publicHttpsUrl(input.feedUrl);
  if (!origins.has(feedUrl.origin)) invalidConfig();
  if (input.fetch !== undefined && typeof input.fetch !== 'function')
    invalidConfig();
  const userAgent = optionalHeader(input.userAgent);
  if (
    input.eventSelection !== undefined &&
    input.eventSelection !== 'all-events' &&
    input.eventSelection !== 'airbnb-reservations'
  )
    invalidConfig();
  return Object.freeze({
    eventSelection: input.eventSelection ?? 'all-events',
    feedUrl,
    allowedOrigins: origins,
    fetch: (input.fetch as typeof fetch | undefined) ?? globalThis.fetch,
    maximumBytes: positiveBound(
      input.maximumBytes,
      iCalendarAvailabilityBounds.feedBytes,
      iCalendarAvailabilityBounds.feedBytes
    ),
    timeoutMilliseconds: positiveBound(
      input.timeoutMilliseconds,
      15_000,
      iCalendarAvailabilityBounds.timeoutMilliseconds
    ),
    ...(userAgent ? { userAgent } : {})
  });
}

function normalizeRequest(
  value: ICalendarFeedReadRequest | undefined
): Readonly<{ etag?: string; lastModified?: string }> {
  if (value === undefined) return Object.freeze({});
  const input = record(value);
  knownKeys(input, REQUEST_KEYS);
  const etag = optionalHeader(input.etag);
  const lastModified = optionalHeader(input.lastModified);
  if (lastModified !== undefined && !Number.isFinite(Date.parse(lastModified)))
    invalidConfig();
  return Object.freeze({
    ...(etag ? { etag } : {}),
    ...(lastModified ? { lastModified } : {})
  });
}

/**
 * Classifies a failure raised by the transport exactly as the initial fetch
 * is classified: a shutdown or the client's timeout is a retryable timeout,
 * and any other transport failure is a retryable unavailable feed. Errors
 * this module raised itself (`invalid-feed`, `feed-too-large`) keep their own
 * non-retryable contract.
 */
function failFeedRead(error: unknown): never {
  if (error instanceof ICalendarIntegrationError) throw error;
  const timeout =
    error instanceof DOMException &&
    (error.name === 'TimeoutError' || error.name === 'AbortError');
  throw new ICalendarIntegrationError(
    timeout ? 'timeout' : 'feed-unavailable',
    true
  );
}

function responseHeader(response: Response, name: string): string | undefined {
  const value = response.headers.get(name);
  if (value === null) return undefined;
  if (
    value.length === 0 ||
    value.length > iCalendarAvailabilityBounds.headerCharacters ||
    CONTROL.test(value)
  ) {
    throw new ICalendarIntegrationError('invalid-feed', false);
  }
  if (name === 'last-modified' && !Number.isFinite(Date.parse(value))) {
    throw new ICalendarIntegrationError('invalid-feed', false);
  }
  return value;
}

async function boundedBody(
  response: Response,
  maximumBytes: number
): Promise<Uint8Array> {
  const lengthHeader = response.headers.get('content-length');
  if (lengthHeader !== null) {
    const length = Number(lengthHeader);
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new ICalendarIntegrationError('invalid-feed', false);
    }
    if (length > maximumBytes)
      throw new ICalendarIntegrationError('feed-too-large', false);
  }
  if (!response.body)
    throw new ICalendarIntegrationError('invalid-feed', false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      // The caller may abort after the headers arrived; a read then rejects
      // with the raw abort reason, which still belongs to the feed contract.
      const next = await reader
        .read()
        .catch((error: unknown) => failFeedRead(error));
      if (next.done) break;
      length += next.value.byteLength;
      if (length > maximumBytes) {
        // The size refusal stands even if cancelling the body itself fails.
        await reader.cancel().catch(() => undefined);
        throw new ICalendarIntegrationError('feed-too-large', false);
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
    length
  );
}

async function fetchFeed(
  config: NormalizedFeedConfig,
  request: ReturnType<typeof normalizeRequest>,
  callerSignal?: AbortSignal
): Promise<Response> {
  let current = new URL(config.feedUrl.href);
  for (let hop = 0; hop <= iCalendarAvailabilityBounds.redirectHops; hop += 1) {
    let response: Response;
    try {
      response = await config.fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: callerSignal
          ? AbortSignal.any([
              callerSignal,
              AbortSignal.timeout(config.timeoutMilliseconds)
            ])
          : AbortSignal.timeout(config.timeoutMilliseconds),
        headers: {
          accept:
            'text/calendar, text/plain;q=0.9, application/octet-stream;q=0.5',
          ...(config.userAgent ? { 'user-agent': config.userAgent } : {}),
          ...(request.etag ? { 'if-none-match': request.etag } : {}),
          ...(request.lastModified
            ? { 'if-modified-since': request.lastModified }
            : {})
        }
      });
    } catch (error) {
      failFeedRead(error);
    }
    if (!REDIRECTS.has(response.status)) return response;
    if (hop === iCalendarAvailabilityBounds.redirectHops) {
      throw new ICalendarIntegrationError('feed-unavailable', false);
    }
    const location = response.headers.get('location');
    if (!location) throw new ICalendarIntegrationError('invalid-feed', false);
    const redirected = publicHttpsUrl(new URL(location, current).href);
    if (!config.allowedOrigins.has(redirected.origin)) invalidConfig();
    await response.body
      ?.cancel()
      .catch((error: unknown) => failFeedRead(error));
    current = redirected;
  }
  throw new ICalendarIntegrationError('feed-unavailable', false);
}

export function createICalendarFeedClient(
  configValue: ICalendarFeedClientConfig
): ICalendarFeedClient {
  const config = normalizeConfig(configValue);
  return Object.freeze({
    ...(config.eventSelection === 'airbnb-reservations'
      ? { snapshotProfile: 'airbnb-reservations-v1' as const }
      : {}),
    async read(
      requestValue?: ICalendarFeedReadRequest,
      options?: { readonly signal?: AbortSignal }
    ) {
      const request = normalizeRequest(requestValue);
      const response = await fetchFeed(config, request, options?.signal);
      const etag = responseHeader(response, 'etag');
      const lastModified = responseHeader(response, 'last-modified');
      if (response.status === 304) {
        return Object.freeze({
          kind: 'not-modified' as const,
          ...(etag ? { etag } : {}),
          ...(lastModified ? { lastModified } : {})
        });
      }
      if (response.status !== 200) {
        throw new ICalendarIntegrationError(
          'feed-unavailable',
          response.status === 408 ||
            response.status === 425 ||
            response.status === 429 ||
            response.status >= 500
        );
      }
      const contentType = response.headers.get('content-type')?.toLowerCase();
      if (contentType?.includes('text/html')) {
        throw new ICalendarIntegrationError('invalid-feed', false);
      }
      const bytes = await boundedBody(response, config.maximumBytes);
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new ICalendarIntegrationError('invalid-feed', false);
      }
      return Object.freeze({
        kind: 'snapshot' as const,
        value: parseICalendarAvailabilityFeed(text, config.eventSelection),
        ...(etag ? { etag } : {}),
        ...(lastModified ? { lastModified } : {})
      });
    }
  });
}
