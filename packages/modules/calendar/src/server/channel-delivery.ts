import { createHash } from 'node:crypto';

import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  durablePayloadHash,
  type DurableJson,
  type DurableOutboxJob,
  type DurableWorkHandler,
  type DurableWorkHandlerContext,
  type DurableWorkHandlerRegistry,
  type EnqueueDurableWorkInput
} from '@carlinacms/sveltekit/server/durable-work';

import type {
  CalendarChannelExecutionContext,
  CalendarChannelSyncRunResult
} from './channel-sync';
import { CalendarChannelAdapterError } from './channel-sync';
import type { CalendarChannelPublicationRunResult } from './channel-publication';

export const CALENDAR_CHANNEL_DURABLE_OWNER = 'carlinacms.calendar' as const;
export const CALENDAR_SYNC_DURABLE_TOPIC = 'synchronize-channel' as const;
export const CALENDAR_PUBLICATION_DURABLE_TOPIC = 'publish-channel' as const;
export const CALENDAR_SYNC_DURABLE_KEY =
  `${CALENDAR_CHANNEL_DURABLE_OWNER}:${CALENDAR_SYNC_DURABLE_TOPIC}` as const;
export const CALENDAR_PUBLICATION_DURABLE_KEY =
  `${CALENDAR_CHANNEL_DURABLE_OWNER}:${CALENDAR_PUBLICATION_DURABLE_TOPIC}` as const;
export const CALENDAR_SYNC_CONTRACT_VERSION =
  'calendar-channel-sync-v1' as const;
export const CALENDAR_PUBLICATION_CONTRACT_VERSION =
  'calendar-channel-publication-v1' as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const JOB_KEYS = Object.freeze([
  'id',
  'owner',
  'topic',
  'payload',
  'payloadClassification',
  'payloadHash',
  'deduplicationKey',
  'status',
  'attempts',
  'maxAttempts',
  'availableAt',
  'retentionExpiresAt',
  'payloadRedactedAt',
  'leaseOwner',
  'leaseToken',
  'leaseExpiresAt',
  'completedAt',
  'deadLetteredAt',
  'lastErrorCode',
  'lastErrorDiagnostic',
  'correlationId',
  'inboxReceiptId',
  'createdAt',
  'updatedAt'
] as const);
const SYNC_PAYLOAD_KEYS = Object.freeze([
  'contractVersion',
  'connectionId'
] as const);
const PUBLICATION_PAYLOAD_KEYS = Object.freeze([
  'contractVersion',
  'connectionId',
  'rangeStartDate',
  'rangeEndDate'
] as const);

export interface CalendarSyncDeliveryPayload {
  readonly contractVersion: typeof CALENDAR_SYNC_CONTRACT_VERSION;
  readonly connectionId: string;
}

export interface CalendarPublicationDeliveryPayload {
  readonly contractVersion: typeof CALENDAR_PUBLICATION_CONTRACT_VERSION;
  readonly connectionId: string;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
}

interface DeliveryPlanOptions {
  readonly correlationId: string;
  readonly retentionExpiresAt: Date;
  readonly availableAt?: Date;
  readonly maxAttempts?: number;
}

export interface PlanCalendarSyncDeliveryInput extends DeliveryPlanOptions {
  readonly connectionId: string;
}

export interface PlanCalendarPublicationDeliveryInput extends DeliveryPlanOptions {
  readonly connectionId: string;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
}

interface CalendarSyncCoordinator {
  synchronize(request: {
    readonly runId: string;
    readonly context: CalendarChannelExecutionContext;
  }): Promise<CalendarChannelSyncRunResult>;
}

interface CalendarPublicationCoordinator {
  publish(request: {
    readonly runId: string;
    readonly rangeStartDate: string;
    readonly rangeEndDate: string;
    readonly context: CalendarChannelExecutionContext;
  }): Promise<CalendarChannelPublicationRunResult>;
}

export interface CalendarChannelDeliveryHandlerOptions {
  readonly resolveSyncCoordinator: (
    connectionId: string
  ) => Promise<CalendarSyncCoordinator | null>;
  readonly resolvePublicationCoordinator: (
    connectionId: string
  ) => Promise<CalendarPublicationCoordinator | null>;
  readonly clock?: { readonly now: () => Date };
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      descriptor?.enumerable === true &&
      descriptor.get === undefined &&
      descriptor.set === undefined
    );
  });
}

function exactKeys(
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> {
  if (!plainRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === expected.length &&
    keys.every((key) => expected.includes(key))
  );
}

function knownKeys(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[]
): value is Record<string, unknown> {
  if (!plainRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => allowed.includes(key))
  );
}

function validToken(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    TOKEN.test(value)
  );
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validCivilDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  try {
    return (
      new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
    );
  } catch {
    return false;
  }
}

function validSyncPayload(
  value: unknown
): value is CalendarSyncDeliveryPayload {
  return (
    exactKeys(value, SYNC_PAYLOAD_KEYS) &&
    value.contractVersion === CALENDAR_SYNC_CONTRACT_VERSION &&
    validToken(value.connectionId, 36)
  );
}

function validPublicationPayload(
  value: unknown
): value is CalendarPublicationDeliveryPayload {
  return (
    exactKeys(value, PUBLICATION_PAYLOAD_KEYS) &&
    value.contractVersion === CALENDAR_PUBLICATION_CONTRACT_VERSION &&
    validToken(value.connectionId, 36) &&
    validCivilDate(value.rangeStartDate) &&
    validCivilDate(value.rangeEndDate) &&
    value.rangeEndDate > value.rangeStartDate
  );
}

function validPlanOptions(value: DeliveryPlanOptions): boolean {
  return (
    validToken(value.correlationId, 120) &&
    validDate(value.retentionExpiresAt) &&
    value.retentionExpiresAt > new Date() &&
    (value.availableAt === undefined || validDate(value.availableAt)) &&
    (value.availableAt === undefined ||
      value.retentionExpiresAt > value.availableAt) &&
    (value.maxAttempts === undefined ||
      (Number.isSafeInteger(value.maxAttempts) &&
        value.maxAttempts >= 1 &&
        value.maxAttempts <= 32))
  );
}

function dedupeKey(
  contractVersion: string,
  connectionId: string,
  correlationId: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([contractVersion, connectionId, correlationId]),
      'utf8'
    )
    .digest('hex');
  return `${contractVersion}-${digest}`;
}

function planned(
  topic:
    | typeof CALENDAR_SYNC_DURABLE_TOPIC
    | typeof CALENDAR_PUBLICATION_DURABLE_TOPIC,
  payload: CalendarSyncDeliveryPayload | CalendarPublicationDeliveryPayload,
  options: DeliveryPlanOptions
): EnqueueDurableWorkInput {
  return Object.freeze({
    owner: CALENDAR_CHANNEL_DURABLE_OWNER,
    topic,
    payload: payload as unknown as DurableJson,
    payloadClassification: 'restricted' as const,
    deduplicationKey: dedupeKey(
      payload.contractVersion,
      payload.connectionId,
      options.correlationId
    ),
    correlationId: options.correlationId,
    retentionExpiresAt: new Date(options.retentionExpiresAt.getTime()),
    ...(options.availableAt
      ? { availableAt: new Date(options.availableAt.getTime()) }
      : {}),
    ...(options.maxAttempts === undefined
      ? {}
      : { maxAttempts: options.maxAttempts })
  });
}

export function planCalendarSyncDelivery(
  input: PlanCalendarSyncDeliveryInput
): EnqueueDurableWorkInput {
  if (
    !knownKeys(
      input,
      [
        'connectionId',
        'correlationId',
        'retentionExpiresAt',
        'availableAt',
        'maxAttempts'
      ],
      ['connectionId', 'correlationId', 'retentionExpiresAt']
    ) ||
    !validPlanOptions(input) ||
    !validToken(input.connectionId, 36)
  ) {
    throw new TypeError('Calendar sync delivery input is invalid.');
  }
  return planned(
    CALENDAR_SYNC_DURABLE_TOPIC,
    Object.freeze({
      contractVersion: CALENDAR_SYNC_CONTRACT_VERSION,
      connectionId: input.connectionId
    }),
    input
  );
}

export function planCalendarPublicationDelivery(
  input: PlanCalendarPublicationDeliveryInput
): EnqueueDurableWorkInput {
  if (
    !knownKeys(
      input,
      [
        'connectionId',
        'correlationId',
        'rangeStartDate',
        'rangeEndDate',
        'retentionExpiresAt',
        'availableAt',
        'maxAttempts'
      ],
      [
        'connectionId',
        'correlationId',
        'rangeStartDate',
        'rangeEndDate',
        'retentionExpiresAt'
      ]
    ) ||
    !validPlanOptions(input) ||
    !validToken(input.connectionId, 36) ||
    !validCivilDate(input.rangeStartDate) ||
    !validCivilDate(input.rangeEndDate) ||
    input.rangeEndDate <= input.rangeStartDate
  ) {
    throw new TypeError('Calendar publication delivery input is invalid.');
  }
  return planned(
    CALENDAR_PUBLICATION_DURABLE_TOPIC,
    Object.freeze({
      contractVersion: CALENDAR_PUBLICATION_CONTRACT_VERSION,
      connectionId: input.connectionId,
      rangeStartDate: input.rangeStartDate,
      rangeEndDate: input.rangeEndDate
    }),
    input
  );
}

function safeFailure(
  code: 'handler_failed' | 'handler_unavailable' = 'handler_failed'
) {
  return new DurableWorkHandlerError(code);
}

function trustedNow(clock: { readonly now: () => Date }): Date {
  try {
    const value = clock.now();
    if (!validDate(value)) throw new Error();
    return new Date(value.getTime());
  } catch {
    throw safeFailure();
  }
}

function assertJob(
  job: DurableOutboxJob,
  now: Date,
  topic:
    | typeof CALENDAR_SYNC_DURABLE_TOPIC
    | typeof CALENDAR_PUBLICATION_DURABLE_TOPIC
): void {
  const payloadValid =
    topic === CALENDAR_SYNC_DURABLE_TOPIC
      ? validSyncPayload(job.payload)
      : validPublicationPayload(job.payload);
  if (
    !exactKeys(job, JOB_KEYS) ||
    job.owner !== CALENDAR_CHANNEL_DURABLE_OWNER ||
    job.topic !== topic ||
    job.payloadClassification !== 'restricted' ||
    job.status !== 'processing' ||
    !UUID_V4.test(job.id) ||
    !validToken(job.leaseOwner, 120) ||
    typeof job.leaseToken !== 'string' ||
    !UUID_V4.test(job.leaseToken) ||
    !validDate(job.availableAt) ||
    !validDate(job.retentionExpiresAt) ||
    !validDate(job.createdAt) ||
    !validDate(job.updatedAt) ||
    !validDate(job.leaseExpiresAt) ||
    job.retentionExpiresAt <= now ||
    job.leaseExpiresAt <= now ||
    job.payloadRedactedAt !== null ||
    job.inboxReceiptId !== null ||
    !Number.isSafeInteger(job.attempts) ||
    !Number.isSafeInteger(job.maxAttempts) ||
    job.attempts < 1 ||
    job.attempts > job.maxAttempts ||
    !validToken(job.correlationId, 120) ||
    !validToken(job.deduplicationKey, 191) ||
    typeof job.payloadHash !== 'string' ||
    !HASH.test(job.payloadHash) ||
    !payloadValid ||
    job.payloadHash !== durablePayloadHash(job.payload as DurableJson) ||
    job.deduplicationKey !==
      dedupeKey(
        (
          job.payload as unknown as
            CalendarSyncDeliveryPayload | CalendarPublicationDeliveryPayload
        ).contractVersion,
        (
          job.payload as unknown as
            CalendarSyncDeliveryPayload | CalendarPublicationDeliveryPayload
        ).connectionId,
        job.correlationId
      ) ||
    job.completedAt !== null ||
    job.deadLetteredAt !== null ||
    job.lastErrorCode !== null ||
    job.lastErrorDiagnostic !== null
  ) {
    throw safeFailure();
  }
}

function executionContext(context: DurableWorkHandlerContext) {
  return Object.freeze({
    ...(context.signal ? { signal: context.signal } : {}),
    checkpoint: async () => {
      try {
        await context.renewLease();
      } catch (error) {
        if (error instanceof DurableWorkLeaseLostError) throw error;
        throw safeFailure('handler_unavailable');
      }
    }
  });
}

function calendarFailure(error: unknown): never {
  if (error instanceof DurableWorkLeaseLostError) throw error;
  if (error instanceof DurableWorkHandlerError) throw error;
  if (error instanceof CalendarChannelAdapterError && error.retryable) {
    throw safeFailure('handler_unavailable');
  }
  throw safeFailure();
}

export function createCalendarSyncDeliveryHandler(
  options: CalendarChannelDeliveryHandlerOptions
): DurableWorkHandler {
  if (
    !plainRecord(options) ||
    typeof options.resolveSyncCoordinator !== 'function'
  ) {
    throw new TypeError('Calendar channel delivery options are invalid.');
  }
  const clock = options.clock ?? Object.freeze({ now: () => new Date() });
  return async (context) => {
    try {
      if (!plainRecord(context) || typeof context.renewLease !== 'function')
        throw safeFailure();
      const now = trustedNow(clock);
      assertJob(context.job, now, CALENDAR_SYNC_DURABLE_TOPIC);
      const payload = context.job
        .payload as unknown as CalendarSyncDeliveryPayload;
      const coordinator = await options.resolveSyncCoordinator(
        payload.connectionId
      );
      if (!coordinator || typeof coordinator.synchronize !== 'function')
        throw safeFailure();
      const checkpoint = executionContext(context);
      await checkpoint.checkpoint();
      await coordinator.synchronize({
        runId: context.job.correlationId!,
        context: checkpoint
      });
      await checkpoint.checkpoint();
    } catch (error) {
      calendarFailure(error);
    }
  };
}

export function createCalendarPublicationDeliveryHandler(
  options: CalendarChannelDeliveryHandlerOptions
): DurableWorkHandler {
  if (
    !plainRecord(options) ||
    typeof options.resolvePublicationCoordinator !== 'function'
  ) {
    throw new TypeError('Calendar channel delivery options are invalid.');
  }
  const clock = options.clock ?? Object.freeze({ now: () => new Date() });
  return async (context) => {
    try {
      if (!plainRecord(context) || typeof context.renewLease !== 'function')
        throw safeFailure();
      const now = trustedNow(clock);
      assertJob(context.job, now, CALENDAR_PUBLICATION_DURABLE_TOPIC);
      const payload = context.job
        .payload as unknown as CalendarPublicationDeliveryPayload;
      const coordinator = await options.resolvePublicationCoordinator(
        payload.connectionId
      );
      if (!coordinator || typeof coordinator.publish !== 'function')
        throw safeFailure();
      const checkpoint = executionContext(context);
      await checkpoint.checkpoint();
      await coordinator.publish({
        runId: context.job.correlationId!,
        rangeStartDate: payload.rangeStartDate,
        rangeEndDate: payload.rangeEndDate,
        context: checkpoint
      });
      await checkpoint.checkpoint();
    } catch (error) {
      calendarFailure(error);
    }
  };
}

export function createCalendarChannelDeliveryHandlerRegistry(
  options: CalendarChannelDeliveryHandlerOptions
): DurableWorkHandlerRegistry {
  return Object.freeze({
    [CALENDAR_SYNC_DURABLE_KEY]: createCalendarSyncDeliveryHandler(options),
    [CALENDAR_PUBLICATION_DURABLE_KEY]:
      createCalendarPublicationDeliveryHandler(options)
  });
}
