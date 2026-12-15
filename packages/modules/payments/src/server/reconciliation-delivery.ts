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

import {
  PAYMENTS_MAX_CORRELATION_ID,
  PAYMENTS_MAX_MINOR,
  PAYMENTS_MAX_PROVIDER_REFERENCE,
  type PaymentsActor,
  type PaymentsClock,
  type PaymentsCollectionAttemptRecord,
  type PaymentsProviderEventRecord,
  type PaymentsProviderEventRejectionCode,
  type PaymentsRepository
} from './contracts';
import {
  freezePaymentSettlementEvidence,
  isValidPaymentSettlementConsumerResult,
  type PaymentSettlementConsumerContract,
  type PaymentSettlementEvidence
} from '@carlinacms/core/private-domain-capabilities';
import type { PaymentsDatabase } from './database';
import { createPaymentsReconciliationFingerprint } from './reconciliation-evidence';
import { createPaymentsRepository } from './repository';
import { createPaymentsService } from './service';

/** Stable module owner for normalized, provider-neutral reconciliation work. */
export const PAYMENTS_RECONCILIATION_DURABLE_OWNER =
  'carlinacms.payments' as const;
export const PAYMENTS_RECONCILIATION_DURABLE_TOPIC =
  'provider-event-reconciliation' as const;
export const PAYMENTS_RECONCILIATION_DURABLE_KEY =
  `${PAYMENTS_RECONCILIATION_DURABLE_OWNER}:${PAYMENTS_RECONCILIATION_DURABLE_TOPIC}` as const;
export const PAYMENTS_RECONCILIATION_CONTRACT_VERSION =
  'payments-provider-reconciliation-v1' as const;

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const HASH = /^[0-9a-f]{64}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const CORRELATION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u;
const SYSTEM_ACTOR: PaymentsActor = Object.freeze({
  surface: 'system',
  systemActorId: 'carlinacms-payments-reconciliation-worker'
});

const COMMON_PAYLOAD_KEYS = [
  'contractVersion',
  'providerKey',
  'providerAttemptReference',
  'providerEventReference',
  'eventKind',
  'payloadHash',
  'occurredAt',
  'outcome',
  'amountMinor',
  'currency'
] as const;
const SETTLED_PAYLOAD_KEYS = [
  ...COMMON_PAYLOAD_KEYS,
  'providerSettlementReference'
] as const;
const DURABLE_JOB_KEYS = [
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
] as const;

export interface PaymentsReconciliationDeliveryPayload {
  readonly contractVersion: typeof PAYMENTS_RECONCILIATION_CONTRACT_VERSION;
  readonly providerKey: string;
  readonly providerAttemptReference: string;
  readonly providerEventReference: string;
  readonly eventKind: string;
  /** Hash-only evidence produced at verified provider ingress. */
  readonly payloadHash: string;
  /** A canonical ISO-8601 instant; no provider-native timestamp survives. */
  readonly occurredAt: string;
  readonly outcome: 'settled' | 'failed';
  readonly amountMinor: number;
  readonly currency: string;
  readonly providerSettlementReference?: string;
}

export interface PlanPaymentsReconciliationDeliveryInput {
  readonly payload: PaymentsReconciliationDeliveryPayload;
  readonly correlationId: string;
  readonly retentionExpiresAt: Date;
  readonly availableAt?: Date;
  readonly maxAttempts?: number;
}

export type PlannedPaymentsReconciliationDelivery = Omit<
  EnqueueDurableWorkInput,
  'inboxReceiptId'
>;

type PaymentsReconciliationService = Pick<
  ReturnType<typeof createPaymentsService>,
  'recordProviderEvent' | 'rejectProviderEvent' | 'reconcileCollection'
>;

export interface PaymentsReconciliationDeliveryHandlerOptions {
  /** Production composition seam. Required unless a repository is injected. */
  readonly database?: PaymentsDatabase;
  /** Narrow test/composition seam; production normally derives this from database. */
  readonly repository?: Pick<
    PaymentsRepository,
    'findCollectionAttemptByProviderReference'
  >;
  /** Narrow test/composition seam; production normally derives this from database. */
  readonly service?: PaymentsReconciliationService;
  /** Optional installation-owned consumer for successful settlement evidence. */
  readonly settlementConsumer?: PaymentSettlementConsumerContract;
  readonly clock?: PaymentsClock;
}

function safeFailure(): DurableWorkHandlerError {
  return new DurableWorkHandlerError('handler_failed');
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function plainDataRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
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

function exactDataKeys(
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> {
  if (!plainDataRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === expected.length &&
    keys.every((key) => expected.includes(key))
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

function validCorrelation(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= PAYMENTS_MAX_CORRELATION_ID &&
    CORRELATION.test(value)
  );
}

function canonicalInstant(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 20 || value.length > 40)
    return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function validPayload(
  value: unknown
): value is PaymentsReconciliationDeliveryPayload {
  if (!plainDataRecord(value)) return false;
  const outcome = value.outcome;
  const expected =
    outcome === 'settled'
      ? SETTLED_PAYLOAD_KEYS
      : outcome === 'failed'
        ? COMMON_PAYLOAD_KEYS
        : null;
  if (!expected || !exactDataKeys(value, expected)) return false;
  const amountMinor = value.amountMinor;
  return (
    value.contractVersion === PAYMENTS_RECONCILIATION_CONTRACT_VERSION &&
    validToken(value.providerKey, 64) &&
    validToken(
      value.providerAttemptReference,
      PAYMENTS_MAX_PROVIDER_REFERENCE
    ) &&
    validToken(value.providerEventReference, PAYMENTS_MAX_PROVIDER_REFERENCE) &&
    validToken(value.eventKind, 64) &&
    typeof value.payloadHash === 'string' &&
    HASH.test(value.payloadHash) &&
    canonicalInstant(value.occurredAt) &&
    typeof amountMinor === 'number' &&
    Number.isSafeInteger(amountMinor) &&
    amountMinor > 0 &&
    amountMinor <= PAYMENTS_MAX_MINOR &&
    typeof value.currency === 'string' &&
    /^[A-Z]{3}$/u.test(value.currency) &&
    (outcome === 'failed' ||
      validToken(
        value.providerSettlementReference,
        PAYMENTS_MAX_PROVIDER_REFERENCE
      ))
  );
}

function identityHash(
  payload: PaymentsReconciliationDeliveryPayload,
  purpose: string
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
        payload.providerKey,
        payload.providerEventReference,
        purpose
      ]),
      'utf8'
    )
    .digest('hex');
}

function requestId(
  payload: PaymentsReconciliationDeliveryPayload,
  purpose: 'record' | 'reconcile' | 'reject'
): string {
  return `payments-${purpose}-${identityHash(payload, purpose)}`;
}

function deduplicationKey(
  payload: PaymentsReconciliationDeliveryPayload
): string {
  return `payments-provider-event-reconciliation-v1-${identityHash(payload, 'dedupe')}`;
}

/**
 * Converts verified, normalized ingress evidence into restricted durable work.
 * Provider inbox source/body/signature and their retention remain installation-owned.
 */
export function planPaymentsReconciliationDelivery(
  input: PlanPaymentsReconciliationDeliveryInput
): PlannedPaymentsReconciliationDelivery {
  if (
    !plainDataRecord(input) ||
    !validPayload(input.payload) ||
    !validCorrelation(input.correlationId) ||
    !validDate(input.retentionExpiresAt) ||
    input.retentionExpiresAt <= new Date() ||
    (input.availableAt !== undefined && !validDate(input.availableAt)) ||
    (input.maxAttempts !== undefined &&
      (!Number.isSafeInteger(input.maxAttempts) || input.maxAttempts < 1))
  ) {
    throw new TypeError(
      'Invalid normalized Payments reconciliation delivery input.'
    );
  }
  const payload = Object.freeze({
    ...input.payload
  }) as PaymentsReconciliationDeliveryPayload;
  return Object.freeze({
    owner: PAYMENTS_RECONCILIATION_DURABLE_OWNER,
    topic: PAYMENTS_RECONCILIATION_DURABLE_TOPIC,
    payload: payload as unknown as DurableJson,
    payloadClassification: 'restricted',
    deduplicationKey: deduplicationKey(payload),
    correlationId: input.correlationId,
    retentionExpiresAt: new Date(input.retentionExpiresAt.getTime()),
    ...(input.availableAt
      ? { availableAt: new Date(input.availableAt.getTime()) }
      : {}),
    ...(input.maxAttempts ? { maxAttempts: input.maxAttempts } : {})
  });
}

/** Validate a worker-provided job before any Payments state or provider data is touched. */
export function assertPaymentsReconciliationDeliveryJob(
  job: DurableOutboxJob,
  now: Date = new Date()
): asserts job is DurableOutboxJob & {
  readonly payload: PaymentsReconciliationDeliveryPayload;
} {
  if (!validDate(now)) throw safeFailure();
  if (
    !exactDataKeys(job, DURABLE_JOB_KEYS) ||
    job.owner !== PAYMENTS_RECONCILIATION_DURABLE_OWNER ||
    job.topic !== PAYMENTS_RECONCILIATION_DURABLE_TOPIC ||
    job.payloadClassification !== 'restricted' ||
    job.status !== 'processing' ||
    !UUID_V4.test(job.id) ||
    !validToken(job.leaseOwner, 120) ||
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
    !Number.isSafeInteger(job.attempts) ||
    !Number.isSafeInteger(job.maxAttempts) ||
    job.attempts < 1 ||
    job.maxAttempts < job.attempts ||
    !validToken(job.deduplicationKey, 191) ||
    !validCorrelation(job.correlationId) ||
    typeof job.payloadHash !== 'string' ||
    !HASH.test(job.payloadHash) ||
    !validPayload(job.payload) ||
    job.payloadHash !== durablePayloadHash(job.payload) ||
    job.deduplicationKey !== deduplicationKey(job.payload) ||
    job.completedAt !== null ||
    job.deadLetteredAt !== null ||
    job.lastErrorCode !== null ||
    job.lastErrorDiagnostic !== null
  )
    throw safeFailure();
}

function trustedNow(clock: PaymentsClock): Date {
  try {
    const now = clock.now();
    if (!validDate(now)) throw safeFailure();
    return new Date(now.getTime());
  } catch (error) {
    if (error instanceof DurableWorkHandlerError) throw error;
    throw safeFailure();
  }
}

async function renew(context: DurableWorkHandlerContext): Promise<void> {
  try {
    await context.renewLease();
  } catch (error) {
    if (error instanceof DurableWorkLeaseLostError) throw error;
    throw safeFailure();
  }
}

function eventMatches(
  event: unknown,
  payload: PaymentsReconciliationDeliveryPayload
): event is PaymentsProviderEventRecord {
  if (
    !plainDataRecord(event) ||
    !UUID_V4.test(event.id as string) ||
    event.providerKey !== payload.providerKey ||
    event.providerEventReference !== payload.providerEventReference ||
    event.eventKind !== payload.eventKind ||
    event.payloadHash !== payload.payloadHash ||
    !validDate(event.occurredAt) ||
    event.occurredAt.getTime() !== new Date(payload.occurredAt).getTime() ||
    (event.state !== 'received' &&
      event.state !== 'reconciled' &&
      event.state !== 'rejected')
  )
    return false;
  if (
    typeof event.lockVersion !== 'number' ||
    !Number.isSafeInteger(event.lockVersion) ||
    event.lockVersion < 1 ||
    event.reconciliationFingerprint !==
      createPaymentsReconciliationFingerprint({
        providerKey: payload.providerKey,
        providerAttemptReference: payload.providerAttemptReference,
        outcome: payload.outcome,
        amountMinor: payload.amountMinor,
        currency: payload.currency
      })
  )
    return false;
  if (event.state === 'received')
    return (
      event.reconciledAt === undefined && event.rejectionCode === undefined
    );
  if (event.state === 'reconciled')
    return validDate(event.reconciledAt) && event.rejectionCode === undefined;
  return (
    validDate(event.reconciledAt) &&
    typeof event.rejectionCode === 'string' &&
    [
      'unknown-attempt',
      'provider-mismatch',
      'amount-mismatch',
      'currency-mismatch',
      'expired-domain-condition',
      'unsupported-event-kind'
    ].includes(event.rejectionCode)
  );
}

function closedRejection(event: PaymentsProviderEventRecord): boolean {
  return (
    event.state === 'rejected' &&
    typeof event.rejectionCode === 'string' &&
    [
      'unknown-attempt',
      'provider-mismatch',
      'amount-mismatch',
      'currency-mismatch',
      'expired-domain-condition',
      'unsupported-event-kind'
    ].includes(event.rejectionCode) &&
    validDate(event.reconciledAt)
  );
}

function validAttempt(
  attempt: unknown
): attempt is PaymentsCollectionAttemptRecord {
  return (
    plainDataRecord(attempt) &&
    UUID_V4.test(attempt.id as string) &&
    UUID_V4.test(attempt.obligationId as string) &&
    validToken(attempt.providerKey, 64) &&
    validToken(attempt.idempotencyKey, 128) &&
    validToken(
      attempt.providerAttemptReference,
      PAYMENTS_MAX_PROVIDER_REFERENCE
    ) &&
    (attempt.state === 'created' ||
      attempt.state === 'processing' ||
      attempt.state === 'authorized' ||
      attempt.state === 'settled' ||
      attempt.state === 'failed' ||
      attempt.state === 'cancelled') &&
    typeof attempt.amountMinor === 'number' &&
    Number.isSafeInteger(attempt.amountMinor) &&
    attempt.amountMinor > 0 &&
    attempt.amountMinor <= PAYMENTS_MAX_MINOR &&
    typeof attempt.currency === 'string' &&
    /^[A-Z]{3}$/u.test(attempt.currency) &&
    typeof attempt.lockVersion === 'number' &&
    Number.isSafeInteger(attempt.lockVersion) &&
    attempt.lockVersion > 0
  );
}

function settlementEvidenceMatches(
  value: unknown,
  expected: PaymentSettlementEvidence
): boolean {
  if (!isValidPaymentSettlementConsumerResult(value) || !value.ok) return false;
  return (
    value.value.settlementId === expected.settlementId &&
    value.value.obligationId === expected.obligationId &&
    value.value.amountMinor === expected.amountMinor &&
    value.value.currency === expected.currency &&
    value.value.settledAt === expected.settledAt &&
    value.value.idempotencyKey === expected.idempotencyKey &&
    value.value.correlationId === expected.correlationId
  );
}

async function consumeSettlement(
  consumer: PaymentSettlementConsumerContract,
  context: DurableWorkHandlerContext,
  settlement: {
    readonly id: string;
    readonly obligationId: string;
    readonly amountMinor: number;
    readonly currency: string;
    readonly settledAt: Date;
  }
): Promise<void> {
  let evidence: PaymentSettlementEvidence;
  try {
    evidence = freezePaymentSettlementEvidence({
      settlementId: settlement.id,
      obligationId: settlement.obligationId,
      amountMinor: settlement.amountMinor,
      currency: settlement.currency,
      settledAt: settlement.settledAt.toISOString(),
      idempotencyKey: `payments-settlement:${settlement.id}`,
      correlationId: context.job.correlationId
    });
  } catch {
    throw safeFailure();
  }

  await renew(context);
  let result: unknown;
  try {
    result = await consumer.consumeSettlement(evidence);
  } catch (error) {
    if (error instanceof DurableWorkLeaseLostError) throw error;
    throw safeFailure();
  }
  if (settlementEvidenceMatches(result, evidence)) return;
  if (
    !isValidPaymentSettlementConsumerResult(result) ||
    result.ok ||
    result.error.correlationId !== evidence.correlationId
  )
    throw safeFailure();
  if (result.error.code === 'unavailable' && result.error.retryable) {
    throw new DurableWorkHandlerError('handler_unavailable');
  }
  throw safeFailure();
}

async function reject(
  service: PaymentsReconciliationService,
  context: DurableWorkHandlerContext,
  payload: PaymentsReconciliationDeliveryPayload,
  event: PaymentsProviderEventRecord,
  code: PaymentsProviderEventRejectionCode
): Promise<void> {
  await renew(context);
  const result = await service.rejectProviderEvent(
    {
      providerEventId: event.id,
      rejectionCode: code,
      requestId: requestId(payload, 'reject'),
      correlationId: context.job.correlationId
    },
    SYSTEM_ACTOR
  );
  if (
    !result.ok ||
    !('event' in result.data) ||
    !eventMatches(result.data.event, payload) ||
    result.data.event.state !== 'rejected' ||
    result.data.event.rejectionCode !== code ||
    !validDate(result.data.event.reconciledAt)
  )
    throw safeFailure();
}

async function execute(
  repository: Pick<
    PaymentsRepository,
    'findCollectionAttemptByProviderReference'
  >,
  service: PaymentsReconciliationService,
  context: DurableWorkHandlerContext,
  clock: PaymentsClock,
  settlementConsumer: PaymentSettlementConsumerContract | undefined
): Promise<void> {
  const now = trustedNow(clock);
  assertPaymentsReconciliationDeliveryJob(context.job, now);
  const payload = context.job.payload;
  await renew(context);
  let recorded: Awaited<
    ReturnType<PaymentsReconciliationService['recordProviderEvent']>
  >;
  try {
    recorded = await service.recordProviderEvent(
      {
        providerKey: payload.providerKey,
        providerAttemptReference: payload.providerAttemptReference,
        providerEventReference: payload.providerEventReference,
        eventKind: payload.eventKind,
        payloadHash: payload.payloadHash,
        occurredAt: new Date(payload.occurredAt),
        outcome: payload.outcome,
        amountMinor: payload.amountMinor,
        currency: payload.currency,
        requestId: requestId(payload, 'record'),
        correlationId: context.job.correlationId
      },
      SYSTEM_ACTOR
    );
  } catch (error) {
    if (error instanceof DurableWorkLeaseLostError) throw error;
    throw safeFailure();
  }
  if (
    !recorded.ok ||
    !('event' in recorded.data) ||
    !eventMatches(recorded.data.event, payload)
  )
    throw safeFailure();
  const event = recorded.data.event;
  if (event.state === 'rejected') {
    if (!closedRejection(event)) throw safeFailure();
    return;
  }
  const eventKindMatches =
    (payload.outcome === 'settled' &&
      payload.eventKind === 'collection.settled') ||
    (payload.outcome === 'failed' && payload.eventKind === 'collection.failed');
  if (!eventKindMatches)
    return reject(service, context, payload, event, 'unsupported-event-kind');

  let attempt: PaymentsCollectionAttemptRecord | null;
  try {
    attempt = await repository.findCollectionAttemptByProviderReference(
      payload.providerKey,
      payload.providerAttemptReference
    );
  } catch (error) {
    if (error instanceof DurableWorkLeaseLostError) throw error;
    throw safeFailure();
  }
  if (!attempt) {
    if (context.job.attempts < context.job.maxAttempts) throw safeFailure();
    return reject(service, context, payload, event, 'unknown-attempt');
  }
  if (!validAttempt(attempt)) throw safeFailure();
  if (attempt.providerKey !== payload.providerKey)
    return reject(service, context, payload, event, 'provider-mismatch');
  if (attempt.providerAttemptReference !== payload.providerAttemptReference)
    throw safeFailure();
  if (attempt.amountMinor !== payload.amountMinor)
    return reject(service, context, payload, event, 'amount-mismatch');
  if (attempt.currency !== payload.currency)
    return reject(service, context, payload, event, 'currency-mismatch');
  if (
    attempt.state !== 'processing' &&
    attempt.state !== 'authorized' &&
    !(
      event.state === 'reconciled' &&
      (attempt.state === 'settled' || attempt.state === 'failed')
    )
  ) {
    return reject(service, context, payload, event, 'expired-domain-condition');
  }

  await renew(context);
  let reconciled: Awaited<
    ReturnType<PaymentsReconciliationService['reconcileCollection']>
  >;
  try {
    reconciled = await service.reconcileCollection(
      {
        attemptId: attempt.id,
        providerEventId: event.id,
        outcome: payload.outcome,
        amountMinor: payload.amountMinor,
        currency: payload.currency,
        ...(payload.outcome === 'settled'
          ? {
              providerSettlementReference: payload.providerSettlementReference!
            }
          : {}),
        requestId: requestId(payload, 'reconcile'),
        correlationId: context.job.correlationId
      },
      SYSTEM_ACTOR
    );
  } catch (error) {
    if (error instanceof DurableWorkLeaseLostError) throw error;
    throw safeFailure();
  }
  if (
    !reconciled.ok ||
    !('attempt' in reconciled.data) ||
    !('event' in reconciled.data) ||
    reconciled.data.outcome !== payload.outcome ||
    !eventMatches(reconciled.data.event, payload) ||
    !validAttempt(reconciled.data.attempt) ||
    reconciled.data.event.state !== 'reconciled' ||
    reconciled.data.event.rejectionCode !== undefined ||
    reconciled.data.attempt.id !== attempt.id ||
    reconciled.data.attempt.state !== payload.outcome ||
    reconciled.data.attempt.amountMinor !== payload.amountMinor ||
    reconciled.data.attempt.currency !== payload.currency ||
    reconciled.data.attempt.providerKey !== payload.providerKey ||
    reconciled.data.attempt.providerAttemptReference !==
      payload.providerAttemptReference
  )
    throw safeFailure();
  if (payload.outcome === 'settled') {
    if (
      !('settlement' in reconciled.data) ||
      !reconciled.data.settlement ||
      !UUID_V4.test(reconciled.data.settlement.id) ||
      !UUID_V4.test(reconciled.data.settlement.obligationId) ||
      reconciled.data.settlement.obligationId !== attempt.obligationId ||
      reconciled.data.settlement.attemptId !== attempt.id ||
      reconciled.data.settlement.providerEventId !== event.id ||
      reconciled.data.settlement.providerKey !== payload.providerKey ||
      reconciled.data.settlement.providerSettlementReference !==
        payload.providerSettlementReference ||
      reconciled.data.settlement.amountMinor !== payload.amountMinor ||
      reconciled.data.settlement.currency !== payload.currency ||
      !validDate(reconciled.data.settlement.settledAt) ||
      (reconciled.data.settlement.state !== 'settled' &&
        !(
          reconciled.replayed && reconciled.data.settlement.state === 'reversed'
        ))
    )
      throw safeFailure();
    if (settlementConsumer && reconciled.data.settlement.state !== 'settled')
      throw safeFailure();
    if (settlementConsumer)
      await consumeSettlement(
        settlementConsumer,
        context,
        reconciled.data.settlement
      );
  } else if ('settlement' in reconciled.data) {
    throw safeFailure();
  }
}

export function createPaymentsReconciliationDeliveryHandler(
  options: PaymentsReconciliationDeliveryHandlerOptions
): DurableWorkHandler {
  if (!plainDataRecord(options))
    throw new TypeError('Payments reconciliation delivery requires options.');
  const resolved = options as PaymentsReconciliationDeliveryHandlerOptions;
  const clock: PaymentsClock =
    resolved.clock ?? Object.freeze({ now: () => new Date() });
  const database = resolved.database;
  const productionRepository = database
    ? createPaymentsRepository({ database })
    : undefined;
  const repository:
    | Pick<PaymentsRepository, 'findCollectionAttemptByProviderReference'>
    | undefined = resolved.repository ?? productionRepository;
  const service: PaymentsReconciliationService | undefined =
    resolved.service ??
    (productionRepository
      ? createPaymentsService({ repository: productionRepository, clock })
      : undefined);
  const settlementConsumer = resolved.settlementConsumer;
  if (
    !repository ||
    typeof repository.findCollectionAttemptByProviderReference !== 'function' ||
    !service ||
    typeof service.recordProviderEvent !== 'function' ||
    typeof service.rejectProviderEvent !== 'function' ||
    typeof service.reconcileCollection !== 'function' ||
    (settlementConsumer !== undefined &&
      (!settlementConsumer ||
        typeof settlementConsumer.consumeSettlement !== 'function'))
  ) {
    throw new TypeError(
      'Payments reconciliation delivery requires a database or repository and service seams.'
    );
  }
  return async (context) => {
    try {
      await execute(repository, service, context, clock, settlementConsumer);
    } catch (error) {
      if (error instanceof DurableWorkLeaseLostError) throw error;
      if (error instanceof DurableWorkHandlerError) throw error;
      throw safeFailure();
    }
  };
}

export function createPaymentsReconciliationDeliveryHandlerRegistry(
  options: PaymentsReconciliationDeliveryHandlerOptions
): DurableWorkHandlerRegistry {
  const handler = createPaymentsReconciliationDeliveryHandler(options);
  return Object.freeze({ [PAYMENTS_RECONCILIATION_DURABLE_KEY]: handler });
}
