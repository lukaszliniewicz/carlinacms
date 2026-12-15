import {
  resolveBookingCommunicationPresentationTemplate,
  type BookingCommunicationTemplateResolver
} from './communication-presentation';
import { and, eq, isNull } from 'drizzle-orm';
import {
  assertValidTransactionalMailDeliveryRequest,
  boundedProviderMessageReference,
  TransactionalMailDeliveryError,
  type MailDeliveryResult,
  type TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';
import {
  isValidOutboundCommunicationTimelineRequest,
  type OutboundCommunicationTimelineContract
} from '@carlinacms/core/private-domain-capabilities';
import {
  DurableWorkHandlerError,
  DurableWorkLeaseLostError,
  durablePayloadHash,
  type DurableOutboxJob,
  type DurableWorkHandler,
  type DurableWorkHandlerContext,
  type DurableWorkHandlerRegistry
} from '@carlinacms/sveltekit/server/durable-work';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import type { BookingClock } from './contracts';
import type { BookingDatabase } from './database';
import { bookingCommunicationDispatches } from './db-schema';
import { bookingDatabaseNow } from './repository-internals/database-time';
import { retryBookingTransaction } from './repository-internals/transaction-retry';
import {
  BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION,
  BOOKING_COMMUNICATION_DURABLE_OWNER
} from './communication-dispatch';
import {
  BOOKING_COMMUNICATION_TOPICS,
  bookingCommunicationTopicRecipientKind,
  type BookingCommunicationLocale,
  type BookingCommunicationRecipientKind,
  type BookingCommunicationTopic
} from './communication-contracts';
import { getBookingCommunicationTemplate } from './communication-catalogue';
import { restoreBookingRenderedCommunication } from './communication-renderer';
import { isBookingConfirmationCommunicationEligible } from './confirmation-communication-eligibility';
import type { BookingScheduledCommunicationTopic } from './scheduled-communication-contracts';

/** Stable durable-work keys owned by this Booking module. */
const EXISTING_BOOKING_COMMUNICATION_TOPICS = Object.freeze(
  BOOKING_COMMUNICATION_TOPICS.filter(
    (topic) => topic !== 'arrival-instructions'
  )
);
export const BOOKING_COMMUNICATION_HANDLER_KEYS = Object.freeze(
  EXISTING_BOOKING_COMMUNICATION_TOPICS.map(
    (topic) => `${BOOKING_COMMUNICATION_DURABLE_OWNER}:${topic}`
  )
);

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const EMAIL_ATOM = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]";
const EMAIL = new RegExp(
  `^${EMAIL_ATOM}+(?:\\.${EMAIL_ATOM}+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$`,
  'u'
);
const MESSAGE_ID =
  /^<[A-Za-z0-9][A-Za-z0-9.!#$%&'*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$/u;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u;
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const HASH = /^[0-9a-f]{64}$/u;
// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/u;
// eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
const BODY_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];

/** The immutable private snapshot handed to a provider after validation. */
export interface BookingCommunicationDeliverySnapshot {
  readonly id: string;
  readonly partyId: string;
  readonly topic:
    BookingCommunicationTopic | BookingScheduledCommunicationTopic;
  readonly recipient: string;
  readonly locale: BookingCommunicationLocale;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
  readonly messageId: string;
  readonly deduplicationKey: string;
  readonly correlationId: string;
  readonly createdAt: Date;
  readonly retentionExpiresAt: Date;
  readonly privacyVersion: number;
  readonly sendStartedAt: Date | null;
  readonly sendAttemptId: string | null;
}

export type BookingCommunicationDeliveryPreparation =
  | {
      readonly kind: 'send';
      readonly dispatch: BookingCommunicationDeliverySnapshot;
    }
  | {
      readonly kind: 'repair-crm';
      readonly dispatch: BookingCommunicationDeliverySnapshot;
      readonly acceptedAt: Date;
    }
  | { readonly kind: 'terminal' }
  | { readonly kind: 'complete' };

export interface BookingCommunicationDeliveryRepository {
  prepare(
    job: DurableOutboxJob,
    now: Date
  ): Promise<BookingCommunicationDeliveryPreparation>;
  markAccepted(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly acceptedAt: Date;
    readonly providerMessageReference?: string;
  }): Promise<void>;
  markDeliveryFailure(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly failureCode: 'retryable' | 'permanent' | 'uncertain';
  }): Promise<void>;
  markCrmRecorded(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly acceptedAt: Date;
    readonly recordedAt: Date;
  }): Promise<void>;
}

export interface BookingCommunicationDeliveryRepositoryOptions {
  readonly templateResolver?: BookingCommunicationTemplateResolver;
  readonly database: BookingDatabase;
  readonly clock?: BookingClock;
}

export interface BookingCommunicationDeliveryHandlerOptions extends BookingCommunicationDeliveryRepositoryOptions {
  readonly mailDelivery: TransactionalMailDeliveryAdapter;
  readonly crmTimeline: OutboundCommunicationTimelineContract;
  /** Injection seam for exhaustive handler tests; production uses the DB repository. */
  readonly repository?: BookingCommunicationDeliveryRepository;
}

/** Internal adapter contract shared by Booking's current and scheduled delivery repositories. */
export interface BookingCommunicationDeliveryAdapter {
  readonly owner: string;
  readonly contractVersion: string;
  readonly topics: readonly string[];
  readonly table: typeof bookingCommunicationDispatches;
  readonly recipientKind: (topic: string) => BookingCommunicationRecipientKind;
  readonly validateRow: (
    row: typeof bookingCommunicationDispatches.$inferSelect,
    outbox: typeof durableOutboxJobs.$inferSelect
  ) => boolean;
  readonly probeQueued?: (
    tx: BookingTransaction,
    job: DurableOutboxJob
  ) => Promise<boolean>;
  readonly lockEligibility?: (
    tx: BookingTransaction,
    job: DurableOutboxJob,
    databaseNow: Date
  ) => Promise<boolean>;
  readonly checkPolicy?: (
    tx: BookingTransaction,
    job: DurableOutboxJob,
    databaseNow: Date
  ) => Promise<boolean>;
}

const existingDeliveryAdapter: BookingCommunicationDeliveryAdapter = {
  owner: BOOKING_COMMUNICATION_DURABLE_OWNER,
  contractVersion: BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION,
  topics: EXISTING_BOOKING_COMMUNICATION_TOPICS,
  table: bookingCommunicationDispatches,
  recipientKind: (topic) =>
    bookingCommunicationTopicRecipientKind(topic as BookingCommunicationTopic),
  validateRow: (row) => validIdentifier(row.reservationId, 120),
  probeQueued: async (tx, job) => {
    const rows = await tx
      .select({ dispatchState: bookingCommunicationDispatches.dispatchState })
      .from(bookingCommunicationDispatches)
      .where(eq(bookingCommunicationDispatches.outboxJobId, job.id))
      .limit(2);
    return rows.length === 1 && rows[0]!.dispatchState === 'queued';
  },
  checkPolicy: (tx, job) => isBookingConfirmationCommunicationEligible(tx, job)
};

function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function trustedDate(clock: BookingClock): Date {
  try {
    const value = clock.now();
    if (!validDate(value)) throw safeFailure();
    return new Date(value.getTime());
  } catch (error) {
    if (error instanceof DurableWorkHandlerError) throw error;
    throw safeFailure();
  }
}

async function safeDatabaseOperation<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof DurableWorkHandlerError ||
      error instanceof DurableWorkLeaseLostError
    ) {
      throw error;
    }
    throw safeFailure();
  }
}

function sameDate(left: unknown, right: unknown): boolean {
  return (
    validDate(left) && validDate(right) && left.getTime() === right.getTime()
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(
  value: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const expectedSet = new Set(expected);
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== expected.length ||
    keys.some((key) => typeof key !== 'string' || !expectedSet.has(key))
  ) {
    return false;
  }
  return keys.every((key) => {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      descriptor?.enumerable === true &&
      descriptor.get === undefined &&
      descriptor.set === undefined
    );
  });
}

function validIdentifier(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length <= maximum &&
    value.trim() === value &&
    !CONTROL.test(value) &&
    IDENTIFIER.test(value)
  );
}

function validEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= 320 &&
    value.length === Buffer.byteLength(value, 'utf8') &&
    !CONTROL.test(value) &&
    EMAIL.test(value)
  );
}

function validPayload(
  value: unknown,
  dispatchId: string,
  contractVersion: string
): value is {
  readonly contractVersion: string;
  readonly dispatchId: string;
} {
  if (
    !isPlainRecord(value) ||
    !exactKeys(value, ['contractVersion', 'dispatchId'])
  )
    return false;
  const candidate = value;
  return (
    candidate.contractVersion === contractVersion &&
    candidate.dispatchId === dispatchId &&
    UUID_V4.test(dispatchId)
  );
}

/** Validate the worker-provided durable job before touching private rows. */
export function assertBookingCommunicationDeliveryJob(
  job: DurableOutboxJob
): asserts job is DurableOutboxJob & {
  readonly topic: BookingCommunicationTopic;
  readonly payload: {
    readonly contractVersion: typeof BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION;
    readonly dispatchId: string;
  };
} {
  assertDeliveryJob(job, existingDeliveryAdapter);
}

/** Closed owner/topic/payload validation for a selected delivery adapter. */
export function assertDeliveryJob(
  job: DurableOutboxJob,
  adapter: BookingCommunicationDeliveryAdapter
): void {
  if (
    !isPlainRecord(job) ||
    job.owner !== adapter.owner ||
    !adapter.topics.includes(job.topic) ||
    job.payloadClassification !== 'personal' ||
    job.status !== 'processing' ||
    !validIdentifier(job.id, 36) ||
    !validIdentifier(job.leaseOwner, 120) ||
    typeof job.leaseToken !== 'string' ||
    !UUID_V4.test(job.leaseToken) ||
    !validDate(job.leaseExpiresAt) ||
    !validDate(job.retentionExpiresAt) ||
    job.payloadRedactedAt !== null ||
    !validPayload(
      job.payload,
      (job.payload as { dispatchId?: unknown })?.dispatchId as string,
      adapter.contractVersion
    ) ||
    typeof job.deduplicationKey !== 'string' ||
    job.deduplicationKey.length < 1 ||
    job.deduplicationKey.length > 191 ||
    typeof job.correlationId !== 'string' ||
    !CORRELATION.test(job.correlationId)
  ) {
    throw safeFailure();
  }
}

function dispatchSnapshot(
  row: typeof bookingCommunicationDispatches.$inferSelect,
  template: ReturnType<typeof getBookingCommunicationTemplate>,
  adapter: BookingCommunicationDeliveryAdapter
): BookingCommunicationDeliverySnapshot {
  if (
    !UUID_V4.test(row.id) ||
    typeof row.partyId !== 'string' ||
    !validIdentifier(row.partyId, 120) ||
    !adapter.topics.includes(row.topic) ||
    row.recipientKind !== adapter.recipientKind(row.topic) ||
    !validEmail(row.recipient) ||
    row.topic !== template.topic ||
    row.recipientKind !== template.recipientKind ||
    row.locale !== template.locale ||
    row.templateId !== template.templateId ||
    row.templateVersion !== template.templateVersion ||
    row.templateHash !== template.templateHash ||
    row.renderedSubject === null ||
    row.renderedText === null ||
    row.renderedHash === null ||
    typeof row.renderedSubject !== 'string' ||
    row.renderedSubject.length === 0 ||
    Buffer.byteLength(row.renderedSubject, 'utf8') > 255 ||
    CONTROL.test(row.renderedSubject) ||
    typeof row.renderedText !== 'string' ||
    row.renderedText.length === 0 ||
    Buffer.byteLength(row.renderedText, 'utf8') > 65_535 ||
    BODY_CONTROL.test(row.renderedText) ||
    !HASH.test(row.renderedHash) ||
    typeof row.messageId !== 'string' ||
    !MESSAGE_ID.test(row.messageId) ||
    typeof row.deduplicationKey !== 'string' ||
    !IDENTIFIER.test(row.deduplicationKey) ||
    typeof row.correlationId !== 'string' ||
    !CORRELATION.test(row.correlationId) ||
    !validDate(row.createdAt) ||
    !Number.isSafeInteger(row.privacyVersion) ||
    row.privacyVersion < 1 ||
    row.payloadRedactedAt !== null
  ) {
    throw safeFailure();
  }
  let rendered;
  try {
    rendered = restoreBookingRenderedCommunication(
      template,
      row.renderedSubject,
      row.renderedText,
      row.renderedHash
    );
  } catch {
    throw safeFailure();
  }
  if (
    rendered.metadata.templateHash !== row.templateHash ||
    rendered.renderedHash !== row.renderedHash
  ) {
    throw safeFailure();
  }
  return Object.freeze({
    id: row.id,
    partyId: row.partyId,
    topic: row.topic as BookingCommunicationDeliverySnapshot['topic'],
    recipient: row.recipient,
    locale: row.locale,
    subject: rendered.subject,
    text: rendered.text,
    ...(rendered.html === undefined ? {} : { html: rendered.html }),
    messageId: row.messageId,
    deduplicationKey: row.deduplicationKey,
    correlationId: row.correlationId,
    createdAt: new Date(row.createdAt.getTime()),
    retentionExpiresAt: new Date(row.retentionExpiresAt.getTime()),
    privacyVersion: row.privacyVersion,
    sendStartedAt: row.sendStartedAt
      ? new Date(row.sendStartedAt.getTime())
      : null,
    sendAttemptId: row.sendAttemptId
  });
}

function currentLease(
  row: typeof durableOutboxJobs.$inferSelect,
  job: DurableOutboxJob,
  now: Date,
  adapter: BookingCommunicationDeliveryAdapter
): boolean {
  return (
    row.id === job.id &&
    row.owner === adapter.owner &&
    row.topic === job.topic &&
    row.payloadClassification === 'personal' &&
    row.status === 'processing' &&
    row.leaseOwner === job.leaseOwner &&
    row.leaseToken === job.leaseToken &&
    validDate(row.leaseExpiresAt) &&
    row.leaseExpiresAt > now &&
    validDate(row.retentionExpiresAt) &&
    row.retentionExpiresAt > now &&
    row.payloadRedactedAt === null &&
    row.payload !== null &&
    row.deduplicationKey === job.deduplicationKey &&
    row.correlationId === job.correlationId &&
    sameDate(row.retentionExpiresAt, job.retentionExpiresAt)
  );
}

function leaseStillCurrent(
  row: typeof durableOutboxJobs.$inferSelect,
  job: DurableOutboxJob,
  now: Date
): boolean {
  return (
    row.status === 'processing' &&
    row.leaseOwner === job.leaseOwner &&
    row.leaseToken === job.leaseToken &&
    validDate(row.leaseExpiresAt) &&
    row.leaseExpiresAt > now &&
    row.retentionExpiresAt > now &&
    row.payloadRedactedAt === null
  );
}

async function lockOutboxAndDispatch(
  tx: BookingTransaction,
  job: DurableOutboxJob,
  now: Date,
  adapter: BookingCommunicationDeliveryAdapter
): Promise<{
  readonly job: typeof durableOutboxJobs.$inferSelect;
  readonly dispatch: typeof bookingCommunicationDispatches.$inferSelect;
}> {
  const [outbox] = await tx
    .select()
    .from(durableOutboxJobs)
    .where(eq(durableOutboxJobs.id, job.id))
    .limit(1)
    .for('update');
  if (!outbox) throw safeFailure();
  if (!leaseStillCurrent(outbox, job, now))
    throw new DurableWorkLeaseLostError();
  if (
    !currentLease(outbox, job, now, adapter) ||
    !validPayload(
      outbox.payload,
      (outbox.payload as { dispatchId?: unknown })?.dispatchId as string,
      adapter.contractVersion
    ) ||
    outbox.payloadHash !== durablePayloadHash(outbox.payload as never)
  )
    throw safeFailure();
  const dispatchRows = await tx
    .select()
    .from(adapter.table)
    .where(eq(adapter.table.outboxJobId, job.id))
    .limit(2)
    .for('update');
  if (dispatchRows.length !== 1) throw safeFailure();
  return { job: outbox, dispatch: dispatchRows[0]! };
}

export function createBookingCommunicationDeliveryRepository(
  options: BookingCommunicationDeliveryRepositoryOptions
): BookingCommunicationDeliveryRepository {
  return createDeliveryRepository(options, existingDeliveryAdapter);
}

/** Shared persistence state machine for the closed Booking delivery adapters. */
export function createDeliveryRepository(
  options: BookingCommunicationDeliveryRepositoryOptions,
  adapter: BookingCommunicationDeliveryAdapter
): BookingCommunicationDeliveryRepository {
  const clock = options.clock ?? Object.freeze({ now: () => new Date() });
  const table = adapter.table;

  async function prepare(
    job: DurableOutboxJob,
    now: Date
  ): Promise<BookingCommunicationDeliveryPreparation> {
    assertDeliveryJob(job, adapter);
    if (!validDate(now)) throw safeFailure();
    const preparation = await safeDatabaseOperation(() =>
      retryBookingTransaction(() =>
        options.database.transaction(async (tx) => {
          // Scheduled source rows must be serialized before either durable row.
          const effectiveNow = adapter.lockEligibility
            ? await bookingDatabaseNow(tx)
            : now;
          const initiallyQueued = adapter.probeQueued
            ? await adapter.probeQueued(tx, job)
            : true;
          const sourceEligible =
            adapter.lockEligibility && initiallyQueued
              ? await adapter.lockEligibility(tx, job, effectiveNow)
              : true;
          const eligible =
            initiallyQueued && sourceEligible && adapter.checkPolicy
              ? await adapter.checkPolicy(tx, job, effectiveNow)
              : sourceEligible;
          const locked = await lockOutboxAndDispatch(
            tx,
            job,
            effectiveNow,
            adapter
          );
          const outbox = locked.job;
          const dispatch = locked.dispatch;
          const payload = outbox.payload as { readonly dispatchId: string };
          if (
            payload.dispatchId !== dispatch.id ||
            dispatch.outboxJobId !== outbox.id ||
            dispatch.topic !== outbox.topic ||
            dispatch.deduplicationKey !== outbox.deduplicationKey ||
            dispatch.correlationId !== outbox.correlationId ||
            !adapter.validateRow(dispatch, outbox) ||
            !sameDate(dispatch.retentionExpiresAt, outbox.retentionExpiresAt) ||
            !validDate(dispatch.retentionExpiresAt) ||
            dispatch.retentionExpiresAt <= effectiveNow
          )
            throw safeFailure();
          if (
            dispatch.dispatchState === 'accepted' &&
            dispatch.crmRecordedAt !== null &&
            (!validDate(dispatch.acceptedAt) ||
              dispatch.acceptedAt < dispatch.createdAt ||
              dispatch.acceptedAt > effectiveNow ||
              !validDate(dispatch.crmRecordedAt) ||
              dispatch.crmRecordedAt < dispatch.acceptedAt)
          )
            throw safeFailure();
          if (
            dispatch.privacyState === 'restricted' ||
            dispatch.privacyState === 'anonymized' ||
            dispatch.payloadRedactedAt !== null
          ) {
            if (
              dispatch.dispatchState === 'accepted' &&
              dispatch.crmRecordedAt !== null
            ) {
              return { kind: 'complete' } as const;
            }
            throw safeFailure();
          }
          if (dispatch.privacyState !== 'active') throw safeFailure();
          let template;
          try {
            template = resolveBookingCommunicationPresentationTemplate(
              {
                templateId: dispatch.templateId,
                templateVersion: dispatch.templateVersion,
                topic: dispatch.topic as BookingCommunicationTopic,
                recipientKind:
                  dispatch.recipientKind as BookingCommunicationRecipientKind,
                locale: dispatch.locale as BookingCommunicationLocale,
                templateHash: dispatch.templateHash
              },
              options.templateResolver,
              () =>
                getBookingCommunicationTemplate(
                  dispatch.topic as BookingCommunicationTopic,
                  dispatch.locale as BookingCommunicationLocale,
                  dispatch.recipientKind as BookingCommunicationRecipientKind,
                  dispatch.templateVersion
                )
            );
          } catch {
            throw safeFailure();
          }
          const snapshot = dispatchSnapshot(dispatch, template, adapter);
          if (
            dispatch.dispatchState === 'queued' &&
            dispatch.acceptedAt === null &&
            dispatch.crmRecordedAt === null &&
            dispatch.sendStartedAt === null &&
            dispatch.sendAttemptId === null
          ) {
            if (!initiallyQueued) throw safeFailure();
            // A premature database-time claim is retried. It must not turn a
            // valid future notice into a suppressed terminal record.
            if (
              adapter.lockEligibility &&
              'availableAt' in dispatch &&
              dispatch.availableAt instanceof Date &&
              effectiveNow < dispatch.availableAt
            ) {
              throw safeFailure();
            }
            if (!eligible) {
              const result = await tx
                .update(table)
                .set({ dispatchState: 'suppressed', failureCode: null })
                .where(
                  and(
                    eq(table.id, dispatch.id),
                    eq(table.dispatchState, 'queued'),
                    eq(table.privacyState, 'active'),
                    eq(table.privacyVersion, snapshot.privacyVersion),
                    isNull(table.sendStartedAt),
                    isNull(table.sendAttemptId),
                    isNull(table.acceptedAt),
                    isNull(table.crmRecordedAt)
                  )
                );
              if (affectedRowCount(result) !== 1)
                throw new DurableWorkLeaseLostError();
              return { kind: 'complete' } as const;
            }
            const result = await tx
              .update(table)
              .set({
                dispatchState: 'sending',
                sendStartedAt: new Date(effectiveNow.getTime()),
                sendAttemptId: job.leaseToken,
                failureCode: null
              })
              .where(
                and(
                  eq(table.id, dispatch.id),
                  eq(table.dispatchState, 'queued'),
                  eq(table.privacyState, 'active'),
                  eq(table.privacyVersion, snapshot.privacyVersion),
                  isNull(table.sendStartedAt),
                  isNull(table.sendAttemptId)
                )
              );
            if (affectedRowCount(result) !== 1)
              throw new DurableWorkLeaseLostError();
            return {
              kind: 'send',
              dispatch: Object.freeze({
                ...snapshot,
                sendStartedAt: new Date(effectiveNow.getTime()),
                sendAttemptId: job.leaseToken
              })
            } as const;
          }
          if (
            dispatch.dispatchState === 'sending' &&
            dispatch.acceptedAt === null &&
            dispatch.crmRecordedAt === null &&
            dispatch.sendStartedAt !== null &&
            UUID_V4.test(dispatch.sendAttemptId ?? '')
          ) {
            const result = await tx
              .update(table)
              .set({
                dispatchState: 'uncertain',
                failureCode: 'uncertain'
              })
              .where(
                and(
                  eq(table.id, dispatch.id),
                  eq(table.dispatchState, 'sending'),
                  eq(table.sendAttemptId, dispatch.sendAttemptId!)
                )
              );
            if (affectedRowCount(result) !== 1)
              throw new DurableWorkLeaseLostError();
            return { kind: 'terminal' } as const;
          }
          if (
            dispatch.dispatchState === 'suppressed' &&
            (adapter.lockEligibility || adapter.checkPolicy)
          ) {
            return { kind: 'complete' } as const;
          }
          if (
            dispatch.dispatchState === 'failed' ||
            dispatch.dispatchState === 'uncertain'
          ) {
            return { kind: 'terminal' } as const;
          }
          if (
            dispatch.dispatchState === 'accepted' &&
            dispatch.acceptedAt !== null
          ) {
            if (
              !validDate(dispatch.acceptedAt) ||
              dispatch.acceptedAt < dispatch.createdAt ||
              dispatch.acceptedAt > effectiveNow
            )
              throw safeFailure();
            if (dispatch.crmRecordedAt === null) {
              return {
                kind: 'repair-crm',
                dispatch: snapshot,
                acceptedAt: new Date(dispatch.acceptedAt.getTime())
              } as const;
            }
            if (
              !validDate(dispatch.crmRecordedAt) ||
              dispatch.crmRecordedAt < dispatch.acceptedAt
            )
              throw safeFailure();
            return { kind: 'complete' } as const;
          }
          throw safeFailure();
        })
      )
    );
    return preparation;
  }

  async function markAccepted(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly acceptedAt: Date;
    readonly providerMessageReference?: string;
  }): Promise<void> {
    const now = trustedDate(clock);
    if (
      !validDate(input.acceptedAt) ||
      input.acceptedAt < input.dispatch.createdAt ||
      !validDate(input.dispatch.sendStartedAt) ||
      input.acceptedAt < input.dispatch.sendStartedAt ||
      input.acceptedAt > now ||
      input.acceptedAt >= input.dispatch.retentionExpiresAt
    )
      throw safeFailure();
    await safeDatabaseOperation(() =>
      options.database.transaction(async (tx) => {
        const locked = await lockOutboxAndDispatch(tx, input.job, now, adapter);
        const row = locked.dispatch;
        if (
          row.id !== input.dispatch.id ||
          row.dispatchState !== 'sending' ||
          row.privacyState !== 'active' ||
          row.privacyVersion !== input.dispatch.privacyVersion ||
          !UUID_V4.test(input.dispatch.sendAttemptId ?? '') ||
          row.sendAttemptId !== input.dispatch.sendAttemptId ||
          !sameDate(row.sendStartedAt, input.dispatch.sendStartedAt) ||
          row.acceptedAt !== null ||
          row.crmRecordedAt !== null
        )
          throw safeFailure();
        const result = await tx
          .update(table)
          .set({
            dispatchState: 'accepted',
            acceptedAt: new Date(input.acceptedAt.getTime()),
            providerMessageReference:
              boundedProviderMessageReference(input.providerMessageReference) ??
              null
          })
          .where(
            and(
              eq(table.id, input.dispatch.id),
              eq(table.outboxJobId, input.job.id),
              eq(table.dispatchState, 'sending'),
              eq(table.sendAttemptId, input.dispatch.sendAttemptId!),
              eq(table.privacyState, 'active'),
              eq(table.privacyVersion, input.dispatch.privacyVersion),
              isNull(table.acceptedAt),
              isNull(table.crmRecordedAt)
            )
          );
        if (affectedRowCount(result) !== 1)
          throw new DurableWorkLeaseLostError();
      })
    );
  }

  async function markDeliveryFailure(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly failureCode: 'retryable' | 'permanent' | 'uncertain';
  }): Promise<void> {
    const now = trustedDate(clock);
    if (
      !UUID_V4.test(input.dispatch.sendAttemptId ?? '') ||
      !validDate(input.dispatch.sendStartedAt)
    ) {
      throw safeFailure();
    }
    await safeDatabaseOperation(() =>
      options.database.transaction(async (tx) => {
        const locked = await lockOutboxAndDispatch(tx, input.job, now, adapter);
        const row = locked.dispatch;
        if (
          row.id !== input.dispatch.id ||
          row.dispatchState !== 'sending' ||
          row.privacyState !== 'active' ||
          row.privacyVersion !== input.dispatch.privacyVersion ||
          row.sendAttemptId !== input.dispatch.sendAttemptId ||
          !sameDate(row.sendStartedAt, input.dispatch.sendStartedAt) ||
          row.acceptedAt !== null ||
          row.crmRecordedAt !== null
        )
          throw safeFailure();
        const retryable = input.failureCode === 'retryable';
        const result = await tx
          .update(table)
          .set({
            dispatchState: retryable
              ? 'queued'
              : input.failureCode === 'permanent'
                ? 'failed'
                : 'uncertain',
            sendStartedAt: retryable ? null : row.sendStartedAt,
            sendAttemptId: retryable ? null : row.sendAttemptId,
            failureCode: input.failureCode
          })
          .where(
            and(
              eq(table.id, row.id),
              eq(table.outboxJobId, input.job.id),
              eq(table.dispatchState, 'sending'),
              eq(table.sendAttemptId, input.dispatch.sendAttemptId!),
              eq(table.privacyState, 'active'),
              eq(table.privacyVersion, input.dispatch.privacyVersion),
              isNull(table.acceptedAt),
              isNull(table.crmRecordedAt)
            )
          );
        if (affectedRowCount(result) !== 1)
          throw new DurableWorkLeaseLostError();
      })
    );
  }

  async function markCrmRecorded(input: {
    readonly job: DurableOutboxJob;
    readonly dispatch: BookingCommunicationDeliverySnapshot;
    readonly acceptedAt: Date;
    readonly recordedAt: Date;
  }): Promise<void> {
    const now = trustedDate(clock);
    if (
      !validDate(input.acceptedAt) ||
      !validDate(input.recordedAt) ||
      input.acceptedAt < input.dispatch.createdAt ||
      input.acceptedAt > now ||
      input.acceptedAt >= input.dispatch.retentionExpiresAt ||
      input.recordedAt < input.acceptedAt ||
      input.recordedAt > now
    )
      throw safeFailure();
    await safeDatabaseOperation(() =>
      options.database.transaction(async (tx) => {
        const locked = await lockOutboxAndDispatch(tx, input.job, now, adapter);
        const row = locked.dispatch;
        if (
          row.id !== input.dispatch.id ||
          row.dispatchState !== 'accepted' ||
          row.privacyState !== 'active' ||
          row.privacyVersion !== input.dispatch.privacyVersion ||
          !sameDate(row.acceptedAt, input.acceptedAt) ||
          row.crmRecordedAt !== null
        )
          throw safeFailure();
        const result = await tx
          .update(table)
          .set({
            crmRecordedAt: new Date(input.recordedAt.getTime())
          })
          .where(
            and(
              eq(table.id, input.dispatch.id),
              eq(table.outboxJobId, input.job.id),
              eq(table.dispatchState, 'accepted'),
              eq(table.privacyState, 'active'),
              eq(table.privacyVersion, input.dispatch.privacyVersion),
              isNull(table.crmRecordedAt)
            )
          );
        if (affectedRowCount(result) !== 1)
          throw new DurableWorkLeaseLostError();
      })
    );
  }

  return Object.freeze({
    prepare,
    markAccepted,
    markDeliveryFailure,
    markCrmRecorded
  });
}

function normalizedProviderResult(value: unknown): MailDeliveryResult | null {
  if (!isPlainRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (
    keys.some(
      (key) =>
        typeof key !== 'string' ||
        !['acceptedAt', 'providerMessageReference'].includes(key)
    )
  )
    return null;
  if (
    !keys.every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    })
  )
    return null;
  if (!validDate(value.acceptedAt)) return null;
  const acceptedAt = new Date(value.acceptedAt.getTime());
  const providerMessageReference = boundedProviderMessageReference(
    value.providerMessageReference
  );
  return Object.freeze({ acceptedAt, providerMessageReference });
}

async function recordCrm(
  crmTimeline: OutboundCommunicationTimelineContract,
  dispatch: BookingCommunicationDeliverySnapshot,
  acceptedAt: Date,
  owner: string
): Promise<void> {
  const request = Object.freeze({
    partyId: dispatch.partyId,
    dispatchId: dispatch.id,
    owner,
    topic: dispatch.topic,
    locale: dispatch.locale,
    acceptedAt: acceptedAt.toISOString(),
    correlationId: dispatch.correlationId
  });
  if (!isValidOutboundCommunicationTimelineRequest(request))
    throw safeFailure();
  let result;
  try {
    result = await crmTimeline.recordAccepted(request);
  } catch {
    throw safeFailure();
  }
  if (
    !isPlainRecord(result) ||
    !exactKeys(result, ['ok', 'outcome', 'correlationId']) ||
    result.ok !== true ||
    !['recorded', 'replayed'].includes(result.outcome as string) ||
    result.correlationId !== dispatch.correlationId
  ) {
    throw safeFailure();
  }
}

/**
 * Keep a claimed job fenced while a provider call is in flight. The first
 * renewal happens synchronously; subsequent renewals use a conservative
 * fraction of the lease time that remained when the handler started. A
 * renewal failure is surfaced only after the provider promise settles, since
 * this generic mail port has no cancellation contract and abandoning the
 * promise would make its eventual acceptance completely unobserved.
 */
async function withLeaseHeartbeat<T>(
  context: DurableWorkHandlerContext,
  clock: BookingClock,
  effect: () => Promise<T>
): Promise<T> {
  if (!validDate(context.job.leaseExpiresAt))
    throw new DurableWorkLeaseLostError();
  const remainingMs =
    context.job.leaseExpiresAt.getTime() - trustedDate(clock).getTime();
  if (!Number.isSafeInteger(remainingMs) || remainingMs <= 0) {
    throw new DurableWorkLeaseLostError();
  }
  await context.renewLease();
  const heartbeatMs = Math.max(1, Math.floor(remainingMs / 3));
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activeRenewal: Promise<void> | undefined;
  let leaseFailure: unknown;

  const schedule = (): void => {
    if (stopped || leaseFailure !== undefined) return;
    timer = setTimeout(() => {
      if (stopped || leaseFailure !== undefined) return;
      activeRenewal = context
        .renewLease()
        .catch((error: unknown) => {
          leaseFailure = error;
        })
        .then(() => undefined)
        .finally(() => {
          activeRenewal = undefined;
          schedule();
        });
    }, heartbeatMs);
  };
  schedule();

  let result: T | undefined;
  let effectFailure: unknown;
  try {
    result = await effect();
  } catch (error) {
    effectFailure = error;
  } finally {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    if (activeRenewal) await activeRenewal;
  }
  if (leaseFailure !== undefined) {
    if (leaseFailure instanceof DurableWorkLeaseLostError) throw leaseFailure;
    throw safeFailure();
  }
  if (effectFailure !== undefined) throw effectFailure;
  return result as T;
}

async function executeDelivery(
  options: BookingCommunicationDeliveryHandlerOptions,
  repository: BookingCommunicationDeliveryRepository,
  context: DurableWorkHandlerContext,
  clock: BookingClock,
  adapter: BookingCommunicationDeliveryAdapter
): Promise<void> {
  assertDeliveryJob(context.job, adapter);
  const prepared = await repository.prepare(context.job, trustedDate(clock));
  if (prepared.kind === 'complete') return;
  if (prepared.kind === 'terminal')
    throw new DurableWorkHandlerError('handler_failed', { retryable: false });
  if (prepared.kind === 'send') {
    let providerResult: unknown;
    try {
      const request = {
        to: prepared.dispatch.recipient,
        subject: prepared.dispatch.subject,
        text: prepared.dispatch.text,
        ...(prepared.dispatch.html === undefined
          ? {}
          : { html: prepared.dispatch.html }),
        idempotencyKey: prepared.dispatch.deduplicationKey,
        messageId: prepared.dispatch.messageId
      };
      assertValidTransactionalMailDeliveryRequest(request);
      providerResult = await withLeaseHeartbeat(context, clock, () =>
        options.mailDelivery.sendTransactional(request)
      );
    } catch (error) {
      if (error instanceof DurableWorkLeaseLostError) throw error;
      const failureCode =
        error instanceof TransactionalMailDeliveryError
          ? error.outcome
          : 'uncertain';
      await repository.markDeliveryFailure({
        job: context.job,
        dispatch: prepared.dispatch,
        failureCode
      });
      throw new DurableWorkHandlerError('handler_failed', {
        retryable: failureCode === 'retryable'
      });
    }
    const normalized = normalizedProviderResult(providerResult);
    const trustedNow = trustedDate(clock);
    if (
      !normalized ||
      normalized.acceptedAt < prepared.dispatch.createdAt ||
      normalized.acceptedAt > trustedNow ||
      normalized.acceptedAt >= prepared.dispatch.retentionExpiresAt
    ) {
      await repository.markDeliveryFailure({
        job: context.job,
        dispatch: prepared.dispatch,
        failureCode: 'uncertain'
      });
      throw new DurableWorkHandlerError('handler_failed', { retryable: false });
    }
    const acceptedAt = normalized.acceptedAt;
    await repository.markAccepted({
      job: context.job,
      dispatch: prepared.dispatch,
      acceptedAt,
      providerMessageReference: normalized.providerMessageReference
    });
    await recordCrm(
      options.crmTimeline,
      prepared.dispatch,
      acceptedAt,
      adapter.owner
    );
    await repository.markCrmRecorded({
      job: context.job,
      dispatch: prepared.dispatch,
      acceptedAt,
      recordedAt: trustedDate(clock)
    });
    return;
  }
  await recordCrm(
    options.crmTimeline,
    prepared.dispatch,
    prepared.acceptedAt,
    adapter.owner
  );
  await repository.markCrmRecorded({
    job: context.job,
    dispatch: prepared.dispatch,
    acceptedAt: prepared.acceptedAt,
    recordedAt: trustedDate(clock)
  });
}

export function createBookingCommunicationDeliveryHandler(
  options: BookingCommunicationDeliveryHandlerOptions
): DurableWorkHandler {
  return createDeliveryHandler(options, existingDeliveryAdapter);
}

/** Shared provider executor with adapter-specific closed job validation. */
export function createDeliveryHandler(
  options: BookingCommunicationDeliveryHandlerOptions,
  adapter: BookingCommunicationDeliveryAdapter
): DurableWorkHandler {
  if (
    !options ||
    typeof options !== 'object' ||
    !options.mailDelivery ||
    typeof options.mailDelivery.sendTransactional !== 'function'
  ) {
    throw new TypeError(
      'Booking communication delivery requires transactional mail.'
    );
  }
  if (
    !options.crmTimeline ||
    typeof options.crmTimeline.recordAccepted !== 'function'
  ) {
    throw new TypeError(
      'Booking communication delivery requires the CRM timeline capability.'
    );
  }
  const clock = options.clock ?? Object.freeze({ now: () => new Date() });
  const repository =
    options.repository ??
    createDeliveryRepository(
      {
        database: options.database,
        clock,
        templateResolver: options.templateResolver
      },
      adapter
    );
  return async (context) =>
    executeDelivery(options, repository, context, clock, adapter);
}

export function createBookingCommunicationDeliveryHandlerRegistry(
  options: BookingCommunicationDeliveryHandlerOptions
): DurableWorkHandlerRegistry {
  const handler = createBookingCommunicationDeliveryHandler(options);
  return Object.freeze(
    Object.fromEntries(
      BOOKING_COMMUNICATION_HANDLER_KEYS.map((key) => [key, handler])
    )
  );
}

export { listBookingCommunicationDeliveryStatus } from './communication-status';
