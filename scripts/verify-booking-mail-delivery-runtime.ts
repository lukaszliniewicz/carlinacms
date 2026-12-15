import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { randomUUID } from 'node:crypto';
import { createPool, type Pool } from 'mysql2/promise';

import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import * as bookingSchema from '@carlinacms/module-booking/server/db-schema';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { BookingCommunicationDeliveryRepository } from '@carlinacms/module-booking/server/communication-delivery';
import type { BookingCommunicationTopic } from '@carlinacms/module-booking/server/communication-contracts';
import type { BookingClock } from '@carlinacms/module-booking/server/contracts';
import type {
  OutboundCommunicationTimelineContract,
  OutboundCommunicationTimelineRequest
} from '@carlinacms/core/private-domain-capabilities';
import type {
  MailDeliveryResult,
  TransactionalMailDeliveryAdapter
} from '@carlinacms/core/mail-delivery';

const SYNTHETIC_DOMAIN = /\.(?:invalid|test)$/iu;
const HASH = /^[0-9a-f]{64}$/u;
const CASE_NAMES = Object.freeze([
  'success-replay',
  'retryable-then-success',
  'permanent-failure',
  'typed-uncertain',
  'plain-provider-throw',
  'malformed-provider-result',
  'acceptance-write-failure',
  'crm-repair',
  'recovered-send-crash'
] as const);

type DispatchRow =
  typeof bookingSchema.bookingCommunicationDispatches.$inferSelect;
type DurableJobRow = typeof durableOutboxJobs.$inferSelect;
type VerificationPool = Pool;
type MailBehavior =
  | 'success'
  | 'retryable'
  | 'permanent'
  | 'uncertain'
  | 'plain-throw'
  | 'malformed';

function fail(label: string): never {
  throw new Error(`booking-mail runtime check failed: ${label}`);
}

function check(condition: unknown, label: string): asserts condition {
  if (!condition) fail(label);
}

function same<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) fail(label);
}

function parseTestUrl(value: string): {
  readonly parsed: URL;
  readonly databaseName: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return fail('database-url-invalid');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
    !parsed.username ||
    !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
    !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
  ) {
    return fail('database-must-be-loopback-test-or-verify');
  }
  return { parsed, databaseName };
}

function sameTarget(left: URL, right: URL): boolean {
  return (
    left.protocol === right.protocol &&
    left.hostname === right.hostname &&
    Number(left.port || 3306) === Number(right.port || 3306) &&
    decodeURIComponent(left.pathname.replace(/^\/+/, '')) ===
      decodeURIComponent(right.pathname.replace(/^\/+/, ''))
  );
}

function cloneDate(value: Date): Date {
  return new Date(value.getTime());
}

function canonical(value: unknown): unknown {
  if (value instanceof Date) return `date:${value.toISOString()}`;
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)])
    );
  }
  return value;
}

function sameRecord(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function payloadIsPrivateSafe(
  value: unknown,
  dispatchId: string,
  contractVersion: string
): boolean {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return false;
  }
  const payload = value as Record<string, unknown>;
  const keys = Object.keys(payload).sort();
  return (
    keys.length === 2 &&
    keys[0] === 'contractVersion' &&
    keys[1] === 'dispatchId' &&
    payload.contractVersion === contractVersion &&
    payload.dispatchId === dispatchId &&
    ![
      'recipient',
      'text',
      'subject',
      'partyId',
      'party_id',
      'providerMessageReference',
      'provider_message_reference'
    ].some((key) => Object.hasOwn(payload, key))
  );
}

function syntheticRecipient(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const at = value.lastIndexOf('@');
  if (at < 1 || at === value.length - 1) return false;
  return SYNTHETIC_DOMAIN.test(value.slice(at + 1));
}

async function run(): Promise<void> {
  const configuredUrl =
    process.env.BOOKING_MAIL_TEST_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim();
  if (!configuredUrl) return fail('database-url-required');
  const target = parseTestUrl(configuredUrl);
  const existingWorkerUrl = process.env.DATABASE_URL?.trim();
  if (existingWorkerUrl) {
    const workerTarget = parseTestUrl(existingWorkerUrl);
    if (!sameTarget(target.parsed, workerTarget.parsed)) {
      return fail('worker-and-verifier-database-target-mismatch');
    }
  }

  // The durable-work package captures DATABASE_URL while its module loads.
  process.env.DATABASE_URL = configuredUrl;

  let pool: VerificationPool | undefined;
  let workerPool: Pool | null | undefined;
  let database: BookingDatabase | undefined;
  let originalDispatch: DispatchRow | undefined;
  let originalJob: DurableJobRow | undefined;
  let restoreOriginalDispatch: (() => Promise<void>) | undefined;
  const ownedJobIds = new Set<string>();
  const allTestJobIds = new Set<string>();

  try {
    pool = createPool({
      host: target.parsed.hostname,
      port: Number(target.parsed.port || 3306),
      user: decodeURIComponent(target.parsed.username),
      password: decodeURIComponent(target.parsed.password),
      database: target.databaseName,
      connectionLimit: 4,
      timezone: 'Z',
      waitForConnections: true,
      queueLimit: 0
    });
    const activeDatabase = drizzle(pool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    database = activeDatabase;

    // Load the worker only after DATABASE_URL has been set and guarded.
    const workerDbModule = await import('@carlinacms/sveltekit/server/db');
    workerPool = workerDbModule.pool;
    check(workerPool !== null, 'durable-worker-database-not-configured');
    const durableWork =
      await import('@carlinacms/sveltekit/server/durable-work');
    const delivery =
      await import('@carlinacms/module-booking/server/communication-delivery');
    const dispatchModule =
      await import('@carlinacms/module-booking/server/communication-dispatch');
    const statusModule =
      await import('@carlinacms/module-booking/server/communication-status');
    const mailModule = await import('@carlinacms/core/mail-delivery');
    const communicationOwner =
      dispatchModule.BOOKING_COMMUNICATION_DURABLE_OWNER;
    const contractVersion =
      dispatchModule.BOOKING_COMMUNICATION_DISPATCH_CONTRACT_VERSION;

    let clockMilliseconds = Math.floor(Date.now() / 1_000) * 1_000;
    const clock: BookingClock = Object.freeze({
      now: () => new Date(clockMilliseconds)
    });
    const nextClockTick = (): void => {
      clockMilliseconds = Math.max(
        clockMilliseconds + 1_000,
        Math.floor(Date.now() / 1_000) * 1_000
      );
    };

    const sourceRows = await activeDatabase
      .select({
        dispatch: bookingSchema.bookingCommunicationDispatches,
        reservationState: bookingSchema.bookingReservations.state,
        job: durableOutboxJobs
      })
      .from(bookingSchema.bookingCommunicationDispatches)
      .innerJoin(
        bookingSchema.bookingReservations,
        eq(
          bookingSchema.bookingReservations.id,
          bookingSchema.bookingCommunicationDispatches.reservationId
        )
      )
      .innerJoin(
        durableOutboxJobs,
        eq(
          durableOutboxJobs.id,
          bookingSchema.bookingCommunicationDispatches.outboxJobId
        )
      )
      .where(
        and(
          eq(
            bookingSchema.bookingCommunicationDispatches.recipientKind,
            'guest'
          ),
          eq(
            bookingSchema.bookingCommunicationDispatches.topic,
            'reservation-confirmation'
          ),
          eq(
            bookingSchema.bookingCommunicationDispatches.dispatchState,
            'accepted'
          ),
          eq(
            bookingSchema.bookingCommunicationDispatches.privacyState,
            'active'
          ),
          isNull(
            bookingSchema.bookingCommunicationDispatches.payloadRedactedAt
          ),
          isNotNull(bookingSchema.bookingCommunicationDispatches.acceptedAt),
          isNotNull(bookingSchema.bookingCommunicationDispatches.crmRecordedAt),
          eq(bookingSchema.bookingReservations.state, 'confirmed'),
          eq(durableOutboxJobs.owner, communicationOwner),
          eq(durableOutboxJobs.status, 'completed')
        )
      );
    check(
      sourceRows.length === 1,
      'one-accepted-confirmed-source-row-required'
    );
    const source = sourceRows[0]!;
    const sourceDispatch = source.dispatch;
    originalDispatch = sourceDispatch;
    originalJob = source.job;

    check(
      syntheticRecipient(sourceDispatch.recipient),
      'synthetic-recipient-required'
    );
    check(
      source.reservationState === 'confirmed',
      'source-reservation-not-confirmed'
    );
    check(
      sourceDispatch.recipientKind === 'guest',
      'source-recipient-kind-invalid'
    );
    check(
      sourceDispatch.topic === 'reservation-confirmation',
      'source-topic-invalid'
    );
    check(
      typeof sourceDispatch.partyId === 'string' &&
        sourceDispatch.partyId.length > 0,
      'source-party-missing'
    );
    check(
      typeof sourceDispatch.renderedSubject === 'string' &&
        sourceDispatch.renderedSubject.length > 0,
      'source-rendered-subject-missing'
    );
    check(
      typeof sourceDispatch.renderedText === 'string' &&
        sourceDispatch.renderedText.length > 0,
      'source-rendered-text-missing'
    );
    check(
      HASH.test(sourceDispatch.renderedHash ?? ''),
      'source-rendered-hash-invalid'
    );
    check(
      HASH.test(sourceDispatch.templateHash),
      'source-template-hash-invalid'
    );
    check(
      originalJob.status === 'completed',
      'source-outbox-job-not-completed'
    );
    check(
      originalJob.payloadClassification === 'personal' &&
        originalJob.topic === sourceDispatch.topic &&
        originalJob.deduplicationKey === sourceDispatch.deduplicationKey &&
        originalJob.correlationId === sourceDispatch.correlationId &&
        payloadIsPrivateSafe(
          originalJob.payload,
          sourceDispatch.id,
          contractVersion
        ),
      'source-outbox-job-contract-invalid'
    );
    check(
      sourceDispatch.acceptedAt instanceof Date &&
        sourceDispatch.crmRecordedAt instanceof Date,
      'source-acceptance-proof-missing'
    );

    const activeBeforeMutation = await activeDatabase
      .select({ id: durableOutboxJobs.id })
      .from(durableOutboxJobs)
      .where(inArray(durableOutboxJobs.status, ['queued', 'processing']));
    check(activeBeforeMutation.length === 0, 'unrelated-active-jobs-present');

    const originalDispatchSnapshot = { ...sourceDispatch };
    const originalJobSnapshot = { ...originalJob };
    const sourceDispatchId = sourceDispatch.id;
    restoreOriginalDispatch = async () => {
      const result = await activeDatabase
        .update(bookingSchema.bookingCommunicationDispatches)
        .set(originalDispatchSnapshot)
        .where(
          eq(bookingSchema.bookingCommunicationDispatches.id, sourceDispatchId)
        );
      check(result !== undefined, 'original-dispatch-restore-failed');
    };

    const realRepository =
      delivery.createBookingCommunicationDeliveryRepository({
        database: activeDatabase,
        clock
      });
    let activeMailBehavior: MailBehavior = 'success';
    let failCrmOnce = false;
    let failAcceptanceWriteOnce = false;
    let mailCalls = 0;
    let crmCalls = 0;
    const crmRecordedDispatchIds = new Set<string>();

    const mailDelivery = {
      send: async () => fail('legacy-mail-send-unexpected'),
      sendTransactional: async (): Promise<MailDeliveryResult> => {
        mailCalls += 1;
        if (activeMailBehavior === 'retryable' && mailCalls === 1) {
          throw new mailModule.TransactionalMailDeliveryError('retryable');
        }
        if (activeMailBehavior === 'permanent') {
          throw new mailModule.TransactionalMailDeliveryError('permanent');
        }
        if (activeMailBehavior === 'uncertain') {
          throw new mailModule.TransactionalMailDeliveryError('uncertain');
        }
        if (activeMailBehavior === 'plain-throw') {
          throw new Error('synthetic provider failure');
        }
        if (activeMailBehavior === 'malformed') {
          return { acceptedAt: 'not-a-date' } as unknown as MailDeliveryResult;
        }
        return { acceptedAt: clock.now() };
      }
    } satisfies TransactionalMailDeliveryAdapter;

    const crmTimeline: OutboundCommunicationTimelineContract = {
      recordAccepted: async (request: OutboundCommunicationTimelineRequest) => {
        crmCalls += 1;
        if (failCrmOnce) {
          failCrmOnce = false;
          throw new Error('synthetic CRM failure');
        }
        const outcome = crmRecordedDispatchIds.has(request.dispatchId)
          ? 'replayed'
          : 'recorded';
        crmRecordedDispatchIds.add(request.dispatchId);
        return {
          ok: true as const,
          outcome,
          correlationId: request.correlationId
        };
      }
    };

    const makeRepository = (): BookingCommunicationDeliveryRepository => ({
      prepare: (job, now) => realRepository.prepare(job, now),
      markAccepted: async (input) => {
        if (failAcceptanceWriteOnce) {
          failAcceptanceWriteOnce = false;
          throw new Error('synthetic acceptance write failure');
        }
        await realRepository.markAccepted(input);
      },
      markDeliveryFailure: (input) => realRepository.markDeliveryFailure(input),
      markCrmRecorded: (input) => realRepository.markCrmRecorded(input)
    });

    const createWorker = () => {
      const registry =
        delivery.createBookingCommunicationDeliveryHandlerRegistry({
          database: activeDatabase,
          clock,
          mailDelivery,
          crmTimeline,
          repository: makeRepository()
        });
      return durableWork.createDurableWorkWorker({
        handlers: registry,
        workerId: `booking-mail-runtime-${randomUUID()}`,
        leaseMs: 60_000,
        now: clock.now,
        backoffBaseMs: 1,
        backoffCapMs: 1,
        pollIntervalMs: 1,
        maintenanceBatchSize: 20
      });
    };

    async function assertNoUnrelatedActiveJobs(): Promise<void> {
      const active = await activeDatabase
        .select({ id: durableOutboxJobs.id })
        .from(durableOutboxJobs)
        .where(inArray(durableOutboxJobs.status, ['queued', 'processing']));
      check(
        active.every((row) => ownedJobIds.has(row.id)),
        'unrelated-active-jobs-present'
      );
    }

    async function readOwnRows(jobId: string): Promise<{
      readonly dispatch: DispatchRow;
      readonly job: DurableJobRow;
      readonly status: Awaited<
        ReturnType<typeof statusModule.listBookingCommunicationDeliveryStatus>
      >[number];
    }> {
      const [dispatchRow] = await activeDatabase
        .select()
        .from(bookingSchema.bookingCommunicationDispatches)
        .where(
          eq(bookingSchema.bookingCommunicationDispatches.id, sourceDispatchId)
        )
        .limit(1);
      const [jobRow] = await activeDatabase
        .select()
        .from(durableOutboxJobs)
        .where(eq(durableOutboxJobs.id, jobId))
        .limit(1);
      check(dispatchRow !== undefined, 'owned-dispatch-missing');
      check(jobRow !== undefined, 'owned-job-missing');
      check(dispatchRow.outboxJobId === jobId, 'owned-dispatch-link-mismatch');
      check(
        payloadIsPrivateSafe(jobRow.payload, sourceDispatchId, contractVersion),
        'outbox-payload-private-data'
      );
      check(
        ![
          'recipient',
          'text',
          'subject',
          'partyId',
          'party_id',
          'providerMessageReference',
          'provider_message_reference'
        ].some((key) => Object.hasOwn(jobRow, key)),
        'outbox-row-contains-private-fields'
      );

      const statusRows =
        await statusModule.listBookingCommunicationDeliveryStatus(
          activeDatabase,
          {
            limit: 100
          }
        );
      const ownStatuses = statusRows.filter(
        (row) => row.dispatchId === sourceDispatchId
      );
      check(ownStatuses.length === 1, 'owned-status-row-missing-or-ambiguous');
      const statusRow = ownStatuses[0]!;
      const statusKeys = Object.keys(statusRow).sort();
      check(
        statusKeys.join(',') ===
          [
            'acceptedAt',
            'attempts',
            'dispatchId',
            'failureCode',
            'jobStatus',
            'lastErrorCode',
            'needsReview',
            'reservationId',
            'sendStartedAt',
            'state',
            'topic'
          ]
            .sort()
            .join(','),
        'status-projection-contains-private-fields'
      );
      return { dispatch: dispatchRow, job: jobRow, status: statusRow };
    }

    async function assertStatus(
      jobId: string,
      expected: {
        readonly dispatchState: string;
        readonly jobState: string;
        readonly needsReview: boolean;
        readonly failureCode?: string | null;
        readonly accepted: boolean;
        readonly crmRecorded: boolean;
        readonly attempts: number;
      },
      label: string
    ): Promise<void> {
      const own = await readOwnRows(jobId);
      same(
        own.dispatch.dispatchState,
        expected.dispatchState,
        `${label}-dispatch-state`
      );
      same(own.job.status, expected.jobState, `${label}-job-state`);
      same(
        own.status.needsReview,
        expected.needsReview,
        `${label}-needs-review`
      );
      same(own.job.attempts, expected.attempts, `${label}-attempt-count`);
      if (expected.failureCode !== undefined) {
        same(
          own.dispatch.failureCode,
          expected.failureCode,
          `${label}-failure-code`
        );
      }
      same(
        own.dispatch.acceptedAt !== null,
        expected.accepted,
        `${label}-accepted-proof`
      );
      same(
        own.dispatch.crmRecordedAt !== null,
        expected.crmRecorded,
        `${label}-crm-proof`
      );
      return;
    }

    async function createCaseJob(
      caseName: (typeof CASE_NAMES)[number]
    ): Promise<string> {
      await assertNoUnrelatedActiveJobs();
      nextClockTick();
      const now = clock.now();
      const retentionExpiresAt = new Date(
        now.getTime() + 30 * 24 * 60 * 60 * 1_000
      );
      const deduplicationKey = `booking-mail-runtime:${caseName}:${randomUUID()}`;
      check(deduplicationKey.length < 120, 'deduplication-key-too-long');

      const enqueued = await activeDatabase.transaction(async (transaction) => {
        const result = await durableWork.enqueueDurableWorkInTransaction(
          transaction as never,
          {
            owner: communicationOwner,
            topic: sourceDispatch.topic as BookingCommunicationTopic,
            payload: {
              contractVersion,
              dispatchId: sourceDispatchId
            },
            payloadClassification: 'personal',
            deduplicationKey,
            correlationId: sourceDispatch.correlationId,
            availableAt: now,
            retentionExpiresAt,
            maxAttempts: 8
          },
          { now: () => now }
        );
        check(!result.duplicate, 'owned-job-unexpectedly-duplicated');
        await transaction
          .update(bookingSchema.bookingCommunicationDispatches)
          .set({
            deduplicationKey,
            outboxJobId: result.job.id,
            dispatchState: 'queued',
            sendStartedAt: null,
            sendAttemptId: null,
            failureCode: null,
            acceptedAt: null,
            providerMessageReference: null,
            crmRecordedAt: null,
            retentionExpiresAt: cloneDate(result.job.retentionExpiresAt),
            payloadRedactedAt: null,
            createdAt: now
          })
          .where(
            eq(
              bookingSchema.bookingCommunicationDispatches.id,
              sourceDispatchId
            )
          );
        return result;
      });
      ownedJobIds.add(enqueued.job.id);
      allTestJobIds.add(enqueued.job.id);
      check(
        payloadIsPrivateSafe(
          enqueued.job.payload,
          sourceDispatchId,
          contractVersion
        ),
        'new-outbox-payload-private-data'
      );
      return enqueued.job.id;
    }

    async function makeRetryAvailable(jobId: string): Promise<void> {
      const [result] = await pool!.execute(
        "UPDATE durable_outbox_jobs SET available_at = ? WHERE id = ? AND status = 'queued'",
        [clock.now(), jobId]
      );
      check(
        typeof result === 'object' &&
          result !== null &&
          'affectedRows' in result &&
          Number(result.affectedRows) === 1,
        'owned-job-retry-advance-failed'
      );
    }

    async function cleanupCase(jobId: string): Promise<void> {
      await restoreOriginalDispatch!();
      await activeDatabase
        .delete(durableOutboxJobs)
        .where(eq(durableOutboxJobs.id, jobId));
      ownedJobIds.delete(jobId);
      const remaining = await activeDatabase
        .select({ id: durableOutboxJobs.id })
        .from(durableOutboxJobs)
        .where(eq(durableOutboxJobs.id, jobId))
        .limit(1);
      check(remaining.length === 0, 'owned-job-remains-after-cleanup');
      await assertOriginalRestored();
    }

    async function assertOriginalRestored(): Promise<void> {
      const [dispatchRow] = await activeDatabase
        .select()
        .from(bookingSchema.bookingCommunicationDispatches)
        .where(
          eq(bookingSchema.bookingCommunicationDispatches.id, sourceDispatchId)
        )
        .limit(1);
      const [jobRow] = await activeDatabase
        .select()
        .from(durableOutboxJobs)
        .where(eq(durableOutboxJobs.id, originalJobSnapshot.id))
        .limit(1);
      check(
        dispatchRow !== undefined,
        'original-dispatch-missing-after-restore'
      );
      check(jobRow !== undefined, 'original-job-missing-after-restore');
      check(
        sameRecord(dispatchRow, originalDispatchSnapshot),
        'original-dispatch-not-restored'
      );
      check(
        sameRecord(jobRow, originalJobSnapshot),
        'original-job-was-modified'
      );
    }

    async function runCase(
      caseName: (typeof CASE_NAMES)[number],
      behavior: MailBehavior,
      body: (jobId: string) => Promise<void>,
      options: {
        readonly crmFailureOnce?: boolean;
        readonly acceptanceFailureOnce?: boolean;
      } = {}
    ): Promise<void> {
      activeMailBehavior = behavior;
      failCrmOnce = options.crmFailureOnce ?? false;
      failAcceptanceWriteOnce = options.acceptanceFailureOnce ?? false;
      mailCalls = 0;
      crmCalls = 0;
      crmRecordedDispatchIds.clear();
      const jobId = await createCaseJob(caseName);
      try {
        await body(jobId);
      } finally {
        await cleanupCase(jobId);
      }
      console.log(
        `booking-mail runtime passed ${caseName} mail=${mailCalls} crm=${crmCalls}`
      );
    }

    const expectTerminal = async (
      jobId: string,
      dispatchState: 'failed' | 'uncertain',
      failureCode: 'permanent' | 'uncertain',
      label: string
    ): Promise<void> => {
      await assertStatus(
        jobId,
        {
          dispatchState,
          jobState: 'dead',
          needsReview: true,
          failureCode,
          accepted: false,
          crmRecorded: false,
          attempts: 1
        },
        label
      );
    };

    await runCase('success-replay', 'success', async (jobId) => {
      const worker = createWorker();
      await worker.workOnce();
      await assertStatus(
        jobId,
        {
          dispatchState: 'accepted',
          jobState: 'completed',
          needsReview: false,
          failureCode: null,
          accepted: true,
          crmRecorded: true,
          attempts: 1
        },
        'success-first'
      );
      await worker.workOnce();
      same(mailCalls, 1, 'success-repeat-smtp-count');
      same(crmCalls, 1, 'success-repeat-crm-count');
      await assertStatus(
        jobId,
        {
          dispatchState: 'accepted',
          jobState: 'completed',
          needsReview: false,
          accepted: true,
          crmRecorded: true,
          attempts: 1
        },
        'success-repeat'
      );
    });

    await runCase('retryable-then-success', 'retryable', async (jobId) => {
      const worker = createWorker();
      await worker.workOnce();
      await assertStatus(
        jobId,
        {
          dispatchState: 'queued',
          jobState: 'queued',
          needsReview: false,
          failureCode: 'retryable',
          accepted: false,
          crmRecorded: false,
          attempts: 1
        },
        'retryable-first'
      );
      await makeRetryAvailable(jobId);
      await worker.workOnce();
      await assertStatus(
        jobId,
        {
          dispatchState: 'accepted',
          jobState: 'completed',
          needsReview: false,
          failureCode: null,
          accepted: true,
          crmRecorded: true,
          attempts: 2
        },
        'retryable-second'
      );
      same(mailCalls, 2, 'retryable-smtp-count');
      same(crmCalls, 1, 'retryable-crm-count');
    });

    await runCase('permanent-failure', 'permanent', async (jobId) => {
      await createWorker().workOnce();
      await expectTerminal(jobId, 'failed', 'permanent', 'permanent');
      same(mailCalls, 1, 'permanent-smtp-count');
      same(crmCalls, 0, 'permanent-crm-count');
    });

    await runCase('typed-uncertain', 'uncertain', async (jobId) => {
      await createWorker().workOnce();
      await expectTerminal(jobId, 'uncertain', 'uncertain', 'typed-uncertain');
      same(mailCalls, 1, 'typed-uncertain-smtp-count');
      same(crmCalls, 0, 'typed-uncertain-crm-count');
    });

    await runCase('plain-provider-throw', 'plain-throw', async (jobId) => {
      await createWorker().workOnce();
      await expectTerminal(
        jobId,
        'uncertain',
        'uncertain',
        'plain-provider-throw'
      );
      same(mailCalls, 1, 'plain-provider-throw-smtp-count');
      same(crmCalls, 0, 'plain-provider-throw-crm-count');
    });

    await runCase('malformed-provider-result', 'malformed', async (jobId) => {
      await createWorker().workOnce();
      await expectTerminal(
        jobId,
        'uncertain',
        'uncertain',
        'malformed-provider'
      );
      same(mailCalls, 1, 'malformed-provider-smtp-count');
      same(crmCalls, 0, 'malformed-provider-crm-count');
    });

    await runCase(
      'acceptance-write-failure',
      'success',
      async (jobId) => {
        const worker = createWorker();
        await worker.workOnce();
        await assertStatus(
          jobId,
          {
            dispatchState: 'sending',
            jobState: 'queued',
            needsReview: false,
            accepted: false,
            crmRecorded: false,
            attempts: 1
          },
          'acceptance-write-first'
        );
        same(mailCalls, 1, 'acceptance-write-first-smtp-count');
        same(crmCalls, 0, 'acceptance-write-first-crm-count');
        await makeRetryAvailable(jobId);
        await worker.workOnce();
        await assertStatus(
          jobId,
          {
            dispatchState: 'uncertain',
            jobState: 'dead',
            needsReview: true,
            failureCode: 'uncertain',
            accepted: false,
            crmRecorded: false,
            attempts: 2
          },
          'acceptance-write-recovery'
        );
        same(mailCalls, 1, 'acceptance-write-no-resend');
        same(crmCalls, 0, 'acceptance-write-no-crm');
      },
      { acceptanceFailureOnce: true }
    );

    await runCase(
      'crm-repair',
      'success',
      async (jobId) => {
        const worker = createWorker();
        await worker.workOnce();
        await assertStatus(
          jobId,
          {
            dispatchState: 'accepted',
            jobState: 'queued',
            needsReview: false,
            accepted: true,
            crmRecorded: false,
            attempts: 1
          },
          'crm-repair-first'
        );
        same(mailCalls, 1, 'crm-repair-first-smtp-count');
        same(crmCalls, 1, 'crm-repair-first-crm-count');
        await makeRetryAvailable(jobId);
        await worker.workOnce();
        await assertStatus(
          jobId,
          {
            dispatchState: 'accepted',
            jobState: 'completed',
            needsReview: false,
            accepted: true,
            crmRecorded: true,
            attempts: 2
          },
          'crm-repair-second'
        );
        same(mailCalls, 1, 'crm-repair-no-resend');
        same(crmCalls, 2, 'crm-repair-retry-count');
      },
      { crmFailureOnce: true }
    );

    await runCase('recovered-send-crash', 'success', async (jobId) => {
      const worker = createWorker();
      const claimed = await worker.claim();
      check(
        claimed !== null && claimed !== undefined,
        'crash-fixture-job-not-claimed'
      );
      const prepared = await realRepository.prepare(claimed, clock.now());
      same(prepared.kind, 'send', 'crash-fixture-not-prepared-for-send');
      same(mailCalls, 0, 'crash-fixture-sent-before-simulated-crash');
      // Simulate process loss after the durable `sending` mark and before SMTP.
      const [result] = await pool!.execute(
        "UPDATE durable_outbox_jobs SET lease_expires_at = ? WHERE id = ? AND status = 'processing'",
        [new Date(clock.now().getTime() - 1_000), jobId]
      );
      check(
        typeof result === 'object' &&
          result !== null &&
          'affectedRows' in result &&
          Number(result.affectedRows) === 1,
        'crash-fixture-lease-expire-failed'
      );
      await worker.workOnce();
      await assertStatus(
        jobId,
        {
          dispatchState: 'uncertain',
          jobState: 'dead',
          needsReview: true,
          failureCode: 'uncertain',
          accepted: false,
          crmRecorded: false,
          attempts: 2
        },
        'recovered-crash'
      );
      same(mailCalls, 0, 'recovered-crash-no-smtp');
      same(crmCalls, 0, 'recovered-crash-no-crm');
    });

    await assertOriginalRestored();
    const remainingTestJobs = allTestJobIds.size
      ? await activeDatabase
          .select({ id: durableOutboxJobs.id })
          .from(durableOutboxJobs)
          .where(inArray(durableOutboxJobs.id, [...allTestJobIds]))
      : [];
    check(remainingTestJobs.length === 0, 'test-jobs-remain-after-suite');
    console.log(
      `booking-mail:verify:runtime passed cases=${CASE_NAMES.length}`
    );
  } finally {
    if (database && restoreOriginalDispatch) {
      try {
        await restoreOriginalDispatch();
        const finalOwnedJobIds = [...ownedJobIds];
        for (const jobId of finalOwnedJobIds) {
          await database
            .delete(durableOutboxJobs)
            .where(eq(durableOutboxJobs.id, jobId));
        }
        const remainingOwnedJobs = finalOwnedJobIds.length
          ? await database
              .select({ id: durableOutboxJobs.id })
              .from(durableOutboxJobs)
              .where(inArray(durableOutboxJobs.id, finalOwnedJobIds))
          : [];
        check(
          remainingOwnedJobs.length === 0,
          'owned-job-final-cleanup-failed'
        );
        ownedJobIds.clear();
        if (originalDispatch && originalJob) {
          const [dispatchRow] = await database
            .select()
            .from(bookingSchema.bookingCommunicationDispatches)
            .where(
              eq(
                bookingSchema.bookingCommunicationDispatches.id,
                originalDispatch.id
              )
            )
            .limit(1);
          const [jobRow] = await database
            .select()
            .from(durableOutboxJobs)
            .where(eq(durableOutboxJobs.id, originalJob.id))
            .limit(1);
          check(
            dispatchRow !== undefined &&
              jobRow !== undefined &&
              sameRecord(dispatchRow, originalDispatch) &&
              sameRecord(jobRow, originalJob),
            'original-fixture-final-restoration-failed'
          );
        }
      } catch {
        fail('fixture-restoration-or-owned-job-cleanup-failed');
      }
    }
    await Promise.allSettled([
      pool?.end() ?? Promise.resolve(),
      workerPool?.end() ?? Promise.resolve()
    ]);
  }
}

run().catch((error: unknown) => {
  const safeFailure =
    error instanceof Error &&
    /^booking-mail runtime check failed: [a-z0-9-]+$/u.test(error.message)
      ? error.message
      : 'booking-mail:verify:runtime failed; details suppressed';
  console.error(safeFailure);
  process.exitCode = 1;
});
