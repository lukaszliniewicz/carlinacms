import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution
} from '@carlinacms/core/application-runtime';
import { defineCapabilityCollection } from '@carlinacms/core/capabilities';
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  sql,
  type SQL
} from 'drizzle-orm';
import { db } from './db';
import { affectedRowCount } from './db/results';
import { durableInboxReceipts, durableOutboxJobs } from './db/schema/core';

export type DurableWorkStatus = 'queued' | 'processing' | 'completed' | 'dead';
export type DurableInboxStatus = 'accepted' | 'processed' | 'rejected';
export type DurableJson =
  | null
  | boolean
  | number
  | string
  | readonly DurableJson[]
  | { readonly [key: string]: DurableJson };

const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_BACKOFF_BASE_MS = 1_000;
const DEFAULT_BACKOFF_CAP_MS = 5 * 60_000;
const MAX_DEFERRAL_MS = 7 * 24 * 60 * 60_000;
const DEFAULT_MAINTENANCE_BATCH_SIZE = 250;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const MAX_MAINTENANCE_BATCH_SIZE = 1_000;
// eslint-disable-next-line no-control-regex -- Opaque identifiers must reject control bytes.
const IDENTIFIER_CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/u;

export class DurableWorkCollisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DurableWorkCollisionError';
  }
}

export class DurableWorkLeaseLostError extends Error {
  constructor() {
    super('The durable-work lease was lost.');
    this.name = 'DurableWorkLeaseLostError';
  }
}

/** Only this deliberate set may be persisted or reported by the substrate. */
export type DurableWorkErrorCode =
  | 'handler_failed'
  | 'handler_unavailable'
  | 'lease_expired'
  | 'retention_expired';

export interface DurableWorkFailure {
  readonly code: DurableWorkErrorCode;
  readonly diagnostic: string;
}

/**
 * Use this for an intentionally safe, non-secret handler diagnostic. Arbitrary
 * thrown error messages are deliberately not persisted because they can carry
 * provider secrets, guest data, or request bodies.
 */
export class DurableWorkHandlerError extends Error {
  readonly code: DurableWorkErrorCode;
  readonly retryable: boolean;

  constructor(
    code: DurableWorkErrorCode,
    options: { retryable?: boolean } = {}
  ) {
    super(code);
    this.name = 'DurableWorkHandlerError';
    this.code = code;
    this.retryable = options.retryable ?? true;
  }
}

export type DurablePayloadClassification =
  'internal' | 'personal' | 'restricted';

export interface DurableOutboxJob {
  readonly id: string;
  readonly owner: string;
  readonly topic: string;
  readonly payload: DurableJson | null;
  readonly payloadClassification: DurablePayloadClassification;
  readonly payloadHash: string;
  readonly deduplicationKey: string;
  readonly status: DurableWorkStatus;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly availableAt: Date;
  readonly retentionExpiresAt: Date;
  readonly payloadRedactedAt: Date | null;
  readonly leaseOwner: string | null;
  readonly leaseToken: string | null;
  readonly leaseExpiresAt: Date | null;
  readonly completedAt: Date | null;
  readonly deadLetteredAt: Date | null;
  readonly lastErrorCode: DurableWorkErrorCode | null;
  readonly lastErrorDiagnostic: string | null;
  readonly correlationId: string | null;
  readonly inboxReceiptId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DurableInboxReceipt {
  readonly id: string;
  readonly source: string;
  readonly externalEventId: string;
  readonly eventType: string;
  readonly payload: DurableJson | null;
  readonly payloadClassification: DurablePayloadClassification;
  readonly payloadHash: string;
  readonly status: DurableInboxStatus;
  readonly acceptedAt: Date;
  readonly processedAt: Date | null;
  readonly rejectedAt: Date | null;
  readonly retentionExpiresAt: Date;
  readonly payloadRedactedAt: Date | null;
  readonly lastErrorCode: DurableWorkErrorCode | null;
  readonly lastErrorDiagnostic: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EnqueueDurableWorkInput {
  readonly owner: string;
  readonly topic: string;
  readonly payload: DurableJson;
  readonly deduplicationKey: string;
  readonly maxAttempts?: number;
  readonly availableAt?: Date;
  /** Raw payload retention deadline. Expired undelivered work is never run. */
  readonly retentionExpiresAt: Date;
  readonly payloadClassification: DurablePayloadClassification;
  readonly correlationId?: string;
  readonly inboxReceiptId?: string;
}

export interface RecordInboundEventInput {
  /** Provider signatures MUST be verified before this function is called. */
  readonly source: string;
  readonly externalEventId: string;
  readonly eventType: string;
  readonly payload: DurableJson;
  readonly payloadClassification: DurablePayloadClassification;
  readonly retentionExpiresAt: Date;
  readonly work: Omit<EnqueueDurableWorkInput, 'inboxReceiptId'>;
}

export interface InboundEventResult {
  readonly receipt: DurableInboxReceipt;
  readonly job: DurableOutboxJob | null;
  readonly duplicate: boolean;
}

/**
 * Result of an owner-directed terminalization. It intentionally never exposes
 * a payload: callers need only know whether their transaction may continue
 * its own privacy or retention transition.
 */
export type DurableWorkTerminalizationOutcome =
  'terminalized' | 'already-terminalized' | 'processing' | 'missing';

export interface DurableWorkTerminalizationResult {
  readonly jobId: string;
  readonly outcome: DurableWorkTerminalizationOutcome;
}

/** Trusted runtime time source; never derive retention admission from input. */
export interface DurableWorkRuntime {
  now(): Date;
}

const systemDurableWorkRuntime: DurableWorkRuntime = Object.freeze({
  now: () => new Date()
});

type DrizzleLike = {
  transaction<T>(
    callback: (transaction: DrizzleTransactionLike) => Promise<T>
  ): Promise<T>;
} & DrizzleTransactionLike;

/**
 * Deliberately structural: domain services can pass their caller-owned Drizzle
 * transaction without coupling this server-only foundation to an installation schema.
 */
export interface DrizzleTransactionLike {
  select(...args: never[]): any;
  insert(...args: never[]): any;
  update(...args: never[]): any;
}

function requireNonEmpty(value: string, field: string, maximum: number) {
  if (!value || value.length > maximum) {
    throw new Error(`${field} must be between 1 and ${maximum} characters.`);
  }
  return value;
}

const durableIdentifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const correlationIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;

function requireDurableIdentifier(
  value: string,
  field: string,
  maximum: number
) {
  requireNonEmpty(value, field, maximum);
  if (!durableIdentifierPattern.test(value)) {
    throw new Error(
      `${field} must use a lowercase dot- or hyphen-separated identifier.`
    );
  }
  return value;
}

function requirePayloadClassification(value: DurablePayloadClassification) {
  if (!['internal', 'personal', 'restricted'].includes(value)) {
    throw new Error(
      'payloadClassification must be internal, personal, or restricted.'
    );
  }
  return value;
}

function optionalCorrelationId(value: string | undefined) {
  if (value === undefined) return null;
  if (!correlationIdPattern.test(value)) {
    throw new Error(
      'correlationId must be a non-secret identifier between 1 and 120 characters.'
    );
  }
  return value;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  field: string
) {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved <= 0) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return resolved;
}

function asDate(value: Date | undefined, field: string) {
  const resolved = value ?? new Date();
  if (Number.isNaN(resolved.getTime()))
    throw new Error(`${field} must be a valid date.`);
  // Keep admission decisions and the in-memory reference model independent of
  // caller-owned mutable Date instances.
  return new Date(resolved.getTime());
}

function requireLeaseToken(job: DurableOutboxJob) {
  if (job.status !== 'processing' || !job.leaseToken) {
    throw new DurableWorkLeaseLostError();
  }
  return job.leaseToken;
}

/** Stable, strict JSON encoding for dedupe and provider-event integrity hashes. */
export function canonicalJson(value: DurableJson): string {
  const ancestors = new Set<object>();
  const encode = (candidate: unknown): string => {
    if (candidate === null) return 'null';
    if (typeof candidate === 'string' || typeof candidate === 'boolean')
      return JSON.stringify(candidate);
    if (typeof candidate === 'number') {
      if (!Number.isFinite(candidate))
        throw new TypeError('Durable JSON cannot contain non-finite numbers.');
      return Object.is(candidate, -0) ? '0' : String(candidate);
    }
    if (Array.isArray(candidate)) {
      if (ancestors.has(candidate))
        throw new TypeError('Durable JSON cannot be cyclic.');
      ancestors.add(candidate);
      const encoded = `[${candidate.map((item) => encode(item)).join(',')}]`;
      ancestors.delete(candidate);
      return encoded;
    }
    if (typeof candidate === 'object') {
      if (
        Object.getPrototypeOf(candidate) !== Object.prototype &&
        Object.getPrototypeOf(candidate) !== null
      ) {
        throw new TypeError('Durable JSON objects must be plain objects.');
      }
      if (ancestors.has(candidate))
        throw new TypeError('Durable JSON cannot be cyclic.');
      ancestors.add(candidate);
      const encoded = Object.keys(candidate as Record<string, unknown>)
        .sort()
        .map((key) => {
          const item = (candidate as Record<string, unknown>)[key];
          if (
            item === undefined ||
            typeof item === 'function' ||
            typeof item === 'symbol' ||
            typeof item === 'bigint'
          ) {
            throw new TypeError(
              `Durable JSON has an unsupported value at ${key}.`
            );
          }
          return `${JSON.stringify(key)}:${encode(item)}`;
        })
        .join(',');
      ancestors.delete(candidate);
      return `{${encoded}}`;
    }
    throw new TypeError('Durable JSON contains an unsupported value.');
  };
  return encode(value);
}

export function durablePayloadHash(payload: DurableJson) {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

const safeFailureDiagnostics = Object.freeze({
  handler_failed: 'The handler failed without a safe diagnostic.',
  handler_unavailable:
    'No registered handler is available for this durable-work topic.',
  lease_expired: 'The delivery lease expired after the maximum attempt limit.',
  retention_expired:
    'The private payload retention deadline elapsed before delivery.'
} satisfies Record<DurableWorkErrorCode, string>);

/** Convert arbitrary failures to a non-sensitive persisted failure record. */
export function durableWorkFailure(error: unknown): DurableWorkFailure {
  if (error instanceof DurableWorkHandlerError) {
    return {
      code: error.code,
      diagnostic: safeFailureDiagnostics[error.code]
    };
  }
  return {
    code: 'handler_failed',
    diagnostic: 'The handler failed without a safe diagnostic.'
  };
}

function mapJob(row: any): DurableOutboxJob {
  return row as DurableOutboxJob;
}

function mapReceipt(row: any): DurableInboxReceipt {
  return row as DurableInboxReceipt;
}

function noOpUpdate(column: any) {
  return sql`${column}`;
}

/**
 * Enqueue through an existing Drizzle transaction. Call this from a domain
 * state transition to make its effect durable atomically with that transition.
 */
export async function enqueueDurableWorkInTransaction(
  transaction: DrizzleTransactionLike,
  input: EnqueueDurableWorkInput,
  runtime: DurableWorkRuntime = systemDurableWorkRuntime
): Promise<{ readonly job: DurableOutboxJob; readonly duplicate: boolean }> {
  const owner = requireDurableIdentifier(input.owner, 'owner', 120);
  const topic = requireDurableIdentifier(input.topic, 'topic', 160);
  const deduplicationKey = requireNonEmpty(
    input.deduplicationKey,
    'deduplicationKey',
    191
  );
  const payloadClassification = requirePayloadClassification(
    input.payloadClassification
  );
  const maxAttempts = positiveInteger(
    input.maxAttempts,
    DEFAULT_MAX_ATTEMPTS,
    'maxAttempts'
  );
  const now = asDate(runtime.now(), 'runtime.now()');
  const availableAt = asDate(input.availableAt ?? now, 'availableAt');
  const retentionExpiresAt = asDate(
    input.retentionExpiresAt,
    'retentionExpiresAt'
  );
  if (retentionExpiresAt <= availableAt) {
    throw new Error('retentionExpiresAt must be after availableAt.');
  }
  if (retentionExpiresAt <= now) {
    throw new Error(
      'retentionExpiresAt must be in the future according to trusted runtime time.'
    );
  }
  const payloadHash = durablePayloadHash(input.payload);
  const id = randomUUID();

  await (transaction as any)
    .insert(durableOutboxJobs)
    .values({
      id,
      owner,
      topic,
      payload: input.payload,
      payloadClassification,
      payloadHash,
      deduplicationKey,
      maxAttempts,
      availableAt,
      retentionExpiresAt,
      correlationId: optionalCorrelationId(input.correlationId),
      inboxReceiptId: input.inboxReceiptId ?? null
    })
    .onDuplicateKeyUpdate({
      set: { deduplicationKey: noOpUpdate(durableOutboxJobs.deduplicationKey) }
    });

  const [row] = await (transaction as any)
    .select()
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.owner, owner),
        eq(durableOutboxJobs.deduplicationKey, deduplicationKey)
      )
    )
    .limit(1)
    .for('update');
  if (!row) throw new Error('Durable work enqueue did not persist a job.');
  if (
    row.payloadHash !== payloadHash ||
    row.topic !== topic ||
    row.payloadClassification !== payloadClassification
  ) {
    throw new DurableWorkCollisionError(
      'A durable-work deduplication key was reused with different work.'
    );
  }
  return { job: mapJob(row), duplicate: row.id !== id };
}

export async function enqueueDurableWork(input: EnqueueDurableWorkInput) {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  return (db as unknown as DrizzleLike).transaction((transaction) =>
    enqueueDurableWorkInTransaction(transaction, input)
  );
}

/**
 * Atomically make one exact outbox job inert and redact its raw payload.
 *
 * This is deliberately narrower than worker completion: an owner has already
 * made the domain decision that the effect must never run (for example, a
 * privacy restriction). `completed` here means terminally handled by that
 * owner, not provider-delivered. Hash, deduplication, and correlation
 * tombstones remain for replay/collision protection.
 *
 * A processing job is never changed. Its active lease is the in-flight fence;
 * the caller must let maintenance or the worker resolve it before retrying.
 */
export async function terminalizeAndRedactDurableWorkInTransaction(
  transaction: DrizzleTransactionLike,
  jobId: string,
  runtime: DurableWorkRuntime = systemDurableWorkRuntime
): Promise<DurableWorkTerminalizationResult> {
  const exactJobId = requireNonEmpty(jobId, 'jobId', 36);
  if (
    exactJobId.trim() !== exactJobId ||
    IDENTIFIER_CONTROL_CHARACTER.test(exactJobId)
  ) {
    throw new Error('jobId must be a bounded opaque identifier.');
  }
  const now = asDate(runtime.now(), 'runtime.now()');
  const [job] = await (transaction as any)
    .select()
    .from(durableOutboxJobs)
    .where(eq(durableOutboxJobs.id, exactJobId))
    .limit(1)
    .for('update');
  if (!job)
    return Object.freeze({ jobId: exactJobId, outcome: 'missing' as const });
  if (job.status === 'processing') {
    return Object.freeze({ jobId: exactJobId, outcome: 'processing' as const });
  }

  const alreadyTerminalized =
    job.status === 'completed' &&
    job.payload === null &&
    job.payloadRedactedAt !== null &&
    job.leaseOwner === null &&
    job.leaseToken === null &&
    job.leaseExpiresAt === null &&
    job.deadLetteredAt === null &&
    job.lastErrorCode === null &&
    job.lastErrorDiagnostic === null;
  if (alreadyTerminalized) {
    return Object.freeze({
      jobId: exactJobId,
      outcome: 'already-terminalized' as const
    });
  }

  const result = await (transaction as any)
    .update(durableOutboxJobs)
    .set({
      payload: null,
      payloadRedactedAt: job.payloadRedactedAt ?? now,
      status: 'completed',
      completedAt: job.completedAt ?? now,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: now
    })
    .where(
      and(
        eq(durableOutboxJobs.id, exactJobId),
        eq(durableOutboxJobs.status, job.status)
      )
    );
  if (affectedRowCount(result) !== 1) {
    return Object.freeze({ jobId: exactJobId, outcome: 'processing' as const });
  }

  // A linked inbound event was intentionally not processed. Do not report it
  // as processed merely because its normalized work became terminal.
  if (job.inboxReceiptId) {
    await (transaction as any)
      .update(durableInboxReceipts)
      .set({
        status: 'rejected',
        processedAt: null,
        rejectedAt: now,
        lastErrorCode: null,
        lastErrorDiagnostic: null,
        updatedAt: now
      })
      .where(
        and(
          eq(durableInboxReceipts.id, job.inboxReceiptId),
          eq(durableInboxReceipts.status, 'accepted')
        )
      );
  }
  return Object.freeze({ jobId: exactJobId, outcome: 'terminalized' as const });
}

/**
 * Record an already signature-verified provider event and its normalized work
 * in one transaction. Same source/event ID with another payload fails closed.
 */
export async function recordInboundEventInTransaction(
  transaction: DrizzleTransactionLike,
  input: RecordInboundEventInput,
  runtime: DurableWorkRuntime = systemDurableWorkRuntime
): Promise<InboundEventResult> {
  const source = requireDurableIdentifier(input.source, 'source', 120);
  const externalEventId = requireNonEmpty(
    input.externalEventId,
    'externalEventId',
    191
  );
  const eventType = requireNonEmpty(input.eventType, 'eventType', 160);
  const payloadClassification = requirePayloadClassification(
    input.payloadClassification
  );
  const now = asDate(runtime.now(), 'runtime.now()');
  const retentionExpiresAt = asDate(
    input.retentionExpiresAt,
    'retentionExpiresAt'
  );
  if (retentionExpiresAt <= now) {
    throw new Error(
      'retentionExpiresAt must be in the future according to trusted runtime time.'
    );
  }
  if (input.work.retentionExpiresAt > retentionExpiresAt) {
    throw new Error(
      'Normalized work retention may not outlive its provider event payload.'
    );
  }
  const payloadHash = durablePayloadHash(input.payload);
  const receiptId = randomUUID();

  const [before] = await (transaction as any)
    .select()
    .from(durableInboxReceipts)
    .where(
      and(
        eq(durableInboxReceipts.source, source),
        eq(durableInboxReceipts.externalEventId, externalEventId)
      )
    )
    .limit(1)
    .for('update');
  if (before) {
    if (
      before.payloadHash !== payloadHash ||
      before.eventType !== eventType ||
      before.payloadClassification !== payloadClassification
    )
      throw new DurableWorkCollisionError(
        'A provider event ID was replayed with different event data.'
      );
    return { receipt: mapReceipt(before), job: null, duplicate: true };
  }

  await (transaction as any)
    .insert(durableInboxReceipts)
    .values({
      id: receiptId,
      source,
      externalEventId,
      eventType,
      payload: input.payload,
      payloadClassification,
      payloadHash,
      retentionExpiresAt
    })
    .onDuplicateKeyUpdate({
      set: { externalEventId: noOpUpdate(durableInboxReceipts.externalEventId) }
    });
  const [receiptRow] = await (transaction as any)
    .select()
    .from(durableInboxReceipts)
    .where(
      and(
        eq(durableInboxReceipts.source, source),
        eq(durableInboxReceipts.externalEventId, externalEventId)
      )
    )
    .limit(1)
    .for('update');
  if (!receiptRow) throw new Error('Durable inbox receipt did not persist.');
  if (
    receiptRow.payloadHash !== payloadHash ||
    receiptRow.eventType !== eventType ||
    receiptRow.payloadClassification !== payloadClassification
  )
    throw new DurableWorkCollisionError(
      'A provider event ID was replayed with different event data.'
    );
  if (receiptRow.id !== receiptId)
    return { receipt: mapReceipt(receiptRow), job: null, duplicate: true };

  const queued = await enqueueDurableWorkInTransaction(
    transaction,
    {
      ...input.work,
      inboxReceiptId: receiptId
    },
    runtime
  );
  if (queued.duplicate) {
    throw new DurableWorkCollisionError(
      'A new inbox receipt resolved to existing work; use a source-stable deduplication key.'
    );
  }
  return { receipt: mapReceipt(receiptRow), job: queued.job, duplicate: false };
}

export async function recordInboundEvent(input: RecordInboundEventInput) {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  return (db as unknown as DrizzleLike).transaction((transaction) =>
    recordInboundEventInTransaction(transaction, input)
  );
}

export interface DurableWorkHandlerContext {
  readonly job: DurableOutboxJob;
  renewLease(): Promise<void>;
  /**
   * Aborts when the worker is asked to stop. A long handler may pass it to
   * its calls or check it between steps; a job that fails once it has
   * aborted is handed back without counting the attempt. The worker always
   * passes it; it is optional so that code calling a handler directly, such
   * as a test, need not.
   */
  readonly signal?: AbortSignal;
}

/**
 * A handler returns this when it did its part and the outcome depends on
 * something outside, such as a bank that has not answered yet. The job goes
 * back to the queue for `delayMs` and its attempts start again, because
 * waiting is not a failure. Only the job's retention deadline ends the wait.
 */
export class DurableWorkDeferral {
  readonly delayMs: number;

  constructor(delayMs: number) {
    if (
      !Number.isSafeInteger(delayMs) ||
      delayMs < 1 ||
      delayMs > MAX_DEFERRAL_MS
    )
      throw new RangeError(
        'A durable-work deferral must be between a millisecond and seven days.'
      );
    this.delayMs = delayMs;
  }
}

export type DurableWorkHandler = (
  context: DurableWorkHandlerContext
) => Promise<void | DurableWorkDeferral>;
export type DurableWorkHandlerRegistry = Readonly<
  Record<string, DurableWorkHandler>
>;

function validDurableWorkHandlerKey(value: string): boolean {
  const separator = value.indexOf(':');
  if (separator <= 0 || separator !== value.lastIndexOf(':')) return false;
  const owner = value.slice(0, separator);
  const topic = value.slice(separator + 1);
  return (
    owner.length <= 120 &&
    topic.length <= 160 &&
    durableIdentifierPattern.test(owner) &&
    durableIdentifierPattern.test(topic)
  );
}

/**
 * Compose installation-owned durable-work handlers without allowing key
 * collisions or prototype-bearing output to reach the worker lookup.
 */
export function mergeDurableWorkHandlerRegistries(
  ...registries: readonly DurableWorkHandlerRegistry[]
): DurableWorkHandlerRegistry {
  const merged = Object.create(null) as Record<string, DurableWorkHandler>;
  const seen = new Set<string>();

  registries.forEach((registry, registryIndex) => {
    if (registry === null || typeof registry !== 'object') {
      throw new TypeError(`registries[${registryIndex}] must be an object.`);
    }

    for (const key of Reflect.ownKeys(registry)) {
      if (typeof key !== 'string' || !validDurableWorkHandlerKey(key)) {
        throw new TypeError(
          `registries[${registryIndex}] contains an invalid durable-work handler key.`
        );
      }
      if (seen.has(key)) {
        throw new TypeError(`Duplicate durable-work handler key "${key}".`);
      }

      const descriptor = Object.getOwnPropertyDescriptor(registry, key);
      if (
        !descriptor ||
        !('value' in descriptor) ||
        typeof descriptor.value !== 'function'
      ) {
        throw new TypeError(
          `registries[${registryIndex}].${key} must be callable.`
        );
      }

      seen.add(key);
      Object.defineProperty(merged, key, {
        configurable: false,
        enumerable: true,
        value: descriptor.value,
        writable: false
      });
    }
  });

  return Object.freeze(merged);
}

export interface DurableWorkWorkerOptions {
  readonly handlers: DurableWorkHandlerRegistry;
  readonly workerId?: string;
  readonly leaseMs?: number;
  readonly now?: () => Date;
  readonly backoffBaseMs?: number;
  readonly backoffCapMs?: number;
  /** Delay between idle claims. A claimed job is drained without this delay. */
  readonly pollIntervalMs?: number;
  /** Maximum number of rows visited by each startup/shutdown maintenance pass. */
  readonly maintenanceBatchSize?: number;
  /**
   * Aborting stops the loop after the currently running claim/handler
   * settles. Handlers receive it, so a long one can stop early.
   */
  readonly signal?: AbortSignal;
  readonly reportFailure?: (
    failure: DurableWorkFailure,
    context: { readonly jobId: string; readonly attempt: number }
  ) => void;
}

export interface DurableWorkLoopDependencies {
  readonly workOnce: () => Promise<boolean>;
  readonly reconcile: (maintenanceBatchSize: number) => Promise<unknown>;
}

function positiveWorkerOption(
  value: number | undefined,
  fallback: number,
  field: string
) {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return resolved;
}

function resolveWorkerLoopOptions(
  options: Pick<
    DurableWorkWorkerOptions,
    'pollIntervalMs' | 'maintenanceBatchSize'
  >
) {
  const pollIntervalMs = positiveWorkerOption(
    options.pollIntervalMs,
    DEFAULT_POLL_INTERVAL_MS,
    'pollIntervalMs'
  );
  const maintenanceBatchSize = positiveWorkerOption(
    options.maintenanceBatchSize,
    DEFAULT_MAINTENANCE_BATCH_SIZE,
    'maintenanceBatchSize'
  );
  if (maintenanceBatchSize > MAX_MAINTENANCE_BATCH_SIZE) {
    throw new Error(
      `maintenanceBatchSize may not exceed ${MAX_MAINTENANCE_BATCH_SIZE}.`
    );
  }
  return { pollIntervalMs, maintenanceBatchSize };
}

function waitForDurableWorkPoll(
  milliseconds: number,
  signal: AbortSignal | undefined
) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal?.addEventListener('abort', finish, { once: true });
    if (signal?.aborted) finish();
  });
}

/**
 * Run one durable-work worker sequentially until its optional signal aborts.
 * Persistence and handler dependencies stay in the worker factory; this small
 * loop boundary keeps lifecycle timing independently testable.
 */
export async function runDurableWorkLoop(
  dependencies: DurableWorkLoopDependencies,
  options: Pick<
    DurableWorkWorkerOptions,
    'pollIntervalMs' | 'maintenanceBatchSize' | 'signal'
  > = {}
) {
  const { pollIntervalMs, maintenanceBatchSize } =
    resolveWorkerLoopOptions(options);
  await dependencies.reconcile(maintenanceBatchSize);

  let exitedCleanly = false;
  try {
    while (!options.signal?.aborted) {
      const didWork = await dependencies.workOnce();
      if (options.signal?.aborted) break;
      if (!didWork)
        await waitForDurableWorkPoll(pollIntervalMs, options.signal);
    }
    exitedCleanly = true;
  } finally {
    if (exitedCleanly) await dependencies.reconcile(maintenanceBatchSize);
  }
}

function handlerKey(job: Pick<DurableOutboxJob, 'owner' | 'topic'>) {
  return `${job.owner}:${job.topic}`;
}

function backoffMs(attempt: number, base: number, cap: number) {
  return Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
}

const EXPIRED_LEASE_FAILURE: DurableWorkFailure = {
  code: 'lease_expired',
  diagnostic: safeFailureDiagnostics.lease_expired
};
const RETENTION_EXPIRED_FAILURE: DurableWorkFailure = {
  code: 'retention_expired',
  diagnostic: safeFailureDiagnostics.retention_expired
};

async function deadLetterExpiredLeases(
  transaction: DrizzleTransactionLike,
  now: Date,
  limit = DEFAULT_MAINTENANCE_BATCH_SIZE
) {
  const expired = await (transaction as any)
    .select({
      id: durableOutboxJobs.id,
      inboxReceiptId: durableOutboxJobs.inboxReceiptId
    })
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.status, 'processing'),
        lte(durableOutboxJobs.leaseExpiresAt, now),
        gte(durableOutboxJobs.attempts, durableOutboxJobs.maxAttempts)
      )
    )
    .limit(limit)
    .for('update');
  if (expired.length === 0) return 0;

  const ids = expired.map((job: { readonly id: string }) => job.id);
  const result = await (transaction as any)
    .update(durableOutboxJobs)
    .set({
      status: 'dead',
      deadLetteredAt: now,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: EXPIRED_LEASE_FAILURE.code,
      lastErrorDiagnostic: EXPIRED_LEASE_FAILURE.diagnostic,
      updatedAt: now
    })
    .where(
      and(
        inArray(durableOutboxJobs.id, ids),
        eq(durableOutboxJobs.status, 'processing'),
        lte(durableOutboxJobs.leaseExpiresAt, now),
        gte(durableOutboxJobs.attempts, durableOutboxJobs.maxAttempts)
      )
    );

  const inboxReceiptIds = expired.flatMap(
    (job: { readonly inboxReceiptId: string | null }) =>
      job.inboxReceiptId ? [job.inboxReceiptId] : []
  );
  if (inboxReceiptIds.length > 0) {
    await (transaction as any)
      .update(durableInboxReceipts)
      .set({
        status: 'rejected',
        rejectedAt: now,
        lastErrorCode: EXPIRED_LEASE_FAILURE.code,
        lastErrorDiagnostic: EXPIRED_LEASE_FAILURE.diagnostic,
        updatedAt: now
      })
      .where(
        and(
          inArray(durableInboxReceipts.id, inboxReceiptIds),
          eq(durableInboxReceipts.status, 'accepted')
        )
      );
  }
  return affectedRowCount(result);
}

/**
 * Redact expired private payloads. Non-terminal jobs are dead-lettered in the
 * same transaction so neither an expired raw payload nor its linked event can
 * execute later. Hashes, source IDs, and dedupe keys remain as tombstones.
 */
async function redactExpiredDurablePayloads(
  transaction: DrizzleTransactionLike,
  now: Date,
  limit = DEFAULT_MAINTENANCE_BATCH_SIZE
) {
  const expiredJobs = await (transaction as any)
    .select({
      id: durableOutboxJobs.id,
      inboxReceiptId: durableOutboxJobs.inboxReceiptId,
      status: durableOutboxJobs.status
    })
    .from(durableOutboxJobs)
    .where(
      and(
        lte(durableOutboxJobs.retentionExpiresAt, now),
        isNull(durableOutboxJobs.payloadRedactedAt)
      )
    )
    .limit(limit)
    .for('update');
  const jobIds = expiredJobs.map((job: { readonly id: string }) => job.id);
  if (jobIds.length > 0) {
    const undelivered = expiredJobs.filter(
      (job: { readonly status: DurableWorkStatus }) =>
        job.status === 'queued' || job.status === 'processing'
    );
    const undeliveredJobIds = undelivered.map(
      (job: { readonly id: string }) => job.id
    );
    const terminalJobIds = expiredJobs
      .filter(
        (job: { readonly status: DurableWorkStatus }) =>
          job.status !== 'queued' && job.status !== 'processing'
      )
      .map((job: { readonly id: string }) => job.id);
    // Do not express this as one conditional UPDATE. Drizzle emits SET fields
    // in schema order, and MySQL/MariaDB evaluate them left-to-right; changing
    // status first would make later CASE expressions lose the original
    // queued/processing state and silently omit the retention diagnostic.
    if (undeliveredJobIds.length > 0) {
      await (transaction as any)
        .update(durableOutboxJobs)
        .set({
          payload: null,
          payloadRedactedAt: now,
          status: 'dead',
          deadLetteredAt: now,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: RETENTION_EXPIRED_FAILURE.code,
          lastErrorDiagnostic: RETENTION_EXPIRED_FAILURE.diagnostic,
          updatedAt: now
        })
        .where(inArray(durableOutboxJobs.id, undeliveredJobIds));
    }
    if (terminalJobIds.length > 0) {
      await (transaction as any)
        .update(durableOutboxJobs)
        .set({
          payload: null,
          payloadRedactedAt: now,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          updatedAt: now
        })
        .where(inArray(durableOutboxJobs.id, terminalJobIds));
    }
    const linked = undelivered.flatMap(
      (job: { readonly inboxReceiptId: string | null }) =>
        job.inboxReceiptId ? [job.inboxReceiptId] : []
    );
    if (linked.length > 0) {
      await (transaction as any)
        .update(durableInboxReceipts)
        .set({
          status: 'rejected',
          rejectedAt: now,
          lastErrorCode: RETENTION_EXPIRED_FAILURE.code,
          lastErrorDiagnostic: RETENTION_EXPIRED_FAILURE.diagnostic,
          updatedAt: now
        })
        .where(
          and(
            inArray(durableInboxReceipts.id, linked),
            eq(durableInboxReceipts.status, 'accepted')
          )
        );
    }
  }
  const expiredReceipts = await (transaction as any)
    .select({ id: durableInboxReceipts.id })
    .from(durableInboxReceipts)
    .where(
      and(
        lte(durableInboxReceipts.retentionExpiresAt, now),
        isNull(durableInboxReceipts.payloadRedactedAt)
      )
    )
    .limit(limit)
    .for('update');
  const receiptIds = expiredReceipts.map(
    (receipt: { readonly id: string }) => receipt.id
  );
  if (receiptIds.length > 0) {
    await (transaction as any)
      .update(durableInboxReceipts)
      .set({ payload: null, payloadRedactedAt: now, updatedAt: now })
      .where(inArray(durableInboxReceipts.id, receiptIds));
  }
  return { jobs: jobIds.length, receipts: receiptIds.length };
}

async function recoverAndClaim(
  transaction: DrizzleTransactionLike,
  workerId: string,
  now: Date,
  leaseMs: number
) {
  await redactExpiredDurablePayloads(transaction, now);
  await deadLetterExpiredLeases(transaction, now);

  const [queued] = await (transaction as any)
    .select()
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.status, 'queued'),
        lte(durableOutboxJobs.availableAt, now),
        gt(durableOutboxJobs.retentionExpiresAt, now),
        isNull(durableOutboxJobs.payloadRedactedAt),
        lt(durableOutboxJobs.attempts, durableOutboxJobs.maxAttempts)
      )
    )
    .orderBy(
      asc(durableOutboxJobs.availableAt),
      asc(durableOutboxJobs.createdAt),
      asc(durableOutboxJobs.id)
    )
    .limit(1);
  const [expired] = queued
    ? []
    : await (transaction as any)
        .select()
        .from(durableOutboxJobs)
        .where(
          and(
            eq(durableOutboxJobs.status, 'processing'),
            lte(durableOutboxJobs.leaseExpiresAt, now),
            gt(durableOutboxJobs.retentionExpiresAt, now),
            isNull(durableOutboxJobs.payloadRedactedAt),
            lt(durableOutboxJobs.attempts, durableOutboxJobs.maxAttempts)
          )
        )
        .orderBy(
          asc(durableOutboxJobs.leaseExpiresAt),
          asc(durableOutboxJobs.createdAt),
          asc(durableOutboxJobs.id)
        )
        .limit(1);
  const candidate = queued ?? expired;
  if (!candidate) return null;
  const leaseToken = randomUUID();
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);
  const condition =
    candidate.status === 'queued'
      ? and(
          eq(durableOutboxJobs.status, 'queued'),
          lte(durableOutboxJobs.availableAt, now)
        )
      : and(
          eq(durableOutboxJobs.status, 'processing'),
          eq(durableOutboxJobs.leaseToken, candidate.leaseToken),
          lte(durableOutboxJobs.leaseExpiresAt, now)
        );
  const result = await (transaction as any)
    .update(durableOutboxJobs)
    .set({
      status: 'processing',
      attempts: candidate.attempts + 1,
      leaseOwner: workerId,
      leaseToken,
      leaseExpiresAt,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: now
    })
    .where(
      and(
        eq(durableOutboxJobs.id, candidate.id),
        condition,
        lt(durableOutboxJobs.attempts, durableOutboxJobs.maxAttempts)
      )
    );
  if (affectedRowCount(result) !== 1) return undefined;
  return mapJob({
    ...candidate,
    status: 'processing',
    attempts: candidate.attempts + 1,
    leaseOwner: workerId,
    leaseToken,
    leaseExpiresAt,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    updatedAt: now
  });
}

export function createDurableWorkWorker(options: DurableWorkWorkerOptions) {
  const { pollIntervalMs, maintenanceBatchSize } =
    resolveWorkerLoopOptions(options);
  if (!db)
    throw new Error('DATABASE_URL is required for the durable-work worker.');
  const database = db as unknown as DrizzleLike;
  const workerId =
    options.workerId ??
    `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  const leaseMs = positiveInteger(options.leaseMs, DEFAULT_LEASE_MS, 'leaseMs');
  const backoffBaseMs = positiveInteger(
    options.backoffBaseMs,
    DEFAULT_BACKOFF_BASE_MS,
    'backoffBaseMs'
  );
  const backoffCapMs = positiveInteger(
    options.backoffCapMs,
    DEFAULT_BACKOFF_CAP_MS,
    'backoffCapMs'
  );
  const now = options.now ?? (() => new Date());
  let running = false;

  async function claim() {
    return database.transaction((transaction) =>
      recoverAndClaim(transaction, workerId, now(), leaseMs)
    );
  }

  async function renewLease(job: DurableOutboxJob) {
    const at = now();
    const leaseToken = requireLeaseToken(job);
    const result = await (database as any)
      .update(durableOutboxJobs)
      .set({ leaseExpiresAt: new Date(at.getTime() + leaseMs), updatedAt: at })
      .where(
        and(
          eq(durableOutboxJobs.id, job.id),
          eq(durableOutboxJobs.status, 'processing'),
          eq(durableOutboxJobs.leaseOwner, workerId),
          eq(durableOutboxJobs.leaseToken, leaseToken),
          gt(durableOutboxJobs.leaseExpiresAt, at),
          gt(durableOutboxJobs.retentionExpiresAt, at),
          isNull(durableOutboxJobs.payloadRedactedAt)
        )
      );
    if (affectedRowCount(result) !== 1) throw new DurableWorkLeaseLostError();
  }

  async function complete(job: DurableOutboxJob) {
    const at = now();
    const leaseToken = requireLeaseToken(job);
    await database.transaction(async (transaction) => {
      const completed = await (transaction as any)
        .update(durableOutboxJobs)
        .set({
          status: 'completed',
          completedAt: at,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: null,
          lastErrorDiagnostic: null,
          updatedAt: at
        })
        .where(
          and(
            eq(durableOutboxJobs.id, job.id),
            eq(durableOutboxJobs.status, 'processing'),
            eq(durableOutboxJobs.leaseOwner, workerId),
            eq(durableOutboxJobs.leaseToken, leaseToken),
            gt(durableOutboxJobs.leaseExpiresAt, at),
            gt(durableOutboxJobs.retentionExpiresAt, at),
            isNull(durableOutboxJobs.payloadRedactedAt)
          )
        );
      if (affectedRowCount(completed) !== 1)
        throw new DurableWorkLeaseLostError();
      if (job.inboxReceiptId) {
        await (transaction as any)
          .update(durableInboxReceipts)
          .set({
            status: 'processed',
            processedAt: at,
            rejectedAt: null,
            lastErrorCode: null,
            lastErrorDiagnostic: null,
            updatedAt: at
          })
          .where(
            and(
              eq(durableInboxReceipts.id, job.inboxReceiptId),
              eq(durableInboxReceipts.status, 'accepted')
            )
          );
      }
    });
  }

  /** Queue a job again at its handler's request, without counting attempts. */
  async function defer(job: DurableOutboxJob, deferral: DurableWorkDeferral) {
    const at = now();
    const leaseToken = requireLeaseToken(job);
    const result = await (database as any)
      .update(durableOutboxJobs)
      .set({
        status: 'queued',
        attempts: 0,
        availableAt: new Date(at.getTime() + deferral.delayMs),
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        lastErrorCode: null,
        lastErrorDiagnostic: null,
        updatedAt: at
      })
      .where(
        and(
          eq(durableOutboxJobs.id, job.id),
          eq(durableOutboxJobs.status, 'processing'),
          eq(durableOutboxJobs.leaseOwner, workerId),
          eq(durableOutboxJobs.leaseToken, leaseToken),
          gt(durableOutboxJobs.leaseExpiresAt, at),
          gt(durableOutboxJobs.retentionExpiresAt, at),
          isNull(durableOutboxJobs.payloadRedactedAt)
        )
      );
    if (affectedRowCount(result) !== 1) throw new DurableWorkLeaseLostError();
  }

  async function fail(job: DurableOutboxJob, error: unknown) {
    const at = now();
    const leaseToken = requireLeaseToken(job);
    const dead =
      (error instanceof DurableWorkHandlerError && error.retryable === false) ||
      job.attempts >= job.maxAttempts;
    return database.transaction(async (transaction) => {
      const failure = durableWorkFailure(error);
      const result = await (transaction as any)
        .update(durableOutboxJobs)
        .set({
          status: dead ? 'dead' : 'queued',
          availableAt: dead
            ? job.availableAt
            : new Date(
                at.getTime() +
                  backoffMs(job.attempts, backoffBaseMs, backoffCapMs)
              ),
          deadLetteredAt: dead ? at : null,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: failure.code,
          lastErrorDiagnostic: failure.diagnostic,
          updatedAt: at
        })
        .where(
          and(
            eq(durableOutboxJobs.id, job.id),
            eq(durableOutboxJobs.status, 'processing'),
            eq(durableOutboxJobs.leaseOwner, workerId),
            eq(durableOutboxJobs.leaseToken, leaseToken),
            gt(durableOutboxJobs.leaseExpiresAt, at),
            gt(durableOutboxJobs.retentionExpiresAt, at),
            isNull(durableOutboxJobs.payloadRedactedAt)
          )
        );
      if (affectedRowCount(result) !== 1) return false;
      if (dead && job.inboxReceiptId) {
        await (transaction as any)
          .update(durableInboxReceipts)
          .set({
            status: 'rejected',
            rejectedAt: at,
            lastErrorCode: failure.code,
            lastErrorDiagnostic: failure.diagnostic,
            updatedAt: at
          })
          .where(
            and(
              eq(durableInboxReceipts.id, job.inboxReceiptId),
              eq(durableInboxReceipts.status, 'accepted')
            )
          );
      }
      return true;
    });
  }

  /**
   * Return a job abandoned at shutdown to the queue at once, without the
   * attempt its claim counted: stopping is not the job's failure, and a job
   * on its last attempt would otherwise be dead-lettered when its lease
   * expired.
   */
  async function handBack(job: DurableOutboxJob) {
    const at = now();
    const leaseToken = requireLeaseToken(job);
    await (database as any)
      .update(durableOutboxJobs)
      .set({
        status: 'queued',
        attempts: Math.max(job.attempts - 1, 0),
        availableAt: at,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        updatedAt: at
      })
      .where(
        and(
          eq(durableOutboxJobs.id, job.id),
          eq(durableOutboxJobs.status, 'processing'),
          eq(durableOutboxJobs.leaseOwner, workerId),
          eq(durableOutboxJobs.leaseToken, leaseToken),
          gt(durableOutboxJobs.retentionExpiresAt, at),
          isNull(durableOutboxJobs.payloadRedactedAt)
        )
      );
  }

  async function workOnce() {
    const job = await claim();
    if (job === null) return false;
    if (job === undefined) return true;
    const handler = options.handlers[handlerKey(job)];
    const signal = options.signal ?? new AbortController().signal;
    try {
      if (!handler) throw new DurableWorkHandlerError('handler_unavailable');
      const outcome = await handler({
        job,
        renewLease: () => renewLease(job),
        signal
      });
      if (outcome instanceof DurableWorkDeferral) await defer(job, outcome);
      else await complete(job);
    } catch (cause) {
      // A handler's own final verdict stands even while stopping; anything
      // else that ends once the signal has aborted was interrupted, and goes
      // back even when its lease ran out meanwhile (the hand-back matches
      // this claim's token, so it cannot touch another worker's claim).
      const permanent =
        cause instanceof DurableWorkHandlerError && cause.retryable === false;
      if (signal.aborted && !permanent) {
        await handBack(job);
        return true;
      }
      if (cause instanceof DurableWorkLeaseLostError) return true;
      const handled = await fail(job, cause);
      if (handled)
        options.reportFailure?.(durableWorkFailure(cause), {
          jobId: job.id,
          attempt: job.attempts
        });
    }
    return true;
  }

  async function run() {
    if (running) throw new Error('The durable-work worker is already running.');
    running = true;
    try {
      await runDurableWorkLoop(
        {
          workOnce,
          reconcile: (batchSize) => reconcileDurableWork(now(), batchSize)
        },
        {
          pollIntervalMs,
          maintenanceBatchSize,
          signal: options.signal
        }
      );
    } finally {
      running = false;
    }
  }

  return Object.freeze({ id: workerId, claim, renewLease, workOnce, run });
}

export interface DurableWorkHealth {
  readonly queued: number;
  readonly processing: number;
  readonly completed: number;
  readonly dead: number;
  readonly staleLeases: number;
  readonly oldestAvailableAt: Date | null;
}

export async function durableWorkHealth(
  at = new Date()
): Promise<DurableWorkHealth> {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  const database: any = db;
  const rows = await database
    .select({ status: durableOutboxJobs.status, count: sql<number>`count(*)` })
    .from(durableOutboxJobs)
    .groupBy(durableOutboxJobs.status);
  const counts = new Map<string, number>(
    rows.map(
      (row: { readonly status: string; readonly count: number | string }) =>
        [row.status, Number(row.count)] as const
    )
  );
  const [stale] = await database
    .select({ count: sql<number>`count(*)` })
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.status, 'processing'),
        lte(durableOutboxJobs.leaseExpiresAt, at)
      )
    );
  const [oldest] = await database
    .select({ availableAt: durableOutboxJobs.availableAt })
    .from(durableOutboxJobs)
    .where(
      and(
        eq(durableOutboxJobs.status, 'queued'),
        lte(durableOutboxJobs.availableAt, at)
      )
    )
    .orderBy(asc(durableOutboxJobs.availableAt))
    .limit(1);
  return {
    queued: counts.get('queued') ?? 0,
    processing: counts.get('processing') ?? 0,
    completed: counts.get('completed') ?? 0,
    dead: counts.get('dead') ?? 0,
    staleLeases: Number(stale?.count ?? 0),
    oldestAvailableAt: oldest?.availableAt ?? null
  };
}

/** A safe integer count clamped to 0..100000, as the Booking profiles report it. */
function boundedHealthCount(value: number): number {
  return Number.isSafeInteger(value)
    ? Math.min(Math.max(value, 0), 100_000)
    : 0;
}

/** The queue counts, or null on a database-free site, which has no queue. */
async function configuredDurableWorkHealth(): Promise<DurableWorkHealth | null> {
  return db ? durableWorkHealth() : null;
}

/**
 * Readiness contribution for the durable-work queue. It proves the queue is
 * readable and reports bounded counts; it never asserts that workers run. A
 * read that returns null contributes nothing, as a database-free site has no
 * queue to report.
 */
export function createDurableWorkHealthRuntime(
  read: () => Promise<DurableWorkHealth | null> = configuredDurableWorkHealth
): ApplicationModuleRuntime {
  return Object.freeze({
    moduleId: 'core.durable-work',
    async health(): Promise<readonly ModuleHealthContribution[]> {
      try {
        const health = await read();
        if (!health) return Object.freeze([]);
        const details = Object.freeze({
          queued: boundedHealthCount(health.queued),
          processing: boundedHealthCount(health.processing),
          completed: boundedHealthCount(health.completed),
          dead: boundedHealthCount(health.dead),
          staleLeases: boundedHealthCount(health.staleLeases)
        });
        const needsAttention = details.dead > 0 || details.staleLeases > 0;
        return Object.freeze([
          Object.freeze({
            id: 'core.durable-work',
            status: needsAttention ? ('warning' as const) : ('ok' as const),
            summary: needsAttention
              ? 'The durable work queue is available, but jobs need operator attention; worker liveness is not asserted here.'
              : 'The durable work queue is available; worker liveness is not asserted here.',
            details
          })
        ]);
      } catch {
        return Object.freeze([
          Object.freeze({
            id: 'core.durable-work',
            status: 'error' as const,
            summary: 'The durable work queue is unavailable.'
          })
        ]);
      }
    }
  });
}

export const durableWorkHealthRuntime: ApplicationModuleRuntime =
  createDurableWorkHealthRuntime();

async function requeueDeadDurableWork(
  transaction: DrizzleTransactionLike,
  selection: SQL | undefined,
  at: Date
): Promise<boolean> {
  const revivable = and(
    selection,
    eq(durableOutboxJobs.status, 'dead'),
    gt(durableOutboxJobs.retentionExpiresAt, at),
    isNull(durableOutboxJobs.payloadRedactedAt)
  );
  const [job] = await (transaction as any)
    .select()
    .from(durableOutboxJobs)
    .where(revivable)
    .limit(1)
    .for('update');
  if (!job) return false;
  const result = await (transaction as any)
    .update(durableOutboxJobs)
    .set({
      status: 'queued',
      attempts: 0,
      availableAt: at,
      completedAt: null,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    })
    .where(and(eq(durableOutboxJobs.id, job.id), revivable));
  if (affectedRowCount(result) !== 1) return false;
  if (job.inboxReceiptId) {
    await (transaction as any)
      .update(durableInboxReceipts)
      .set({
        status: 'accepted',
        processedAt: null,
        rejectedAt: null,
        lastErrorCode: null,
        lastErrorDiagnostic: null,
        updatedAt: at
      })
      .where(
        and(
          eq(durableInboxReceipts.id, job.inboxReceiptId),
          eq(durableInboxReceipts.status, 'rejected')
        )
      );
  }
  return true;
}

export async function requeueDurableWork(jobId: string, at = new Date()) {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  return (db as unknown as DrizzleLike).transaction((transaction) =>
    requeueDeadDurableWork(transaction, eq(durableOutboxJobs.id, jobId), at)
  );
}

/**
 * Let an owner's job run now, for example once a person has removed what held
 * it up. A dead job gets a new start, and one that waits for its next attempt
 * becomes due. A job that is due already or done stays as it is, and so does a
 * dead one whose payload is gone. A `running` job cannot be told, and it may
 * have looked before the change: ask again once it has ended.
 */
export async function requeueDurableWorkInTransaction(
  transaction: DrizzleTransactionLike,
  job: { readonly owner: string; readonly deduplicationKey: string },
  runtime: DurableWorkRuntime = systemDurableWorkRuntime
): Promise<'requeued' | 'running' | 'unchanged'> {
  const at = asDate(runtime.now(), 'runtime.now()');
  const selection = and(
    eq(
      durableOutboxJobs.owner,
      requireDurableIdentifier(job.owner, 'owner', 120)
    ),
    eq(
      durableOutboxJobs.deduplicationKey,
      requireNonEmpty(job.deduplicationKey, 'deduplicationKey', 191)
    )
  );
  const [current] = await (transaction as any)
    .select({ status: durableOutboxJobs.status })
    .from(durableOutboxJobs)
    .where(selection)
    .limit(1)
    .for('update');
  if (current?.status === 'processing') return 'running';
  if (await requeueDeadDurableWork(transaction, selection, at))
    return 'requeued';
  const result = await (transaction as any)
    .update(durableOutboxJobs)
    .set({ availableAt: at, updatedAt: at })
    .where(
      and(
        selection,
        eq(durableOutboxJobs.status, 'queued'),
        gt(durableOutboxJobs.availableAt, at)
      )
    );
  return affectedRowCount(result) === 1 ? 'requeued' : 'unchanged';
}

/**
 * Server-only scheduled retention operation. Invoke from a supervised worker
 * or scheduler; it redacts raw payloads but deliberately preserves hashes and
 * deduplication tombstones for replay/collision protection.
 */
export async function purgeExpiredDurablePayloads(
  at = new Date(),
  batchSize = DEFAULT_MAINTENANCE_BATCH_SIZE
) {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  const limit = positiveInteger(
    batchSize,
    DEFAULT_MAINTENANCE_BATCH_SIZE,
    'batchSize'
  );
  if (limit > 1_000) throw new Error('batchSize may not exceed 1000.');
  return (db as unknown as DrizzleLike).transaction((transaction) =>
    redactExpiredDurablePayloads(transaction, at, limit)
  );
}

/** Deterministically dead-letter exhausted expired leases without executing work. */
export async function reconcileDurableWork(
  at = new Date(),
  batchSize = DEFAULT_MAINTENANCE_BATCH_SIZE
) {
  if (!db) throw new Error('DATABASE_URL is required for durable work.');
  const limit = positiveInteger(
    batchSize,
    DEFAULT_MAINTENANCE_BATCH_SIZE,
    'batchSize'
  );
  if (limit > 1_000) throw new Error('batchSize may not exceed 1000.');
  return (db as unknown as DrizzleLike).transaction(async (transaction) => ({
    redacted: await redactExpiredDurablePayloads(transaction, at, limit),
    expiredLeases: await deadLetterExpiredLeases(transaction, at, limit)
  }));
}

/**
 * Deterministic store used by focused contract tests and by adapters that need
 * to exercise delivery semantics without a disposable MariaDB. It mirrors the
 * database invariants; production callers use the Drizzle-backed functions.
 */
export function createInMemoryDurableWorkStore(
  clock: () => Date = () => new Date()
) {
  const jobs = new Map<string, DurableOutboxJob>();
  const receipts = new Map<string, DurableInboxReceipt>();
  const dedupe = new Map<string, string>();
  const inbound = new Map<string, string>();
  const keyFor = (owner: string, key: string) => `${owner}\u0000${key}`;
  const eventFor = (source: string, eventId: string) =>
    `${source}\u0000${eventId}`;
  const trustedNow = () => asDate(clock(), 'runtime.now()');

  const enqueue = (input: EnqueueDurableWorkInput) => {
    const owner = requireDurableIdentifier(input.owner, 'owner', 120);
    const topic = requireDurableIdentifier(input.topic, 'topic', 160);
    const deduplicationKey = requireNonEmpty(
      input.deduplicationKey,
      'deduplicationKey',
      191
    );
    const payloadClassification = requirePayloadClassification(
      input.payloadClassification
    );
    const payloadHash = durablePayloadHash(input.payload);
    const existingId = dedupe.get(keyFor(owner, deduplicationKey));
    if (existingId) {
      const existing = jobs.get(existingId)!;
      if (
        existing.payloadHash !== payloadHash ||
        existing.topic !== topic ||
        existing.payloadClassification !== payloadClassification
      )
        throw new DurableWorkCollisionError(
          'A durable-work deduplication key was reused with different work.'
        );
      return { job: existing, duplicate: true };
    }
    const at = trustedNow();
    const availableAt = asDate(input.availableAt ?? at, 'availableAt');
    const retentionExpiresAt = asDate(
      input.retentionExpiresAt,
      'retentionExpiresAt'
    );
    if (retentionExpiresAt <= availableAt)
      throw new Error('retentionExpiresAt must be after availableAt.');
    if (retentionExpiresAt <= at)
      throw new Error(
        'retentionExpiresAt must be in the future according to trusted runtime time.'
      );
    const job: DurableOutboxJob = {
      id: randomUUID(),
      owner,
      topic,
      payload: input.payload,
      payloadClassification,
      payloadHash,
      deduplicationKey,
      status: 'queued',
      attempts: 0,
      maxAttempts: positiveInteger(
        input.maxAttempts,
        DEFAULT_MAX_ATTEMPTS,
        'maxAttempts'
      ),
      availableAt,
      retentionExpiresAt,
      payloadRedactedAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      completedAt: null,
      deadLetteredAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      correlationId: optionalCorrelationId(input.correlationId),
      inboxReceiptId: input.inboxReceiptId ?? null,
      createdAt: at,
      updatedAt: at
    };
    jobs.set(job.id, job);
    dedupe.set(keyFor(owner, deduplicationKey), job.id);
    return { job, duplicate: false };
  };

  const receive = (input: RecordInboundEventInput): InboundEventResult => {
    const source = requireDurableIdentifier(input.source, 'source', 120);
    const externalEventId = requireNonEmpty(
      input.externalEventId,
      'externalEventId',
      191
    );
    const eventType = requireNonEmpty(input.eventType, 'eventType', 160);
    const payloadClassification = requirePayloadClassification(
      input.payloadClassification
    );
    const payloadHash = durablePayloadHash(input.payload);
    const existingId = inbound.get(eventFor(source, externalEventId));
    if (existingId) {
      const receipt = receipts.get(existingId)!;
      if (
        receipt.payloadHash !== payloadHash ||
        receipt.eventType !== eventType ||
        receipt.payloadClassification !== payloadClassification
      )
        throw new DurableWorkCollisionError(
          'A provider event ID was replayed with different event data.'
        );
      return { receipt, job: null, duplicate: true };
    }
    const at = trustedNow();
    const retentionExpiresAt = asDate(
      input.retentionExpiresAt,
      'retentionExpiresAt'
    );
    if (retentionExpiresAt <= at)
      throw new Error(
        'retentionExpiresAt must be in the future according to trusted runtime time.'
      );
    if (input.work.retentionExpiresAt > retentionExpiresAt)
      throw new Error(
        'Normalized work retention may not outlive its provider event payload.'
      );
    const receipt: DurableInboxReceipt = {
      id: randomUUID(),
      source,
      externalEventId,
      eventType,
      payload: input.payload,
      payloadClassification,
      payloadHash,
      status: 'accepted',
      acceptedAt: at,
      processedAt: null,
      rejectedAt: null,
      retentionExpiresAt,
      payloadRedactedAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      createdAt: at,
      updatedAt: at
    };
    const queued = enqueue({ ...input.work, inboxReceiptId: receipt.id });
    if (queued.duplicate)
      throw new DurableWorkCollisionError(
        'A new inbox receipt resolved to existing work; use a source-stable deduplication key.'
      );
    receipts.set(receipt.id, receipt);
    inbound.set(eventFor(source, externalEventId), receipt.id);
    return { receipt, job: queued.job, duplicate: false };
  };

  const claim = (workerId: string, leaseMs = DEFAULT_LEASE_MS) => {
    const at = trustedNow();
    for (const job of jobs.values()) {
      if (!job.payloadRedactedAt && job.retentionExpiresAt <= at) {
        const undelivered =
          job.status === 'queued' || job.status === 'processing';
        jobs.set(job.id, {
          ...job,
          payload: null,
          payloadRedactedAt: at,
          status: undelivered ? 'dead' : job.status,
          deadLetteredAt: undelivered ? at : job.deadLetteredAt,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: undelivered
            ? RETENTION_EXPIRED_FAILURE.code
            : job.lastErrorCode,
          lastErrorDiagnostic: undelivered
            ? RETENTION_EXPIRED_FAILURE.diagnostic
            : job.lastErrorDiagnostic,
          updatedAt: at
        });
        if (undelivered && job.inboxReceiptId) {
          const receipt = receipts.get(job.inboxReceiptId);
          if (receipt?.status === 'accepted')
            receipts.set(receipt.id, {
              ...receipt,
              status: 'rejected',
              rejectedAt: at,
              lastErrorCode: RETENTION_EXPIRED_FAILURE.code,
              lastErrorDiagnostic: RETENTION_EXPIRED_FAILURE.diagnostic,
              updatedAt: at
            });
        }
      }
    }
    for (const receipt of receipts.values()) {
      if (!receipt.payloadRedactedAt && receipt.retentionExpiresAt <= at) {
        receipts.set(receipt.id, {
          ...receipt,
          payload: null,
          payloadRedactedAt: at,
          updatedAt: at
        });
      }
    }
    for (const job of jobs.values()) {
      if (
        job.status === 'processing' &&
        job.leaseExpiresAt &&
        job.leaseExpiresAt <= at &&
        job.attempts >= job.maxAttempts
      ) {
        jobs.set(job.id, {
          ...job,
          status: 'dead',
          deadLetteredAt: at,
          leaseOwner: null,
          leaseToken: null,
          leaseExpiresAt: null,
          lastErrorCode: EXPIRED_LEASE_FAILURE.code,
          lastErrorDiagnostic: EXPIRED_LEASE_FAILURE.diagnostic,
          updatedAt: at
        });
        if (job.inboxReceiptId) {
          const receipt = receipts.get(job.inboxReceiptId);
          if (receipt?.status === 'accepted')
            receipts.set(receipt.id, {
              ...receipt,
              status: 'rejected',
              rejectedAt: at,
              lastErrorCode: EXPIRED_LEASE_FAILURE.code,
              lastErrorDiagnostic: EXPIRED_LEASE_FAILURE.diagnostic,
              updatedAt: at
            });
        }
      }
    }
    const candidate = [...jobs.values()]
      .filter(
        (job) =>
          (job.status === 'queued' &&
            job.availableAt <= at &&
            job.retentionExpiresAt > at &&
            !job.payloadRedactedAt &&
            job.attempts < job.maxAttempts) ||
          (job.status === 'processing' &&
            Boolean(job.leaseExpiresAt && job.leaseExpiresAt <= at) &&
            job.retentionExpiresAt > at &&
            !job.payloadRedactedAt &&
            job.attempts < job.maxAttempts)
      )
      .sort(
        (a, b) =>
          a.availableAt.getTime() - b.availableAt.getTime() ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id)
      )[0];
    if (!candidate) return null;
    const claimed: DurableOutboxJob = {
      ...candidate,
      status: 'processing',
      attempts: candidate.attempts + 1,
      leaseOwner: workerId,
      leaseToken: randomUUID(),
      leaseExpiresAt: new Date(
        at.getTime() + positiveInteger(leaseMs, DEFAULT_LEASE_MS, 'leaseMs')
      ),
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    };
    jobs.set(claimed.id, claimed);
    return claimed;
  };

  const renew = (
    job: DurableOutboxJob,
    workerId: string,
    leaseMs = DEFAULT_LEASE_MS
  ) => {
    const current = jobs.get(job.id);
    const at = trustedNow();
    if (
      !current ||
      current.status !== 'processing' ||
      current.leaseOwner !== workerId ||
      current.leaseToken !== job.leaseToken ||
      !current.leaseExpiresAt ||
      current.leaseExpiresAt <= at ||
      current.retentionExpiresAt <= at ||
      current.payloadRedactedAt
    )
      throw new DurableWorkLeaseLostError();
    const renewed = {
      ...current,
      leaseExpiresAt: new Date(
        at.getTime() + positiveInteger(leaseMs, DEFAULT_LEASE_MS, 'leaseMs')
      ),
      updatedAt: at
    };
    jobs.set(job.id, renewed);
    return renewed;
  };

  const complete = (job: DurableOutboxJob, workerId: string) => {
    const current = jobs.get(job.id);
    const at = trustedNow();
    if (
      !current ||
      current.status !== 'processing' ||
      current.leaseOwner !== workerId ||
      current.leaseToken !== job.leaseToken ||
      !current.leaseExpiresAt ||
      current.leaseExpiresAt <= at ||
      current.retentionExpiresAt <= at ||
      current.payloadRedactedAt
    )
      throw new DurableWorkLeaseLostError();
    jobs.set(job.id, {
      ...current,
      status: 'completed',
      completedAt: at,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    });
    if (current.inboxReceiptId) {
      const receipt = receipts.get(current.inboxReceiptId);
      if (receipt?.status === 'accepted')
        receipts.set(receipt.id, {
          ...receipt,
          status: 'processed',
          processedAt: at,
          lastErrorCode: null,
          lastErrorDiagnostic: null,
          updatedAt: at
        });
    }
  };

  const fail = (
    job: DurableOutboxJob,
    workerId: string,
    error: unknown,
    base = DEFAULT_BACKOFF_BASE_MS,
    cap = DEFAULT_BACKOFF_CAP_MS
  ) => {
    const current = jobs.get(job.id);
    const at = trustedNow();
    if (
      !current ||
      current.status !== 'processing' ||
      current.leaseOwner !== workerId ||
      current.leaseToken !== job.leaseToken ||
      !current.leaseExpiresAt ||
      current.leaseExpiresAt <= at ||
      current.retentionExpiresAt <= at ||
      current.payloadRedactedAt
    )
      return false;
    const dead =
      (error instanceof DurableWorkHandlerError && error.retryable === false) ||
      current.attempts >= current.maxAttempts;
    const failure = durableWorkFailure(error);
    jobs.set(job.id, {
      ...current,
      status: dead ? 'dead' : 'queued',
      availableAt: dead
        ? current.availableAt
        : new Date(at.getTime() + backoffMs(current.attempts, base, cap)),
      deadLetteredAt: dead ? at : null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: failure.code,
      lastErrorDiagnostic: failure.diagnostic,
      updatedAt: at
    });
    if (dead && current.inboxReceiptId) {
      const receipt = receipts.get(current.inboxReceiptId);
      if (receipt?.status === 'accepted')
        receipts.set(receipt.id, {
          ...receipt,
          status: 'rejected',
          rejectedAt: at,
          lastErrorCode: failure.code,
          lastErrorDiagnostic: failure.diagnostic,
          updatedAt: at
        });
    }
    return true;
  };

  const defer = (
    job: DurableOutboxJob,
    workerId: string,
    deferral: DurableWorkDeferral
  ) => {
    const current = jobs.get(job.id);
    const at = trustedNow();
    if (
      !current ||
      current.status !== 'processing' ||
      current.leaseOwner !== workerId ||
      current.leaseToken !== job.leaseToken ||
      !current.leaseExpiresAt ||
      current.leaseExpiresAt <= at ||
      current.retentionExpiresAt <= at ||
      current.payloadRedactedAt
    )
      throw new DurableWorkLeaseLostError();
    jobs.set(job.id, {
      ...current,
      status: 'queued',
      attempts: 0,
      availableAt: new Date(at.getTime() + deferral.delayMs),
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    });
  };

  const health = () => {
    const at = trustedNow();
    const all = [...jobs.values()];
    const count = (status: DurableWorkStatus) =>
      all.filter((job) => job.status === status).length;
    const available = all
      .filter((job) => job.status === 'queued' && job.availableAt <= at)
      .sort((a, b) => a.availableAt.getTime() - b.availableAt.getTime())[0];
    return {
      queued: count('queued'),
      processing: count('processing'),
      completed: count('completed'),
      dead: count('dead'),
      staleLeases: all.filter(
        (job) =>
          job.status === 'processing' &&
          Boolean(job.leaseExpiresAt && job.leaseExpiresAt <= at)
      ).length,
      oldestAvailableAt: available?.availableAt ?? null
    } satisfies DurableWorkHealth;
  };

  const requeue = (jobId: string) => {
    const current = jobs.get(jobId);
    const at = trustedNow();
    if (
      !current ||
      current.status !== 'dead' ||
      current.payloadRedactedAt ||
      current.retentionExpiresAt <= at
    )
      return false;
    jobs.set(jobId, {
      ...current,
      status: 'queued',
      attempts: 0,
      availableAt: at,
      completedAt: null,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    });
    if (current.inboxReceiptId) {
      const receipt = receipts.get(current.inboxReceiptId);
      if (receipt?.status === 'rejected')
        receipts.set(receipt.id, {
          ...receipt,
          status: 'accepted',
          processedAt: null,
          rejectedAt: null,
          lastErrorCode: null,
          lastErrorDiagnostic: null,
          updatedAt: at
        });
    }
    return true;
  };

  const terminalizeAndRedact = (
    jobId: string
  ): DurableWorkTerminalizationResult => {
    const exactJobId = requireNonEmpty(jobId, 'jobId', 36);
    if (
      exactJobId.trim() !== exactJobId ||
      IDENTIFIER_CONTROL_CHARACTER.test(exactJobId)
    ) {
      throw new Error('jobId must be a bounded opaque identifier.');
    }
    const at = trustedNow();
    const current = jobs.get(exactJobId);
    if (!current)
      return Object.freeze({ jobId: exactJobId, outcome: 'missing' as const });
    if (current.status === 'processing') {
      return Object.freeze({
        jobId: exactJobId,
        outcome: 'processing' as const
      });
    }
    const alreadyTerminalized =
      current.status === 'completed' &&
      current.payload === null &&
      current.payloadRedactedAt !== null &&
      current.leaseOwner === null &&
      current.leaseToken === null &&
      current.leaseExpiresAt === null &&
      current.deadLetteredAt === null &&
      current.lastErrorCode === null &&
      current.lastErrorDiagnostic === null;
    if (alreadyTerminalized) {
      return Object.freeze({
        jobId: exactJobId,
        outcome: 'already-terminalized' as const
      });
    }
    jobs.set(exactJobId, {
      ...current,
      payload: null,
      payloadRedactedAt: current.payloadRedactedAt ?? at,
      status: 'completed',
      completedAt: current.completedAt ?? at,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorDiagnostic: null,
      updatedAt: at
    });
    if (current.inboxReceiptId) {
      const receipt = receipts.get(current.inboxReceiptId);
      if (receipt?.status === 'accepted') {
        receipts.set(receipt.id, {
          ...receipt,
          status: 'rejected',
          processedAt: null,
          rejectedAt: at,
          lastErrorCode: null,
          lastErrorDiagnostic: null,
          updatedAt: at
        });
      }
    }
    return Object.freeze({
      jobId: exactJobId,
      outcome: 'terminalized' as const
    });
  };

  return Object.freeze({
    enqueue,
    receive,
    claim,
    renew,
    complete,
    defer,
    fail,
    requeue,
    terminalizeAndRedact,
    health,
    getJob: (id: string) => jobs.get(id),
    getReceipt: (id: string) => receipts.get(id)
  });
}

/** Durable work handlers that the installation's worker runs together. */
export const durableWorkHandlerCollection =
  defineCapabilityCollection<DurableWorkHandlerRegistry>({
    id: 'engine.durable-work-handlers',
    version: 1,
    description: 'Register durable work handlers for the site worker.'
  });
