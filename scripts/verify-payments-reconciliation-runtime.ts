import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';

import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import type {
  DurableJson,
  DurableWorkRuntime
} from '@carlinacms/sveltekit/server/durable-work';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import * as paymentsSchema from '@carlinacms/module-payments/server/db-schema';
import type { PaymentsReconciliationDeliveryPayload } from '@carlinacms/module-payments/server/reconciliation-delivery';
import { createPaymentsReconciliationFingerprint } from '@carlinacms/module-payments/server/reconciliation-evidence';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import { finishVerification } from './verifier-cleanup.mjs';

/**
 * Disposable dual-engine acceptance for Payments durable reconciliation.
 *
 * Run with MIGRATION_TEST_DATABASE_URL (or PAYMENTS_RUNTIME_DATABASE_URL) set
 * to an empty loopback database. DATABASE_URL may also be supplied, but must
 * resolve to the same host, port, and database because the shared worker uses
 * it for claim/renew/complete and inbox status updates.
 */

type Row = Record<string, unknown>;
type Migration = {
  readonly id: string;
  readonly preflight: string;
  readonly apply: string;
  readonly postflight: string;
  readonly adoption: string;
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configuredUrl =
  process.env.PAYMENTS_RUNTIME_DATABASE_URL?.trim() ??
  process.env.MIGRATION_TEST_DATABASE_URL?.trim();
const workerUrl = process.env.DATABASE_URL?.trim() ?? configuredUrl;
if (!configuredUrl || !workerUrl) {
  throw new Error(
    'PAYMENTS_RUNTIME_DATABASE_URL (or MIGRATION_TEST_DATABASE_URL) is required.'
  );
}

// The durable worker reads DATABASE_URL while its module is initialized. A
// single explicit Payments/Migration URL is enough when the caller has not
// separately configured it; a separately supplied URL is checked below.
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = configuredUrl;
const {
  createDurableWorkWorker,
  durablePayloadHash,
  recordInboundEventInTransaction
} = await import('@carlinacms/sveltekit/server/durable-work');
const { pool: durableWorkPool } =
  await import('@carlinacms/sveltekit/server/db');
const {
  createPaymentsReconciliationDeliveryHandler,
  planPaymentsReconciliationDelivery,
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
  PAYMENTS_RECONCILIATION_DURABLE_KEY
} = await import('@carlinacms/module-payments/server/reconciliation-delivery');

function parseTestUrl(
  value: string,
  label: string
): { readonly parsed: URL; readonly database: string } {
  const parsed = new URL(value);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
    !/^[A-Za-z0-9_]+$/u.test(database) ||
    !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
  ) {
    throw new Error(
      `${label} requires a loopback disposable test/verify database.`
    );
  }
  return { parsed, database };
}

const target = parseTestUrl(
  configuredUrl,
  'Payments reconciliation verification'
);
const workerTarget = parseTestUrl(workerUrl, 'Durable worker verification');
if (
  target.database !== workerTarget.database ||
  target.parsed.hostname !== workerTarget.parsed.hostname ||
  Number(target.parsed.port || 3306) !==
    Number(workerTarget.parsed.port || 3306)
) {
  throw new Error(
    'DATABASE_URL and Payments runtime URL must target the same host, port, and database.'
  );
}

const pool = createPool({
  host: target.parsed.hostname,
  port: Number(target.parsed.port || 3306),
  user: decodeURIComponent(target.parsed.username),
  password: decodeURIComponent(target.parsed.password),
  database: target.database,
  multipleStatements: true,
  connectionLimit: 8,
  timezone: 'Z'
});
const database = drizzle(pool, {
  schema: { ...coreSchema, ...paymentsSchema },
  mode: 'default'
}) as unknown as PaymentsDatabase;

const paymentsMigrationRoot = path.join(
  root,
  'packages/modules/payments/migrations'
);
const paymentsMigrationBases = [
  '0001-payments-foundation',
  '0002-provider-attempt-reference',
  '0003-reconciliation-fingerprint'
] as const;

async function readMigration(base: string, index: number): Promise<Migration> {
  const read = (suffix: string) =>
    readFile(
      path.join(
        paymentsMigrationRoot,
        `${base}${suffix ? `.${suffix}` : ''}.sql`
      ),
      'utf8'
    );
  const [preflight, apply, postflight, adoption] = await Promise.all([
    read('preflight'),
    read(''),
    read('postflight'),
    read('adoption-postflight')
  ]);
  return {
    id: `@carlinacms/module-payments:000${index + 1}`,
    preflight,
    apply,
    postflight,
    adoption
  };
}

async function rows<T extends Row = Row>(
  statement: string,
  values: readonly unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query(statement, values as unknown[] as never[]);
  return (Array.isArray(result) ? result : []) as T[];
}

async function scalar(
  statement: string,
  values: readonly unknown[] = []
): Promise<number> {
  const result = await rows<{ readonly count: number | string }>(
    statement,
    values
  );
  return Number(result[0]?.count ?? 0);
}

function flattenedOracle(value: unknown): Row | undefined {
  const values = Array.isArray(value)
    ? value.flatMap((item) => (Array.isArray(item) ? item : [item]))
    : [];
  return [...values]
    .reverse()
    .find(
      (item): item is Row => !!item && typeof item === 'object' && 'ok' in item
    );
}

async function expectOracle(
  statement: string,
  expected: number,
  label: string
): Promise<void> {
  const [result] = await pool.query(statement);
  const oracle = flattenedOracle(result);
  if (!oracle || Number(oracle.ok) !== expected) {
    throw new Error(
      `${label}: expected ok=${expected}, received ${JSON.stringify(oracle)}.`
    );
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function requestId(
  payload: PaymentsReconciliationDeliveryPayload,
  purpose: 'record' | 'reconcile' | 'reject'
): string {
  const identity = sha256(
    JSON.stringify([
      PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
      payload.providerKey,
      payload.providerEventReference,
      purpose
    ])
  );
  return `payments-${purpose}-${identity}`;
}

function assertDate(value: unknown, label: string): asserts value is Date {
  assert.ok(value instanceof Date && Number.isFinite(value.getTime()), label);
}

function jsonText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function serviceData<T>(value: unknown, label: string): T {
  const result = value as {
    readonly ok?: boolean;
    readonly data?: T;
    readonly code?: string;
  };
  assert.equal(result.ok, true, `${label}: ${JSON.stringify(result)}`);
  return result.data as T;
}

let clockMs = Date.now();
const clock: DurableWorkRuntime & { now(): Date } = {
  now: () => {
    // SQL setup and transactions take real time. Keep the monotonic fixture
    // clock current with wall-clock availability and database lease fences.
    clockMs = Math.max(clockMs + 137, Date.now());
    return new Date(clockMs);
  }
};
const actor = {
  surface: 'system' as const,
  systemActorId: 'payments-reconciliation-runtime-verifier'
};
const repository = createPaymentsRepository({ database });
const service = createPaymentsService({ repository, clock });

function futureDate(hours: number): Date {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function payloadFor(
  prefix: string,
  outcome: 'settled' | 'failed',
  amountMinor: number,
  currency = 'PLN'
): PaymentsReconciliationDeliveryPayload {
  const occurredAt = new Date(
    Math.floor(Date.now() / 1000) * 1000 - 5_000 + 999
  );
  const base = {
    contractVersion: PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
    providerKey: 'runtime-provider',
    providerAttemptReference: `${prefix}-provider-attempt`,
    providerEventReference: `${prefix}-provider-event`,
    eventKind:
      outcome === 'settled' ? 'collection.settled' : 'collection.failed',
    payloadHash: sha256(`normalized-provider-payload:${prefix}`),
    occurredAt: occurredAt.toISOString(),
    outcome,
    amountMinor,
    currency
  } as const;
  return outcome === 'settled'
    ? { ...base, providerSettlementReference: `${prefix}-provider-settlement` }
    : base;
}

function rawProviderPayload(prefix: string): DurableJson {
  return {
    provider: 'runtime-provider',
    rawProviderBody: `raw-secret-${prefix}`,
    nested: { cardToken: `should-remain-in-inbox-${prefix}` }
  };
}

async function createAttempt(
  prefix: string,
  amountMinor: number,
  currency = 'PLN'
): Promise<{
  readonly obligationId: string;
  readonly attemptId: string;
}> {
  const correlationId = `${prefix}-correlation`;
  const obligation = serviceData<{
    readonly kind: string;
    readonly obligation: { readonly id: string };
  }>(
    await service.createObligation(
      {
        ownerReference: `${prefix}-owner`,
        kind: 'deposit',
        amountMinor,
        currency,
        requestId: `${prefix}-obligation`,
        correlationId
      },
      actor
    ),
    `${prefix} obligation`
  );
  const attempt = serviceData<{
    readonly kind: string;
    readonly attempt: { readonly id: string };
  }>(
    await service.beginCollection(
      {
        obligationId: obligation.obligation.id,
        providerKey: 'runtime-provider',
        idempotencyKey: `${prefix}-idempotency`,
        amountMinor,
        currency,
        requestId: `${prefix}-attempt`,
        correlationId
      },
      actor
    ),
    `${prefix} collection attempt`
  );
  serviceData(
    await service.attachProviderAttemptReference(
      {
        attemptId: attempt.attempt.id,
        providerKey: 'runtime-provider',
        providerAttemptReference: `${prefix}-provider-attempt`,
        requestId: `${prefix}-attach`,
        correlationId
      },
      actor
    ),
    `${prefix} provider attempt reference`
  );
  return {
    obligationId: obligation.obligation.id,
    attemptId: attempt.attempt.id
  };
}

async function setAuthorized(attemptId: string, prefix: string): Promise<void> {
  const [result] = await pool.query(
    "UPDATE payments_collection_attempts SET state = 'authorized', lock_version = lock_version + 1, updated_at = updated_at WHERE id = ?",
    [attemptId]
  );
  assert.equal(
    (result as { readonly affectedRows?: number }).affectedRows,
    1,
    `${prefix} authorize setup`
  );
}

async function receive(
  prefix: string,
  payload: PaymentsReconciliationDeliveryPayload,
  maxAttempts = 3
) {
  const retentionExpiresAt = futureDate(24);
  const plan = planPaymentsReconciliationDelivery({
    payload,
    correlationId: `${prefix}-correlation`,
    retentionExpiresAt,
    // DATETIME (without fractional precision) is used by the durable schema;
    // an explicit safely-past value avoids an engine-specific round-up making
    // a newly inserted job appear unavailable to the worker.
    availableAt: new Date(Date.now() - 10_000),
    maxAttempts
  });
  const result = await database.transaction((transaction) =>
    recordInboundEventInTransaction(
      transaction,
      {
        source: 'payments-runtime-verifier',
        externalEventId: `${prefix}-external-event`,
        eventType: 'provider.payment.result',
        payload: rawProviderPayload(prefix),
        payloadClassification: 'restricted',
        retentionExpiresAt,
        work: plan
      },
      clock
    )
  );
  assert.equal(result.duplicate, false, `${prefix} inbound must be new`);
  assert.ok(result.job, `${prefix} inbound must enqueue work`);
  assert.equal(result.receipt.status, 'accepted');
  return {
    plan,
    receiptId: result.receipt.id,
    jobId: result.job.id,
    payload,
    retentionExpiresAt
  };
}

function createWorker(
  handler: ReturnType<typeof createPaymentsReconciliationDeliveryHandler>,
  prefix: string
) {
  return createDurableWorkWorker({
    handlers: { [PAYMENTS_RECONCILIATION_DURABLE_KEY]: handler },
    workerId: `payments-reconciliation-${prefix}`,
    leaseMs: 120_000,
    now: clock.now,
    backoffBaseMs: 1,
    backoffCapMs: 1
  });
}

async function jobRow(jobId: string): Promise<Row> {
  const [job] = await rows('SELECT * FROM durable_outbox_jobs WHERE id = ?', [
    jobId
  ]);
  assert.ok(job, `durable job ${jobId} must exist`);
  return job;
}

async function receiptRow(receiptId: string): Promise<Row> {
  const [receipt] = await rows(
    'SELECT * FROM durable_inbox_receipts WHERE id = ?',
    [receiptId]
  );
  assert.ok(receipt, `durable receipt ${receiptId} must exist`);
  return receipt;
}

async function assertRestrictedDurableShape(
  prefix: string,
  ids: { readonly jobId: string; readonly receiptId: string },
  payload: PaymentsReconciliationDeliveryPayload
): Promise<void> {
  const job = await jobRow(ids.jobId);
  const receipt = await receiptRow(ids.receiptId);
  assert.equal(job.payload_classification, 'restricted');
  assert.equal(receipt.payload_classification, 'restricted');
  assert.deepEqual(
    JSON.parse(jsonText(job.payload)),
    payload,
    `${prefix} outbox normalized payload`
  );
  assert.match(
    jsonText(receipt.payload),
    new RegExp(`raw-secret-${prefix}`, 'u')
  );
  assert.match(
    jsonText(receipt.payload),
    new RegExp(`should-remain-in-inbox-${prefix}`, 'u')
  );
  assert.equal(
    jsonText(job.payload).includes('raw-secret-'),
    false,
    `${prefix} raw body leaked to outbox`
  );
  assert.equal(
    jsonText(job.payload).includes('cardToken'),
    false,
    `${prefix} provider data leaked to outbox`
  );
  assert.equal(
    job.payload_hash,
    durablePayloadHash(payload as unknown as DurableJson)
  );
  assert.equal(
    job.deduplication_key,
    planPaymentsReconciliationDelivery({
      payload,
      correlationId: `${prefix}-correlation`,
      retentionExpiresAt: futureDate(24),
      maxAttempts: 3
    }).deduplicationKey
  );
}

async function assertGraph(
  prefix: string,
  payload: PaymentsReconciliationDeliveryPayload,
  ids: {
    readonly obligationId: string;
    readonly attemptId: string;
    readonly eventReference: string;
  },
  expectedAttemptState: 'settled' | 'failed',
  expectedSettlement: boolean
): Promise<void> {
  const [attempt] = await rows<{
    readonly id: string;
    readonly obligation_id: string;
    readonly state: string;
    readonly amount_minor: number | string;
    readonly currency: string;
  }>(
    'SELECT id, obligation_id, state, amount_minor, currency FROM payments_collection_attempts WHERE id = ?',
    [ids.attemptId]
  );
  assert.ok(attempt);
  assert.equal(attempt.obligation_id, ids.obligationId);
  assert.equal(attempt.state, expectedAttemptState);
  assert.equal(Number(attempt.amount_minor), payload.amountMinor);
  assert.equal(attempt.currency, payload.currency);

  const [event] = await rows<{
    readonly id: string;
    readonly state: string;
    readonly event_kind: string;
    readonly payload_hash: string;
    readonly reconciliation_fingerprint: string;
    readonly rejection_code: string | null;
    readonly occurred_at: unknown;
    readonly reconciled_at: unknown;
  }>(
    'SELECT id, state, event_kind, payload_hash, reconciliation_fingerprint, rejection_code, occurred_at, reconciled_at FROM payments_provider_events WHERE provider_event_reference = ?',
    [ids.eventReference]
  );
  assert.ok(event);
  assert.equal(event.state, 'reconciled');
  assert.equal(event.event_kind, payload.eventKind);
  assert.equal(event.payload_hash, payload.payloadHash);
  assert.equal(
    event.reconciliation_fingerprint,
    createPaymentsReconciliationFingerprint({
      providerKey: payload.providerKey,
      providerAttemptReference: payload.providerAttemptReference,
      outcome: payload.outcome,
      amountMinor: payload.amountMinor,
      currency: payload.currency
    })
  );
  assert.equal(event.rejection_code, null);
  assertDate(event.occurred_at, `${prefix} occurred_at`);
  assertDate(event.reconciled_at, `${prefix} reconciled_at`);
  assert.equal(
    event.occurred_at.getTime(),
    new Date(payload.occurredAt).getTime(),
    `${prefix} millisecond event timestamp`
  );

  const settlements = await rows<{
    readonly id: string;
    readonly obligation_id: string;
    readonly attempt_id: string;
    readonly provider_event_id: string;
    readonly provider_key: string;
    readonly provider_settlement_reference: string;
    readonly amount_minor: number | string;
    readonly currency: string;
  }>(
    'SELECT id, obligation_id, attempt_id, provider_event_id, provider_key, provider_settlement_reference, amount_minor, currency FROM payments_settlements WHERE attempt_id = ?',
    [ids.attemptId]
  );
  assert.equal(
    settlements.length,
    expectedSettlement ? 1 : 0,
    `${prefix} settlement graph count`
  );
  if (expectedSettlement) {
    assert.equal(settlements[0]!.obligation_id, ids.obligationId);
    assert.equal(settlements[0]!.provider_event_id, event.id);
    assert.equal(settlements[0]!.provider_key, payload.providerKey);
    assert.equal(
      settlements[0]!.provider_settlement_reference,
      payload.providerSettlementReference
    );
    assert.equal(Number(settlements[0]!.amount_minor), payload.amountMinor);
    assert.equal(settlements[0]!.currency, payload.currency);
  }
}

async function assertAudits(
  prefix: string,
  expectedActions: readonly string[],
  expectedRequestIds: readonly string[]
): Promise<void> {
  const audits = await rows<{
    readonly action: string;
    readonly request_id: string;
    readonly correlation_id: string;
    readonly actor_kind: string;
    readonly actor_reference: string;
  }>(
    'SELECT action, request_id, correlation_id, actor_kind, actor_reference FROM payments_transition_audits WHERE correlation_id = ? ORDER BY occurred_at, id',
    [`${prefix}-correlation`]
  );
  assert.deepEqual(
    audits.map((audit) => audit.action),
    expectedActions,
    `${prefix} audit actions`
  );
  assert.deepEqual(
    audits.map((audit) => audit.request_id),
    expectedRequestIds,
    `${prefix} deterministic request IDs`
  );
  for (const [index, audit] of audits.entries()) {
    assert.equal(audit.actor_kind, 'system');
    assert.ok(
      audit.actor_reference === actor.systemActorId ||
        audit.actor_reference === 'carlinacms-payments-reconciliation-worker',
      `${prefix} actor provenance`
    );
    if (
      index >= expectedRequestIds.length - 2 ||
      audit.request_id.startsWith('payments-')
    ) {
      assert.match(
        audit.request_id,
        /^payments-(?:record|reconcile|reject)-[0-9a-f]{64}$/u
      );
    }
  }
}

async function assertCompletedDurable(
  prefix: string,
  ids: { readonly jobId: string; readonly receiptId: string },
  expectedAttempts = 1
): Promise<void> {
  const job = await jobRow(ids.jobId);
  const receipt = await receiptRow(ids.receiptId);
  assert.equal(job.status, 'completed', `${prefix} outbox completed`);
  assert.equal(
    Number(job.attempts),
    expectedAttempts,
    `${prefix} worker attempts`
  );
  assert.equal(job.lease_owner, null);
  assert.equal(job.lease_token, null);
  assert.equal(job.lease_expires_at, null);
  assert.ok(job.completed_at);
  assert.equal(receipt.status, 'processed', `${prefix} inbox processed`);
  assert.ok(receipt.processed_at);
  assert.equal(receipt.rejected_at, null);
}

async function runSuccessfulScenario(
  prefix: string,
  outcome: 'settled' | 'failed',
  authorized: boolean,
  replayHandler: boolean
): Promise<void> {
  const amountMinor = authorized
    ? 2_002
    : outcome === 'settled'
      ? 2_001
      : 2_003;
  const fixture = await createAttempt(prefix, amountMinor);
  if (authorized) await setAuthorized(fixture.attemptId, prefix);
  const payload = payloadFor(prefix, outcome, amountMinor);
  const inbound = await receive(prefix, payload);
  await assertRestrictedDurableShape(
    prefix,
    { jobId: inbound.jobId, receiptId: inbound.receiptId },
    payload
  );

  const handler = createPaymentsReconciliationDeliveryHandler({
    database,
    clock
  });
  const worker = createWorker(handler, prefix);
  if (replayHandler) {
    const claimed = await worker.claim();
    assert.ok(claimed, `${prefix} must claim`);
    await handler({
      job: claimed,
      renewLease: () => worker.renewLease(claimed)
    });
    // Simulate the worker losing its completion acknowledgement after the
    // domain transaction committed. The production worker must reclaim the
    // expired lease, replay the exact domain request, and atomically complete
    // both outbox and linked inbox state in its own transaction.
    await pool.query(
      'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
      [claimed.id]
    );
    assert.equal(
      await worker.workOnce(),
      true,
      `${prefix} worker must reclaim lost completion`
    );
  } else {
    assert.equal(
      await worker.workOnce(),
      true,
      `${prefix} worker must do work`
    );
  }
  await assertCompletedDurable(
    prefix,
    { jobId: inbound.jobId, receiptId: inbound.receiptId },
    replayHandler ? 2 : 1
  );
  await assertGraph(
    prefix,
    payload,
    {
      obligationId: fixture.obligationId,
      attemptId: fixture.attemptId,
      eventReference: payload.providerEventReference
    },
    outcome,
    outcome === 'settled'
  );
  const recordRequest = requestId(payload, 'record');
  const terminalRequest = requestId(payload, 'reconcile');
  await assertAudits(
    prefix,
    [
      'payments.obligation.create',
      'payments.collection-attempt.begin',
      'payments.collection-attempt.attach-provider-reference',
      'payments.provider-event.record',
      'payments.collection-attempt.reconcile'
    ],
    [
      `${prefix}-obligation`,
      `${prefix}-attempt`,
      `${prefix}-attach`,
      recordRequest,
      terminalRequest
    ]
  );

  const duplicate = await database.transaction((transaction) =>
    recordInboundEventInTransaction(
      transaction,
      {
        source: 'payments-runtime-verifier',
        externalEventId: `${prefix}-external-event`,
        eventType: 'provider.payment.result',
        payload: rawProviderPayload(prefix),
        payloadClassification: 'restricted',
        retentionExpiresAt: inbound.retentionExpiresAt,
        work: inbound.plan
      },
      clock
    )
  );
  assert.equal(duplicate.duplicate, true, `${prefix} exact inbound replay`);
  assert.equal(duplicate.job, null);
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_outbox_jobs WHERE deduplication_key = ?',
      [inbound.plan.deduplicationKey]
    ),
    1
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [payload.providerEventReference]
    ),
    1
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [fixture.attemptId]
    ),
    outcome === 'settled' ? 1 : 0
  );
}

async function runRejectedScenario(
  prefix: string,
  kind: 'unsupported' | 'amount' | 'currency'
): Promise<void> {
  const fixture = await createAttempt(prefix, 3_001);
  const payload = payloadFor(
    prefix,
    'settled',
    kind === 'amount' ? 3_002 : 3_001,
    kind === 'currency' ? 'EUR' : 'PLN'
  );
  const adjusted =
    kind === 'unsupported'
      ? { ...payload, eventKind: 'provider.unknown' }
      : payload;
  const inbound = await receive(prefix, adjusted);
  const worker = createWorker(
    createPaymentsReconciliationDeliveryHandler({ database, clock }),
    prefix
  );
  assert.equal(await worker.workOnce(), true, `${prefix} worker must reject`);
  await assertCompletedDurable(prefix, {
    jobId: inbound.jobId,
    receiptId: inbound.receiptId
  });
  const [event] = await rows<{
    readonly state: string;
    readonly rejection_code: string;
    readonly reconciliation_fingerprint: string;
  }>(
    'SELECT state, rejection_code, reconciliation_fingerprint FROM payments_provider_events WHERE provider_event_reference = ?',
    [adjusted.providerEventReference]
  );
  assert.ok(event);
  assert.equal(event.state, 'rejected');
  assert.equal(
    event.rejection_code,
    kind === 'unsupported' ? 'unsupported-event-kind' : `${kind}-mismatch`
  );
  assert.equal(
    event.reconciliation_fingerprint,
    createPaymentsReconciliationFingerprint({
      providerKey: adjusted.providerKey,
      providerAttemptReference: adjusted.providerAttemptReference,
      outcome: adjusted.outcome,
      amountMinor: adjusted.amountMinor,
      currency: adjusted.currency
    })
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [fixture.attemptId]
    ),
    0
  );
  const rejectRequest = requestId(adjusted, 'reject');
  await assertAudits(
    prefix,
    [
      'payments.obligation.create',
      'payments.collection-attempt.begin',
      'payments.collection-attempt.attach-provider-reference',
      'payments.provider-event.record',
      'payments.provider-event.reject'
    ],
    [
      `${prefix}-obligation`,
      `${prefix}-attempt`,
      `${prefix}-attach`,
      requestId(adjusted, 'record'),
      rejectRequest
    ]
  );
}

async function runUnknownAttemptRetry(): Promise<void> {
  const prefix = 'unknown-attempt';
  const payload = payloadFor(prefix, 'failed', 4_001);
  const inbound = await receive(prefix, payload, 3);
  const worker = createWorker(
    createPaymentsReconciliationDeliveryHandler({ database, clock }),
    prefix
  );
  assert.equal(await worker.workOnce(), true);
  let job = await jobRow(inbound.jobId);
  assert.equal(job.status, 'queued');
  assert.equal(Number(job.attempts), 1);
  assert.equal(job.last_error_code, 'handler_failed');
  assert.equal((await receiptRow(inbound.receiptId)).status, 'accepted');
  await pool.query(
    'UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [inbound.jobId]
  );
  assert.equal(await worker.workOnce(), true);
  job = await jobRow(inbound.jobId);
  assert.equal(job.status, 'queued');
  assert.equal(Number(job.attempts), 2);
  assert.equal(job.last_error_code, 'handler_failed');
  assert.equal((await receiptRow(inbound.receiptId)).status, 'accepted');
  await pool.query(
    'UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [inbound.jobId]
  );
  assert.equal(await worker.workOnce(), true);
  await assertCompletedDurable(
    prefix,
    { jobId: inbound.jobId, receiptId: inbound.receiptId },
    3
  );
  const [event] = await rows<{
    readonly state: string;
    readonly rejection_code: string;
  }>(
    'SELECT state, rejection_code FROM payments_provider_events WHERE provider_event_reference = ?',
    [payload.providerEventReference]
  );
  assert.deepEqual(event, {
    state: 'rejected',
    rejection_code: 'unknown-attempt'
  });
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE correlation_id = ?',
      [`${prefix}-correlation`]
    ),
    2
  );
  await assertAudits(
    prefix,
    ['payments.provider-event.record', 'payments.provider-event.reject'],
    [requestId(payload, 'record'), requestId(payload, 'reject')]
  );
}

async function runLeaseRetentionFence(): Promise<void> {
  const leasePrefix = 'lease-fence';
  const leasePayload = payloadFor(leasePrefix, 'settled', 5_001);
  const leaseInbound = await receive(leasePrefix, leasePayload);
  const leaseWorker = createWorker(
    createPaymentsReconciliationDeliveryHandler({ database, clock }),
    leasePrefix
  );
  const leaseJob = await leaseWorker.claim();
  assert.ok(leaseJob);
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [leaseInbound.jobId]
  );
  await assert.rejects(
    () =>
      createPaymentsReconciliationDeliveryHandler({ database, clock })({
        job: leaseJob,
        renewLease: () => leaseWorker.renewLease(leaseJob)
      }),
    (error: unknown) =>
      error instanceof Error && error.name === 'DurableWorkLeaseLostError'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [leasePayload.providerEventReference]
    ),
    0
  );
  assert.equal((await receiptRow(leaseInbound.receiptId)).status, 'accepted');

  const retentionPrefix = 'retention-fence';
  const retentionPayload = payloadFor(retentionPrefix, 'failed', 5_002);
  const retentionInbound = await receive(retentionPrefix, retentionPayload);
  const retentionWorker = createWorker(
    createPaymentsReconciliationDeliveryHandler({ database, clock }),
    retentionPrefix
  );
  const retentionJob = await retentionWorker.claim();
  assert.ok(retentionJob);
  await pool.query(
    'UPDATE durable_outbox_jobs SET retention_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [retentionInbound.jobId]
  );
  await assert.rejects(
    () =>
      createPaymentsReconciliationDeliveryHandler({ database, clock })({
        job: retentionJob,
        renewLease: () => retentionWorker.renewLease(retentionJob)
      }),
    (error: unknown) =>
      error instanceof Error && error.name === 'DurableWorkLeaseLostError'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [retentionPayload.providerEventReference]
    ),
    0
  );
  assert.equal(
    (await receiptRow(retentionInbound.receiptId)).status,
    'accepted'
  );
}

async function assertServerVersion(): Promise<void> {
  const [server] = await rows<{
    readonly version: string;
    readonly version_comment: string;
  }>('SELECT @@version AS version, @@version_comment AS version_comment');
  assert.ok(server);
  const identity = `${server.version} ${server.version_comment}`;
  if (/mariadb/iu.test(identity))
    assert.match(
      server.version,
      /^11\.8\./u,
      `Unsupported MariaDB version ${server.version}`
    );
  else
    assert.match(
      server.version,
      /^8\.4\./u,
      `Unsupported MySQL version ${server.version}`
    );
  console.log(`Payments reconciliation verifier engine: ${identity}`);
}

async function applyMigrationChain(): Promise<Migration[]> {
  const migrations = await Promise.all(
    paymentsMigrationBases.map(readMigration)
  );
  await pool.query(
    await readFile(
      path.join(
        root,
        'packages/cms-sveltekit/migrations/0004-durable-integration-work.sql'
      ),
      'utf8'
    )
  );
  for (const migration of migrations) {
    await expectOracle(migration.preflight, 1, `${migration.id} preflight`);
    await pool.query(migration.apply);
    await expectOracle(migration.postflight, 1, `${migration.id} postflight`);
    await expectOracle(
      migration.adoption,
      1,
      `${migration.id} history-free adoption`
    );
  }
  return migrations;
}

async function assertEmptyDatabase(label: string): Promise<void> {
  const count = await scalar(
    'SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  assert.equal(count, 0, `${label}: database is not empty (${count} tables).`);
}

async function cleanup(): Promise<void> {
  await pool.query(`
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_payments_check_rows;
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_payments_check_variants;
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0002_payments_check_rows;
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0002_payments_check_variants;
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_rows;
    DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_variants;
    DROP TEMPORARY TABLE IF EXISTS payments_0001_rollback_guard;
    DROP TEMPORARY TABLE IF EXISTS payments_0002_rollback_guard;
    DROP TEMPORARY TABLE IF EXISTS payments_0003_rollback_guard;
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS payments_transition_audits;
    DROP TABLE IF EXISTS payments_disputes;
    DROP TABLE IF EXISTS payments_refunds;
    DROP TABLE IF EXISTS payments_settlements;
    DROP TABLE IF EXISTS payments_provider_events;
    DROP TABLE IF EXISTS payments_collection_attempts;
    DROP TABLE IF EXISTS payments_obligations;
    DROP TABLE IF EXISTS durable_outbox_jobs;
    DROP TABLE IF EXISTS durable_inbox_receipts;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
  await assertEmptyDatabase('cleanup');
}

let owned = false;
let verificationError: { error: unknown } | undefined;
try {
  await assertServerVersion();
  await assertEmptyDatabase('initial database');
  owned = true;
  await applyMigrationChain();

  await runSuccessfulScenario('processing-settled', 'settled', false, true);
  await runSuccessfulScenario('authorized-settled', 'settled', true, false);
  await runSuccessfulScenario('processing-failed', 'failed', false, false);
  await runRejectedScenario('unsupported-kind', 'unsupported');
  await runRejectedScenario('amount-mismatch', 'amount');
  await runRejectedScenario('currency-mismatch', 'currency');
  await runUnknownAttemptRetry();
  await runLeaseRetentionFence();

  console.log('Payments reconciliation runtime verifier passed.');
} catch (error) {
  verificationError = { error };
}

await finishVerification({
  failure: verificationError,
  cleanup: async () => {
    if (owned) {
      try {
        await cleanup();
        console.log(
          'Payments reconciliation verifier cleanup: 0 durable/payments tables.'
        );
      } catch (error) {
        console.error(
          `Payments reconciliation verifier cleanup failed: ${String(error)}`
        );
        throw error;
      }
    }
  },
  close: [
    () => pool.end(),
    ...(durableWorkPool ? [() => durableWorkPool.end()] : [])
  ]
});
