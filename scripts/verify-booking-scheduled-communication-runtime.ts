import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type PoolConnection } from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as bookingSchema from '@carlinacms/module-booking/server/db-schema';
import * as paymentsSchema from '@carlinacms/module-payments/server/db-schema';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import type { DurableOutboxJob } from '@carlinacms/sveltekit/server/durable-work';
import type { TransactionalMailDeliveryAdapter } from '@carlinacms/core/mail-delivery';
import type { OutboundCommunicationTimelineContract } from '@carlinacms/core/private-domain-capabilities';
import {
  hash,
  uuid,
  verifyScheduledPaymentProofs,
  type ScheduledFixture
} from './scheduled-communication-runtime-fixture-proof';
import { verifyAdditionalScheduledProofs } from './scheduled-communication-runtime-delivery-proof';
import { verifyScheduledPrivacyProofs } from './scheduled-communication-runtime-privacy-proof';
import { verifyConfirmationCancellationProofs } from './confirmation-communication-runtime-proof';

type Row = Record<string, unknown>;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configuredUrl = process.env.BOOKING_SCHEDULED_TEST_DATABASE_URL?.trim();
if (!configuredUrl)
  throw new Error('BOOKING_SCHEDULED_TEST_DATABASE_URL is required.');
function parseTestUrl(value: string): { parsed: URL; database: string } {
  const parsed = new URL(value);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
    !/^[A-Za-z0-9_]+$/u.test(database) ||
    !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
  ) {
    throw new Error(
      'Scheduled verifier requires a loopback disposable test/verify database.'
    );
  }
  return { parsed, database };
}
const target = parseTestUrl(configuredUrl);
if (
  process.env.DATABASE_URL?.trim() &&
  process.env.DATABASE_URL.trim() !== configuredUrl
)
  throw new Error(
    'DATABASE_URL must exactly equal BOOKING_SCHEDULED_TEST_DATABASE_URL.'
  );
process.env.DATABASE_URL = configuredUrl;
process.env.DB_POOL_SIZE = '2';

// The durable singleton must be imported only after the exact target guard.
const { createDurableWorkWorker, mergeDurableWorkHandlerRegistries } =
  await import('@carlinacms/sveltekit/server/durable-work');
const { pool: durablePool } = await import('@carlinacms/sveltekit/server/db');
type PaymentRepository = ReturnType<
  (typeof import('@carlinacms/module-booking/server/payment-repository'))['createBookingPaymentRepository']
>;
const { createBookingPaymentSettlementConsumer } =
  await import('@carlinacms/module-booking/server/payment-domain');
const { createBookingScheduledCommunicationDeliveryHandlerRegistry } =
  await import('@carlinacms/module-booking/server/scheduled-communication-delivery');
const { createBookingCommunicationDeliveryHandlerRegistry } =
  await import('@carlinacms/module-booking/server/communication-delivery');
const { createBookingPaymentProvisioningHandlerRegistry } =
  await import('@carlinacms/module-booking/server/payment-provisioning-delivery');
const { freezePaymentSettlementEvidence } =
  await import('@carlinacms/core/private-domain-capabilities');

if (!durablePool) throw new Error('Durable pool was not configured.');
const pool = createPool({
  host: target.parsed.hostname,
  port: Number(target.parsed.port || 3306),
  user: decodeURIComponent(target.parsed.username),
  password: decodeURIComponent(target.parsed.password),
  database: target.database,
  multipleStatements: true,
  connectionLimit: 6,
  timezone: 'Z'
});
const observerPool = createPool({
  host: target.parsed.hostname,
  port: Number(target.parsed.port || 3306),
  user: decodeURIComponent(target.parsed.username),
  password: decodeURIComponent(target.parsed.password),
  database: target.database,
  connectionLimit: 1,
  timezone: 'Z'
});
let connection: PoolConnection | undefined;
let owned = false;
let failure: unknown;
let stage = 'startup';
let failureStage = 'startup';
function markStage(value: string): void {
  if (!/^[a-z][a-z0-9-]{0,39}$/u.test(value))
    throw new Error('Invalid verifier stage.');
  stage = value;
}
function recordFailure(error: unknown, at: string): void {
  if (failure === undefined) {
    failure = error;
    failureStage = at;
  }
}
function safeFailureIdentity(error: unknown): {
  name: string;
  code?: string;
  assertion?: string;
  location?: string[];
  outcome?: string;
} {
  const record =
    typeof error === 'object' && error !== null
      ? (error as {
          readonly name?: unknown;
          readonly code?: unknown;
          readonly stack?: unknown;
        })
      : null;
  const name =
    typeof record?.name === 'string' &&
    /^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(record.name)
      ? record.name
      : 'UnknownError';
  const code =
    typeof record?.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,39}$/u.test(record.code)
      ? record.code
      : undefined;
  // Only verifier-authored labels are eligible. Never print a generated
  // assertion diff or an arbitrary dependency/provider message.
  const firstBindLabels = new Set([
    'first required bind creates exactly two notices',
    'first bind must retry while balance is still pending',
    'first bind writes no send intent',
    'balance bind adds no notice',
    'binding replay',
    'binding replay adds no notice',
    'first bind retry sends after balance bind',
    'first bind retains initial dispatch due',
    'native worker claimed a job'
  ]);
  const label =
    error instanceof assert.AssertionError &&
    typeof error.message === 'string' &&
    (firstBindLabels.has(error.message) ||
      /^first-bind: (resource|pricing|pricing rules|pricing publish|policy|policy publish|offer preparation|branded resume|public details|refreshed branded resume|schedule|bind|historical collection echo|required bind|balance bind)$/u.test(
        error.message
      ))
      ? error.message
      : undefined;
  const location =
    typeof record?.stack === 'string'
      ? Array.from(
          record.stack.matchAll(
            /(?:verify-booking-scheduled-communication-runtime|scheduled-communication-runtime-fixture-proof|scheduled-communication-runtime-delivery-proof|scheduled-communication-runtime-privacy-proof|confirmation-communication-runtime-proof|confirmation-communication-runtime-lock-proof)\.ts:\d{1,4}:\d{1,4}/gu
          ),
          (match) => match[0]
        ).slice(0, 3)
      : [];
  const outcome =
    error instanceof assert.AssertionError &&
    location[0]?.startsWith(
      'scheduled-communication-runtime-fixture-proof.ts:291:'
    ) &&
    typeof error.actual === 'string' &&
    ['conflict', 'not-found', 'unavailable', 'replayed'].includes(error.actual)
      ? error.actual
      : undefined;
  return {
    name,
    ...(code === undefined ? {} : { code }),
    ...(label === undefined ? {} : { assertion: label }),
    ...(location.length === 0 ? {} : { location }),
    ...(outcome === undefined ? {} : { outcome })
  };
}
let current = new Date(Math.ceil((Date.now() + 86_400_000) / 1000) * 1000);
const clock = { now: () => new Date(current.getTime()) };
const communication = Object.freeze({
  internalRecipient: 'scheduled-owner@example.invalid',
  internalLocale: 'en' as const,
  messageIdDomain: 'scheduled.example.invalid',
  retentionDays: 30
});
const paymentPolicy = Object.freeze({
  policyVersion: 1,
  policyHash: hash('scheduled-payment-policy-v1'),
  reminderLeadSeconds: 3 * 86_400,
  overdueDelaySeconds: 0,
  paymentReference: 'TEST-REFERENCE',
  transferInstructions: {
    pl: 'Synthetic transfer only',
    en: 'Synthetic transfer only',
    de: 'Synthetic transfer only'
  }
});
const arrivalPolicy = Object.freeze({
  policyVersion: 1,
  policyHash: hash('scheduled-arrival-policy-v1'),
  leadDays: 2,
  sendLocalTime: '10:00',
  checkInTime: '14:00',
  checkOutTime: '11:00',
  location: {
    pl: 'Synthetic location',
    en: 'Synthetic location',
    de: 'Synthetic location'
  },
  contactPhone: '+48123456789',
  instructions: {
    pl: 'Synthetic access',
    en: 'Synthetic access',
    de: 'Synthetic access'
  },
  keySafePin: 'SYNTHETIC-PIN-7421'
});
const policyEnabled = { value: true };
const currentArrivalPolicy = { version: 1, hash: arrivalPolicy.policyHash };
const callbackState = { throws: false };
const crmState = { fails: false };
let smtpCount = 0;
let crmCount = 0;
let smtpHtmlCount = 0;

const combined = () => {
  assert.ok(connection);
  return drizzle(connection, {
    schema: { ...coreSchema, ...bookingSchema, ...paymentsSchema },
    mode: 'default'
  });
};
const bookingDatabase = () => combined() as unknown as BookingDatabase;
const pooledBookingDatabase = () =>
  drizzle(pool, {
    schema: { ...coreSchema, ...bookingSchema, ...paymentsSchema },
    mode: 'default'
  }) as unknown as BookingDatabase;
const paymentsDatabase = () => combined() as unknown as PaymentsDatabase;

async function rows<T extends Row = Row>(
  sql: string,
  values: readonly unknown[] = []
): Promise<T[]> {
  assert.ok(connection);
  const [result] = await connection.query(sql, values as never[]);
  return (Array.isArray(result) ? result : []) as T[];
}
async function scalar(
  sql: string,
  values: readonly unknown[] = []
): Promise<number> {
  const result = await rows<{ count: number | string }>(sql, values);
  return Number(result[0]?.count ?? 0);
}
async function assertEmpty(label: string): Promise<void> {
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()'
    ),
    0,
    label
  );
}
async function setSharedTime(next: Date): Promise<void> {
  assert.ok(connection);
  assert.ok(Number.isFinite(next.getTime()) && next.getTime() % 1000 === 0);
  const seconds = Math.floor(next.getTime() / 1000);
  await connection.query(`SET timestamp = ${seconds}`);
  // Hold every pooled domain and durable session at once so later transactions
  // and worker claims observe the same frozen database clock.
  const first = await durablePool!.getConnection();
  const second = await durablePool!.getConnection();
  const poolSessions = await Promise.all(
    Array.from({ length: 5 }, () => pool.getConnection())
  );
  try {
    for (const leased of [first, second]) {
      await leased.query(`SET timestamp = ${seconds}`);
      const [result] = await leased.query('SELECT UTC_TIMESTAMP(6) AS now');
      const actual = (result as { now: Date }[])[0]?.now;
      assert.equal(actual?.getTime(), next.getTime(), 'durable session clock');
    }
    for (const leased of poolSessions) {
      await leased.query(`SET timestamp = ${seconds}`);
      const [result] = await leased.query('SELECT UTC_TIMESTAMP(6) AS now');
      const actual = (result as { now: Date }[])[0]?.now;
      assert.equal(
        actual?.getTime(),
        next.getTime(),
        'pooled domain session clock'
      );
    }
  } finally {
    for (const leased of poolSessions) leased.release();
    second.release();
    first.release();
  }
  const [local] = await rows<{ now: Date }>('SELECT UTC_TIMESTAMP(6) AS now');
  assert.equal(local?.now.getTime(), next.getTime(), 'domain session clock');
  current = new Date(next.getTime());
}
async function applyMigrations(): Promise<void> {
  assert.ok(connection);
  await connection.query(
    'CREATE TABLE audit_events (id VARCHAR(36) NOT NULL PRIMARY KEY, actor_id VARCHAR(36), action VARCHAR(120) NOT NULL, entity_type VARCHAR(40), entity_id VARCHAR(36), payload JSON, ip_address VARCHAR(64), created_at DATETIME NOT NULL) ENGINE=InnoDB'
  );
  for (const file of [
    '0004-durable-integration-work.sql',
    '0005-public-protocol-infrastructure.sql',
    '0006-public-protocol-first-received.sql',
    '0007-public-protocol-retryable-claims.sql'
  ]) {
    await connection.query(
      await readFile(
        path.join(root, 'packages/cms-sveltekit/migrations', file),
        'utf8'
      )
    );
  }
  const manifest = JSON.parse(
    await readFile(
      path.join(root, 'packages/modules/booking/migrations/manifest.json'),
      'utf8'
    )
  ) as { migrations: { file: string }[] };
  for (const migration of manifest.migrations)
    await connection.query(
      await readFile(
        path.join(root, 'packages/modules/booking', migration.file),
        'utf8'
      )
    );
  for (const file of [
    '0001-payments-foundation.sql',
    '0002-provider-attempt-reference.sql',
    '0003-reconciliation-fingerprint.sql'
  ])
    await connection.query(
      await readFile(
        path.join(root, 'packages/modules/payments/migrations', file),
        'utf8'
      )
    );
}
async function cleanup(): Promise<void> {
  assert.ok(connection);
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    const tables = await rows<{ name: string }>(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    for (const { name } of tables) {
      assert.match(name, /^[A-Za-z0-9_]+$/u);
      await connection.query(`DROP TABLE \`${name}\``);
    }
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  await assertEmpty('cleanup');
}
function fixtureContext() {
  return {
    bookingDatabase: bookingDatabase(),
    paymentsDatabase: paymentsDatabase(),
    clock,
    communication,
    paymentPolicy,
    policyEnabled
  };
}
async function dispatches(fixture: ScheduledFixture): Promise<Row[]> {
  return rows(
    'SELECT * FROM booking_scheduled_mail_dispatches WHERE intake_id = ? ORDER BY topic',
    [fixture.intakeId]
  );
}
function oneDispatch(found: Row[], topic: string): Row {
  const row = found.find((candidate) => candidate.topic === topic);
  assert.ok(row, `missing ${topic}`);
  return row;
}
async function jobState(dispatch: Row): Promise<Row> {
  const [job] = await rows('SELECT * FROM durable_outbox_jobs WHERE id = ?', [
    dispatch.outbox_job_id
  ]);
  assert.ok(job);
  return job;
}

const mailDelivery = {
  async send(request: unknown) {
    return this.sendTransactional(
      request as Parameters<typeof this.sendTransactional>[0]
    );
  },
  async sendTransactional(request: {
    readonly to: string;
    readonly text: string;
    readonly html?: string;
  }) {
    assert.match(request.to, /@example\.invalid$/u);
    assert.ok(request.text.length > 0);
    assert.ok(request.html && request.html.length > 0);
    smtpCount++;
    smtpHtmlCount++;
    return {
      acceptedAt: clock.now(),
      providerMessageReference: `synthetic-${smtpCount}`
    };
  }
};
const crmTimeline = {
  async recordAccepted(request: { readonly correlationId: string }) {
    crmCount++;
    if (crmState.fails) throw new Error('synthetic CRM failure');
    return {
      ok: true as const,
      outcome: 'recorded' as const,
      correlationId: request.correlationId
    };
  }
};

function communicationWorker(
  mail: TransactionalMailDeliveryAdapter = mailDelivery,
  crm: OutboundCommunicationTimelineContract = crmTimeline
) {
  return createDurableWorkWorker({
    handlers: createBookingCommunicationDeliveryHandlerRegistry({
      database: pooledBookingDatabase(),
      clock,
      mailDelivery: mail,
      crmTimeline: crm
    }),
    workerId: `confirmation-${uuid()}`,
    leaseMs: 120_000,
    now: clock.now,
    backoffBaseMs: 1,
    backoffCapMs: 1
  });
}

async function withTargetCommunicationJob<T>(
  dispatch: Row,
  action: () => Promise<T>
): Promise<T> {
  assert.ok(connection);
  const jobId = String(dispatch.outbox_job_id);
  const deferred = await rows<{ id: string; available_at: Date }>(
    "SELECT id, available_at FROM durable_outbox_jobs WHERE id <> ? AND status = 'queued'",
    [jobId]
  );
  const deferredLeases = await rows<{
    id: string;
    lease_expires_at: Date;
  }>(
    "SELECT id, lease_expires_at FROM durable_outbox_jobs WHERE id <> ? AND status = 'processing'",
    [jobId]
  );
  try {
    await connection.query(
      "UPDATE durable_outbox_jobs SET available_at = ? WHERE id <> ? AND status = 'queued'",
      [new Date(current.getTime() + 20 * 86_400_000), jobId]
    );
    await connection.query(
      "UPDATE durable_outbox_jobs SET lease_expires_at = ? WHERE id <> ? AND status = 'processing'",
      [new Date(current.getTime() + 20 * 86_400_000), jobId]
    );
    return await action();
  } finally {
    for (const job of deferred)
      await connection.query(
        "UPDATE durable_outbox_jobs SET available_at = ? WHERE id = ? AND status = 'queued'",
        [job.available_at, job.id]
      );
    for (const job of deferredLeases)
      await connection.query(
        "UPDATE durable_outbox_jobs SET lease_expires_at = ? WHERE id = ? AND status = 'processing'",
        [job.lease_expires_at, job.id]
      );
  }
}

async function claimCommunicationJob(dispatch: Row): Promise<DurableOutboxJob> {
  const claimed = await withTargetCommunicationJob(dispatch, () =>
    communicationWorker().claim()
  );
  assert.ok(
    claimed && typeof claimed === 'object',
    'native communication worker claimed target'
  );
  assert.equal(claimed.id, String(dispatch.outbox_job_id));
  return claimed as DurableOutboxJob;
}

async function workCommunicationJob(
  dispatch: Row,
  mail: TransactionalMailDeliveryAdapter = mailDelivery,
  crm: OutboundCommunicationTimelineContract = crmTimeline
): Promise<boolean> {
  return withTargetCommunicationJob(dispatch, () =>
    communicationWorker(mail, crm).workOnce()
  );
}

function worker(paymentRepository: PaymentRepository, claimNow = clock.now) {
  const handlers = mergeDurableWorkHandlerRegistries(
    createBookingPaymentProvisioningHandlerRegistry(paymentRepository),
    createBookingScheduledCommunicationDeliveryHandlerRegistry({
      database: bookingDatabase(),
      clock,
      mailDelivery,
      crmTimeline,
      isPolicyEnabled: async ({ basis, policyVersion, policyHash }) => {
        if (callbackState.throws)
          throw new Error('synthetic policy lookup failure');
        if (!policyEnabled.value) return false;
        return (
          basis === 'payment' ||
          (policyVersion === currentArrivalPolicy.version &&
            policyHash === currentArrivalPolicy.hash)
        );
      }
    })
  );
  return createDurableWorkWorker({
    handlers,
    workerId: `scheduled-${uuid()}`,
    leaseMs: 120_000,
    now: claimNow,
    backoffBaseMs: 1,
    backoffCapMs: 1
  });
}
async function workOn(
  dispatch: Row,
  paymentRepository: PaymentRepository,
  claimNow = clock.now,
  expectClaim = true
): Promise<Row> {
  const jobId = String(dispatch.outbox_job_id);
  assert.ok(connection);
  // Keep other fixture work from stealing this one bounded worker turn.
  const deferred = await rows<{ id: string; available_at: Date }>(
    "SELECT id, available_at FROM durable_outbox_jobs WHERE id <> ? AND status = 'queued'",
    [jobId]
  );
  try {
    await connection.query(
      "UPDATE durable_outbox_jobs SET available_at = ? WHERE id <> ? AND status = 'queued'",
      [new Date(current.getTime() + 20 * 86_400_000), jobId]
    );
    assert.equal(
      await worker(paymentRepository, claimNow).workOnce(),
      expectClaim,
      expectClaim
        ? 'native worker claimed a job'
        : 'native replay poll claimed no job'
    );
  } finally {
    for (const job of deferred)
      await connection.query(
        "UPDATE durable_outbox_jobs SET available_at = ? WHERE id = ? AND status = 'queued'",
        [job.available_at, job.id]
      );
  }
  return jobState(dispatch);
}
async function replayOn(
  dispatch: Row,
  paymentRepository: PaymentRepository
): Promise<Row> {
  return workOn(dispatch, paymentRepository, clock.now, false);
}
async function claimOn(
  dispatch: Row,
  paymentRepository: PaymentRepository
): Promise<{ id: string } | null> {
  assert.ok(connection);
  const jobId = String(dispatch.outbox_job_id);
  const deferred = await rows<{ id: string; available_at: Date }>(
    "SELECT id, available_at FROM durable_outbox_jobs WHERE id <> ? AND status = 'queued'",
    [jobId]
  );
  try {
    await connection.query(
      "UPDATE durable_outbox_jobs SET available_at = ? WHERE id <> ? AND status = 'queued'",
      [new Date(current.getTime() + 20 * 86_400_000), jobId]
    );
    const claimed = await worker(paymentRepository).claim();
    return claimed ? { id: claimed.id } : null;
  } finally {
    for (const job of deferred)
      await connection.query(
        "UPDATE durable_outbox_jobs SET available_at = ? WHERE id = ? AND status = 'queued'",
        [job.available_at, job.id]
      );
  }
}
async function settlement(
  fixture: ScheduledFixture,
  amountMinor: number,
  repository: PaymentRepository
): Promise<void> {
  const [item] = await rows<{ obligation_id: string; currency: string }>(
    'SELECT i.obligation_id, s.currency FROM booking_payment_schedule_items i JOIN booking_payment_schedules s ON s.id = i.schedule_id WHERE i.id = ?',
    [fixture.itemIds[0]]
  );
  assert.ok(item?.obligation_id);
  const evidence = freezePaymentSettlementEvidence({
    settlementId: uuid(),
    obligationId: item.obligation_id,
    amountMinor,
    currency: item.currency,
    settledAt: clock.now().toISOString(),
    idempotencyKey: `scheduled-settlement:${uuid()}`,
    correlationId: `scheduled:${fixture.prefix}`
  });
  const outcome =
    await createBookingPaymentSettlementConsumer(repository).consumeSettlement(
      evidence
    );
  assert.equal(outcome.ok, true, `${fixture.prefix}: settlement consumer`);
}

async function runProofs(engine: 'mysql' | 'mariadb'): Promise<void> {
  await verifyScheduledPaymentProofs({
    fixtureContext,
    dispatches,
    oneDispatch,
    jobState,
    setSharedTime,
    workOn,
    settlement,
    rows,
    policyEnabled,
    smtpCount: () => smtpCount,
    smtpHtmlCount: () => smtpHtmlCount,
    crmCount: () => crmCount,
    markStage
  });
  const deliveryPorts = {
    bookingDatabase: bookingDatabase(),
    fixtureContext,
    clock,
    communication,
    arrivalPolicy,
    currentArrivalPolicy,
    policyEnabled,
    callbackState,
    crmState,
    setSharedTime,
    rows,
    dispatches,
    oneDispatch,
    workOn,
    replayOn,
    claimOn,
    settlement,
    smtpCount: () => smtpCount,
    crmCount: () => crmCount,
    markStage
  };
  await verifyAdditionalScheduledProofs(deliveryPorts);
  await verifyScheduledPrivacyProofs(deliveryPorts);
  await verifyConfirmationCancellationProofs({
    ...deliveryPorts,
    engine,
    bookingDatabase: bookingDatabase(),
    parallelBookingDatabase: pooledBookingDatabase(),
    lockRows: async <T extends Row = Row>(
      statement: string,
      values: readonly unknown[] = []
    ): Promise<T[]> => {
      const [result] = await observerPool.query(statement, values as never[]);
      return result as T[];
    },
    claimJob: claimCommunicationJob,
    workCommunicationJob,
    mailDelivery,
    crmTimeline
  });
}

try {
  markStage('connect');
  connection = await pool.getConnection();
  const [engine] = await rows<{ version: string; version_comment: string }>(
    'SELECT @@version AS version, @@version_comment AS version_comment'
  );
  assert.ok(engine);
  console.log(
    `scheduled verifier engine: ${engine.version} ${engine.version_comment}`
  );
  markStage('claim-empty-schema');
  await assertEmpty('initial test schema');
  owned = true;
  markStage('clock-initialization');
  await setSharedTime(current);
  markStage('migrations');
  await applyMigrations();
  await runProofs(
    engine.version_comment.toLowerCase().includes('mariadb')
      ? 'mariadb'
      : 'mysql'
  );
} catch (error) {
  recordFailure(error, stage);
} finally {
  if (owned) {
    try {
      if (failure === undefined) markStage('cleanup');
      await cleanup();
    } catch (error) {
      recordFailure(error, 'cleanup');
    }
  }
  try {
    if (connection) {
      await connection.query('SET timestamp = DEFAULT');
      connection.release();
    }
  } catch (error) {
    recordFailure(error, 'close-domain-connection');
  }
  try {
    await observerPool.end();
  } catch (error) {
    recordFailure(error, 'close-observer-pool');
  }
  try {
    await pool.end();
  } catch (error) {
    recordFailure(error, 'close-domain-pool');
  }
  try {
    await durablePool.end();
  } catch (error) {
    recordFailure(error, 'close-durable-pool');
  }
}
if (failure) {
  // The stage and bounded error identity cannot contain fixture/private values.
  console.error(
    JSON.stringify({
      result: 'failed',
      stage: failureStage,
      error: safeFailureIdentity(failure)
    })
  );
  process.exitCode = 1;
} else console.log('scheduled verifier: passed');
