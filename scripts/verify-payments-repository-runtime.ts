import { sql } from 'drizzle-orm';
import { verifyStripeRefundExecution } from './verification/stripe-refund-execution';
import { verifyRefundCompletion } from './verification/payments-refund-completion';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';

import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import { createPaymentsRepository } from '@carlinacms/module-payments/server/repository';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import { createPaymentsObligationCancellationProvider } from '@carlinacms/module-payments/server/obligation-cancellation';
import { createPaymentsCancellationInspectionProvider } from '@carlinacms/module-payments/server/cancellation-inspection';
import * as paymentsSchema from '@carlinacms/module-payments/server/db-schema';
import { createPaymentsReconciliationFingerprint } from '@carlinacms/module-payments/server/reconciliation-evidence';
import { verifyPaymentsPriceAdjustment } from './payments-price-adjustment-proof';
import { finishVerification } from './verifier-cleanup.mjs';

/**
 * Disposable runtime acceptance for the concrete Payments repository.
 *
 * Run with PAYMENTS_RUNTIME_DATABASE_URL (or MIGRATION_TEST_DATABASE_URL) set
 * to a fresh loopback MySQL 8.4/MariaDB 11.8 database whose name contains
 * `test` or `verify`.  This script owns only the payments_ namespace and its
 * migration temporary guards; it never drops unrelated installation tables.
 */

type SqlRow = Record<string, unknown>;
type ServiceResult = {
  readonly ok: boolean;
  readonly status?: number;
  readonly code?: string;
  readonly message?: string;
  readonly data?: unknown;
  readonly replayed?: boolean;
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configuredUrl =
  process.env.PAYMENTS_RUNTIME_DATABASE_URL?.trim() ??
  process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!configuredUrl) {
  throw new Error(
    'PAYMENTS_RUNTIME_DATABASE_URL (or MIGRATION_TEST_DATABASE_URL) is required.'
  );
}

const parsed = new URL(configuredUrl);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'Payments repository verification requires a loopback disposable test/verify database.'
  );
}

const pool = createPool({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: databaseName,
  multipleStatements: true,
  connectionLimit: 8,
  timezone: 'Z'
});
const database = drizzle(pool, {
  schema: paymentsSchema,
  mode: 'default'
}) as unknown as PaymentsDatabase;

const ownedTables = [
  'payments_transition_audits',
  'payments_disputes',
  'payments_refunds',
  'payments_settlements',
  'payments_provider_events',
  'payments_collection_attempts',
  'payments_obligations'
];

const migrationBases = [
  '0001-payments-foundation',
  '0002-provider-attempt-reference',
  '0003-reconciliation-fingerprint'
] as const;

type Migration = {
  readonly id: string;
  readonly preflight: string;
  readonly apply: string;
  readonly postflight: string;
  readonly adoption: string;
  readonly rollback: string;
  readonly postRollback: string;
};

async function readMigration(base: string, index: number): Promise<Migration> {
  const migrationRoot = path.join(root, 'packages/modules/payments/migrations');
  const read = (suffix: string) =>
    readFile(
      path.join(migrationRoot, `${base}${suffix ? `.${suffix}` : ''}.sql`),
      'utf8'
    );
  const [preflight, apply, postflight, adoption, rollback, postRollback] =
    await Promise.all([
      read('preflight'),
      read(''),
      read('postflight'),
      read('adoption-postflight'),
      read('rollback'),
      read('post-rollback')
    ]);
  return {
    id: `@carlinacms/module-payments:000${index + 1}`,
    preflight,
    apply,
    postflight,
    adoption,
    rollback,
    postRollback
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function queryRows<T extends SqlRow = SqlRow>(
  statement: string,
  values: readonly unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query(statement, values as unknown[] as never[]);
  return (Array.isArray(result) ? result : []) as T[];
}

async function scalarCount(
  statement: string,
  values: readonly unknown[] = []
): Promise<number> {
  const rows = await queryRows<{ readonly count: number | string }>(
    statement,
    values
  );
  return Number(rows[0]?.count ?? 0);
}

function flattenedOracle(value: unknown): SqlRow | undefined {
  const values = Array.isArray(value)
    ? value.flatMap((item) => (Array.isArray(item) ? item : [item]))
    : [];
  return [...values]
    .reverse()
    .find(
      (item): item is SqlRow =>
        !!item && typeof item === 'object' && 'ok' in item
    );
}

async function expectOracle(
  statement: string,
  expected: number,
  label: string
): Promise<void> {
  const [result] = await pool.query(statement);
  const row = flattenedOracle(result);
  if (!row || Number(row.ok) !== expected) {
    throw new Error(
      `${label}: expected ok=${expected}, received ${JSON.stringify(row)}.`
    );
  }
}

function requireOk<T>(result: unknown, label: string): T {
  const value = result as ServiceResult;
  if (!value.ok) {
    throw new Error(`${label}: ${JSON.stringify(value)}`);
  }
  return value.data as T;
}

function expectConflict(result: unknown, label: string): void {
  assert.deepEqual(
    result,
    {
      ok: false,
      status: 409,
      code: 'conflict',
      message: 'Payment state cannot accept that transition.'
    },
    label
  );
}

function expectChangedElsewhere(result: unknown, label: string): void {
  assert.deepEqual(
    result,
    {
      ok: false,
      status: 409,
      code: 'payments.changed_elsewhere',
      message:
        'Payment record changed after it was read. Read it again before retrying.'
    },
    label
  );
}

function expectSafeFailure(result: unknown, label: string): void {
  const value = result as ServiceResult;
  assert.equal(value.ok, false, label);
  assert.ok(value.status === 409 || value.status === 503, label);
  assert.ok(value.code === 'conflict' || value.code === 'unavailable', label);
  assert.ok(
    value.message === 'Payment state cannot accept that transition.' ||
      value.message === 'Payments are temporarily unavailable.',
    label
  );
}

function uuidFactory(start: number) {
  let sequence = start;
  return {
    next(): string {
      const tail = sequence.toString(16).padStart(12, '0');
      sequence += 1;
      return `00000000-0000-4000-8000-${tail}`;
    }
  };
}

let clockTick = 0;
const clock = {
  now(): Date {
    clockTick += 1;
    return new Date(Date.parse('2026-08-28T10:00:00.000Z') + clockTick * 17);
  }
};
const entityIds = uuidFactory(1);
const auditIds = uuidFactory(0x100000000000);
const actor = {
  surface: 'system' as const,
  systemActorId: 'payments-runtime-verifier'
};
const repository = createPaymentsRepository({ database, idFactory: auditIds });
const service = createPaymentsService({
  repository,
  clock,
  idFactory: entityIds
});

/** Inserts an audited legacy attempt into the verifier's fresh disposable schema. */
async function insertHistoricalCollectionAttempt(input: {
  readonly obligationId: string;
  readonly providerKey: string;
  readonly idempotencyKey: string;
  readonly amountMinor: number;
  readonly currency: 'PLN';
  readonly requestId: string;
  readonly correlationId: string;
}): Promise<{ readonly id: string }> {
  const action = 'payments.collection-attempt.begin';
  const entityType = 'payments_collection_attempt';
  const id = entityIds.next();
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify([
        action,
        input.obligationId,
        input.providerKey,
        input.idempotencyKey,
        input.amountMinor,
        input.currency
      ]),
      'utf8'
    )
    .digest('hex');
  const createdAt = clock.now();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, provider_attempt_reference, lock_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'created', NULL, 1, ?, ?)",
      [
        id,
        input.obligationId,
        input.providerKey,
        input.idempotencyKey,
        input.amountMinor,
        input.currency,
        createdAt,
        createdAt
      ]
    );
    await connection.query(
      "INSERT INTO payments_transition_audits (id, request_id, request_hash, action, entity_type, entity_id, previous_state, next_state, correlation_id, actor_kind, actor_reference, occurred_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 'created', ?, 'system', ?, ?)",
      [
        auditIds.next(),
        input.requestId,
        requestHash,
        action,
        entityType,
        id,
        input.correlationId,
        actor.systemActorId,
        createdAt
      ]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return { id };
}

async function assertZeroOwnedTables(label: string): Promise<void> {
  const count = await scalarCount(
    "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_'"
  );
  assert.equal(count, 0, `${label}: ${count} payments_ tables remain.`);
}

async function assertManifestAndChecksums(
  migrations: readonly Migration[]
): Promise<void> {
  const manifestPath = path.join(
    root,
    'packages/modules/payments/migrations/manifest.json'
  );
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
    readonly formatVersion?: number;
    readonly owner?: string;
    readonly schemaVersion?: number;
    readonly migrations?: readonly Record<string, unknown>[];
  };
  assert.equal(manifest.formatVersion, 1);
  assert.equal(manifest.owner, '@carlinacms/module-payments');
  assert.equal(manifest.schemaVersion, 3);
  assert.deepEqual(
    manifest.migrations?.map((entry) => entry.id),
    migrationBases.map(
      (_, index) => `@carlinacms/module-payments:000${index + 1}`
    )
  );
  assert.equal(manifest.migrations?.length, migrations.length);

  for (const [index, migration] of migrations.entries()) {
    const entry: Record<string, unknown> | undefined =
      manifest.migrations?.[index];
    if (!entry) throw new Error(`Missing manifest entry ${migration.id}.`);
    assert.equal(entry.file, `migrations/${migrationBases[index]}.sql`);
    assert.equal(entry.checksum, sha256(migration.apply));
    assert.equal(
      migration.postflight,
      migration.adoption,
      `${migration.id} adoption postflight must be byte-identical`
    );
    assert.equal(
      entry.safety && (entry.safety as Record<string, unknown>).preflight
        ? (entry.safety as Record<string, Record<string, unknown>>).preflight
            .checksum
        : undefined,
      sha256(migration.preflight)
    );
    assert.equal(
      entry.safety && (entry.safety as Record<string, unknown>).postflight
        ? (entry.safety as Record<string, Record<string, unknown>>).postflight
            .checksum
        : undefined,
      sha256(migration.postflight)
    );
    assert.equal(
      entry.safety && (entry.safety as Record<string, unknown>).rollback
        ? (entry.safety as Record<string, Record<string, unknown>>).rollback
            .checksum
        : undefined,
      sha256(migration.rollback)
    );
    assert.equal(
      entry.safety && (entry.safety as Record<string, unknown>).postRollback
        ? (entry.safety as Record<string, Record<string, unknown>>).postRollback
            .checksum
        : undefined,
      sha256(migration.postRollback)
    );
    assert.equal(
      entry.adoption &&
        (entry.adoption as Record<string, Record<string, unknown>>).postflight
          ?.checksum,
      sha256(migration.adoption)
    );
    const expectedDependency =
      index === 0
        ? ['@carlinacms/sveltekit:0001']
        : [`@carlinacms/module-payments:000${index}`];
    assert.deepEqual(
      entry.dependsOn,
      expectedDependency,
      `${migration.id} dependency chain`
    );
    const expectedAdoption = migrationBases
      .slice(0, index + 1)
      .map(
        (_, adoptionIndex) =>
          `@carlinacms/module-payments:000${adoptionIndex + 1}`
      );
    assert.deepEqual(
      (entry.adoption as Record<string, unknown> | undefined)
        ?.coversPostflightOf,
      expectedAdoption,
      `${migration.id} adoption chain`
    );
  }
}

async function applyMigrationChain(
  migrations: readonly Migration[]
): Promise<void> {
  for (const migration of migrations) {
    await expectOracle(
      `${migration.preflight}`,
      1,
      `${migration.id} preflight`
    );
    await pool.query(migration.apply);
    await expectOracle(migration.postflight, 1, `${migration.id} postflight`);
    await expectOracle(
      migration.adoption,
      1,
      `${migration.id} history-free adoption`
    );
  }
}

async function assertNoRawOrPersonalColumns(): Promise<void> {
  const columns = await queryRows<{ readonly carlinacms_column_name: string }>(
    "SELECT column_name AS carlinacms_column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_'"
  );
  const hashOnlyColumns = new Set([
    'payload_hash',
    'reconciliation_fingerprint'
  ]);
  const forbidden =
    /^(?:email|phone|given_name|family_name|address|card|customer|payload|raw_payload|webhook_body|raw_body|json|raw_json|browser|return_url|redirect_url|secret|password|token)(?:$|_)/iu;
  for (const column of columns) {
    if (hashOnlyColumns.has(column.carlinacms_column_name)) continue;
    assert.equal(
      forbidden.test(column.carlinacms_column_name),
      false,
      `Unexpected sensitive column ${column.carlinacms_column_name}.`
    );
  }

  const hashes = await queryRows<{
    readonly carlinacms_table_name: string;
    readonly carlinacms_column_name: string;
    readonly carlinacms_data_type: string;
    readonly carlinacms_character_maximum_length: number | string | null;
    readonly carlinacms_character_set_name: string | null;
    readonly carlinacms_collation_name: string | null;
    readonly carlinacms_is_nullable: string;
  }>(
    "SELECT table_name AS carlinacms_table_name, column_name AS carlinacms_column_name, data_type AS carlinacms_data_type, character_maximum_length AS carlinacms_character_maximum_length, character_set_name AS carlinacms_character_set_name, collation_name AS carlinacms_collation_name, is_nullable AS carlinacms_is_nullable FROM information_schema.columns WHERE table_schema = DATABASE() AND ((table_name = 'payments_provider_events' AND column_name = 'payload_hash') OR (table_name = 'payments_provider_events' AND column_name = 'reconciliation_fingerprint')) ORDER BY column_name"
  );
  assert.deepEqual(
    hashes.map((row) => row.carlinacms_column_name),
    ['payload_hash', 'reconciliation_fingerprint'],
    'Payments hash-only evidence columns'
  );
  for (const hash of hashes) {
    assert.equal(
      hash.carlinacms_data_type.toLowerCase(),
      'char',
      `${hash.carlinacms_column_name} must be CHAR.`
    );
    assert.equal(
      Number(hash.carlinacms_character_maximum_length),
      64,
      `${hash.carlinacms_column_name} must be CHAR(64).`
    );
    assert.equal(
      hash.carlinacms_character_set_name?.toLowerCase(),
      'ascii',
      `${hash.carlinacms_column_name} must use ASCII.`
    );
    assert.equal(
      hash.carlinacms_collation_name?.toLowerCase(),
      'ascii_bin',
      `${hash.carlinacms_column_name} must use ascii_bin.`
    );
    assert.equal(
      hash.carlinacms_is_nullable,
      hash.carlinacms_column_name === 'reconciliation_fingerprint'
        ? 'YES'
        : 'NO',
      `${hash.carlinacms_column_name} nullability is unexpected.`
    );
  }
}

async function assertHashesAndAuditShape(): Promise<void> {
  const events = await queryRows<{
    readonly payload_hash: string;
    readonly reconciliation_fingerprint: string | null;
  }>(
    'SELECT payload_hash, reconciliation_fingerprint FROM payments_provider_events'
  );
  for (const event of events) {
    assert.match(event.payload_hash, /^[0-9a-f]{64}$/u);
    if (event.reconciliation_fingerprint !== null) {
      assert.match(event.reconciliation_fingerprint, /^[0-9a-f]{64}$/u);
    }
  }
  const audits = await queryRows<{
    readonly request_id: string;
    readonly request_hash: string;
    readonly entity_id: string;
    readonly actor_kind: string;
    readonly actor_reference: string;
    readonly previous_state: string | null;
    readonly next_state: string;
  }>(
    'SELECT request_id, request_hash, entity_id, actor_kind, actor_reference, previous_state, next_state FROM payments_transition_audits'
  );
  for (const audit of audits) {
    assert.match(audit.request_hash, /^[0-9a-f]{64}$/u);
    assert.match(audit.request_id, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
    assert.match(
      audit.entity_id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
    );
    assert.equal(audit.actor_kind, 'system');
    assert.equal(audit.actor_reference, actor.systemActorId);
    assert.ok(audit.next_state.length > 0);
  }
}

function dateMilliseconds(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const text = String(value).replace(' ', 'T');
  return Date.parse(text.endsWith('Z') ? text : `${text}Z`);
}

async function createPaymentFixture(
  prefix: string,
  amountMinor: number,
  outcome: 'settled' | 'failed' = 'settled'
) {
  const obligationData = requireOk<{
    kind: 'applied';
    obligation: { id: string };
  }>(
    await service.createObligation(
      {
        ownerReference: `runtime-${prefix}`,
        kind: 'deposit',
        amountMinor,
        currency: 'PLN',
        requestId: `${prefix}-obligation-create`,
        correlationId: `${prefix}-correlation`
      },
      actor
    ),
    `${prefix} obligation`
  );
  assert.equal(obligationData.kind, 'applied');
  const obligationId = obligationData.obligation.id;
  const attemptData = requireOk<{ kind: 'applied'; attempt: { id: string } }>(
    await service.beginCollection(
      {
        obligationId,
        providerKey: 'runtime-provider',
        idempotencyKey: `${prefix}-attempt-idempotency`,
        amountMinor,
        currency: 'PLN',
        requestId: `${prefix}-attempt-begin`,
        correlationId: `${prefix}-correlation`
      },
      actor
    ),
    `${prefix} attempt`
  );
  assert.equal(attemptData.kind, 'applied');
  const attemptId = attemptData.attempt.id;
  const providerAttemptReference = `${prefix}-provider-attempt`;
  const attached = requireOk<{ kind: 'applied'; attempt: unknown }>(
    await service.attachProviderAttemptReference(
      {
        attemptId,
        providerKey: 'runtime-provider',
        providerAttemptReference,
        requestId: `${prefix}-attempt-attach`,
        correlationId: `${prefix}-correlation`
      },
      actor
    ),
    `${prefix} provider attempt reference`
  );
  assert.equal(attached.kind, 'applied');
  const providerEventReference = `${prefix}-provider-event`;
  const eventData = requireOk<{ kind: 'applied'; event: { id: string } }>(
    await service.recordProviderEvent(
      {
        providerKey: 'runtime-provider',
        providerAttemptReference,
        providerEventReference,
        eventKind: 'payment.result',
        payloadHash: 'a'.repeat(64),
        occurredAt: new Date('2026-08-28T10:01:02.123Z'),
        outcome,
        amountMinor,
        currency: 'PLN',
        requestId: `${prefix}-event-record`,
        correlationId: `${prefix}-correlation`
      },
      actor
    ),
    `${prefix} provider event`
  );
  assert.equal(eventData.kind, 'applied');
  return {
    obligationId,
    attemptId,
    providerEventId: eventData.event.id,
    providerAttemptReference,
    amountMinor,
    outcome
  };
}

async function runCoreLifecycle(): Promise<{
  readonly obligationId: string;
  readonly attemptId: string;
  readonly providerEventId: string;
  readonly settlementId: string;
}> {
  // Collection expiry is fenced by the database clock, independently of the
  // injected audit clock. Keep these deadlines future-relative on every run.
  const [databaseClock] = await queryRows<{ now: Date }>(
    'SELECT UTC_TIMESTAMP(3) AS now'
  );
  assert.ok(databaseClock?.now instanceof Date);
  const dayStart = Date.UTC(
    databaseClock.now.getUTCFullYear(),
    databaseClock.now.getUTCMonth(),
    databaseClock.now.getUTCDate()
  );
  const dueAt = new Date(dayStart + 86_400_000 + 123);
  const expiresAt = new Date(dayStart + 31 * 86_400_000 + 456);
  const createInput = {
    ownerReference: 'runtime-main-owner',
    kind: 'deposit' as const,
    amountMinor: 1000,
    currency: 'PLN' as const,
    dueAt,
    expiresAt,
    requestId: 'main-obligation-request',
    correlationId: 'main-correlation'
  };
  const firstCreate = requireOk<{
    kind: 'applied';
    obligation: { id: string; state: string };
  }>(
    await service.createObligation(createInput, actor),
    'main obligation apply'
  );
  assert.equal(firstCreate.kind, 'applied');
  assert.equal(firstCreate.obligation.state, 'open');
  const obligationId = firstCreate.obligation.id;

  const replayCreate = requireOk<{
    kind: 'replay';
    obligation: { id: string };
  }>(
    await service.createObligation(createInput, actor),
    'main obligation replay'
  );
  assert.equal(replayCreate.kind, 'replay');
  assert.equal(replayCreate.obligation.id, obligationId);
  expectConflict(
    await service.createObligation(
      { ...createInput, amountMinor: 1001 },
      actor
    ),
    'main obligation changed evidence'
  );

  const absent = await repository.findObligation(
    '00000000-0000-4000-8000-ffffffffffff'
  );
  assert.equal(absent, null, 'unknown obligation lookup must be an absence');
  const beginInput = {
    obligationId,
    providerKey: 'runtime-provider',
    idempotencyKey: 'main-attempt-idempotency',
    amountMinor: 1000,
    currency: 'PLN' as const,
    requestId: 'main-attempt-request',
    correlationId: 'main-correlation'
  };
  const firstBegin = requireOk<{
    kind: 'applied';
    attempt: { id: string; state: string };
  }>(await service.beginCollection(beginInput, actor), 'main collection apply');
  assert.equal(firstBegin.kind, 'applied');
  const attemptId = firstBegin.attempt.id;
  const replayBegin = requireOk<{ kind: 'replay'; attempt: { id: string } }>(
    await service.beginCollection(beginInput, actor),
    'main collection replay'
  );
  assert.equal(replayBegin.kind, 'replay');
  assert.equal(replayBegin.attempt.id, attemptId);
  expectConflict(
    await service.beginCollection({ ...beginInput, currency: 'EUR' }, actor),
    'main collection changed evidence'
  );
  assert.equal(
    await repository.findCollectionAttemptByProviderReference(
      'runtime-provider',
      'not-yet'
    ),
    null
  );

  const attachInput = {
    attemptId,
    providerKey: 'runtime-provider',
    providerAttemptReference: 'main-provider-attempt',
    requestId: 'main-attach-request',
    correlationId: 'main-correlation'
  };
  const firstAttach = requireOk<{
    kind: 'applied';
    attempt: { state: string; providerAttemptReference?: string };
  }>(
    await service.attachProviderAttemptReference(attachInput, actor),
    'main provider attempt attach'
  );
  assert.equal(firstAttach.kind, 'applied');
  assert.equal(firstAttach.attempt.state, 'processing');
  assert.equal(
    firstAttach.attempt.providerAttemptReference,
    'main-provider-attempt'
  );
  const replayAttach = requireOk<{
    kind: 'replay';
    attempt: { state: string };
  }>(
    await service.attachProviderAttemptReference(attachInput, actor),
    'main provider attempt replay'
  );
  assert.equal(replayAttach.kind, 'replay');
  const attemptLookup =
    await repository.findCollectionAttemptByProviderReference(
      'runtime-provider',
      'main-provider-attempt'
    );
  assert.equal(
    attemptLookup?.id,
    attemptId,
    'provider reference lookup must find the attached attempt'
  );

  const occurredAt = new Date('2026-08-28T10:01:02.123Z');
  const eventInput = {
    providerKey: 'runtime-provider',
    providerAttemptReference: 'main-provider-attempt',
    providerEventReference: 'main-provider-event',
    eventKind: 'payment.result',
    payloadHash: 'b'.repeat(64),
    occurredAt,
    outcome: 'settled' as const,
    amountMinor: 1000,
    currency: 'PLN' as const,
    requestId: 'main-event-request',
    correlationId: 'main-correlation'
  };
  const firstEvent = requireOk<{
    kind: 'applied';
    event: { id: string; reconciliationFingerprint?: string };
  }>(
    await service.recordProviderEvent(eventInput, actor),
    'main provider event apply'
  );
  assert.equal(firstEvent.kind, 'applied');
  const providerEventId = firstEvent.event.id;
  assert.match(
    firstEvent.event.reconciliationFingerprint ?? '',
    /^[0-9a-f]{64}$/u
  );
  const eventRow = (
    await queryRows<{
      readonly occurred_at: unknown;
      readonly reconciliation_fingerprint: string;
    }>(
      'SELECT occurred_at, reconciliation_fingerprint FROM payments_provider_events WHERE id = ?',
      [providerEventId]
    )
  )[0];
  assert.ok(eventRow);
  assert.equal(dateMilliseconds(eventRow.occurred_at), occurredAt.getTime());
  assert.equal(
    Number(
      (
        await queryRows<{ readonly micros: number }>(
          'SELECT MICROSECOND(occurred_at) AS micros FROM payments_provider_events WHERE id = ?',
          [providerEventId]
        )
      )[0]?.micros
    ),
    123000
  );
  assert.equal(
    eventRow.reconciliation_fingerprint,
    createPaymentsReconciliationFingerprint({
      providerKey: 'runtime-provider',
      providerAttemptReference: 'main-provider-attempt',
      outcome: 'settled',
      amountMinor: 1000,
      currency: 'PLN'
    })
  );

  const replayEvent = requireOk<{
    kind: 'replay';
    event: { id: string; state: string };
  }>(
    await service.recordProviderEvent(eventInput, actor),
    'main provider event replay'
  );
  assert.equal(replayEvent.kind, 'replay');
  assert.equal(replayEvent.event.id, providerEventId);
  expectConflict(
    await service.recordProviderEvent(
      { ...eventInput, payloadHash: 'c'.repeat(64) },
      actor
    ),
    'main provider event changed evidence'
  );

  const reconcileInput = {
    attemptId,
    providerEventId,
    outcome: 'settled' as const,
    amountMinor: 1000,
    currency: 'PLN' as const,
    providerSettlementReference: 'main-settlement-reference',
    requestId: 'main-reconcile-request',
    correlationId: 'main-correlation'
  };
  const firstReconcile = requireOk<{
    kind: 'applied';
    outcome: 'settled';
    attempt: { id: string; state: string; lockVersion: number };
    event: { id: string; state: string; lockVersion: number };
    settlement: {
      id: string;
      obligationId: string;
      attemptId: string;
      providerEventId: string;
    };
  }>(
    await service.reconcileCollection(reconcileInput, actor),
    'main settlement apply'
  );
  assert.equal(firstReconcile.kind, 'applied');
  const settlementId = firstReconcile.settlement.id;
  assert.equal(firstReconcile.settlement.obligationId, obligationId);
  assert.equal(firstReconcile.settlement.attemptId, attemptId);
  assert.equal(firstReconcile.settlement.providerEventId, providerEventId);
  assert.equal(firstReconcile.attempt.state, 'settled');
  assert.equal(firstReconcile.event.state, 'reconciled');

  const replayReconcile = requireOk<{
    kind: 'replay';
    settlement: { id: string };
  }>(
    await service.reconcileCollection(reconcileInput, actor),
    'main settlement replay'
  );
  assert.equal(replayReconcile.kind, 'replay');
  assert.equal(
    replayReconcile.settlement.id,
    settlementId,
    'original settlement identity is authoritative'
  );
  const replayOldRecord = requireOk<{
    kind: 'replay';
    event: { state: string };
  }>(
    await service.recordProviderEvent(eventInput, actor),
    'record receipt replay after reconciliation'
  );
  assert.equal(replayOldRecord.kind, 'replay');
  assert.equal(replayOldRecord.event.state, 'reconciled');

  const [obligationRow] = await queryRows<{
    readonly settled_minor: number;
    readonly refunded_minor: number;
    readonly state: string;
    readonly lock_version: number;
  }>(
    'SELECT settled_minor, refunded_minor, state, lock_version FROM payments_obligations WHERE id = ?',
    [obligationId]
  );
  assert.deepEqual(obligationRow, {
    settled_minor: 1000,
    refunded_minor: 0,
    state: 'settled',
    lock_version: 2
  });
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [attemptId]
    ),
    1
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE provider_event_id = ?',
      [providerEventId]
    ),
    1
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id IN (?, ?, ?, ?, ?)',
      [
        'main-obligation-request',
        'main-attempt-request',
        'main-attach-request',
        'main-event-request',
        'main-reconcile-request'
      ]
    ),
    5
  );

  const relatedAudits = await queryRows<{
    readonly entity_type: string;
    readonly entity_id: string;
    readonly previous_state: string | null;
    readonly next_state: string;
  }>(
    'SELECT entity_type, entity_id, previous_state, next_state FROM payments_transition_audits WHERE request_id IN (?, ?, ?, ?, ?) ORDER BY occurred_at, id',
    [
      'main-obligation-request',
      'main-attempt-request',
      'main-attach-request',
      'main-event-request',
      'main-reconcile-request'
    ]
  );
  assert.deepEqual(
    relatedAudits.map((row) => row.entity_type),
    [
      'payments_obligation',
      'payments_collection_attempt',
      'payments_collection_attempt',
      'payments_provider_event',
      'payments_collection_attempt'
    ]
  );
  assert.equal(relatedAudits[0]?.entity_id, obligationId);
  assert.equal(relatedAudits[1]?.entity_id, attemptId);
  assert.equal(relatedAudits[2]?.previous_state, 'created');
  assert.equal(relatedAudits[2]?.next_state, 'processing');
  assert.equal(relatedAudits[4]?.previous_state, 'processing');
  assert.equal(relatedAudits[4]?.next_state, 'settled');
  return { obligationId, attemptId, providerEventId, settlementId };
}

async function runSingleActiveAttemptSafety(): Promise<void> {
  const amountMinor = 1000;
  const obligation = requireOk<{
    kind: 'applied';
    obligation: { id: string; state: string };
  }>(
    await service.createObligation(
      {
        ownerReference: 'runtime-single-active-owner',
        kind: 'custom',
        amountMinor,
        currency: 'PLN',
        requestId: 'single-active-obligation-create',
        correlationId: 'single-active-correlation'
      },
      actor
    ),
    'single-active obligation'
  );
  assert.equal(obligation.obligation.state, 'open');
  const obligationId = obligation.obligation.id;
  const beginInputs = [
    {
      obligationId,
      providerKey: 'runtime-provider-a',
      idempotencyKey: 'single-active-key-a',
      amountMinor: 700,
      currency: 'PLN' as const,
      requestId: 'single-active-begin-a',
      correlationId: 'single-active-correlation'
    },
    {
      obligationId,
      providerKey: 'runtime-provider-b',
      idempotencyKey: 'single-active-key-b',
      amountMinor: 700,
      currency: 'PLN' as const,
      requestId: 'single-active-begin-b',
      correlationId: 'single-active-correlation'
    }
  ];
  const concurrentResults = await Promise.all(
    beginInputs.map((input) => service.beginCollection(input, actor))
  );
  const appliedIndexes = concurrentResults.flatMap((result, index) =>
    (result as ServiceResult).ok ? [index] : []
  );
  assert.equal(appliedIndexes.length, 1, 'one concurrent begin must apply');
  const winnerIndex = appliedIndexes[0]!;
  const loserIndex = winnerIndex === 0 ? 1 : 0;
  const winner = requireOk<{
    kind: 'applied';
    attempt: { id: string; state: string };
  }>(concurrentResults[winnerIndex], 'single-active concurrent winner');
  expectConflict(
    concurrentResults[loserIndex],
    'single-active concurrent loser'
  );
  assert.equal(winner.attempt.state, 'created');

  const replay = requireOk<{
    kind: 'replay';
    attempt: { id: string; state: string };
  }>(
    await service.beginCollection(beginInputs[winnerIndex]!, actor),
    'single-active exact begin replay'
  );
  assert.equal(replay.kind, 'replay');
  assert.equal(replay.attempt.id, winner.attempt.id);

  const attempts = await queryRows<{
    readonly id: string;
    readonly provider_key: string;
    readonly idempotency_key: string;
    readonly state: string;
  }>(
    'SELECT id, provider_key, idempotency_key, state FROM payments_collection_attempts WHERE obligation_id = ? ORDER BY id',
    [obligationId]
  );
  assert.equal(attempts.length, 1, 'one active begin persists one attempt');
  assert.equal(attempts[0]?.id, winner.attempt.id);
  assert.equal(attempts[0]?.state, 'created');
  assert.equal(
    await repository.findCollectionAttemptByIdempotency(
      beginInputs[loserIndex]!.providerKey,
      beginInputs[loserIndex]!.idempotencyKey
    ),
    null,
    'the conflicting provider key has no attempt to dispatch'
  );
  const dispatchResults = await Promise.all(
    attempts.map((attempt) =>
      repository.authorizeCollectionDispatch({
        attemptId: attempt.id,
        obligationId,
        providerKey: attempt.provider_key,
        idempotencyKey: attempt.idempotency_key
      })
    )
  );
  assert.deepEqual(dispatchResults, [true]);

  const providerAttemptReference = 'single-active-winner-provider-attempt';
  const attached = requireOk<{
    kind: 'applied';
    attempt: { state: string };
  }>(
    await service.attachProviderAttemptReference(
      {
        attemptId: winner.attempt.id,
        providerKey: beginInputs[winnerIndex]!.providerKey,
        providerAttemptReference,
        requestId: 'single-active-winner-attach',
        correlationId: 'single-active-correlation'
      },
      actor
    ),
    'single-active winner attachment'
  );
  assert.equal(attached.attempt.state, 'processing');
  const failedEvent = requireOk<{
    kind: 'applied';
    event: { id: string; state: string };
  }>(
    await service.recordProviderEvent(
      {
        providerKey: beginInputs[winnerIndex]!.providerKey,
        providerAttemptReference,
        providerEventReference: 'single-active-winner-event',
        eventKind: 'payment.result',
        payloadHash: 'a'.repeat(64),
        occurredAt: new Date('2026-08-28T10:02:00.000Z'),
        outcome: 'failed',
        amountMinor: beginInputs[winnerIndex]!.amountMinor,
        currency: 'PLN',
        requestId: 'single-active-winner-event-record',
        correlationId: 'single-active-correlation'
      },
      actor
    ),
    'single-active failure event'
  );
  const failed = requireOk<{
    kind: 'applied';
    outcome: 'failed';
    attempt: { state: string };
  }>(
    await service.reconcileCollection(
      {
        attemptId: winner.attempt.id,
        providerEventId: failedEvent.event.id,
        outcome: 'failed',
        amountMinor: beginInputs[winnerIndex]!.amountMinor,
        currency: 'PLN',
        requestId: 'single-active-winner-reconcile',
        correlationId: 'single-active-correlation'
      },
      actor
    ),
    'single-active failure reconciliation'
  );
  assert.equal(failed.attempt.state, 'failed');
  const terminalReplay = requireOk<{
    kind: 'replay';
    attempt: { id: string; state: string };
  }>(
    await service.beginCollection(beginInputs[winnerIndex]!, actor),
    'single-active terminal exact replay'
  );
  assert.equal(terminalReplay.kind, 'replay');
  assert.equal(terminalReplay.attempt.state, 'failed');

  const retry = requireOk<{
    kind: 'applied';
    attempt: { state: string };
  }>(
    await service.beginCollection(
      {
        obligationId,
        providerKey: 'runtime-provider-retry',
        idempotencyKey: 'single-active-terminal-retry',
        amountMinor,
        currency: 'PLN',
        requestId: 'single-active-terminal-retry-begin',
        correlationId: 'single-active-correlation'
      },
      actor
    ),
    'single-active retry after terminal attempt'
  );
  assert.equal(retry.kind, 'applied');
  assert.equal(retry.attempt.state, 'created');
}

async function runPartialSettlementDispatchGuard(): Promise<void> {
  const obligation = requireOk<{
    kind: 'applied';
    obligation: { id: string };
  }>(
    await service.createObligation(
      {
        ownerReference: 'runtime-dispatch-capacity-owner',
        kind: 'custom',
        amountMinor: 1000,
        currency: 'PLN',
        requestId: 'dispatch-capacity-obligation-create',
        correlationId: 'dispatch-capacity-correlation'
      },
      actor
    ),
    'dispatch capacity obligation'
  );
  const obligationId = obligation.obligation.id;
  const target = requireOk<{
    kind: 'applied';
    attempt: { id: string; state: string };
  }>(
    await service.beginCollection(
      {
        obligationId,
        providerKey: 'runtime-provider',
        idempotencyKey: 'dispatch-capacity-target',
        amountMinor: 1000,
        currency: 'PLN',
        requestId: 'dispatch-capacity-target-begin',
        correlationId: 'dispatch-capacity-correlation'
      },
      actor
    ),
    'dispatch capacity target attempt'
  );
  const targetDispatch = {
    attemptId: target.attempt.id,
    obligationId,
    providerKey: 'runtime-provider',
    idempotencyKey: 'dispatch-capacity-target'
  };
  assert.equal(
    await repository.authorizeCollectionDispatch(targetDispatch),
    true,
    'the full amount fits before partial settlement'
  );

  const partialAttempt = await insertHistoricalCollectionAttempt({
    obligationId,
    providerKey: 'runtime-legacy-provider',
    idempotencyKey: 'dispatch-capacity-partial-payment',
    amountMinor: 400,
    currency: 'PLN',
    requestId: 'dispatch-capacity-partial-begin',
    correlationId: 'dispatch-capacity-correlation'
  });
  const providerAttemptReference = 'dispatch-capacity-partial-provider-attempt';
  requireOk(
    await service.attachProviderAttemptReference(
      {
        attemptId: partialAttempt.id,
        providerKey: 'runtime-legacy-provider',
        providerAttemptReference,
        requestId: 'dispatch-capacity-partial-attach',
        correlationId: 'dispatch-capacity-correlation'
      },
      actor
    ),
    'dispatch capacity partial attempt attachment'
  );
  const event = requireOk<{
    kind: 'applied';
    event: { id: string };
  }>(
    await service.recordProviderEvent(
      {
        providerKey: 'runtime-legacy-provider',
        providerAttemptReference,
        providerEventReference: 'dispatch-capacity-partial-event',
        eventKind: 'payment.result',
        payloadHash: 'b'.repeat(64),
        occurredAt: new Date('2026-08-28T10:03:00.000Z'),
        outcome: 'settled',
        amountMinor: 400,
        currency: 'PLN',
        requestId: 'dispatch-capacity-partial-event-record',
        correlationId: 'dispatch-capacity-correlation'
      },
      actor
    ),
    'dispatch capacity partial settlement event'
  );
  const settlement = requireOk<{
    kind: 'applied';
    outcome: 'settled';
  }>(
    await service.reconcileCollection(
      {
        attemptId: partialAttempt.id,
        providerEventId: event.event.id,
        outcome: 'settled',
        amountMinor: 400,
        currency: 'PLN',
        providerSettlementReference: 'dispatch-capacity-partial-settlement',
        requestId: 'dispatch-capacity-partial-reconcile',
        correlationId: 'dispatch-capacity-correlation'
      },
      actor
    ),
    'dispatch capacity partial settlement'
  );
  assert.equal(settlement.kind, 'applied');
  const currentObligation = await repository.findObligation(obligationId);
  assert.ok(currentObligation);
  assert.equal(currentObligation.state, 'partially-settled');
  assert.equal(currentObligation.settledMinor, 400);
  assert.equal(
    await scalarCount(
      "SELECT COUNT(*) AS count FROM payments_collection_attempts WHERE obligation_id = ? AND state IN ('created', 'processing', 'authorized')",
      [obligationId]
    ),
    1,
    'the oversized target is the sole active attempt after settlement'
  );
  assert.equal(
    await repository.authorizeCollectionDispatch(targetDispatch),
    false,
    'partial settlement invalidates dispatch above the remaining 600'
  );
}

async function runSettledThenFailedOrdering(): Promise<void> {
  const amountMinor = 100;
  const obligation = requireOk<{
    kind: 'applied';
    obligation: { id: string; state: string };
  }>(
    await service.createObligation(
      {
        ownerReference: 'runtime-settled-then-failed-owner',
        kind: 'custom',
        amountMinor,
        currency: 'PLN',
        requestId: 'ordering-obligation-create',
        correlationId: 'ordering-correlation'
      },
      actor
    ),
    'settled-then-failed obligation'
  );
  assert.equal(obligation.obligation.state, 'open');
  const obligationId = obligation.obligation.id;

  const beginInput = (suffix: 'first' | 'second') => ({
    obligationId,
    providerKey: 'runtime-provider',
    idempotencyKey: `ordering-${suffix}-attempt-idempotency`,
    amountMinor,
    currency: 'PLN' as const,
    requestId: `ordering-${suffix}-attempt-begin`,
    correlationId: 'ordering-correlation'
  });
  const begin = async (suffix: 'first' | 'second') =>
    requireOk<{ kind: 'applied'; attempt: { id: string; state: string } }>(
      await service.beginCollection(beginInput(suffix), actor),
      `settled-then-failed ${suffix} attempt`
    );
  const first = await begin('first');
  // Preserve the settlement/failure ordering regression with a historical
  // parallel-attempt row, since current beginCollection forbids this state.
  const second = {
    attempt: {
      ...(await insertHistoricalCollectionAttempt(beginInput('second'))),
      state: 'created'
    }
  };
  assert.equal(first.attempt.state, 'created');
  assert.equal(second.attempt.state, 'created');
  assert.notEqual(first.attempt.id, second.attempt.id);

  const attach = async (suffix: 'first' | 'second', attemptId: string) =>
    requireOk<{
      kind: 'applied';
      attempt: { state: string; providerAttemptReference?: string };
    }>(
      await service.attachProviderAttemptReference(
        {
          attemptId,
          providerKey: 'runtime-provider',
          providerAttemptReference: `ordering-${suffix}-provider-attempt`,
          requestId: `ordering-${suffix}-attempt-attach`,
          correlationId: 'ordering-correlation'
        },
        actor
      ),
      `settled-then-failed ${suffix} provider attempt`
    );
  const firstAttached = await attach('first', first.attempt.id);
  const secondAttached = await attach('second', second.attempt.id);
  assert.equal(firstAttached.attempt.state, 'processing');
  assert.equal(secondAttached.attempt.state, 'processing');

  const recordEvent = async (
    suffix: 'first' | 'second',
    outcome: 'settled' | 'failed'
  ) =>
    requireOk<{ kind: 'applied'; event: { id: string; state: string } }>(
      await service.recordProviderEvent(
        {
          providerKey: 'runtime-provider',
          providerAttemptReference: `ordering-${suffix}-provider-attempt`,
          providerEventReference: `ordering-${suffix}-provider-event`,
          eventKind: 'payment.result',
          payloadHash: suffix === 'first' ? 'e'.repeat(64) : 'f'.repeat(64),
          occurredAt: new Date(
            suffix === 'first'
              ? '2026-08-28T11:30:00.000Z'
              : '2026-08-28T11:30:01.000Z'
          ),
          outcome,
          amountMinor,
          currency: 'PLN',
          requestId: `ordering-${suffix}-event-record`,
          correlationId: 'ordering-correlation'
        },
        actor
      ),
      `settled-then-failed ${suffix} provider event`
    );
  const firstEvent = await recordEvent('first', 'settled');
  const secondEvent = await recordEvent('second', 'failed');
  assert.equal(firstEvent.event.state, 'received');
  assert.equal(secondEvent.event.state, 'received');

  const firstReconcileInput = {
    attemptId: first.attempt.id,
    providerEventId: firstEvent.event.id,
    outcome: 'settled' as const,
    amountMinor,
    currency: 'PLN' as const,
    providerSettlementReference: 'ordering-settlement-reference',
    requestId: 'ordering-first-reconcile',
    correlationId: 'ordering-correlation'
  };
  const firstReconciled = requireOk<{
    kind: 'applied';
    outcome: 'settled';
    attempt: { state: string };
    event: { state: string };
    settlement: { id: string };
  }>(
    await service.reconcileCollection(firstReconcileInput, actor),
    'settled-then-failed first settlement'
  );
  assert.equal(firstReconciled.attempt.state, 'settled');
  assert.equal(firstReconciled.event.state, 'reconciled');

  const secondReconcileInput = {
    attemptId: second.attempt.id,
    providerEventId: secondEvent.event.id,
    outcome: 'failed' as const,
    amountMinor,
    currency: 'PLN' as const,
    requestId: 'ordering-second-reconcile',
    correlationId: 'ordering-correlation'
  };
  const secondFailed = requireOk<{
    kind: 'applied';
    outcome: 'failed';
    attempt: { state: string };
    event: { state: string };
  }>(
    await service.reconcileCollection(secondReconcileInput, actor),
    'settled-then-failed second failure'
  );
  assert.equal(secondFailed.attempt.state, 'failed');
  assert.equal(secondFailed.event.state, 'reconciled');
  const secondReplay = requireOk<{
    kind: 'replay';
    outcome: 'failed';
    attempt: { state: string };
    event: { state: string };
  }>(
    await service.reconcileCollection(secondReconcileInput, actor),
    'settled-then-failed second failure replay'
  );
  assert.equal(secondReplay.attempt.state, 'failed');
  assert.equal(secondReplay.event.state, 'reconciled');

  const [obligationRow] = await queryRows<{
    readonly settled_minor: number;
    readonly state: string;
    readonly lock_version: number;
  }>(
    'SELECT settled_minor, state, lock_version FROM payments_obligations WHERE id = ?',
    [obligationId]
  );
  assert.deepEqual(obligationRow, {
    settled_minor: amountMinor,
    state: 'settled',
    lock_version: 2
  });
  const attempts = await queryRows<{
    readonly id: string;
    readonly state: string;
    readonly lock_version: number;
  }>(
    'SELECT id, state, lock_version FROM payments_collection_attempts WHERE id IN (?, ?)',
    [first.attempt.id, second.attempt.id]
  );
  const attemptsById = new Map(attempts.map((row) => [row.id, row]));
  assert.deepEqual(attemptsById.get(first.attempt.id), {
    id: first.attempt.id,
    state: 'settled',
    lock_version: 3
  });
  assert.deepEqual(attemptsById.get(second.attempt.id), {
    id: second.attempt.id,
    state: 'failed',
    lock_version: 3
  });
  const events = await queryRows<{
    readonly id: string;
    readonly state: string;
    readonly lock_version: number;
  }>(
    'SELECT id, state, lock_version FROM payments_provider_events WHERE id IN (?, ?)',
    [firstEvent.event.id, secondEvent.event.id]
  );
  const eventsById = new Map(events.map((row) => [row.id, row]));
  assert.deepEqual(eventsById.get(firstEvent.event.id), {
    id: firstEvent.event.id,
    state: 'reconciled',
    lock_version: 2
  });
  assert.deepEqual(eventsById.get(secondEvent.event.id), {
    id: secondEvent.event.id,
    state: 'reconciled',
    lock_version: 2
  });
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE obligation_id = ?',
      [obligationId]
    ),
    1
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [second.attempt.id]
    ),
    0
  );

  const auditRows = await queryRows<{
    readonly request_id: string;
    readonly previous_state: string | null;
    readonly next_state: string;
  }>(
    'SELECT request_id, previous_state, next_state FROM payments_transition_audits WHERE request_id IN (?, ?, ?, ?, ?, ?, ?, ?, ?) ORDER BY occurred_at, id',
    [
      'ordering-obligation-create',
      'ordering-first-attempt-begin',
      'ordering-second-attempt-begin',
      'ordering-first-attempt-attach',
      'ordering-second-attempt-attach',
      'ordering-first-event-record',
      'ordering-second-event-record',
      'ordering-first-reconcile',
      'ordering-second-reconcile'
    ]
  );
  assert.deepEqual(auditRows, [
    {
      request_id: 'ordering-obligation-create',
      previous_state: null,
      next_state: 'open'
    },
    {
      request_id: 'ordering-first-attempt-begin',
      previous_state: null,
      next_state: 'created'
    },
    {
      request_id: 'ordering-second-attempt-begin',
      previous_state: null,
      next_state: 'created'
    },
    {
      request_id: 'ordering-first-attempt-attach',
      previous_state: 'created',
      next_state: 'processing'
    },
    {
      request_id: 'ordering-second-attempt-attach',
      previous_state: 'created',
      next_state: 'processing'
    },
    {
      request_id: 'ordering-first-event-record',
      previous_state: null,
      next_state: 'received'
    },
    {
      request_id: 'ordering-second-event-record',
      previous_state: null,
      next_state: 'received'
    },
    {
      request_id: 'ordering-first-reconcile',
      previous_state: 'processing',
      next_state: 'settled'
    },
    {
      request_id: 'ordering-second-reconcile',
      previous_state: 'processing',
      next_state: 'failed'
    }
  ]);
}

async function runCommitmentAndFailurePaths(): Promise<void> {
  const mismatchA = await createPaymentFixture('mismatch-a', 300, 'settled');
  const mismatchB = await createPaymentFixture('mismatch-b', 300, 'settled');
  const wrongAttemptResult = await service.reconcileCollection(
    {
      attemptId: mismatchA.attemptId,
      providerEventId: mismatchB.providerEventId,
      outcome: 'settled',
      amountMinor: 300,
      currency: 'PLN',
      providerSettlementReference: 'mismatch-settlement',
      requestId: 'mismatch-wrong-attempt',
      correlationId: 'mismatch-correlation'
    },
    actor
  );
  expectConflict(
    wrongAttemptResult,
    'commitment mismatch must not settle another attempt'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [mismatchA.attemptId]
    ),
    0
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE provider_event_id = ?',
      [mismatchB.providerEventId]
    ),
    0
  );

  const failed = await createPaymentFixture('failed', 200, 'failed');
  const failedResult = requireOk<{
    kind: 'applied';
    outcome: 'failed';
    attempt: { state: string };
    event: { state: string };
  }>(
    await service.reconcileCollection(
      {
        attemptId: failed.attemptId,
        providerEventId: failed.providerEventId,
        outcome: 'failed',
        amountMinor: failed.amountMinor,
        currency: 'PLN',
        requestId: 'failed-reconcile-request',
        correlationId: 'failed-correlation'
      },
      actor
    ),
    'failed reconciliation'
  );
  assert.equal(failedResult.kind, 'applied');
  assert.equal(failedResult.outcome, 'failed');
  assert.equal(failedResult.attempt.state, 'failed');
  assert.equal(failedResult.event.state, 'reconciled');
  const failedReplay = requireOk<{ kind: 'replay'; outcome: 'failed' }>(
    await service.reconcileCollection(
      {
        attemptId: failed.attemptId,
        providerEventId: failed.providerEventId,
        outcome: 'failed',
        amountMinor: failed.amountMinor,
        currency: 'PLN',
        requestId: 'failed-reconcile-request',
        correlationId: 'failed-correlation'
      },
      actor
    ),
    'failed reconciliation replay'
  );
  assert.equal(failedReplay.kind, 'replay');
  expectConflict(
    await service.reconcileCollection(
      {
        attemptId: failed.attemptId,
        providerEventId: failed.providerEventId,
        outcome: 'settled',
        amountMinor: failed.amountMinor,
        currency: 'PLN',
        providerSettlementReference: 'should-not-settle',
        requestId: 'failed-reconcile-request',
        correlationId: 'failed-correlation'
      },
      actor
    ),
    'failed reconciliation changed evidence'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [failed.attemptId]
    ),
    0
  );
  const [failedObligation] = await queryRows<{
    readonly settled_minor: number;
    readonly refunded_minor: number;
    readonly state: string;
  }>(
    'SELECT settled_minor, refunded_minor, state FROM payments_obligations WHERE id = ?',
    [failed.obligationId]
  );
  assert.deepEqual(failedObligation, {
    settled_minor: 0,
    refunded_minor: 0,
    state: 'open'
  });

  await runSingleActiveAttemptSafety();
  await runPartialSettlementDispatchGuard();
  await runSettledThenFailedOrdering();

  const rejected = await createPaymentFixture('rejected', 150, 'failed');
  const rejectInput = {
    providerEventId: rejected.providerEventId,
    rejectionCode: 'unsupported-event-kind' as const,
    requestId: 'rejected-event-request',
    correlationId: 'rejected-correlation'
  };
  const rejectApply = requireOk<{
    kind: 'applied';
    event: { state: string; rejectionCode?: string; reconciledAt?: Date };
  }>(
    await service.rejectProviderEvent(rejectInput, actor),
    'provider event rejection apply'
  );
  assert.equal(rejectApply.kind, 'applied');
  assert.equal(rejectApply.event.state, 'rejected');
  assert.equal(rejectApply.event.rejectionCode, 'unsupported-event-kind');
  assert.ok(rejectApply.event.reconciledAt instanceof Date);
  const rejectReplay = requireOk<{ kind: 'replay'; event: { state: string } }>(
    await service.rejectProviderEvent(rejectInput, actor),
    'provider event rejection replay'
  );
  assert.equal(rejectReplay.kind, 'replay');
  expectConflict(
    await service.rejectProviderEvent(
      { ...rejectInput, rejectionCode: 'unknown-attempt' },
      actor
    ),
    'provider event rejection changed code'
  );
  expectConflict(
    await service.reconcileCollection(
      {
        attemptId: rejected.attemptId,
        providerEventId: rejected.providerEventId,
        outcome: 'failed',
        amountMinor: rejected.amountMinor,
        currency: 'PLN',
        requestId: 'rejected-event-reconcile',
        correlationId: 'rejected-correlation'
      },
      actor
    ),
    'rejected provider event cannot reconcile'
  );
  const [rejectedRow] = await queryRows<{
    readonly state: string;
    readonly rejection_code: string;
    readonly lock_version: number;
  }>(
    'SELECT state, rejection_code, lock_version FROM payments_provider_events WHERE id = ?',
    [rejected.providerEventId]
  );
  assert.deepEqual(rejectedRow, {
    state: 'rejected',
    rejection_code: 'unsupported-event-kind',
    lock_version: 2
  });
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id = ?',
      [rejectInput.requestId]
    ),
    1
  );
}

async function runRefundAndDisputePaths(core: {
  readonly settlementId: string;
}): Promise<void> {
  const firstRefundInput = {
    settlementId: core.settlementId,
    amountMinor: 400,
    currency: 'PLN' as const,
    requestId: 'refund-first-request',
    correlationId: 'refund-correlation'
  };
  const firstRefund = requireOk<{
    kind: 'applied';
    refund: { id: string; providerKey: string; state: string };
  }>(await service.requestRefund(firstRefundInput, actor), 'refund apply');
  assert.equal(firstRefund.kind, 'applied');
  assert.equal(firstRefund.refund.providerKey, 'runtime-provider');
  assert.equal(firstRefund.refund.state, 'requested');
  const firstRefundReplay = requireOk<{
    kind: 'replay';
    refund: { id: string };
  }>(await service.requestRefund(firstRefundInput, actor), 'refund replay');
  assert.equal(firstRefundReplay.kind, 'replay');
  assert.equal(firstRefundReplay.refund.id, firstRefund.refund.id);
  expectConflict(
    await service.requestRefund(
      { ...firstRefundInput, amountMinor: 401 },
      actor
    ),
    'refund changed evidence'
  );
  const secondRefund = requireOk<{
    kind: 'applied';
    refund: { providerRefundReference?: string };
  }>(
    await service.requestRefund(
      {
        settlementId: core.settlementId,
        amountMinor: 1,
        currency: 'PLN',
        providerRefundReference: 'runtime-refund-2',
        requestId: 'refund-second-request',
        correlationId: 'refund-correlation'
      },
      actor
    ),
    'second refund apply'
  );
  assert.equal(secondRefund.kind, 'applied');
  assert.equal(secondRefund.refund.providerRefundReference, 'runtime-refund-2');
  expectConflict(
    await service.requestRefund(
      {
        settlementId: core.settlementId,
        amountMinor: 1,
        currency: 'PLN',
        providerRefundReference: 'runtime-refund-2',
        requestId: 'refund-provider-collision',
        correlationId: 'refund-correlation'
      },
      actor
    ),
    'refund provider reference collision'
  );
  const finalRefund = requireOk<{ kind: 'applied' }>(
    await service.requestRefund(
      {
        settlementId: core.settlementId,
        amountMinor: 599,
        currency: 'PLN',
        providerRefundReference: 'runtime-refund-3',
        requestId: 'refund-final-request',
        correlationId: 'refund-correlation'
      },
      actor
    ),
    'final refund apply'
  );
  assert.equal(finalRefund.kind, 'applied');
  const capResult = await service.requestRefund(
    {
      settlementId: core.settlementId,
      amountMinor: 1,
      currency: 'PLN',
      providerRefundReference: 'runtime-refund-cap',
      requestId: 'refund-cap-request',
      correlationId: 'refund-correlation'
    },
    actor
  );
  expectConflict(capResult, 'refund cumulative cap');
  const [refundObligation] = await queryRows<{
    readonly refunded_minor: number;
  }>(
    'SELECT o.refunded_minor FROM payments_obligations AS o JOIN payments_settlements AS s ON s.obligation_id = o.id WHERE s.id = ?',
    [core.settlementId]
  );
  assert.equal(
    refundObligation?.refunded_minor,
    0,
    'refund requests must not mutate obligation refunded_minor'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_refunds WHERE settlement_id = ?',
      [core.settlementId]
    ),
    3
  );

  const disputeOpenInput = {
    settlementId: core.settlementId,
    providerKey: 'runtime-provider',
    providerDisputeReference: 'runtime-dispute-1',
    amountMinor: 500,
    currency: 'PLN' as const,
    state: 'open' as const,
    requestId: 'dispute-open-request',
    correlationId: 'dispute-correlation'
  };
  const disputeOpen = requireOk<{
    kind: 'applied';
    dispute: { id: string; state: string };
  }>(
    await service.recordDispute(disputeOpenInput, actor),
    'dispute open apply'
  );
  assert.equal(disputeOpen.kind, 'applied');
  assert.equal(disputeOpen.dispute.state, 'open');
  const disputeId = disputeOpen.dispute.id;
  const disputeOpenReplayAfterTerminal = async () =>
    requireOk<{ kind: 'replay'; dispute: { id: string; state: string } }>(
      await service.recordDispute(disputeOpenInput, actor),
      'dispute open replay after terminal transition'
    );
  const terminal = requireOk<{
    kind: 'applied';
    dispute: { id: string; state: string };
  }>(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        state: 'lost',
        requestId: 'dispute-terminal-request'
      },
      actor
    ),
    'dispute terminal transition'
  );
  assert.equal(terminal.kind, 'applied');
  assert.equal(
    terminal.dispute.id,
    disputeId,
    'terminal transition must reuse stable dispute ID'
  );
  assert.equal(terminal.dispute.state, 'lost');
  const oldOpenReplay = await disputeOpenReplayAfterTerminal();
  assert.equal(oldOpenReplay.kind, 'replay');
  assert.equal(oldOpenReplay.dispute.id, disputeId);
  assert.equal(oldOpenReplay.dispute.state, 'lost');
  const terminalReplay = requireOk<{
    kind: 'replay';
    dispute: { id: string; state: string };
  }>(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        state: 'lost',
        requestId: 'dispute-terminal-request'
      },
      actor
    ),
    'dispute terminal replay'
  );
  assert.equal(terminalReplay.kind, 'replay');
  expectConflict(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        state: 'won',
        requestId: 'dispute-second-terminal'
      },
      actor
    ),
    'illegal second dispute terminal transition'
  );
  expectConflict(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        providerKey: 'other-provider',
        requestId: 'dispute-provider-mismatch'
      },
      actor
    ),
    'dispute provider mismatch'
  );
  expectConflict(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        currency: 'EUR',
        requestId: 'dispute-currency-mismatch'
      },
      actor
    ),
    'dispute currency mismatch'
  );
  expectConflict(
    await service.recordDispute(
      {
        ...disputeOpenInput,
        amountMinor: 1001,
        requestId: 'dispute-amount-mismatch'
      },
      actor
    ),
    'dispute amount mismatch'
  );
  const [disputeRow] = await queryRows<{
    readonly id: string;
    readonly state: string;
    readonly lock_version: number;
  }>(
    'SELECT id, state, lock_version FROM payments_disputes WHERE provider_key = ? AND provider_dispute_reference = ?',
    ['runtime-provider', 'runtime-dispute-1']
  );
  assert.deepEqual(disputeRow, {
    id: disputeId,
    state: 'lost',
    lock_version: 2
  });
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_disputes WHERE settlement_id = ?',
      [core.settlementId]
    ),
    1
  );
}

async function runConcurrencyPaths(core: {
  readonly settlementId: string;
}): Promise<void> {
  const createInput = {
    ownerReference: 'runtime-concurrent-owner',
    kind: 'custom' as const,
    amountMinor: 100,
    currency: 'PLN' as const,
    requestId: 'concurrent-create-request',
    correlationId: 'concurrent-correlation'
  };
  const createResults = await Promise.all([
    service.createObligation(createInput, actor),
    service.createObligation(createInput, actor)
  ]);
  const createKinds = createResults.map((result) => {
    const value = result as ServiceResult;
    return value.ok ? (value.data as { kind: string }).kind : value.code;
  });
  assert.equal(
    createKinds.filter((kind) => kind === 'applied').length,
    1,
    'concurrent create has one apply'
  );
  assert.equal(
    createKinds.filter((kind) => kind === 'replay').length,
    1,
    'concurrent create has one replay'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id = ?',
      [createInput.requestId]
    ),
    1
  );
  const [concurrentObligation] = await queryRows<{ readonly id: string }>(
    'SELECT id FROM payments_obligations WHERE owner_reference = ?',
    [createInput.ownerReference]
  );
  assert.ok(concurrentObligation?.id);

  const eventInput = {
    providerKey: 'runtime-provider',
    providerAttemptReference: 'concurrent-event-attempt',
    providerEventReference: 'concurrent-event-identity',
    eventKind: 'payment.result',
    payloadHash: 'd'.repeat(64),
    occurredAt: new Date('2026-08-28T11:00:00.999Z'),
    outcome: 'failed' as const,
    amountMinor: 1,
    currency: 'PLN' as const,
    correlationId: 'concurrent-event-correlation'
  };
  const eventResults = await Promise.all([
    service.recordProviderEvent(
      { ...eventInput, requestId: 'concurrent-event-request-a' },
      actor
    ),
    service.recordProviderEvent(
      { ...eventInput, requestId: 'concurrent-event-request-b' },
      actor
    )
  ]);
  const appliedEventResults = eventResults.filter(
    (result) =>
      (result as ServiceResult).ok &&
      ((result as ServiceResult).data as { kind: string }).kind === 'applied'
  );
  assert.equal(
    appliedEventResults.length,
    1,
    'concurrent event identity has one apply'
  );
  for (const result of eventResults) {
    const value = result as ServiceResult;
    if (value.ok)
      assert.notEqual(
        (value.data as { kind: string }).kind,
        'replay',
        'identity race must not falsely replay'
      );
    else
      assert.ok(
        value.code === 'conflict' || value.code === 'unavailable',
        'identity race must be safe'
      );
  }
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_key = ? AND provider_event_reference = ?',
      [eventInput.providerKey, eventInput.providerEventReference]
    ),
    1
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id IN (?, ?)',
      ['concurrent-event-request-a', 'concurrent-event-request-b']
    ),
    1
  );

  const reconciliation = await createPaymentFixture(
    'concurrent-reconcile',
    80,
    'settled'
  );
  const reconcileInput = {
    attemptId: reconciliation.attemptId,
    providerEventId: reconciliation.providerEventId,
    outcome: 'settled' as const,
    amountMinor: 80,
    currency: 'PLN' as const,
    providerSettlementReference: 'concurrent-settlement',
    requestId: 'concurrent-reconcile-request',
    correlationId: 'concurrent-reconcile-correlation'
  };
  const reconcileResults = await Promise.all([
    service.reconcileCollection(reconcileInput, actor),
    service.reconcileCollection(reconcileInput, actor)
  ]);
  const reconcileKinds = reconcileResults.map((result) => {
    const value = result as ServiceResult;
    return value.ok ? (value.data as { kind: string }).kind : value.code;
  });
  assert.equal(
    reconcileKinds.filter((kind) => kind === 'applied').length,
    1,
    'concurrent reconcile has one apply'
  );
  assert.equal(
    reconcileKinds.filter((kind) => kind === 'replay').length,
    1,
    'concurrent reconcile has one replay'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [reconciliation.attemptId]
    ),
    1
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id = ?',
      [reconcileInput.requestId]
    ),
    1
  );

  const beforeRefunds = await scalarCount(
    'SELECT COUNT(*) AS count FROM payments_refunds'
  );
  const refundResults = await Promise.all([
    service.requestRefund(
      {
        settlementId: core.settlementId,
        amountMinor: 1,
        currency: 'PLN',
        providerRefundReference: 'concurrent-refund-a',
        requestId: 'concurrent-refund-a',
        correlationId: 'concurrent-refund-correlation'
      },
      actor
    ),
    service.requestRefund(
      {
        settlementId: core.settlementId,
        amountMinor: 1,
        currency: 'PLN',
        providerRefundReference: 'concurrent-refund-b',
        requestId: 'concurrent-refund-b',
        correlationId: 'concurrent-refund-correlation'
      },
      actor
    )
  ]);
  for (const result of refundResults)
    expectSafeFailure(result, 'refund cap race safety');
  assert.equal(
    await scalarCount('SELECT COUNT(*) AS count FROM payments_refunds'),
    beforeRefunds
  );
}

async function runObligationCancellationPaths(): Promise<void> {
  type CancellationFixture = {
    readonly id: string;
    readonly ownerReference: string;
    readonly lockVersion: number;
  };
  type ObligationRow = {
    readonly id: string;
    readonly owner_reference: string;
    readonly kind: string;
    readonly amount_minor: number;
    readonly currency: string;
    readonly settled_minor: number;
    readonly refunded_minor: number;
    readonly state: string;
    readonly due_at: unknown;
    readonly expires_at: unknown;
    readonly lock_version: number;
    readonly created_at: unknown;
    readonly updated_at: unknown;
  };
  const action = 'payments.obligation.cancel';
  const response = (value: unknown, label: string): ServiceResult => {
    if (
      !value ||
      typeof value !== 'object' ||
      !('ok' in value) ||
      typeof value.ok !== 'boolean'
    ) {
      throw new Error(label + ': service returned an invalid result.');
    }
    return value as ServiceResult;
  };
  const expectFailure = (
    value: unknown,
    status: number,
    code: string,
    label: string
  ): void => {
    const result = response(value, label);
    assert.equal(result.ok, false, label);
    assert.equal(result.status, status, label);
    assert.equal(result.code, code, label);
  };
  const cancellationAuditCount = async (): Promise<number> =>
    scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE action = ?',
      [action]
    );
  const cancellationAuditCountForRequests = async (
    requestIds: readonly string[]
  ): Promise<number> =>
    scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE action = ? AND request_id IN (' +
        requestIds.map(() => '?').join(', ') +
        ')',
      [action, ...requestIds]
    );
  const createCancellationFixture = async (
    prefix: string,
    amountMinor = 1000
  ): Promise<CancellationFixture> => {
    const ownerReference = 'runtime-' + prefix;
    const created = requireOk<{
      kind: 'applied';
      obligation: {
        id: string;
        ownerReference: string;
        state: string;
        lockVersion: number;
      };
    }>(
      await service.createObligation(
        {
          ownerReference,
          kind: 'deposit',
          amountMinor,
          currency: 'PLN',
          requestId: prefix + '-obligation-create',
          correlationId: prefix + '-correlation'
        },
        actor
      ),
      prefix + ' obligation create'
    );
    assert.equal(created.kind, 'applied');
    assert.equal(created.obligation.ownerReference, ownerReference);
    assert.equal(created.obligation.state, 'open');
    assert.equal(created.obligation.lockVersion, 1);
    return {
      id: created.obligation.id,
      ownerReference,
      lockVersion: created.obligation.lockVersion
    };
  };
  const beginAttempt = async (
    prefix: string,
    obligationId: string,
    amountMinor: number
  ): Promise<{ readonly id: string; readonly state: string }> => {
    const begun = requireOk<{
      kind: 'applied';
      attempt: { id: string; state: string };
    }>(
      await service.beginCollection(
        {
          obligationId,
          providerKey: 'runtime-provider',
          idempotencyKey: prefix + '-attempt-idempotency',
          amountMinor,
          currency: 'PLN',
          requestId: prefix + '-attempt-begin',
          correlationId: prefix + '-correlation'
        },
        actor
      ),
      prefix + ' collection begin'
    );
    assert.equal(begun.kind, 'applied');
    return begun.attempt;
  };
  const settleAttempt = async (
    prefix: string,
    obligationId: string,
    amountMinor: number
  ): Promise<{
    readonly attemptId: string;
    readonly providerEventId: string;
    readonly settlementId: string;
    readonly reconcileInput: {
      readonly attemptId: string;
      readonly providerEventId: string;
      readonly outcome: 'settled';
      readonly amountMinor: number;
      readonly currency: 'PLN';
      readonly providerSettlementReference: string;
      readonly requestId: string;
      readonly correlationId: string;
    };
  }> => {
    const attempt = await beginAttempt(prefix, obligationId, amountMinor);
    const providerAttemptReference = prefix + '-provider-attempt';
    const attached = requireOk<{
      kind: 'applied';
      attempt: { id: string; state: string; providerAttemptReference?: string };
    }>(
      await service.attachProviderAttemptReference(
        {
          attemptId: attempt.id,
          providerKey: 'runtime-provider',
          providerAttemptReference,
          requestId: prefix + '-attempt-attach',
          correlationId: prefix + '-correlation'
        },
        actor
      ),
      prefix + ' provider attempt attachment'
    );
    assert.equal(attached.kind, 'applied');
    assert.equal(attached.attempt.state, 'processing');
    const event = requireOk<{
      kind: 'applied';
      event: { id: string };
    }>(
      await service.recordProviderEvent(
        {
          providerKey: 'runtime-provider',
          providerAttemptReference,
          providerEventReference: prefix + '-provider-event',
          eventKind: 'payment.result',
          payloadHash: 'e'.repeat(64),
          occurredAt: new Date('2026-08-28T12:34:56.789Z'),
          outcome: 'settled',
          amountMinor,
          currency: 'PLN',
          requestId: prefix + '-event-record',
          correlationId: prefix + '-correlation'
        },
        actor
      ),
      prefix + ' provider event'
    );
    assert.equal(event.kind, 'applied');
    const reconcileInput = {
      attemptId: attempt.id,
      providerEventId: event.event.id,
      outcome: 'settled' as const,
      amountMinor,
      currency: 'PLN' as const,
      providerSettlementReference: prefix + '-settlement-reference',
      requestId: prefix + '-attempt-reconcile',
      correlationId: prefix + '-correlation'
    };
    const reconciled = requireOk<{
      kind: 'applied';
      attempt: { state: string };
      event: { state: string };
      settlement: { id: string };
    }>(
      await service.reconcileCollection(reconcileInput, actor),
      prefix + ' settlement reconciliation'
    );
    assert.equal(reconciled.kind, 'applied');
    assert.equal(reconciled.attempt.state, 'settled');
    assert.equal(reconciled.event.state, 'reconciled');
    return {
      attemptId: attempt.id,
      providerEventId: event.event.id,
      settlementId: reconciled.settlement.id,
      reconcileInput
    };
  };
  const readObligationRow = async (id: string): Promise<ObligationRow> => {
    const [row] = await queryRows<ObligationRow>(
      'SELECT id, owner_reference, kind, amount_minor, currency, settled_minor, refunded_minor, state, due_at, expires_at, lock_version, created_at, updated_at FROM payments_obligations WHERE id = ?',
      [id]
    );
    assert.ok(row, 'obligation row must exist');
    return row;
  };
  const unchangedObligationFields = (row: ObligationRow) => ({
    id: row.id,
    owner_reference: row.owner_reference,
    kind: row.kind,
    amount_minor: row.amount_minor,
    currency: row.currency,
    settled_minor: row.settled_minor,
    refunded_minor: row.refunded_minor,
    due_at: row.due_at,
    expires_at: row.expires_at,
    created_at: row.created_at
  });
  const cancellationInput = (fixture: CancellationFixture, prefix: string) => ({
    obligationId: fixture.id,
    ownerReference: fixture.ownerReference,
    lockVersion: fixture.lockVersion,
    requestId: prefix + '-cancel',
    correlationId: prefix + '-correlation'
  });

  const fresh = await createCancellationFixture('cancel-fresh');
  const portFixture = await createCancellationFixture('cancel-port');
  const port = createPaymentsObligationCancellationProvider({
    service,
    systemActorId: actor.systemActorId
  });
  const portRequest = {
    obligationId: portFixture.id,
    ownerReference: portFixture.ownerReference,
    lockVersion: portFixture.lockVersion,
    idempotencyKey: 'cancel-port-request',
    correlationId: 'cancel-port-correlation'
  };
  const portAuditsBefore = await cancellationAuditCount();
  const portResult = await port.cancelObligation(portRequest);
  assert.deepEqual(portResult, {
    ok: true,
    outcome: 'cancelled',
    proof: {
      ...portRequest,
      proofVersion: 'payment-obligation-cancellation-proof-v1',
      state: 'cancelled',
      cancelledLockVersion: portRequest.lockVersion + 1
    }
  });
  const portRow = await readObligationRow(portFixture.id);
  assert.deepEqual(await port.cancelObligation(portRequest), {
    ...portResult,
    outcome: 'replayed'
  });
  assert.deepEqual(
    await port.cancelObligation({
      ...portRequest,
      correlationId: 'changed-port-correlation'
    }),
    {
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'changed-port-correlation'
      }
    }
  );
  assert.deepEqual(await readObligationRow(portFixture.id), portRow);
  assert.equal(await cancellationAuditCount(), portAuditsBefore + 1);
  const freshInput = cancellationInput(fresh, 'cancel-fresh');
  const cancelAuditsBeforeFresh = await cancellationAuditCount();
  const freshResult = await service.cancelObligation(freshInput, actor);
  assert.equal(response(freshResult, 'fresh cancel').status, 200);
  const freshData = requireOk<{
    kind: 'applied';
    obligation: {
      id: string;
      ownerReference: string;
      amountMinor: number;
      settledMinor: number;
      refundedMinor: number;
      state: string;
      lockVersion: number;
    };
  }>(freshResult, 'fresh cancellation apply');
  assert.equal(freshData.kind, 'applied');
  assert.equal(freshData.obligation.id, fresh.id);
  assert.equal(freshData.obligation.ownerReference, fresh.ownerReference);
  assert.equal(freshData.obligation.amountMinor, 1000);
  assert.equal(freshData.obligation.settledMinor, 0);
  assert.equal(freshData.obligation.refundedMinor, 0);
  assert.equal(freshData.obligation.state, 'cancelled');
  assert.equal(freshData.obligation.lockVersion, fresh.lockVersion + 1);
  assert.equal(await cancellationAuditCount(), cancelAuditsBeforeFresh + 1);
  const freshAudit = (
    await queryRows<{
      readonly action: string;
      readonly request_id: string;
      readonly entity_type: string;
      readonly entity_id: string;
      readonly previous_state: string | null;
      readonly next_state: string;
      readonly correlation_id: string;
    }>(
      'SELECT action, request_id, entity_type, entity_id, previous_state, next_state, correlation_id FROM payments_transition_audits WHERE request_id = ?',
      [freshInput.requestId]
    )
  )[0];
  assert.deepEqual(freshAudit, {
    action,
    request_id: freshInput.requestId,
    entity_type: 'payments_obligation',
    entity_id: fresh.id,
    previous_state: 'open',
    next_state: 'cancelled',
    correlation_id: freshInput.correlationId
  });
  const freshReplay = await service.cancelObligation(freshInput, actor);
  assert.equal(response(freshReplay, 'fresh cancel replay').status, 200);
  assert.equal(
    requireOk<{
      kind: string;
      obligation: { id: string; state: string; lockVersion: number };
    }>(freshReplay, 'fresh cancellation replay').kind,
    'replay'
  );
  assert.equal(await cancellationAuditCount(), cancelAuditsBeforeFresh + 1);
  expectConflict(
    await service.cancelObligation(
      { ...freshInput, ownerReference: fresh.ownerReference + '-changed' },
      actor
    ),
    'cancellation replay changed owner'
  );
  expectConflict(
    await service.cancelObligation(
      { ...freshInput, lockVersion: fresh.lockVersion + 1 },
      actor
    ),
    'cancellation replay changed version'
  );
  expectConflict(
    await service.cancelObligation(
      { ...freshInput, correlationId: freshInput.correlationId + '-changed' },
      actor
    ),
    'cancellation replay changed correlation'
  );
  expectConflict(
    await service.cancelObligation(freshInput, {
      surface: 'system',
      systemActorId: 'payments-runtime-other-actor'
    }),
    'cancellation replay changed actor'
  );
  assert.equal(await cancellationAuditCount(), cancelAuditsBeforeFresh + 1);
  expectConflict(
    await service.beginCollection(
      {
        obligationId: fresh.id,
        providerKey: 'runtime-provider',
        idempotencyKey: 'cancel-fresh-after-cancel',
        amountMinor: 100,
        currency: 'PLN',
        requestId: 'cancel-fresh-attempt-after-cancel',
        correlationId: 'cancel-fresh-after-cancel'
      },
      actor
    ),
    'cancelled obligation rejects a new collection'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_collection_attempts WHERE obligation_id = ?',
      [fresh.id]
    ),
    0
  );

  const stale = await createCancellationFixture('cancel-stale');
  const staleAuditsBefore = await cancellationAuditCount();
  expectChangedElsewhere(
    await service.cancelObligation(
      {
        ...cancellationInput(stale, 'cancel-stale'),
        lockVersion: stale.lockVersion + 1
      },
      actor
    ),
    'stale cancellation version'
  );
  // The port's vocabulary has no stale-version code: a stale lock stays a
  // non-retryable conflict there, never the retryable `unavailable`.
  assert.deepEqual(
    await port.cancelObligation({
      obligationId: stale.id,
      ownerReference: stale.ownerReference,
      lockVersion: stale.lockVersion + 1,
      idempotencyKey: 'cancel-stale-port-request',
      correlationId: 'cancel-stale-port-correlation'
    }),
    {
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: 'cancel-stale-port-correlation'
      }
    }
  );
  const missingId = '00000000-0000-4000-8000-ffffffffffff';
  const missingResult = await service.cancelObligation(
    {
      obligationId: missingId,
      ownerReference: 'runtime-cancel-missing',
      lockVersion: 1,
      requestId: 'cancel-missing-request',
      correlationId: 'cancel-missing-correlation'
    },
    actor
  );
  expectFailure(missingResult, 404, 'not-found', 'missing cancellation target');

  const wrongOwner = await createCancellationFixture('cancel-wrong-owner');
  expectConflict(
    await service.cancelObligation(
      {
        ...cancellationInput(wrongOwner, 'cancel-wrong-owner'),
        ownerReference: wrongOwner.ownerReference + '-wrong'
      },
      actor
    ),
    'wrong-owner cancellation'
  );
  const fullySettled = await createCancellationFixture(
    'cancel-fully-settled',
    600
  );
  const fullPayment = await settleAttempt(
    'cancel-fully-settled',
    fullySettled.id,
    600
  );
  const fullRow = await readObligationRow(fullySettled.id);
  assert.equal(fullRow.state, 'settled');
  assert.equal(fullRow.lock_version, fullySettled.lockVersion + 1);
  expectConflict(
    await service.cancelObligation(
      {
        ...cancellationInput(fullySettled, 'cancel-fully-settled'),
        lockVersion: fullRow.lock_version
      },
      actor
    ),
    'fully-settled obligation cancellation'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [fullPayment.attemptId]
    ),
    1
  );
  assert.equal(await cancellationAuditCount(), staleAuditsBefore);

  const createdPending = await createCancellationFixture(
    'cancel-created-pending'
  );
  const createdAttempt = await beginAttempt(
    'cancel-created-pending',
    createdPending.id,
    100
  );
  assert.equal(createdAttempt.state, 'created');
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_collection_attempts WHERE id = ? AND provider_attempt_reference IS NULL',
      [createdAttempt.id]
    ),
    1
  );
  const processingPending = await createCancellationFixture(
    'cancel-processing-pending'
  );
  const processingAttempt = await beginAttempt(
    'cancel-processing-pending',
    processingPending.id,
    100
  );
  const processingAttach = requireOk<{
    kind: 'applied';
    attempt: { state: string };
  }>(
    await service.attachProviderAttemptReference(
      {
        attemptId: processingAttempt.id,
        providerKey: 'runtime-provider',
        providerAttemptReference: 'cancel-processing-pending-provider-attempt',
        requestId: 'cancel-processing-pending-attach',
        correlationId: 'cancel-processing-pending-correlation'
      },
      actor
    ),
    'processing pending attempt attachment'
  );
  assert.equal(processingAttach.attempt.state, 'processing');
  const pendingAuditsBefore = await cancellationAuditCount();
  expectConflict(
    await service.cancelObligation(
      cancellationInput(createdPending, 'cancel-created-pending'),
      actor
    ),
    'created attempt blocks cancellation without provider reference'
  );
  expectConflict(
    await service.cancelObligation(
      cancellationInput(processingPending, 'cancel-processing-pending'),
      actor
    ),
    'processing attempt blocks cancellation'
  );
  await pool.query(
    "UPDATE payments_collection_attempts SET state = 'authorized' WHERE id = ?",
    [processingAttempt.id]
  );
  assert.equal(
    (
      await queryRows<{ readonly state: string }>(
        'SELECT state FROM payments_collection_attempts WHERE id = ?',
        [processingAttempt.id]
      )
    )[0]?.state,
    'authorized'
  );
  expectConflict(
    await service.cancelObligation(
      cancellationInput(processingPending, 'cancel-authorized-pending'),
      actor
    ),
    'authorized attempt blocks cancellation'
  );
  assert.equal(await cancellationAuditCount(), pendingAuditsBefore);

  const partial = await createCancellationFixture('cancel-partial', 1000);
  const partialPayment = await settleAttempt('cancel-partial', partial.id, 400);
  const partialObligation = await repository.findObligation(partial.id);
  assert.ok(partialObligation);
  assert.equal(partialObligation.state, 'partially-settled');
  assert.equal(partialObligation.lockVersion, partial.lockVersion + 1);
  const refund = requireOk<{
    kind: 'applied';
    refund: {
      id: string;
      settlementId: string;
      amountMinor: number;
      state: string;
    };
  }>(
    await service.requestRefund(
      {
        settlementId: partialPayment.settlementId,
        amountMinor: 100,
        currency: 'PLN',
        requestId: 'cancel-partial-refund',
        correlationId: 'cancel-partial-correlation'
      },
      actor
    ),
    'partial settlement refund history'
  );
  assert.equal(refund.kind, 'applied');
  assert.equal(refund.refund.settlementId, partialPayment.settlementId);
  assert.equal(refund.refund.amountMinor, 100);
  assert.equal(refund.refund.state, 'requested');

  const partialBefore = await readObligationRow(partial.id);
  const attemptsBefore = await queryRows<{
    readonly id: string;
    readonly state: string;
    readonly provider_attempt_reference: string | null;
    readonly amount_minor: number;
    readonly currency: string;
    readonly lock_version: number;
  }>(
    'SELECT id, state, provider_attempt_reference, amount_minor, currency, lock_version FROM payments_collection_attempts WHERE obligation_id = ? ORDER BY id',
    [partial.id]
  );
  const settlementsBefore = await queryRows<{
    readonly id: string;
    readonly obligation_id: string;
    readonly attempt_id: string;
    readonly provider_event_id: string;
    readonly amount_minor: number;
    readonly currency: string;
  }>(
    'SELECT id, obligation_id, attempt_id, provider_event_id, amount_minor, currency FROM payments_settlements WHERE obligation_id = ? ORDER BY id',
    [partial.id]
  );
  const refundsBefore = await queryRows<{
    readonly id: string;
    readonly settlement_id: string;
    readonly amount_minor: number;
    readonly currency: string;
    readonly state: string;
    readonly provider_refund_reference: string | null;
  }>(
    'SELECT id, settlement_id, amount_minor, currency, state, provider_refund_reference FROM payments_refunds WHERE settlement_id = ? ORDER BY id',
    [partialPayment.settlementId]
  );
  const databaseTimeBefore = (
    await queryRows<{ readonly now: unknown }>('SELECT UTC_TIMESTAMP(6) AS now')
  )[0];
  assert.ok(databaseTimeBefore);
  const partialInput = {
    obligationId: partial.id,
    ownerReference: partial.ownerReference,
    lockVersion: partialBefore.lock_version,
    requestId: 'cancel-partial-cancel',
    correlationId: 'cancel-partial-correlation'
  };
  const partialResult = await service.cancelObligation(partialInput, actor);
  assert.equal(response(partialResult, 'partial cancellation').status, 200);
  const partialData = requireOk<{
    kind: 'applied';
    obligation: {
      state: string;
      lockVersion: number;
      amountMinor: number;
      settledMinor: number;
      refundedMinor: number;
    };
  }>(partialResult, 'partial cancellation apply');
  assert.equal(partialData.kind, 'applied');
  assert.equal(partialData.obligation.state, 'cancelled');
  assert.equal(
    partialData.obligation.lockVersion,
    partialBefore.lock_version + 1
  );
  assert.equal(partialData.obligation.amountMinor, partialBefore.amount_minor);
  assert.equal(
    partialData.obligation.settledMinor,
    partialBefore.settled_minor
  );
  assert.equal(
    partialData.obligation.refundedMinor,
    partialBefore.refunded_minor
  );
  const partialAfter = await readObligationRow(partial.id);
  assert.deepEqual(
    unchangedObligationFields(partialAfter),
    unchangedObligationFields(partialBefore)
  );
  assert.equal(partialAfter.state, 'cancelled');
  assert.equal(partialAfter.lock_version, partialBefore.lock_version + 1);
  const databaseTimeAfter = (
    await queryRows<{ readonly now: unknown }>('SELECT UTC_TIMESTAMP(6) AS now')
  )[0];
  assert.ok(databaseTimeAfter);
  assert.ok(
    dateMilliseconds(partialAfter.updated_at) >=
      dateMilliseconds(databaseTimeBefore.now),
    'cancellation updated_at must use database UTC time'
  );
  assert.ok(
    dateMilliseconds(partialAfter.updated_at) <=
      dateMilliseconds(databaseTimeAfter.now),
    'cancellation updated_at must not be in the future relative to database UTC'
  );
  assert.deepEqual(
    await queryRows(
      'SELECT id, state, provider_attempt_reference, amount_minor, currency, lock_version FROM payments_collection_attempts WHERE obligation_id = ? ORDER BY id',
      [partial.id]
    ),
    attemptsBefore
  );
  assert.deepEqual(
    await queryRows(
      'SELECT id, obligation_id, attempt_id, provider_event_id, amount_minor, currency FROM payments_settlements WHERE obligation_id = ? ORDER BY id',
      [partial.id]
    ),
    settlementsBefore
  );
  assert.deepEqual(
    await queryRows(
      'SELECT id, settlement_id, amount_minor, currency, state, provider_refund_reference FROM payments_refunds WHERE settlement_id = ? ORDER BY id',
      [partialPayment.settlementId]
    ),
    refundsBefore
  );
  const partialAudit = (
    await queryRows<{
      readonly previous_state: string | null;
      readonly next_state: string;
      readonly action: string;
    }>(
      'SELECT previous_state, next_state, action FROM payments_transition_audits WHERE request_id = ?',
      [partialInput.requestId]
    )
  )[0];
  assert.deepEqual(partialAudit, {
    previous_state: 'partially-settled',
    next_state: 'cancelled',
    action
  });
  expectConflict(
    await service.beginCollection(
      {
        obligationId: partial.id,
        providerKey: 'runtime-provider',
        idempotencyKey: 'cancel-partial-after-cancel',
        amountMinor: 100,
        currency: 'PLN',
        requestId: 'cancel-partial-attempt-after-cancel',
        correlationId: 'cancel-partial-correlation'
      },
      actor
    ),
    'partially-settled cancelled obligation rejects a new collection'
  );
  const replayedSettlement = requireOk<{
    kind: 'replay';
    outcome: 'settled';
    settlement: { id: string };
  }>(
    await service.reconcileCollection(partialPayment.reconcileInput, actor),
    'settlement replay after obligation cancellation'
  );
  assert.equal(replayedSettlement.kind, 'replay');
  assert.equal(replayedSettlement.settlement.id, partialPayment.settlementId);
  expectConflict(
    await service.reconcileCollection(
      {
        ...partialPayment.reconcileInput,
        requestId: 'cancel-partial-late-reconcile',
        correlationId: 'cancel-partial-late-correlation'
      },
      actor
    ),
    'new settlement reconciliation on a cancelled obligation'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE request_id = ?',
      ['cancel-partial-late-reconcile']
    ),
    0
  );

  const guardPrefix = 'cancel-terminal-reconcile-guard';
  const guardFixture = await createCancellationFixture(guardPrefix);
  const guardAttempt = await beginAttempt(guardPrefix, guardFixture.id, 400);
  const guardProviderAttemptReference = guardPrefix + '-provider-attempt';
  const guardAttach = requireOk<{
    kind: 'applied';
    attempt: { state: string };
  }>(
    await service.attachProviderAttemptReference(
      {
        attemptId: guardAttempt.id,
        providerKey: 'runtime-provider',
        providerAttemptReference: guardProviderAttemptReference,
        requestId: guardPrefix + '-attempt-attach',
        correlationId: guardPrefix + '-correlation'
      },
      actor
    ),
    'terminal reconciliation guard attempt attachment'
  );
  assert.equal(guardAttach.attempt.state, 'processing');
  const guardEvent = requireOk<{
    kind: 'applied';
    event: { id: string; state: string };
  }>(
    await service.recordProviderEvent(
      {
        providerKey: 'runtime-provider',
        providerAttemptReference: guardProviderAttemptReference,
        providerEventReference: guardPrefix + '-provider-event',
        eventKind: 'payment.result',
        payloadHash: 'f'.repeat(64),
        occurredAt: new Date('2026-08-28T13:14:15.678Z'),
        outcome: 'settled',
        amountMinor: 400,
        currency: 'PLN',
        requestId: guardPrefix + '-event-record',
        correlationId: guardPrefix + '-correlation'
      },
      actor
    ),
    'terminal reconciliation guard provider event'
  );
  assert.equal(guardEvent.event.state, 'received');
  const guardObligationBefore = await readObligationRow(guardFixture.id);
  const guardAttemptBefore = (
    await queryRows<{
      readonly id: string;
      readonly state: string;
      readonly amount_minor: number;
      readonly currency: string;
      readonly lock_version: number;
    }>(
      'SELECT id, state, amount_minor, currency, lock_version FROM payments_collection_attempts WHERE id = ?',
      [guardAttempt.id]
    )
  )[0];
  const guardEventBefore = (
    await queryRows<{
      readonly id: string;
      readonly state: string;
      readonly lock_version: number;
      readonly reconciliation_fingerprint: string | null;
    }>(
      'SELECT id, state, lock_version, reconciliation_fingerprint FROM payments_provider_events WHERE id = ?',
      [guardEvent.event.id]
    )
  )[0];
  assert.ok(guardAttemptBefore);
  assert.ok(guardEventBefore);
  await pool.query(
    "UPDATE payments_obligations SET state = 'cancelled' WHERE id = ?",
    [guardFixture.id]
  );
  const guardObligationCancelled = await readObligationRow(guardFixture.id);
  assert.equal(guardObligationCancelled.state, 'cancelled');
  assert.equal(
    guardObligationCancelled.lock_version,
    guardObligationBefore.lock_version
  );
  assert.equal(
    guardObligationCancelled.amount_minor,
    guardObligationBefore.amount_minor
  );
  assert.equal(
    guardObligationCancelled.settled_minor,
    guardObligationBefore.settled_minor
  );
  assert.equal(
    guardObligationCancelled.refunded_minor,
    guardObligationBefore.refunded_minor
  );
  const guardReconcileInput = {
    attemptId: guardAttempt.id,
    providerEventId: guardEvent.event.id,
    outcome: 'settled' as const,
    amountMinor: 400,
    currency: 'PLN' as const,
    providerSettlementReference: guardPrefix + '-settlement-reference',
    requestId: guardPrefix + '-late-reconcile',
    correlationId: guardPrefix + '-late-correlation'
  };
  expectConflict(
    await service.reconcileCollection(guardReconcileInput, actor),
    'new settlement reconciliation on cancelled obligation with processing attempt'
  );
  assert.deepEqual(
    await readObligationRow(guardFixture.id),
    guardObligationCancelled,
    'rejected late settlement leaves terminal obligation unchanged'
  );
  assert.deepEqual(
    (
      await queryRows(
        'SELECT id, state, amount_minor, currency, lock_version FROM payments_collection_attempts WHERE id = ?',
        [guardAttempt.id]
      )
    )[0],
    guardAttemptBefore,
    'rejected late settlement leaves processing attempt unchanged'
  );
  assert.deepEqual(
    (
      await queryRows(
        'SELECT id, state, lock_version, reconciliation_fingerprint FROM payments_provider_events WHERE id = ?',
        [guardEvent.event.id]
      )
    )[0],
    guardEventBefore,
    'rejected late settlement leaves received event unchanged'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [guardAttempt.id]
    ),
    0
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits WHERE action = ? AND request_id = ?',
      ['payments.collection-attempt.reconcile', guardReconcileInput.requestId]
    ),
    0
  );

  const sameRequestFixture = await createCancellationFixture(
    'cancel-concurrent-same'
  );
  const sameRequestInput = cancellationInput(
    sameRequestFixture,
    'cancel-concurrent-same'
  );
  const sameRequestResults = await Promise.all([
    service.cancelObligation(sameRequestInput, actor),
    service.cancelObligation(sameRequestInput, actor)
  ]);
  const sameRequestKinds = sameRequestResults.map((result, index) => {
    const checked = response(
      result,
      'concurrent identical cancellation ' + index
    );
    assert.equal(checked.ok, true);
    assert.equal(checked.status, 200);
    return requireOk<{ kind: string }>(
      checked,
      'concurrent identical cancellation ' + index
    ).kind;
  });
  assert.equal(
    sameRequestKinds.filter((kind) => kind === 'applied').length,
    1,
    'identical concurrent cancellation has one apply'
  );
  assert.equal(
    sameRequestKinds.filter((kind) => kind === 'replay').length,
    1,
    'identical concurrent cancellation has one replay'
  );
  assert.equal(
    await cancellationAuditCountForRequests([sameRequestInput.requestId]),
    1
  );

  const distinctFixture = await createCancellationFixture(
    'cancel-concurrent-distinct'
  );
  const distinctInputs = [
    {
      ...cancellationInput(distinctFixture, 'cancel-concurrent-distinct-a'),
      obligationId: distinctFixture.id,
      ownerReference: distinctFixture.ownerReference,
      lockVersion: distinctFixture.lockVersion
    },
    {
      ...cancellationInput(distinctFixture, 'cancel-concurrent-distinct-b'),
      obligationId: distinctFixture.id,
      ownerReference: distinctFixture.ownerReference,
      lockVersion: distinctFixture.lockVersion
    }
  ];
  const distinctResults = await Promise.all(
    distinctInputs.map((input) => service.cancelObligation(input, actor))
  );
  const distinctKinds = distinctResults.map((result, index) => {
    const checked = response(
      result,
      'concurrent distinct cancellation ' + index
    );
    return checked.ok
      ? requireOk<{ kind: string }>(
          checked,
          'concurrent distinct cancellation ' + index
        ).kind
      : checked.code;
  });
  assert.equal(
    distinctKinds.filter((kind) => kind === 'applied').length,
    1,
    'different concurrent requests at one version have one apply'
  );
  assert.equal(
    distinctKinds.filter((kind) => kind === 'conflict').length,
    1,
    'different concurrent requests at one version have one conflict'
  );
  assert.equal(
    await cancellationAuditCountForRequests(
      distinctInputs.map((input) => input.requestId)
    ),
    1
  );

  for (let index = 0; index < 3; index += 1) {
    const prefix = 'cancel-begin-race-' + index;
    const fixture = await createCancellationFixture(prefix);
    const cancel = cancellationInput(fixture, prefix);
    const beginInput = {
      obligationId: fixture.id,
      providerKey: 'runtime-provider',
      idempotencyKey: prefix + '-attempt-idempotency',
      amountMinor: 100,
      currency: 'PLN' as const,
      requestId: prefix + '-attempt-begin',
      correlationId: prefix + '-correlation'
    };
    const [cancelResult, beginResult] = await Promise.all([
      service.cancelObligation(cancel, actor),
      service.beginCollection(beginInput, actor)
    ]);
    const checkedCancel = response(cancelResult, prefix + ' cancellation race');
    const checkedBegin = response(beginResult, prefix + ' begin race');
    if (checkedCancel.ok) {
      assert.equal(checkedCancel.status, 200);
      assert.equal(
        requireOk<{ kind: string }>(
          checkedCancel,
          prefix + ' cancellation race'
        ).kind,
        'applied'
      );
      expectFailure(
        checkedBegin,
        409,
        'conflict',
        prefix + ' collection after cancellation'
      );
      assert.equal(
        await scalarCount(
          'SELECT COUNT(*) AS count FROM payments_collection_attempts WHERE obligation_id = ?',
          [fixture.id]
        ),
        0,
        prefix + ' cancellation winner leaves no attempt'
      );
      assert.equal(
        await cancellationAuditCountForRequests([cancel.requestId]),
        1
      );
    } else {
      expectFailure(
        checkedCancel,
        409,
        'conflict',
        prefix + ' cancellation after begin'
      );
      assert.equal(checkedBegin.ok, true, prefix + ' begin winner');
      assert.equal(
        requireOk<{ kind: string }>(checkedBegin, prefix + ' begin winner')
          .kind,
        'applied'
      );
      assert.equal(
        await scalarCount(
          'SELECT COUNT(*) AS count FROM payments_collection_attempts WHERE obligation_id = ?',
          [fixture.id]
        ),
        1,
        prefix + ' begin winner records one attempt'
      );
      assert.equal(
        await cancellationAuditCountForRequests([cancel.requestId]),
        0
      );
    }
  }

  const rollbackFixture = await createCancellationFixture(
    'cancel-audit-rollback'
  );
  const rollbackBefore = await readObligationRow(rollbackFixture.id);
  const rollbackInput = cancellationInput(
    rollbackFixture,
    'cancel-audit-rollback'
  );
  const failingRepository = createPaymentsRepository({
    database,
    idFactory: { next: () => 'invalid' }
  });
  const failingService = createPaymentsService({
    repository: failingRepository,
    clock,
    idFactory: entityIds
  });
  const rollbackResult = await failingService.cancelObligation(
    rollbackInput,
    actor
  );
  expectSafeFailure(rollbackResult, 'cancellation audit id failure');
  assert.deepEqual(
    await readObligationRow(rollbackFixture.id),
    rollbackBefore,
    'audit insert failure rolls back obligation state, version, and timestamp'
  );
  assert.equal(
    await cancellationAuditCountForRequests([rollbackInput.requestId]),
    0
  );

  const futureClock = {
    now: () => new Date(Date.now() + 86400000)
  };
  const futureClockService = createPaymentsService({
    repository,
    clock: futureClock,
    idFactory: entityIds
  });
  const futureOwnerReference = 'runtime-cancel-future-clock';
  const futureCreated = requireOk<{
    kind: 'applied';
    obligation: { id: string; lockVersion: number };
  }>(
    await futureClockService.createObligation(
      {
        ownerReference: futureOwnerReference,
        kind: 'deposit',
        amountMinor: 1000,
        currency: 'PLN',
        requestId: 'cancel-future-clock-create',
        correlationId: 'cancel-future-clock-correlation'
      },
      actor
    ),
    'future-clock obligation create'
  );
  const futureBefore = await readObligationRow(futureCreated.obligation.id);
  const futureCancelInput = {
    obligationId: futureCreated.obligation.id,
    ownerReference: futureOwnerReference,
    lockVersion: futureCreated.obligation.lockVersion,
    requestId: 'cancel-future-clock-request',
    correlationId: 'cancel-future-clock-correlation'
  };
  const futureCancelResult = await service.cancelObligation(
    futureCancelInput,
    actor
  );
  expectConflict(
    futureCancelResult,
    'future application timestamp blocks cancellation'
  );
  assert.deepEqual(
    await readObligationRow(futureCreated.obligation.id),
    futureBefore,
    'future-clock rejection leaves obligation unchanged'
  );
  assert.equal(
    await cancellationAuditCountForRequests([futureCancelInput.requestId]),
    0
  );
}

async function runCancellationInspectionPaths(core: {
  readonly settlementId: string;
}): Promise<void> {
  const inspection = createPaymentsCancellationInspectionProvider({ database });
  type Binding = {
    readonly obligationId: string;
    readonly ownerReference: string;
    readonly amountMinor: number;
    readonly currency: string;
  };
  const bindingForOwner = async (ownerReference: string): Promise<Binding> => {
    const [row] = await queryRows<{
      readonly id: string;
      readonly owner_reference: string;
      readonly amount_minor: number;
      readonly currency: string;
    }>(
      'SELECT id, owner_reference, amount_minor, currency FROM payments_obligations WHERE owner_reference = ?',
      [ownerReference]
    );
    assert.ok(row, `inspection fixture ${ownerReference} must exist`);
    return {
      obligationId: row.id,
      ownerReference: row.owner_reference,
      amountMinor: row.amount_minor,
      currency: row.currency
    };
  };
  const main = await bindingForOwner('runtime-main-owner');
  const completed = await bindingForOwner('stripe-refund:lost');
  const processing = await bindingForOwner('stripe-refund:interrupted');
  const suspended = await bindingForOwner('stripe-refund:suspend_guard');
  const bindings = [suspended, processing, completed, main];
  const ids = bindings.map((value) => value.obligationId);
  const readLedger = () =>
    queryRows<{
      readonly id: string;
      readonly state: string;
      readonly settled_minor: number;
      readonly refunded_minor: number;
      readonly lock_version: number;
    }>(
      'SELECT id, state, settled_minor, refunded_minor, lock_version FROM payments_obligations WHERE id IN (?, ?, ?, ?) ORDER BY id',
      ids
    );
  const ledgerBefore = await readLedger();
  const auditsBefore = await scalarCount(
    'SELECT COUNT(*) AS count FROM payments_transition_audits'
  );
  const [clockBefore] = await queryRows<{ readonly now: unknown }>(
    'SELECT UTC_TIMESTAMP(6) AS now'
  );
  const result = await inspection.inspectCancellation({
    bindings,
    correlationId: 'runtime:inspection'
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error('Expected cancellation inspection snapshot.');
  assert.equal(result.correlationId, 'runtime:inspection');
  assert.match(
    result.snapshot.observedAt,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u
  );
  const [clockAfter] = await queryRows<{ readonly now: unknown }>(
    'SELECT UTC_TIMESTAMP(6) AS now'
  );
  assert.ok(
    dateMilliseconds(clockBefore?.now) <= Date.parse(result.snapshot.observedAt)
  );
  assert.ok(
    Date.parse(result.snapshot.observedAt) <= dateMilliseconds(clockAfter?.now)
  );
  assert.deepEqual(
    result.snapshot.obligations.map((value) => value.obligationId),
    [...ids].sort()
  );
  const observed = new Map(
    result.snapshot.obligations.map((value) => [value.obligationId, value])
  );
  assert.deepEqual(observed.get(main.obligationId), {
    ...main,
    lockVersion: 2,
    state: 'settled',
    settledMinor: 1000,
    refundedMinor: 0,
    unresolvedAttemptCount: 0,
    unresolvedRefundCount: 3,
    suspendedRefundCount: 0,
    openDisputeCount: 0
  });
  const completedObservation = observed.get(completed.obligationId);
  assert.ok(completedObservation);
  assert.equal(completedObservation.state, 'settled');
  assert.equal(completedObservation.settledMinor, 1000);
  assert.equal(completedObservation.refundedMinor, 200);
  assert.equal(completedObservation.unresolvedRefundCount, 0);
  assert.equal(completedObservation.suspendedRefundCount, 0);
  const processingObservation = observed.get(processing.obligationId);
  assert.ok(processingObservation);
  assert.equal(processingObservation.refundedMinor, 0);
  assert.equal(processingObservation.unresolvedRefundCount, 1);
  assert.equal(processingObservation.suspendedRefundCount, 0);
  const suspendedObservation = observed.get(suspended.obligationId);
  assert.ok(suspendedObservation);
  assert.equal(suspendedObservation.refundedMinor, 0);
  assert.equal(suspendedObservation.unresolvedRefundCount, 1);
  assert.equal(suspendedObservation.suspendedRefundCount, 1);
  assert.deepEqual(
    await readLedger(),
    ledgerBefore,
    'inspection must not mutate obligations'
  );
  assert.equal(
    await scalarCount(
      'SELECT COUNT(*) AS count FROM payments_transition_audits'
    ),
    auditsBefore,
    'inspection must not create an audit'
  );

  assert.deepEqual(
    await inspection.inspectCancellation({
      bindings: [{ ...main, amountMinor: main.amountMinor + 1 }],
      correlationId: 'runtime:inspection-mismatch'
    }),
    {
      ok: false,
      correlationId: 'runtime:inspection-mismatch',
      code: 'conflict'
    }
  );

  // Test a valid terminal obligation state on the existing open fixture, then
  // restore it so later migration and teardown assertions see the same ledger.
  const open = await bindingForOwner('runtime-cancel-future-clock');
  type InspectionTx = Parameters<
    Parameters<PaymentsDatabase['transaction']>[0]
  >[0];
  const snapshotDatabase = {
    async transaction<T>(
      work: (tx: InspectionTx) => Promise<T>,
      config?: Parameters<PaymentsDatabase['transaction']>[1]
    ): Promise<T> {
      return database.transaction(async (tx) => {
        // Commit a change on a second connection after the real MVCC view starts.
        await tx.execute(
          sql`SELECT id FROM payments_obligations WHERE id = ${open.obligationId}`
        );
        await pool.query(
          "UPDATE payments_obligations SET state = 'cancelled' WHERE id = ?",
          [open.obligationId]
        );
        return work(tx);
      }, config);
    }
  } as unknown as PaymentsDatabase;
  try {
    const snapshotInspection = createPaymentsCancellationInspectionProvider({
      database: snapshotDatabase
    });
    const oldView = await snapshotInspection.inspectCancellation({
      bindings: [open],
      correlationId: 'runtime:inspection-mvcc'
    });
    assert.ok(oldView.ok, JSON.stringify(oldView));
    assert.equal(
      oldView.snapshot.obligations[0]?.state,
      'open',
      'consistent snapshot retains the pre-commit ledger view'
    );
    const currentView = await inspection.inspectCancellation({
      bindings: [open],
      correlationId: 'runtime:inspection-current'
    });
    assert.ok(currentView.ok);
    assert.equal(
      currentView.snapshot.obligations[0]?.state,
      'cancelled',
      'next inspection sees the concurrent commit'
    );
  } finally {
    await pool.query(
      "UPDATE payments_obligations SET state = 'open' WHERE id = ?",
      [open.obligationId]
    );
  }

  await pool.query(
    "UPDATE payments_obligations SET state = 'expired' WHERE id = ?",
    [open.obligationId]
  );
  try {
    assert.deepEqual(
      await inspection.inspectCancellation({
        bindings: [open],
        correlationId: 'runtime:inspection-expired'
      }),
      {
        ok: false,
        correlationId: 'runtime:inspection-expired',
        code: 'conflict'
      }
    );
  } finally {
    await pool.query(
      "UPDATE payments_obligations SET state = 'open' WHERE id = ?",
      [open.obligationId]
    );
  }

  // Reversed settlements have no established settled_minor accounting rule in
  // the current writer. A snapshot must fail closed, even when the row is valid.
  await pool.query(
    "UPDATE payments_settlements SET state = 'reversed', reversed_at = DATE_ADD(settled_at, INTERVAL 1 SECOND) WHERE id = ?",
    [core.settlementId]
  );
  try {
    assert.deepEqual(
      await inspection.inspectCancellation({
        bindings: [main],
        correlationId: 'runtime:inspection-reversed'
      }),
      {
        ok: false,
        correlationId: 'runtime:inspection-reversed',
        code: 'unavailable'
      }
    );
  } finally {
    await pool.query(
      "UPDATE payments_settlements SET state = 'settled', reversed_at = NULL WHERE id = ?",
      [core.settlementId]
    );
  }
  assert.deepEqual(await readLedger(), ledgerBefore);
  console.log(
    'Payments cancellation inspection: bound ledger totals, ordinary and suspended refunds, read-only behavior and fail-closed states passed.'
  );
}

async function deleteFixturesBeforeRollback(): Promise<void> {
  await pool.query(
    'DELETE FROM payments_transition_audits; DELETE FROM payments_disputes; DELETE FROM payments_refunds; DELETE FROM payments_settlements; DELETE FROM payments_provider_events; DELETE FROM payments_collection_attempts; DELETE FROM payments_obligations;'
  );
}

async function cleanupOwnedTables(): Promise<void> {
  await pool.query(
    'DROP TEMPORARY TABLE IF EXISTS payments_0001_rollback_guard; DROP TEMPORARY TABLE IF EXISTS payments_0002_rollback_guard; DROP TEMPORARY TABLE IF EXISTS payments_0003_rollback_guard; SET FOREIGN_KEY_CHECKS = 0; ' +
      ownedTables.map((table) => `DROP TABLE IF EXISTS ${table}`).join('; ') +
      '; SET FOREIGN_KEY_CHECKS = 1;'
  );
  await assertZeroOwnedTables('cleanup');
}

let owned = false;
let verificationError: { error: unknown } | undefined;
try {
  const migrations = await Promise.all(migrationBases.map(readMigration));
  await assertManifestAndChecksums(migrations);
  await assertZeroOwnedTables('initial database');
  owned = true;
  await applyMigrationChain(migrations);
  await assertNoRawOrPersonalColumns();

  const core = await runCoreLifecycle();
  await runCommitmentAndFailurePaths();
  await runRefundAndDisputePaths(core);
  await runConcurrencyPaths(core);
  await runObligationCancellationPaths();
  await verifyRefundCompletion({ pool, database, repository, service, actor });
  await verifyStripeRefundExecution({ pool, repository, service, actor });
  await runCancellationInspectionPaths(core);
  await verifyPaymentsPriceAdjustment(database);
  await assertHashesAndAuditShape();

  await deleteFixturesBeforeRollback();
  await expectOracle(
    migrations[2].postflight,
    1,
    'v3 exact shape before rollback'
  );
  await pool.query(migrations[2].rollback);
  await expectOracle(migrations[2].postRollback, 1, 'v3 post-rollback');
  await expectOracle(
    migrations[1].postflight,
    1,
    'v2 exact shape after v3 rollback'
  );
  await pool.query(migrations[1].rollback);
  await expectOracle(migrations[1].postRollback, 1, 'v2 post-rollback');
  await expectOracle(
    migrations[0].postflight,
    1,
    'v1 exact shape after v2 rollback'
  );
  await pool.query(migrations[0].rollback);
  await expectOracle(migrations[0].postRollback, 1, 'v1 post-rollback');
  await assertZeroOwnedTables('post-rollback');
  console.log('Payments repository verifier passed.');
} catch (error) {
  verificationError = { error };
}

await finishVerification({
  failure: verificationError,
  cleanup: async () => {
    if (owned) {
      try {
        await cleanupOwnedTables();
        console.log(
          'Payments repository verifier cleanup: 0 payments_ tables.'
        );
      } catch (error) {
        console.error(
          `Payments repository verifier cleanup failed: ${String(error)}`
        );
        throw error;
      }
    }
  },
  close: [() => pool.end()]
});
