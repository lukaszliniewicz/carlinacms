import { createHash } from 'node:crypto';

import { calendarProtectedValueFingerprint } from '@carlinacms/module-calendar/server/protected-values';

import {
  GOOGLE_CALENDAR_API_BASE_URL,
  GoogleCalendarIntegrationError,
  googleCalendarBounds,
  type GoogleCalendarAccessRole,
  type GoogleCalendarApiClient,
  type GoogleCalendarApiClientConfig,
  type GoogleCalendarAvailabilityEvent,
  type GoogleCalendarExecutionContext,
  type GoogleCalendarPermissionProfile,
  type GoogleCalendarProviderCallContext,
  type GoogleCalendarPublicationCancellationRequest,
  type GoogleCalendarPublicationRequest,
  type GoogleCalendarPublicationResult,
  type GoogleCalendarStopWatchRequest,
  type GoogleCalendarSyncRequest,
  type GoogleCalendarWatchRequest
} from './contracts';
import {
  boundedString,
  civilDate,
  compareCivilDates,
  exactKeys,
  invalidConfig,
  invalidRequest,
  isoInstant,
  plainRecord,
  positiveInteger,
  publicHttpsUrl,
  timeoutMilliseconds
} from './validation';

const CONFIG_KEYS = new Set([
  'accessTokenProvider',
  'calendarId',
  'clock',
  'fetch',
  'permissionProfile',
  'publicationSummary',
  'timeoutMilliseconds'
]);
const CONFIG_REQUIRED_KEYS = new Set([
  'accessTokenProvider',
  'calendarId',
  'permissionProfile',
  'publicationSummary'
]);
const SYNC_KEYS = new Set(['mode', 'syncToken', 'timeMin']);
const PUBLICATION_KEYS = new Set([
  'endDate',
  'publicationKey',
  'sourceRevision',
  'startDate',
  'state'
]);
const PUBLICATION_CANCELLATION_KEYS = new Set([
  'providerEtag',
  'providerEventReference',
  'publicationKeyHash',
  'sourceRevision'
]);
const WATCH_KEYS = new Set([
  'callbackUrl',
  'channelId',
  'channelToken',
  'expiration'
]);
const STOP_WATCH_KEYS = new Set(['channelId', 'resourceId']);
const TIMEZONE = /^[A-Za-z0-9_+/-]{1,64}$/u;
const GOOGLE_EVENT_ID = /^[a-v0-9]{5,1024}$/u;
const PUBLICATION_MARKER = 'carlinacmsPublicationKey';
const REVISION_MARKER = 'carlinacmsSourceRevision';
const EVENT_FIELDS = [
  'id',
  'iCalUID',
  'etag',
  'status',
  'sequence',
  'start(date,dateTime,timeZone)',
  'end(date,dateTime,timeZone)',
  'updated',
  'recurrence',
  'recurringEventId',
  'originalStartTime(date,dateTime,timeZone)',
  'transparency'
].join(',');

interface NormalizedConfig {
  readonly calendarId: string;
  readonly permissionProfile: GoogleCalendarPermissionProfile;
  readonly accessTokenProvider: { getAccessToken(): Promise<string> };
  readonly publicationSummary: string;
  readonly fetch: typeof fetch;
  readonly timeoutMilliseconds: number;
  readonly now: () => Date;
}

interface ProviderResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body?: unknown;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizedConfig(
  value: GoogleCalendarApiClientConfig
): NormalizedConfig {
  const input = plainRecord(value, true);
  exactKeys(input, CONFIG_KEYS, CONFIG_REQUIRED_KEYS, true);
  const permissionProfile = input.permissionProfile;
  if (permissionProfile !== 'owned' && permissionProfile !== 'shared')
    invalidConfig();
  const calendarId = boundedString(
    input.calendarId,
    googleCalendarBounds.calendarIdCharacters,
    { config: true }
  );
  if (calendarId === 'primary') invalidConfig();
  if (
    !input.accessTokenProvider ||
    typeof input.accessTokenProvider !== 'object'
  )
    invalidConfig();
  const tokenDescriptor = Object.getOwnPropertyDescriptor(
    input.accessTokenProvider,
    'getAccessToken'
  );
  if (
    !tokenDescriptor ||
    tokenDescriptor.get ||
    tokenDescriptor.set ||
    typeof tokenDescriptor.value !== 'function'
  )
    invalidConfig();
  if (input.fetch !== undefined && typeof input.fetch !== 'function')
    invalidConfig();
  if (input.clock !== undefined) {
    if (!input.clock || typeof input.clock !== 'object') invalidConfig();
    const nowDescriptor = Object.getOwnPropertyDescriptor(input.clock, 'now');
    if (
      !nowDescriptor ||
      nowDescriptor.get ||
      nowDescriptor.set ||
      typeof nowDescriptor.value !== 'function'
    )
      invalidConfig();
  }
  return Object.freeze({
    calendarId,
    permissionProfile,
    accessTokenProvider:
      input.accessTokenProvider as NormalizedConfig['accessTokenProvider'],
    publicationSummary: boundedString(
      input.publicationSummary,
      googleCalendarBounds.summaryCharacters,
      { config: true }
    ),
    fetch: (input.fetch as typeof fetch | undefined) ?? globalThis.fetch,
    timeoutMilliseconds: timeoutMilliseconds(input.timeoutMilliseconds),
    now: input.clock
      ? () => (input.clock as { now(): Date }).now()
      : () => new Date()
  });
}

function isCancellation(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

/**
 * The access token, or the caller's cancellation when it arrives first. A
 * token provider that never settles must not hold a worker shutdown open: the
 * abandoned request settles out of sight.
 */
async function accessTokenWithinSignal(
  config: NormalizedConfig,
  signal: AbortSignal | undefined
): Promise<string> {
  const pending = config.accessTokenProvider.getAccessToken();
  if (!signal) return pending;
  if (signal.aborted) {
    void pending.catch(() => undefined);
    throw new GoogleCalendarIntegrationError('timeout', true);
  }
  return new Promise<string>((resolve, reject) => {
    const cancel = () => {
      void pending.catch(() => undefined);
      reject(new GoogleCalendarIntegrationError('timeout', true));
    };
    signal.addEventListener('abort', cancel, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener('abort', cancel);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', cancel);
        reject(error);
      }
    );
  });
}

async function mapProviderResponse(
  response: Response,
  signal?: AbortSignal
): Promise<never> {
  const status = response.status;
  if (status !== 403 && response.body) {
    try {
      await response.body.cancel();
    } catch {
      // The body is already unreadable; the status still decides the error.
    }
  }
  if (status === 401)
    throw new GoogleCalendarIntegrationError('unauthorized', false);
  if (status === 403) {
    let rateLimited = false;
    try {
      const body = providerRecord(await boundedJson(response));
      const error = providerRecord(body.error);
      const errors = error.errors;
      rateLimited =
        Array.isArray(errors) &&
        errors.some((candidate) => {
          if (
            !candidate ||
            typeof candidate !== 'object' ||
            Array.isArray(candidate)
          )
            return false;
          const reason = Reflect.get(candidate, 'reason');
          return (
            reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded'
          );
        });
    } catch (error) {
      // A cancellation is not evidence about the permission: it stays
      // retryable, while a body that is merely unparseable does not.
      if (isCancellation(error) || signal?.aborted)
        throw new GoogleCalendarIntegrationError('timeout', true);
      // An unparseable 403 remains a non-retryable permission failure.
    }
    throw new GoogleCalendarIntegrationError(
      rateLimited ? 'rate-limited' : 'forbidden',
      rateLimited
    );
  }
  if (status === 404)
    throw new GoogleCalendarIntegrationError('not-found', false);
  if (status === 409 || status === 412) {
    throw new GoogleCalendarIntegrationError('conflict', false);
  }
  if (status === 410)
    throw new GoogleCalendarIntegrationError('full-sync-required', false);
  if (status === 408 || status === 425 || status === 429) {
    throw new GoogleCalendarIntegrationError(
      status === 429 ? 'rate-limited' : 'unavailable',
      true
    );
  }
  throw new GoogleCalendarIntegrationError('unavailable', status >= 500);
}

async function boundedJson(response: Response): Promise<unknown> {
  const declared = response.headers.get('content-length');
  if (declared !== null) {
    const length = Number(declared);
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > googleCalendarBounds.bodyBytes
    ) {
      throw new GoogleCalendarIntegrationError('invalid-response', false);
    }
  }
  if (!response.body)
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > googleCalendarBounds.bodyBytes) {
        await reader.cancel();
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.concat(
        chunks.map((chunk) => Buffer.from(chunk)),
        length
      )
    );
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof GoogleCalendarIntegrationError) throw error;
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
}

function providerRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
  return value as Record<string, unknown>;
}

function providerString(
  value: unknown,
  maximum: number,
  optional = false
): string | undefined {
  if (value === undefined && optional) return undefined;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximum ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
  return value;
}

function providerSequence(value: unknown): number {
  if (value === undefined) return 0;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 2_147_483_647
  ) {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
  return value;
}

function providerInstant(value: unknown): string {
  const text = providerString(value, 64);
  const parsed = new Date(text!);
  if (!Number.isFinite(parsed.getTime())) {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
  return parsed.toISOString();
}

function responseDate(value: unknown): string {
  const record = providerRecord(value);
  if (record.dateTime !== undefined || record.timeZone !== undefined) {
    throw new GoogleCalendarIntegrationError('unsupported-event', false);
  }
  const date = providerString(record.date, 10);
  try {
    return civilDate(date);
  } catch {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
}

function normalizeProviderEvent(
  value: unknown
): GoogleCalendarAvailabilityEvent {
  const input = providerRecord(value);
  const id = providerString(input.id, googleCalendarBounds.eventIdCharacters)!;
  const providerEventKey = calendarProtectedValueFingerprint(
    'provider-event-reference',
    id
  );
  const iCalendarUid = providerString(
    input.iCalUID,
    googleCalendarBounds.providerReferenceCharacters,
    true
  );
  const etag = providerString(
    input.etag,
    googleCalendarBounds.headerCharacters,
    true
  );
  const sequence = providerSequence(input.sequence);
  const observedAt = providerInstant(input.updated);
  if (
    input.recurrence !== undefined ||
    input.recurringEventId !== undefined ||
    input.originalStartTime !== undefined
  ) {
    throw new GoogleCalendarIntegrationError('unsupported-event', false);
  }
  const status = providerString(input.status, 32, true) ?? 'confirmed';
  const cancelled =
    status === 'cancelled' || input.transparency === 'transparent';
  if (
    status !== 'cancelled' &&
    status !== 'confirmed' &&
    status !== 'tentative'
  ) {
    throw new GoogleCalendarIntegrationError('unsupported-event', false);
  }
  if (cancelled) {
    const evidenceHash = sha256(
      JSON.stringify({
        providerEventKey,
        iCalendarUid: iCalendarUid ?? null,
        etag: etag ?? null,
        sequence,
        state: 'cancelled',
        observedAt
      })
    );
    return Object.freeze({
      state: 'cancelled' as const,
      providerEventKey,
      providerEventReference: id,
      ...(iCalendarUid ? { iCalendarUid } : {}),
      ...(etag ? { providerEtag: etag } : {}),
      providerSequence: sequence,
      observedAt,
      evidenceHash
    });
  }
  if (!iCalendarUid || !etag) {
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  }
  const startDate = responseDate(input.start);
  const endDate = responseDate(input.end);
  if (startDate >= endDate)
    throw new GoogleCalendarIntegrationError('invalid-response', false);
  const evidenceHash = sha256(
    JSON.stringify({
      providerEventKey,
      iCalendarUid,
      etag,
      sequence,
      state: 'active',
      startDate,
      endDate,
      observedAt
    })
  );
  return Object.freeze({
    state: 'active' as const,
    providerEventKey,
    providerEventReference: id,
    iCalendarUid,
    providerEtag: etag,
    providerSequence: sequence,
    startDate,
    endDate,
    observedAt,
    evidenceHash
  });
}

function normalizeSyncRequest(value: GoogleCalendarSyncRequest): Readonly<{
  mode: 'full' | 'incremental';
  timeMin?: string;
  syncToken?: string;
}> {
  const input = plainRecord(value);
  exactKeys(input, SYNC_KEYS, new Set(['mode']));
  if (input.mode === 'full') {
    if (input.syncToken !== undefined || input.timeMin === undefined)
      invalidRequest();
    return Object.freeze({
      mode: 'full' as const,
      timeMin: isoInstant(input.timeMin)
    });
  }
  if (input.mode === 'incremental') {
    if (input.timeMin !== undefined || input.syncToken === undefined)
      invalidRequest();
    return Object.freeze({
      mode: 'incremental' as const,
      syncToken: boundedString(
        input.syncToken,
        googleCalendarBounds.syncTokenCharacters
      )
    });
  }
  return invalidRequest();
}

function normalizePublication(
  value: GoogleCalendarPublicationRequest
): Readonly<{
  publicationKey: string;
  sourceRevision: number;
  state: 'active' | 'cancelled';
  startDate: string;
  endDate: string;
}> {
  const input = plainRecord(value);
  exactKeys(input, PUBLICATION_KEYS, PUBLICATION_KEYS);
  if (input.state !== 'active' && input.state !== 'cancelled') invalidRequest();
  const startDate = civilDate(input.startDate);
  const endDate = civilDate(input.endDate);
  compareCivilDates(startDate, endDate);
  return Object.freeze({
    publicationKey: boundedString(input.publicationKey, 512),
    sourceRevision: positiveInteger(input.sourceRevision, 2_147_483_647),
    state: input.state,
    startDate,
    endDate
  });
}

function publicationEventId(
  calendarId: string,
  publicationKey: string
): string {
  return `cc${sha256(`google-calendar-publication\0${calendarId}\0${publicationKey}`)}`;
}

function publicationEvidence(
  eventId: string,
  request: ReturnType<typeof normalizePublication>,
  etag?: string
): string {
  return sha256(
    JSON.stringify({
      eventId,
      etag: etag ?? null,
      state: request.state,
      sourceRevision: request.sourceRevision,
      startDate: request.startDate,
      endDate: request.endDate
    })
  );
}

function publicationCancellationEvidence(
  eventId: string,
  publicationKeyHash: string,
  sourceRevision: number,
  etag?: string
): string {
  return sha256(
    JSON.stringify({
      eventId,
      publicationKeyHash,
      sourceRevision,
      state: 'cancelled',
      etag: etag ?? null
    })
  );
}

function publicationBody(
  config: NormalizedConfig,
  request: ReturnType<typeof normalizePublication>
): Record<string, unknown> {
  const publicationKeyHash = sha256(request.publicationKey);
  return {
    id: publicationEventId(config.calendarId, request.publicationKey),
    summary: config.publicationSummary,
    status: 'confirmed',
    transparency: 'opaque',
    visibility: 'private',
    sequence: request.sourceRevision,
    start: { date: request.startDate },
    end: { date: request.endDate },
    extendedProperties: {
      private: {
        [PUBLICATION_MARKER]: publicationKeyHash,
        [REVISION_MARKER]: String(request.sourceRevision)
      }
    }
  };
}

function existingPublicationMatches(
  existing: Record<string, unknown>,
  desired: Record<string, unknown>
): boolean {
  return (
    existing.status === desired.status &&
    existing.summary === desired.summary &&
    existing.transparency === desired.transparency &&
    existing.visibility === desired.visibility &&
    existing.sequence === desired.sequence &&
    JSON.stringify(existing.start) === JSON.stringify(desired.start) &&
    JSON.stringify(existing.end) === JSON.stringify(desired.end) &&
    JSON.stringify(existing.extendedProperties) ===
      JSON.stringify(desired.extendedProperties)
  );
}

function ownsPublication(
  existing: Record<string, unknown>,
  publicationKey: string
): boolean {
  const extended = existing.extendedProperties;
  if (!extended || typeof extended !== 'object' || Array.isArray(extended))
    return false;
  const privateValues = Reflect.get(extended, 'private');
  return (
    !!privateValues &&
    typeof privateValues === 'object' &&
    !Array.isArray(privateValues) &&
    Reflect.get(privateValues, PUBLICATION_MARKER) === sha256(publicationKey)
  );
}

function ownsPublicationHash(
  existing: Record<string, unknown>,
  publicationKeyHash: string
): boolean {
  const extended = existing.extendedProperties;
  if (!extended || typeof extended !== 'object' || Array.isArray(extended))
    return false;
  const privateValues = Reflect.get(extended, 'private');
  return (
    !!privateValues &&
    typeof privateValues === 'object' &&
    !Array.isArray(privateValues) &&
    Reflect.get(privateValues, PUBLICATION_MARKER) === publicationKeyHash
  );
}

export function createGoogleCalendarApiClient(
  configValue: GoogleCalendarApiClientConfig
): GoogleCalendarApiClient {
  const config = normalizedConfig(configValue);
  const calendarPath = encodeURIComponent(config.calendarId);

  async function request(
    path: string,
    init: RequestInit = {},
    acceptedStatuses: readonly number[] = [200]
  ): Promise<ProviderResponse> {
    let token: string;
    try {
      token = boundedString(
        await accessTokenWithinSignal(config, init.signal ?? undefined),
        8_192,
        {
          config: true
        }
      );
    } catch (error) {
      if (error instanceof GoogleCalendarIntegrationError) throw error;
      throw new GoogleCalendarIntegrationError('unauthorized', false);
    }
    // The request's own deadline, and the caller's signal when one is given (a
    // worker shutting down), whichever comes first. Response reads share it.
    const signal = init.signal
      ? AbortSignal.any([
          init.signal,
          AbortSignal.timeout(config.timeoutMilliseconds)
        ])
      : AbortSignal.timeout(config.timeoutMilliseconds);
    let response: Response;
    try {
      response = await config.fetch(`${GOOGLE_CALENDAR_API_BASE_URL}${path}`, {
        ...init,
        redirect: 'manual',
        signal,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers
        }
      });
    } catch (error) {
      const timeout =
        error instanceof DOMException &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new GoogleCalendarIntegrationError(
        timeout ? 'timeout' : 'unavailable',
        true
      );
    }
    if (!acceptedStatuses.includes(response.status)) {
      await mapProviderResponse(response, signal);
    }
    if (response.status === 204)
      return { status: response.status, headers: response.headers };
    try {
      return {
        status: response.status,
        headers: response.headers,
        body: await boundedJson(response)
      };
    } catch (error) {
      if (isCancellation(error) || signal.aborted)
        throw new GoogleCalendarIntegrationError('timeout', true);
      throw error;
    }
  }

  async function readPublication(
    eventId: string,
    signal?: AbortSignal
  ): Promise<Record<string, unknown> | null> {
    const result = await request(
      `/calendars/${calendarPath}/events/${encodeURIComponent(eventId)}?fields=${encodeURIComponent(
        [
          'id',
          'etag',
          'status',
          'summary',
          'transparency',
          'visibility',
          'sequence',
          'start(date)',
          'end(date)',
          'extendedProperties'
        ].join(',')
      )}`,
      { ...(signal ? { signal } : {}) },
      [200, 404]
    );
    return result.status === 404 ? null : providerRecord(result.body);
  }

  return Object.freeze({
    async verifyTarget() {
      const result = await request(
        `/users/me/calendarList/${calendarPath}?fields=id,accessRole,timeZone,deleted`
      );
      const body = providerRecord(result.body);
      if (body.deleted === true)
        throw new GoogleCalendarIntegrationError('not-found', false);
      const returnedId = providerString(
        body.id,
        googleCalendarBounds.calendarIdCharacters
      );
      if (returnedId !== config.calendarId) {
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      const accessRoleValue = providerString(body.accessRole, 32);
      const accessRole: GoogleCalendarAccessRole =
        accessRoleValue === 'owner'
          ? 'owner'
          : accessRoleValue === 'writer'
            ? 'writer'
            : (() => {
                throw new GoogleCalendarIntegrationError('forbidden', false);
              })();
      if (config.permissionProfile === 'owned' && accessRole !== 'owner') {
        throw new GoogleCalendarIntegrationError('forbidden', false);
      }
      const timezone = providerString(body.timeZone, 64)!;
      if (!TIMEZONE.test(timezone)) {
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      try {
        new Intl.DateTimeFormat('en', { timeZone: timezone });
      } catch {
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      return Object.freeze({
        providerCalendarKey: sha256(`google-calendar\0${config.calendarId}`),
        accessRole,
        timezone
      });
    },

    async sync(
      requestValue: GoogleCalendarSyncRequest,
      execution?: GoogleCalendarExecutionContext
    ) {
      if (
        execution !== undefined &&
        (!execution ||
          typeof execution !== 'object' ||
          typeof execution.checkpoint !== 'function')
      )
        invalidRequest();
      const syncRequest = normalizeSyncRequest(requestValue);
      const events: GoogleCalendarAvailabilityEvent[] = [];
      const seen = new Set<string>();
      let pageToken: string | undefined;
      let nextSyncToken: string | undefined;
      for (let page = 0; page < googleCalendarBounds.pages; page += 1) {
        await execution?.checkpoint();
        const query = new URLSearchParams({
          fields: `items(${EVENT_FIELDS}),nextPageToken,nextSyncToken`,
          maxResults: '2500',
          showDeleted: 'true',
          singleEvents: 'false'
        });
        if (syncRequest.mode === 'full')
          query.set('timeMin', syncRequest.timeMin!);
        else query.set('syncToken', syncRequest.syncToken!);
        if (pageToken) query.set('pageToken', pageToken);
        const result = await request(
          `/calendars/${calendarPath}/events?${query.toString()}`,
          { ...(execution?.signal ? { signal: execution.signal } : {}) }
        );
        const body = providerRecord(result.body);
        const items = body.items ?? [];
        if (!Array.isArray(items))
          throw new GoogleCalendarIntegrationError('invalid-response', false);
        for (const item of items) {
          const event = normalizeProviderEvent(item);
          if (seen.has(event.providerEventReference)) {
            throw new GoogleCalendarIntegrationError('invalid-response', false);
          }
          seen.add(event.providerEventReference);
          events.push(event);
          if (events.length > googleCalendarBounds.events) {
            throw new GoogleCalendarIntegrationError('invalid-response', false);
          }
        }
        const followingPage = providerString(body.nextPageToken, 2_048, true);
        const finalToken = providerString(
          body.nextSyncToken,
          googleCalendarBounds.syncTokenCharacters,
          true
        );
        if (followingPage && finalToken) {
          throw new GoogleCalendarIntegrationError('invalid-response', false);
        }
        if (followingPage) {
          pageToken = followingPage;
          continue;
        }
        nextSyncToken = finalToken;
        break;
      }
      if (!nextSyncToken)
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      events.sort((left, right) =>
        left.providerEventKey.localeCompare(right.providerEventKey)
      );
      const snapshotHash = sha256(
        JSON.stringify({
          mode: syncRequest.mode,
          events: events.map((event) => event.evidenceHash)
        })
      );
      return Object.freeze({
        mode: syncRequest.mode,
        nextSyncToken,
        events: Object.freeze(events),
        snapshotHash
      });
    },

    async publish(
      requestValue: GoogleCalendarPublicationRequest,
      execution?: GoogleCalendarProviderCallContext
    ): Promise<GoogleCalendarPublicationResult> {
      const signal = execution?.signal;
      const publication = normalizePublication(requestValue);
      const eventId = publicationEventId(
        config.calendarId,
        publication.publicationKey
      );
      if (!GOOGLE_EVENT_ID.test(eventId)) invalidRequest();
      const existing = await readPublication(eventId, signal);
      if (publication.state === 'cancelled') {
        if (!existing) {
          return Object.freeze({
            kind: 'replay' as const,
            providerEventReference: eventId,
            evidenceHash: publicationEvidence(eventId, publication)
          });
        }
        if (!ownsPublication(existing, publication.publicationKey)) {
          throw new GoogleCalendarIntegrationError('conflict', false);
        }
        const etag = providerString(
          existing.etag,
          googleCalendarBounds.headerCharacters
        );
        await request(
          `/calendars/${calendarPath}/events/${encodeURIComponent(eventId)}?sendUpdates=none`,
          {
            method: 'DELETE',
            headers: { 'if-match': etag! },
            ...(signal ? { signal } : {})
          },
          [204]
        );
        return Object.freeze({
          kind: 'cancelled' as const,
          providerEventReference: eventId,
          evidenceHash: publicationEvidence(eventId, publication, etag)
        });
      }
      const body = publicationBody(config, publication);
      if (existing) {
        if (!ownsPublication(existing, publication.publicationKey)) {
          throw new GoogleCalendarIntegrationError('conflict', false);
        }
        const existingEtag = providerString(
          existing.etag,
          googleCalendarBounds.headerCharacters
        )!;
        if (existingPublicationMatches(existing, body)) {
          return Object.freeze({
            kind: 'replay' as const,
            providerEventReference: eventId,
            providerEtag: existingEtag,
            evidenceHash: publicationEvidence(
              eventId,
              publication,
              existingEtag
            )
          });
        }
        const { id: _eventId, ...patchBody } = body;
        const result = await request(
          `/calendars/${calendarPath}/events/${encodeURIComponent(eventId)}?sendUpdates=none&fields=id,etag`,
          {
            method: 'PATCH',
            headers: { 'if-match': existingEtag },
            body: JSON.stringify(patchBody),
            ...(signal ? { signal } : {})
          }
        );
        const updated = providerRecord(result.body);
        const returnedId = providerString(
          updated.id,
          googleCalendarBounds.eventIdCharacters
        );
        const etag = providerString(
          updated.etag,
          googleCalendarBounds.headerCharacters
        );
        if (returnedId !== eventId) {
          throw new GoogleCalendarIntegrationError('invalid-response', false);
        }
        return Object.freeze({
          kind: 'updated' as const,
          providerEventReference: eventId,
          providerEtag: etag!,
          evidenceHash: publicationEvidence(eventId, publication, etag)
        });
      }
      const result = await request(
        `/calendars/${calendarPath}/events?sendUpdates=none&fields=id,etag`,
        {
          method: 'POST',
          body: JSON.stringify(body),
          ...(signal ? { signal } : {})
        }
      );
      const created = providerRecord(result.body);
      const returnedId = providerString(
        created.id,
        googleCalendarBounds.eventIdCharacters
      );
      const etag = providerString(
        created.etag,
        googleCalendarBounds.headerCharacters
      );
      if (returnedId !== eventId)
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      return Object.freeze({
        kind: 'created' as const,
        providerEventReference: eventId,
        providerEtag: etag!,
        evidenceHash: publicationEvidence(eventId, publication, etag)
      });
    },

    async cancelPublication(
      requestValue: GoogleCalendarPublicationCancellationRequest,
      execution?: GoogleCalendarProviderCallContext
    ) {
      const signal = execution?.signal;
      const input = plainRecord(requestValue);
      exactKeys(
        input,
        PUBLICATION_CANCELLATION_KEYS,
        new Set([
          'providerEventReference',
          'publicationKeyHash',
          'sourceRevision'
        ])
      );
      const providerEventReference = boundedString(
        input.providerEventReference,
        googleCalendarBounds.eventIdCharacters
      );
      if (!GOOGLE_EVENT_ID.test(providerEventReference)) invalidRequest();
      const publicationKeyHash = boundedString(input.publicationKeyHash, 64);
      if (!/^[0-9a-f]{64}$/u.test(publicationKeyHash)) invalidRequest();
      const sourceRevision = positiveInteger(
        input.sourceRevision,
        2_147_483_647
      );
      const storedEtag =
        input.providerEtag === undefined
          ? undefined
          : boundedString(
              input.providerEtag,
              googleCalendarBounds.headerCharacters
            );
      const existing = await readPublication(providerEventReference, signal);
      if (!existing) {
        return Object.freeze({
          kind: 'replay' as const,
          providerEventReference,
          evidenceHash: publicationCancellationEvidence(
            providerEventReference,
            publicationKeyHash,
            sourceRevision
          )
        });
      }
      if (!ownsPublicationHash(existing, publicationKeyHash)) {
        throw new GoogleCalendarIntegrationError('conflict', false);
      }
      const currentEtag = providerString(
        existing.etag,
        googleCalendarBounds.headerCharacters
      )!;
      if (storedEtag !== undefined && storedEtag !== currentEtag) {
        throw new GoogleCalendarIntegrationError('conflict', false);
      }
      await request(
        `/calendars/${calendarPath}/events/${encodeURIComponent(providerEventReference)}?sendUpdates=none`,
        {
          method: 'DELETE',
          headers: { 'if-match': currentEtag },
          ...(signal ? { signal } : {})
        },
        [204]
      );
      return Object.freeze({
        kind: 'cancelled' as const,
        providerEventReference,
        evidenceHash: publicationCancellationEvidence(
          providerEventReference,
          publicationKeyHash,
          sourceRevision,
          currentEtag
        )
      });
    },

    async createWatch(requestValue: GoogleCalendarWatchRequest) {
      const input = plainRecord(requestValue);
      exactKeys(
        input,
        WATCH_KEYS,
        new Set(['callbackUrl', 'channelId', 'channelToken'])
      );
      const channelId = boundedString(
        input.channelId,
        googleCalendarBounds.watchIdCharacters,
        {
          token: true
        }
      );
      const channelToken = boundedString(
        input.channelToken,
        googleCalendarBounds.watchTokenCharacters,
        { minimum: 32, token: true }
      );
      const callbackUrl = publicHttpsUrl(input.callbackUrl);
      let expiration: string | undefined;
      if (input.expiration !== undefined) {
        expiration = isoInstant(input.expiration);
        const now = config.now();
        if (
          !(now instanceof Date) ||
          !Number.isFinite(now.getTime()) ||
          new Date(expiration).getTime() <= now.getTime()
        )
          invalidRequest();
      }
      const result = await request(
        `/calendars/${calendarPath}/events/watch?fields=id,resourceId,resourceUri,expiration`,
        {
          method: 'POST',
          body: JSON.stringify({
            id: channelId,
            type: 'web_hook',
            address: callbackUrl,
            token: channelToken,
            ...(expiration
              ? { expiration: String(new Date(expiration).getTime()) }
              : {})
          })
        }
      );
      const body = providerRecord(result.body);
      const returnedId = providerString(
        body.id,
        googleCalendarBounds.watchIdCharacters
      );
      if (returnedId !== channelId) {
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      const resourceId = providerString(
        body.resourceId,
        googleCalendarBounds.watchResourceCharacters
      )!;
      const resourceUriValue = providerString(
        body.resourceUri,
        googleCalendarBounds.providerReferenceCharacters
      )!;
      let resourceUri: string;
      try {
        resourceUri = publicHttpsUrl(resourceUriValue);
      } catch {
        throw new GoogleCalendarIntegrationError('invalid-response', false);
      }
      let returnedExpiration: string | undefined;
      if (body.expiration !== undefined) {
        const milliseconds = Number(body.expiration);
        if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) {
          throw new GoogleCalendarIntegrationError('invalid-response', false);
        }
        returnedExpiration = new Date(milliseconds).toISOString();
      }
      return Object.freeze({
        channelId,
        resourceId,
        resourceUri,
        ...(returnedExpiration ? { expiration: returnedExpiration } : {})
      });
    },

    async stopWatch(requestValue: GoogleCalendarStopWatchRequest) {
      const input = plainRecord(requestValue);
      exactKeys(input, STOP_WATCH_KEYS, STOP_WATCH_KEYS);
      const channelId = boundedString(
        input.channelId,
        googleCalendarBounds.watchIdCharacters,
        {
          token: true
        }
      );
      const resourceId = boundedString(
        input.resourceId,
        googleCalendarBounds.watchResourceCharacters
      );
      await request(
        '/channels/stop',
        {
          method: 'POST',
          body: JSON.stringify({ id: channelId, resourceId })
        },
        [204]
      );
    }
  });
}
