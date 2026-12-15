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
  type RecordInboundEventInput
} from '@carlinacms/sveltekit/server/durable-work';

import type { StripeDeferredCheckoutEvent } from './adapter';

/** Stable durable-work owner for this package's processing observations. */
export const STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER =
  'carlinacms.stripe-checkout' as const;
export const STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC =
  'processing-observation' as const;
export const STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY =
  `${STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER}:${STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC}` as const;
export const STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION =
  'stripe-checkout-processing-observation-v1' as const;
/** The provider identity used by the shared inbox's source/event fence. */
const STRIPE_DEFERRED_CHECKOUT_SOURCE = 'stripe' as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const HASH = /^[0-9a-f]{64}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const MAX_PROVIDER_REFERENCE = 191;
const MAX_LEASE_OWNER = 120;
const MAX_DEDUPLICATION_KEY = 191;
const MAX_ATTEMPTS = 32;

const DEFERRED_EVENT_KINDS = Object.freeze([
  'checkout.session.completed'
] as const);

const PLAN_INPUT_KEYS = Object.freeze([
  'payload',
  'correlationId',
  'retentionExpiresAt',
  'availableAt',
  'maxAttempts'
] as const);
const PLAN_REQUIRED_KEYS = Object.freeze([
  'payload',
  'correlationId',
  'retentionExpiresAt'
] as const);
const DEFERRED_EVENT_KEYS = Object.freeze([
  'providerAttemptReference',
  'providerEventReference',
  'eventKind',
  'payloadHash',
  'occurredAt',
  'reason'
] as const);
const DELIVERY_PAYLOAD_KEYS = Object.freeze([
  'contractVersion',
  ...DEFERRED_EVENT_KEYS
] as const);
const DURABLE_JOB_KEYS = Object.freeze([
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

export interface StripeDeferredCheckoutDeliveryPayload extends StripeDeferredCheckoutEvent {
  readonly contractVersion: typeof STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION;
}

export interface PlanStripeDeferredCheckoutDeliveryInput {
  readonly payload: StripeDeferredCheckoutEvent;
  readonly correlationId: string;
  readonly retentionExpiresAt: Date;
  readonly availableAt?: Date;
  readonly maxAttempts?: number;
}

/** A complete shared durable inbox/outbox input for recordInboundEventInTransaction. */
export type PlannedStripeDeferredCheckoutDelivery = RecordInboundEventInput;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  try {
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
  } catch {
    return false;
  }
}

function exactKeys(
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  const expectedSet = new Set(expected);
  const keys = Object.keys(value);
  return (
    keys.length === expected.length && keys.every((key) => expectedSet.has(key))
  );
}

function knownKeys(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[]
): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => allowed.includes(key))
  );
}

function validDate(value: unknown): value is Date {
  try {
    return value instanceof Date && Number.isFinite(value.getTime());
  } catch {
    return false;
  }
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

function validCorrelation(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 120 &&
    value.trim() === value &&
    CORRELATION.test(value)
  );
}

function canonicalInstant(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 20 || value.length > 40)
    return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

type StripeDeferredEventKind = StripeDeferredCheckoutEvent['eventKind'];

function validDeferredEventKind(
  value: unknown
): value is StripeDeferredEventKind {
  return (
    typeof value === 'string' &&
    (DEFERRED_EVENT_KINDS as readonly string[]).includes(value)
  );
}

function validDeferredEvent(
  value: unknown
): value is StripeDeferredCheckoutEvent {
  if (!exactKeys(value, DEFERRED_EVENT_KEYS)) return false;
  return (
    validToken(value.providerAttemptReference, MAX_PROVIDER_REFERENCE) &&
    validToken(value.providerEventReference, MAX_PROVIDER_REFERENCE) &&
    validDeferredEventKind(value.eventKind) &&
    typeof value.payloadHash === 'string' &&
    HASH.test(value.payloadHash) &&
    canonicalInstant(value.occurredAt) &&
    value.reason === 'processing'
  );
}

function validDeliveryPayload(
  value: unknown
): value is StripeDeferredCheckoutDeliveryPayload {
  if (!exactKeys(value, DELIVERY_PAYLOAD_KEYS)) return false;
  return (
    value.contractVersion === STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION &&
    validDeferredEvent({
      providerAttemptReference: value.providerAttemptReference,
      providerEventReference: value.providerEventReference,
      eventKind: value.eventKind,
      payloadHash: value.payloadHash,
      occurredAt: value.occurredAt,
      reason: value.reason
    })
  );
}

function validMaxAttempts(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_ATTEMPTS
  );
}

function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}

function dedupeHash(payload: StripeDeferredCheckoutDeliveryPayload): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
        STRIPE_DEFERRED_CHECKOUT_SOURCE,
        payload.providerEventReference,
        'deferred-processing-observation'
      ]),
      'utf8'
    )
    .digest('hex');
}

function deduplicationKey(
  payload: StripeDeferredCheckoutDeliveryPayload
): string {
  return `stripe-checkout-processing-observation-v1-${dedupeHash(payload)}`;
}

function cloneDate(value: Date): Date {
  return new Date(value.getTime());
}

function trustedNow(): Date {
  return new Date();
}

function validPlanInput(
  value: unknown
): value is PlanStripeDeferredCheckoutDeliveryInput {
  if (!knownKeys(value, PLAN_INPUT_KEYS, PLAN_REQUIRED_KEYS)) return false;
  if (
    !validDeferredEvent(value.payload) ||
    !validCorrelation(value.correlationId) ||
    !validDate(value.retentionExpiresAt) ||
    (value.availableAt !== undefined && !validDate(value.availableAt)) ||
    (value.maxAttempts !== undefined && !validMaxAttempts(value.maxAttempts))
  )
    return false;

  const now = trustedNow();
  const availableAt = value.availableAt ?? now;
  return (
    value.retentionExpiresAt > now && value.retentionExpiresAt > availableAt
  );
}

/**
 * Plan a normalized processing observation for the shared durable inbox and
 * outbox. The provider event ID is the stable dedupe identity: changing the
 * normalized evidence under one event ID therefore collides instead of
 * silently producing a second job.
 */
export function planStripeDeferredCheckoutDelivery(
  input: PlanStripeDeferredCheckoutDeliveryInput
): PlannedStripeDeferredCheckoutDelivery {
  if (!validPlanInput(input)) {
    throw new TypeError(
      'Invalid normalized Stripe deferred checkout delivery input.'
    );
  }

  const payload = Object.freeze({
    contractVersion: STRIPE_DEFERRED_CHECKOUT_CONTRACT_VERSION,
    ...input.payload
  }) as StripeDeferredCheckoutDeliveryPayload;
  const retentionExpiresAt = cloneDate(input.retentionExpiresAt);
  const availableAt =
    input.availableAt === undefined ? undefined : cloneDate(input.availableAt);
  const work = Object.freeze({
    owner: STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER,
    topic: STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC,
    payload: payload as unknown as DurableJson,
    payloadClassification: 'restricted' as const,
    deduplicationKey: deduplicationKey(payload),
    correlationId: input.correlationId,
    retentionExpiresAt: cloneDate(retentionExpiresAt),
    ...(availableAt === undefined
      ? {}
      : { availableAt: cloneDate(availableAt) }),
    ...(input.maxAttempts === undefined
      ? {}
      : { maxAttempts: input.maxAttempts })
  });

  return Object.freeze({
    source: STRIPE_DEFERRED_CHECKOUT_SOURCE,
    externalEventId: payload.providerEventReference,
    eventType: payload.eventKind,
    payload: payload as unknown as DurableJson,
    payloadClassification: 'restricted' as const,
    retentionExpiresAt,
    work
  });
}

/** Validate a claimed deferred-observation job before acknowledging it. */
export function assertStripeDeferredCheckoutDeliveryJob(
  job: DurableOutboxJob,
  now: Date = trustedNow()
): asserts job is DurableOutboxJob & {
  readonly payload: StripeDeferredCheckoutDeliveryPayload;
} {
  if (
    !validDate(now) ||
    !exactKeys(job, DURABLE_JOB_KEYS) ||
    job.owner !== STRIPE_DEFERRED_CHECKOUT_DURABLE_OWNER ||
    job.topic !== STRIPE_DEFERRED_CHECKOUT_DURABLE_TOPIC ||
    job.payloadClassification !== 'restricted' ||
    job.status !== 'processing' ||
    !UUID_V4.test(job.id) ||
    !validToken(job.leaseOwner, MAX_LEASE_OWNER) ||
    typeof job.leaseToken !== 'string' ||
    !UUID_V4.test(job.leaseToken) ||
    !validDate(job.availableAt) ||
    !validDate(job.createdAt) ||
    !validDate(job.updatedAt) ||
    !validDate(job.leaseExpiresAt) ||
    !validDate(job.retentionExpiresAt) ||
    job.leaseExpiresAt <= now ||
    job.retentionExpiresAt <= now ||
    job.payloadRedactedAt !== null ||
    job.inboxReceiptId === null ||
    !UUID_V4.test(job.inboxReceiptId) ||
    !validMaxAttempts(job.maxAttempts) ||
    !Number.isSafeInteger(job.attempts) ||
    job.attempts < 1 ||
    job.attempts > job.maxAttempts ||
    !validToken(job.deduplicationKey, MAX_DEDUPLICATION_KEY) ||
    !validCorrelation(job.correlationId) ||
    typeof job.payloadHash !== 'string' ||
    !HASH.test(job.payloadHash) ||
    !validDeliveryPayload(job.payload) ||
    job.payloadHash !== durablePayloadHash(job.payload) ||
    job.deduplicationKey !== deduplicationKey(job.payload) ||
    job.completedAt !== null ||
    job.deadLetteredAt !== null ||
    job.lastErrorCode !== null ||
    job.lastErrorDiagnostic !== null
  ) {
    throw safeFailure();
  }
}

/**
 * Deferred processing work is an acknowledgement fence only. It does not
 * retrieve Stripe state or touch Payments/Booking; later asynchronous Stripe
 * events are the reconciliation authority.
 */
export function createStripeDeferredCheckoutDeliveryHandler(): DurableWorkHandler {
  return async (context: DurableWorkHandlerContext) => {
    try {
      if (!isPlainRecord(context) || typeof context.renewLease !== 'function')
        throw safeFailure();
      assertStripeDeferredCheckoutDeliveryJob(context.job, trustedNow());
      await context.renewLease();
    } catch (error) {
      if (error instanceof DurableWorkLeaseLostError) throw error;
      if (error instanceof DurableWorkHandlerError) throw error;
      throw safeFailure();
    }
  };
}

export function createStripeDeferredCheckoutDeliveryHandlerRegistry(): DurableWorkHandlerRegistry {
  return Object.freeze({
    [STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY]:
      createStripeDeferredCheckoutDeliveryHandler()
  });
}
