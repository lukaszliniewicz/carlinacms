import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  createDatabaseBackedPublicProtocolMaintenance,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const migrationRoot = path.join(
  repositoryRoot,
  'packages',
  'cms-sveltekit',
  'migrations'
);
const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!databaseUrl)
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must identify an empty, disposable MariaDB or MySQL database.'
  );

const parsedUrl = new URL(databaseUrl);
const databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsedUrl.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsedUrl.hostname) ||
  !parsedUrl.username ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'The runtime verifier requires a loopback mysql:// or mariadb:// URL and a disposable database name containing test or verify.'
  );
}

const pool = createPool({
  host: parsedUrl.hostname,
  port: Number(parsedUrl.port || 3306),
  user: decodeURIComponent(parsedUrl.username),
  password: decodeURIComponent(parsedUrl.password),
  database: databaseName,
  multipleStatements: true,
  connectionLimit: 4,
  timezone: 'Z'
});
const database = drizzle(pool, {
  schema: coreSchema,
  mode: 'default'
}) as unknown as PublicProtocolDatabase;
const protocolId = 'runtime.retryable';
const policy = {
  windowSeconds: 60,
  maxRequests: 10,
  idempotencyTtlSeconds: 3_600,
  maxRetryAfterSeconds: 60
} as const;
const secret = 'public-protocol-runtime-verifier-secret';
const protector = {
  digest(value: string, purpose: string): string {
    return createHmac('sha256', secret)
      .update(`${purpose}\0${value}`, 'utf8')
      .digest('hex');
  }
};
const initialNow = new Date('2026-08-24T12:00:00.123Z');
let clockNow = new Date(initialNow);
const clock = () => new Date(clockNow);

const migration = async (file: string): Promise<string> =>
  readFile(path.join(migrationRoot, file), 'utf8');

async function applyMigration(file: string): Promise<void> {
  await pool.query(await migration(file));
}

async function dropFixture(): Promise<void> {
  await pool.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS public_protocol_audit_events;
    DROP TABLE IF EXISTS public_protocol_idempotency_claims;
    DROP TABLE IF EXISTS public_protocol_rate_limits;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

type StoredClaimRow = {
  readonly id: string;
  readonly protocol_id: string;
  readonly partition_hash: string;
  readonly key_hash: string;
  readonly payload_hash: string;
  readonly correlation_id: string;
  readonly status: string;
  readonly claim_token_hash: string;
  readonly response_status: number | null;
  readonly response: unknown;
  readonly received_at: Date;
  readonly claimed_at: Date;
  readonly completed_at: Date | null;
  readonly expires_at: Date;
  readonly lock_version: number;
};

async function readClaim(key: string): Promise<StoredClaimRow> {
  const keyHash = protector.digest(key, 'public-protocol.idempotency-key');
  const partitionHash = protector.digest(
    'runtime-partition',
    'public-protocol.partition'
  );
  const [rows] = await pool.query(
    `SELECT id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
            status, claim_token_hash, response_status, response, received_at,
            claimed_at, completed_at, expires_at, lock_version
       FROM public_protocol_idempotency_claims
      WHERE protocol_id = ? AND partition_hash = ? AND key_hash = ?`,
    [protocolId, partitionHash, keyHash]
  );
  const candidates = rows as StoredClaimRow[];
  assert.equal(candidates.length, 1, `expected one persisted claim for ${key}`);
  return candidates[0]!;
}

function assertTimestamp(value: Date, expected: string, label: string): void {
  assert.ok(value instanceof Date, `${label} should be returned as a Date`);
  assert.equal(value.toISOString(), expected, `${label} timestamp`);
}

function claimInput(key: string, payloadHash: string) {
  return {
    protocolId,
    partition: 'runtime-partition',
    key,
    payloadHash
  } as const;
}

const successResponse = {
  status: 201,
  body: { result: { code: 'accepted' } }
} as const;

let ownsFixture = false;
try {
  const [existingTables] = await pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (!Array.isArray(existingTables) || existingTables.length > 0) {
    throw new Error(`Refusing to use non-empty database "${databaseName}".`);
  }
  ownsFixture = true;

  await applyMigration('0005-public-protocol-infrastructure.sql');
  await applyMigration('0006-public-protocol-first-received.sql');
  await applyMigration('0007-public-protocol-retryable-claims.sql');
  const ports = createDatabaseBackedPublicProtocolGuardPorts({
    database,
    canonicalOrigin: 'http://127.0.0.1:4173',
    allowLoopbackHttpDevelopment: true,
    policies: { [protocolId]: policy },
    keyedProtector: protector,
    durableHandoffVerifier: () => true,
    now: clock
  });

  const primaryInput = claimInput('runtime-primary-0001', 'a'.repeat(64));
  const initialClaim = await ports.idempotency.claim(primaryInput);
  if (initialClaim.kind !== 'claimed')
    throw new Error(`initial claim returned ${initialClaim.kind}`);
  const initialRow = await readClaim(primaryInput.key);
  assert.equal(initialRow.status, 'claimed');
  assert.equal(initialRow.response_status, null);
  assert.equal(initialRow.response, null);
  assert.equal(initialRow.completed_at, null);
  assertTimestamp(
    initialRow.received_at,
    initialNow.toISOString(),
    'initial receivedAt'
  );
  assertTimestamp(
    initialRow.claimed_at,
    initialNow.toISOString(),
    'initial claimedAt'
  );
  assertTimestamp(
    initialRow.expires_at,
    '2026-08-24T13:00:00.123Z',
    'initial expiresAt'
  );
  assert.equal(initialRow.correlation_id, initialClaim.correlationId);
  const originalClaimedAt = initialRow.claimed_at.toISOString();
  const originalExpiresAt = initialRow.expires_at.toISOString();
  const originalCorrelationId = initialRow.correlation_id;
  const originalReceivedAt = initialRow.received_at.toISOString();

  if (!ports.idempotency.releaseForRetry)
    throw new Error('The real infrastructure did not expose releaseForRetry.');
  await ports.idempotency.releaseForRetry({
    claimToken: initialClaim.claimToken
  });
  const releasedRow = await readClaim(primaryInput.key);
  assert.equal(releasedRow.status, 'retryable');
  assert.equal(releasedRow.response_status, null);
  assert.equal(releasedRow.response, null);
  assert.equal(releasedRow.completed_at, null);
  assert.equal(releasedRow.lock_version, 2);
  assert.notEqual(
    releasedRow.claim_token_hash,
    protector.digest(initialClaim.claimToken, 'public-protocol.claim-token')
  );
  assert.equal(releasedRow.correlation_id, originalCorrelationId);
  assert.equal(releasedRow.received_at.toISOString(), originalReceivedAt);
  assert.equal(releasedRow.claimed_at.toISOString(), originalClaimedAt);
  assert.equal(releasedRow.expires_at.toISOString(), originalExpiresAt);
  await assert.rejects(
    ports.idempotency.complete({
      claimToken: initialClaim.claimToken,
      response: successResponse
    }),
    /not found|stale|completed/i
  );

  const reclaimed = await ports.idempotency.claim(primaryInput);
  if (reclaimed.kind !== 'claimed')
    throw new Error(`reclaim returned ${reclaimed.kind}`);
  assert.notEqual(reclaimed.claimToken, initialClaim.claimToken);
  assert.equal(reclaimed.correlationId, originalCorrelationId);
  assert.equal(reclaimed.receivedAt, originalReceivedAt);
  const reclaimedRow = await readClaim(primaryInput.key);
  assert.equal(reclaimedRow.status, 'claimed');
  assert.equal(reclaimedRow.lock_version, 3);
  assert.equal(reclaimedRow.correlation_id, originalCorrelationId);
  assertTimestamp(
    reclaimedRow.received_at,
    originalReceivedAt,
    'reclaimed receivedAt'
  );
  assertTimestamp(
    reclaimedRow.expires_at,
    originalExpiresAt,
    'reclaimed expiresAt'
  );
  const changedPayload = await ports.idempotency.claim({
    ...primaryInput,
    payloadHash: 'b'.repeat(64)
  });
  assert.equal(changedPayload.kind, 'conflict');

  const concurrentInput = claimInput('runtime-concurrent-0001', 'c'.repeat(64));
  const concurrentInitial = await ports.idempotency.claim(concurrentInput);
  if (concurrentInitial.kind !== 'claimed')
    throw new Error(
      `concurrent initial claim returned ${concurrentInitial.kind}`
    );
  await ports.idempotency.releaseForRetry!({
    claimToken: concurrentInitial.claimToken
  });
  const concurrentResults = await Promise.all([
    ports.idempotency.claim(concurrentInput),
    ports.idempotency.claim(concurrentInput)
  ]);
  assert.equal(
    concurrentResults.filter((result) => result.kind === 'claimed').length,
    1
  );
  assert.equal(
    concurrentResults.filter((result) => result.kind === 'in-progress').length,
    1
  );
  const concurrentRow = await readClaim(concurrentInput.key);
  assert.equal(concurrentRow.status, 'claimed');
  assert.equal(concurrentRow.lock_version, 3);

  const completedInput = claimInput('runtime-completed-0001', 'd'.repeat(64));
  const completedClaim = await ports.idempotency.claim(completedInput);
  if (completedClaim.kind !== 'claimed')
    throw new Error(`completed initial claim returned ${completedClaim.kind}`);
  await ports.idempotency.complete({
    claimToken: completedClaim.claimToken,
    response: successResponse
  });
  const completedRow = await readClaim(completedInput.key);
  assert.equal(completedRow.status, 'completed');
  await assert.rejects(
    ports.idempotency.releaseForRetry!({
      claimToken: completedClaim.claimToken
    }),
    /only an unexpired claimed|not found/i
  );

  const pruneRetryableInput = claimInput(
    'runtime-prune-retryable',
    'e'.repeat(64)
  );
  const pruneRetryableClaim =
    await ports.idempotency.claim(pruneRetryableInput);
  if (pruneRetryableClaim.kind !== 'claimed')
    throw new Error(
      `prune retryable initial claim returned ${pruneRetryableClaim.kind}`
    );
  await ports.idempotency.releaseForRetry!({
    claimToken: pruneRetryableClaim.claimToken
  });
  const pruneClaimedInput = claimInput('runtime-prune-claimed', 'f'.repeat(64));
  const pruneClaimedClaim = await ports.idempotency.claim(pruneClaimedInput);
  if (pruneClaimedClaim.kind !== 'claimed')
    throw new Error(
      `prune claimed initial claim returned ${pruneClaimedClaim.kind}`
    );
  clockNow = new Date('2026-08-24T13:00:00.124Z');
  const maintenance = createDatabaseBackedPublicProtocolMaintenance({
    database,
    verifyReconciliation: () => true,
    now: clock
  });
  const pruneResult = await maintenance.prune({
    auditBefore: new Date('2026-08-23T00:00:00.000Z'),
    limit: 100
  });
  assert.equal(pruneResult.retryableIdempotencyDeleted, 1);
  await assert.rejects(
    readClaim(pruneRetryableInput.key),
    /expected one persisted claim/
  );
  const retainedClaimedRow = await readClaim(pruneClaimedInput.key);
  assert.equal(retainedClaimedRow.status, 'claimed');
  const expiredClaims = await maintenance.inspectExpiredClaims({ limit: 100 });
  assert.ok(
    expiredClaims.some(
      (claim) => claim.correlationId === retainedClaimedRow.correlation_id
    )
  );

  console.log(
    'Public protocol retryable-claims real-DB runtime verification passed.'
  );
} finally {
  if (ownsFixture) {
    try {
      await dropFixture();
    } catch {
      // Preserve the original verification failure; cleanup is best effort.
    }
  }
  await pool.end();
}
