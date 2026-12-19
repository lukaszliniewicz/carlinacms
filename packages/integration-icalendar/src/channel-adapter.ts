import {
  CalendarChannelAdapterError,
  type CalendarChannelAdapter,
  type CalendarChannelExecutionContext
} from '@carlinacms/module-calendar/server/channel-sync';

import {
  ICalendarIntegrationError,
  iCalendarAvailabilityBounds,
  type ICalendarFeedClient
} from './contracts';

interface CursorV1 {
  readonly version: 1;
  readonly snapshotProfile?: 'airbnb-reservations-v1';
  readonly etag?: string;
  readonly lastModified?: string;
}

function parseCursor(value: string): CursorV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new CalendarChannelAdapterError('invalid-response', false);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CalendarChannelAdapterError('invalid-response', false);
  }
  const input = parsed as Record<string, unknown>;
  const keys = Object.keys(input).sort();
  const expected = [
    ...(input.snapshotProfile === undefined ? [] : ['snapshotProfile']),
    ...(input.etag === undefined ? [] : ['etag']),
    ...(input.lastModified === undefined ? [] : ['lastModified']),
    'version'
  ].sort();
  if (
    keys.length !== expected.length ||
    keys.some((key, index) => key !== expected[index]) ||
    input.version !== 1 ||
    (input.snapshotProfile !== undefined &&
      input.snapshotProfile !== 'airbnb-reservations-v1') ||
    (input.etag !== undefined &&
      (typeof input.etag !== 'string' ||
        input.etag.length === 0 ||
        input.etag.length > iCalendarAvailabilityBounds.headerCharacters)) ||
    (input.lastModified !== undefined &&
      (typeof input.lastModified !== 'string' ||
        input.lastModified.length === 0 ||
        input.lastModified.length >
          iCalendarAvailabilityBounds.headerCharacters ||
        !Number.isFinite(Date.parse(input.lastModified))))
  ) {
    throw new CalendarChannelAdapterError('invalid-response', false);
  }
  return Object.freeze({
    version: 1 as const,
    ...(input.snapshotProfile
      ? { snapshotProfile: input.snapshotProfile as 'airbnb-reservations-v1' }
      : {}),
    ...(input.etag ? { etag: input.etag as string } : {}),
    ...(input.lastModified
      ? { lastModified: input.lastModified as string }
      : {})
  });
}

function serializeCursor(value: CursorV1): string | undefined {
  if (!value.etag && !value.lastModified) return undefined;
  return JSON.stringify({
    version: 1,
    ...(value.snapshotProfile
      ? { snapshotProfile: value.snapshotProfile }
      : {}),
    ...(value.etag ? { etag: value.etag } : {}),
    ...(value.lastModified ? { lastModified: value.lastModified } : {})
  });
}

function mappedError(error: unknown): never {
  if (!(error instanceof ICalendarIntegrationError)) {
    throw new CalendarChannelAdapterError('unavailable', true);
  }
  throw new CalendarChannelAdapterError(
    error.code === 'invalid-feed' || error.code === 'feed-too-large'
      ? 'invalid-response'
      : error.code === 'invalid-config'
        ? 'forbidden'
        : 'unavailable',
    error.retryable
  );
}

export function createICalendarChannelAdapter(
  feedClient: ICalendarFeedClient
): CalendarChannelAdapter {
  if (
    !feedClient ||
    typeof feedClient !== 'object' ||
    typeof feedClient.read !== 'function' ||
    (feedClient.snapshotProfile !== undefined &&
      feedClient.snapshotProfile !== 'airbnb-reservations-v1')
  ) {
    throw new TypeError('iCalendar channel adapter configuration is invalid.');
  }
  return Object.freeze({
    async synchronize(
      request: Readonly<{ mode: 'full' | 'incremental'; cursor?: string }>,
      context: CalendarChannelExecutionContext
    ) {
      if (
        !request ||
        typeof request !== 'object' ||
        (request.mode !== 'full' && request.mode !== 'incremental') ||
        (request.mode === 'full' && request.cursor !== undefined) ||
        (request.mode === 'incremental' &&
          (typeof request.cursor !== 'string' || request.cursor.length === 0))
      ) {
        throw new CalendarChannelAdapterError('invalid-response', false);
      }
      const prior =
        request.mode === 'incremental'
          ? parseCursor(request.cursor!)
          : undefined;
      if (prior && prior.snapshotProfile !== feedClient.snapshotProfile) {
        throw new CalendarChannelAdapterError('full-sync-required', true);
      }
      try {
        await context.checkpoint();
        const result = await feedClient.read(
          prior
            ? {
                ...(prior.etag ? { etag: prior.etag } : {}),
                ...(prior.lastModified
                  ? { lastModified: prior.lastModified }
                  : {})
              }
            : undefined,
          { ...(context.signal ? { signal: context.signal } : {}) }
        );
        await context.checkpoint();
        if (result.kind === 'not-modified') {
          return Object.freeze({
            mode: request.mode,
            coverage: 'delta' as const,
            ...(request.cursor ? { cursor: request.cursor } : {}),
            events: Object.freeze([])
          });
        }
        const cursor = serializeCursor({
          version: 1,
          ...(feedClient.snapshotProfile
            ? { snapshotProfile: feedClient.snapshotProfile }
            : {}),
          ...(result.etag ? { etag: result.etag } : {}),
          ...(result.lastModified ? { lastModified: result.lastModified } : {})
        });
        return Object.freeze({
          mode: request.mode,
          coverage: 'complete' as const,
          snapshotHash: result.value.snapshotHash,
          ...(cursor ? { cursor } : {}),
          events: result.value.events
        });
      } catch (error) {
        if (error instanceof CalendarChannelAdapterError) throw error;
        mappedError(error);
      }
    }
  });
}
