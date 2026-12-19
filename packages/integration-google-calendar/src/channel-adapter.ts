import {
  CalendarChannelAdapterError,
  type CalendarChannelAdapter,
  type CalendarChannelExecutionContext
} from '@carlinacms/module-calendar/server/channel-sync';
import type { CalendarChannelPublicationAdapter } from '@carlinacms/module-calendar/server/channel-publication';

import {
  GoogleCalendarIntegrationError,
  type GoogleCalendarApiClient
} from './contracts';

export interface GoogleCalendarChannelAdapterConfig {
  readonly client: GoogleCalendarApiClient;
  /** Lower bound used whenever Google requires a new full synchronization. */
  readonly fullSyncLookbackDays?: number;
  readonly clock?: { readonly now: () => Date };
}

function mappedError(error: unknown): never {
  if (!(error instanceof GoogleCalendarIntegrationError)) {
    throw new CalendarChannelAdapterError('unavailable', true);
  }
  const code =
    error.code === 'full-sync-required'
      ? 'full-sync-required'
      : error.code === 'unsupported-event'
        ? 'unsupported-event'
        : error.code === 'unauthorized'
          ? 'unauthorized'
          : error.code === 'forbidden'
            ? 'forbidden'
            : error.code === 'rate-limited'
              ? 'rate-limited'
              : error.code === 'invalid-response'
                ? 'invalid-response'
                : 'unavailable';
  throw new CalendarChannelAdapterError(code, error.retryable);
}

export function createGoogleCalendarChannelAdapter(
  config: GoogleCalendarChannelAdapterConfig
): CalendarChannelAdapter {
  if (
    !config ||
    typeof config !== 'object' ||
    !config.client ||
    typeof config.client.sync !== 'function' ||
    (config.clock !== undefined &&
      (!config.clock || typeof config.clock.now !== 'function'))
  ) {
    throw new TypeError(
      'Google Calendar channel adapter configuration is invalid.'
    );
  }
  const lookbackDays = config.fullSyncLookbackDays ?? 31;
  if (
    !Number.isSafeInteger(lookbackDays) ||
    lookbackDays < 1 ||
    lookbackDays > 366
  ) {
    throw new TypeError(
      'Google Calendar channel adapter configuration is invalid.'
    );
  }
  const now = config.clock ? () => config.clock!.now() : () => new Date();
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
      try {
        const requestValue =
          request.mode === 'full'
            ? (() => {
                const current = now();
                if (
                  !(current instanceof Date) ||
                  !Number.isFinite(current.getTime())
                ) {
                  throw new CalendarChannelAdapterError(
                    'invalid-response',
                    false
                  );
                }
                return {
                  mode: 'full' as const,
                  timeMin: new Date(
                    current.getTime() - lookbackDays * 86_400_000
                  ).toISOString()
                };
              })()
            : { mode: 'incremental' as const, syncToken: request.cursor! };
        const result = await config.client.sync(requestValue, context);
        return Object.freeze({
          mode: result.mode,
          coverage: 'delta' as const,
          cursor: result.nextSyncToken,
          events: result.events
        });
      } catch (error) {
        if (error instanceof CalendarChannelAdapterError) throw error;
        mappedError(error);
      }
    }
  });
}

export function createGoogleCalendarPublicationAdapter(
  client: GoogleCalendarApiClient
): CalendarChannelPublicationAdapter {
  if (
    !client ||
    typeof client !== 'object' ||
    typeof client.publish !== 'function' ||
    typeof client.cancelPublication !== 'function'
  ) {
    throw new TypeError(
      'Google Calendar publication adapter configuration is invalid.'
    );
  }
  return Object.freeze({
    async publish(
      input: Parameters<CalendarChannelPublicationAdapter['publish']>[0],
      context: CalendarChannelExecutionContext
    ) {
      try {
        await context.checkpoint();
        const result = await client.publish(
          {
            publicationKey: input.publicationKey,
            sourceRevision: input.sourceRevision,
            state: 'active',
            startDate: input.startDate,
            endDate: input.endDate
          },
          { ...(context.signal ? { signal: context.signal } : {}) }
        );
        await context.checkpoint();
        return Object.freeze({
          providerEventReference: result.providerEventReference,
          ...(result.providerEtag ? { providerEtag: result.providerEtag } : {}),
          evidenceHash: result.evidenceHash
        });
      } catch (error) {
        mappedError(error);
      }
    },
    async cancel(
      input: Parameters<CalendarChannelPublicationAdapter['cancel']>[0],
      context: CalendarChannelExecutionContext
    ) {
      try {
        await context.checkpoint();
        const result = await client.cancelPublication(
          {
            publicationKeyHash: input.publicationKeyHash,
            sourceRevision: input.sourceRevision,
            providerEventReference: input.providerEventReference,
            ...(input.providerEtag ? { providerEtag: input.providerEtag } : {})
          },
          { ...(context.signal ? { signal: context.signal } : {}) }
        );
        await context.checkpoint();
        return Object.freeze({
          providerEventReference: result.providerEventReference,
          ...(result.providerEtag ? { providerEtag: result.providerEtag } : {}),
          evidenceHash: result.evidenceHash
        });
      } catch (error) {
        mappedError(error);
      }
    }
  });
}
