import { createHash, randomUUID } from 'node:crypto';

import {
  DurableWorkCollisionError,
  enqueueDurableWork,
  type EnqueueDurableWorkInput
} from '@carlinacms/sveltekit/server/durable-work';

import {
  planCalendarPublicationDelivery,
  planCalendarSyncDelivery
} from './channel-delivery';
import type { CalendarRepository } from './contracts';

const PUBLICATION_INTERVAL_MILLISECONDS = 15 * 60_000;
const RETENTION_MILLISECONDS = 7 * 86_400_000;
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const MAXIMUM_PUBLISHING_PROVIDERS = 16;
const MAXIMUM_PROVIDER_KEY_CHARACTERS = 120;
const OPTION_KEYS: ReadonlySet<string> = new Set([
  'enqueue',
  'publishingProviderKeys',
  'repository'
]);

export interface CalendarChannelScheduleResult {
  readonly syncJobs: number;
  readonly publicationJobs: number;
}

/** Installation-owned collaborators of one Calendar channel scheduler. */
export interface CalendarChannelSchedulerOptions {
  readonly repository: Pick<
    CalendarRepository,
    'listConnections' | 'readConnection'
  >;
  /** Provider keys whose connections publish availability outbound. */
  readonly publishingProviderKeys: readonly string[];
  /** Queues one planned delivery; defaults to the engine's durable work queue. */
  readonly enqueue?: (input: EnqueueDurableWorkInput) => Promise<unknown>;
}

export interface CalendarChannelScheduleOptions {
  readonly force?: boolean;
  readonly connectionId?: string;
  readonly requestId?: string;
  readonly clock?: { readonly now: () => Date };
}

export interface CalendarChannelSchedulerRunOptions {
  readonly signal?: AbortSignal;
  readonly intervalMilliseconds?: number;
  readonly reportFailure?: (error: Error) => void;
}

export interface CalendarChannelScheduler {
  schedule(
    options?: CalendarChannelScheduleOptions
  ): Promise<CalendarChannelScheduleResult>;
  run(options?: CalendarChannelSchedulerRunOptions): Promise<void>;
}

function configurationInvalid(): never {
  throw new TypeError('Calendar scheduler configuration is invalid.');
}

function publishingProviderKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAXIMUM_PROVIDER_KEY_CHARACTERS
  );
}

function validatedOptions(
  options: CalendarChannelSchedulerOptions
): CalendarChannelSchedulerOptions {
  if (
    !options ||
    typeof options !== 'object' ||
    Object.keys(options).some((key) => !OPTION_KEYS.has(key)) ||
    !Object.hasOwn(options, 'repository') ||
    !Object.hasOwn(options, 'publishingProviderKeys')
  ) {
    configurationInvalid();
  }
  const { repository, publishingProviderKeys, enqueue } = options;
  if (
    !repository ||
    typeof repository.listConnections !== 'function' ||
    typeof repository.readConnection !== 'function'
  ) {
    configurationInvalid();
  }
  if (
    !Array.isArray(publishingProviderKeys) ||
    publishingProviderKeys.length > MAXIMUM_PUBLISHING_PROVIDERS ||
    !publishingProviderKeys.every(publishingProviderKey)
  ) {
    configurationInvalid();
  }
  if (enqueue !== undefined && typeof enqueue !== 'function') {
    configurationInvalid();
  }
  return options;
}

function trustedNow(clock: { readonly now: () => Date }): Date {
  const value = clock.now();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Calendar scheduler clock is invalid.');
  }
  return new Date(value.getTime());
}

function civilDate(value: Date, dayOffset: number): string {
  return new Date(
    Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate() + dayOffset
    )
  )
    .toISOString()
    .slice(0, 10);
}

function manualCorrelation(
  kind: 'sync' | 'publish',
  connectionId: string,
  requestId: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'calendar-manual-schedule-v1',
        kind,
        connectionId,
        requestId
      ]),
      'utf8'
    )
    .digest('hex');
  return `calendar-${kind}-manual:${digest}`;
}

function waitForInterval(
  milliseconds: number,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal?.addEventListener('abort', finish, { once: true });
    if (signal?.aborted) {
      finish();
    }
  });
}

/**
 * Build the channel scheduler for one installation. It reads the options
 * once, so later changes to the caller's object do not reach it.
 */
export function createCalendarChannelScheduler(
  options: CalendarChannelSchedulerOptions
): CalendarChannelScheduler {
  const {
    repository,
    publishingProviderKeys,
    enqueue: enqueueOption
  } = validatedOptions(options);
  const publishing = new Set(publishingProviderKeys);
  const enqueue = enqueueOption ?? enqueueDurableWork;

  async function schedule(
    scheduleOptions: CalendarChannelScheduleOptions = {}
  ): Promise<CalendarChannelScheduleResult> {
    if (
      scheduleOptions.requestId !== undefined &&
      (!scheduleOptions.force || !REQUEST_ID.test(scheduleOptions.requestId))
    ) {
      throw new TypeError('Calendar scheduler request id is invalid.');
    }
    const now = trustedNow(scheduleOptions.clock ?? { now: () => new Date() });
    const summaries = await repository.listConnections(200);
    const selected = scheduleOptions.connectionId
      ? summaries.filter(
          (connection) => connection.id === scheduleOptions.connectionId
        )
      : summaries;
    if (scheduleOptions.connectionId && selected.length !== 1) {
      throw new Error('Calendar connection was not found.');
    }
    let syncJobs = 0;
    let publicationJobs = 0;
    for (const summary of selected) {
      if (summary.state !== 'active') continue;
      const connection = await repository.readConnection(summary.id);
      if (!connection) continue;
      const retentionExpiresAt = new Date(
        now.getTime() + RETENTION_MILLISECONDS
      );
      if (connection.direction !== 'export') {
        const dueAt = connection.sync.nextReconcileAt
          ? new Date(connection.sync.nextReconcileAt)
          : undefined;
        if (scheduleOptions.force || !dueAt || dueAt <= now) {
          const correlation = scheduleOptions.force
            ? manualCorrelation(
                'sync',
                connection.id,
                scheduleOptions.requestId ?? randomUUID()
              )
            : `calendar-sync:${connection.id}:${dueAt?.toISOString() ?? 'initial'}`;
          await enqueue(
            planCalendarSyncDelivery({
              connectionId: connection.id,
              correlationId: correlation,
              retentionExpiresAt
            })
          );
          syncJobs += 1;
        }
      }
      if (
        publishing.has(connection.providerKey) &&
        connection.direction !== 'import'
      ) {
        const bucket = Math.floor(
          now.getTime() / PUBLICATION_INTERVAL_MILLISECONDS
        );
        const correlation = scheduleOptions.force
          ? manualCorrelation(
              'publish',
              connection.id,
              scheduleOptions.requestId ?? randomUUID()
            )
          : `calendar-publish:${connection.id}:${bucket}`;
        const publicationPlan = planCalendarPublicationDelivery({
          connectionId: connection.id,
          correlationId: correlation,
          rangeStartDate: civilDate(now, -1),
          rangeEndDate: civilDate(now, 548),
          retentionExpiresAt
        });
        try {
          await enqueue(publicationPlan);
        } catch (error) {
          // A forced publication request's deduplication key identifies the
          // request id, connection and kind; only the day-derived range can
          // differ on a retry after UTC midnight. The original durable job
          // remains authoritative, so treat that collision as a replay.
          if (!(
            error instanceof DurableWorkCollisionError &&
            scheduleOptions.force &&
            scheduleOptions.requestId !== undefined
          )) {
            throw error;
          }
        }
        publicationJobs += 1;
      }
    }
    return Object.freeze({ syncJobs, publicationJobs });
  }

  async function run(
    runOptions: CalendarChannelSchedulerRunOptions = {}
  ): Promise<void> {
    const interval = runOptions.intervalMilliseconds ?? 60_000;
    if (
      !Number.isSafeInteger(interval) ||
      interval < 10_000 ||
      interval > 3_600_000
    ) {
      throw new TypeError('Calendar scheduler interval is invalid.');
    }
    while (!runOptions.signal?.aborted) {
      try {
        await schedule();
      } catch (error) {
        runOptions.reportFailure?.(
          error instanceof Error
            ? error
            : new Error('Calendar scheduling failed.')
        );
      }
      if (runOptions.signal?.aborted) break;
      await waitForInterval(interval, runOptions.signal);
    }
  }

  return Object.freeze({ schedule, run });
}
