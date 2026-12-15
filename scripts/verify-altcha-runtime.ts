import assert from 'node:assert/strict';
import { pbkdf2Sync, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import { altchaChallenges } from '@carlinacms/integration-altcha/db-schema';
import {
  createAltchaChallengeRepository,
  createAltchaIntegration,
  type AltchaDatabase
} from '@carlinacms/integration-altcha/server';

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const migrationRoot = path.join(
  repositoryRoot,
  'packages/integration-altcha/migrations'
);
const configuredUrl =
  process.env.ALTCHA_RUNTIME_DATABASE_URL?.trim() ??
  process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!configuredUrl)
  throw new Error(
    'ALTCHA_RUNTIME_DATABASE_URL (or MIGRATION_TEST_DATABASE_URL) is required.'
  );

const parsed = new URL(configuredUrl);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !parsed.username ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'ALTCHA verification requires a loopback disposable test/verify database.'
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
  schema: { altchaChallenges },
  mode: 'default'
}) as unknown as AltchaDatabase;

const migration = (file: string) =>
  readFile(path.join(migrationRoot, file), 'utf8');

function oracleRow(result: unknown): Record<string, unknown> | undefined {
  const values = Array.isArray(result)
    ? result.flatMap((value) => (Array.isArray(value) ? value : [value]))
    : [];
  return [...values]
    .reverse()
    .find(
      (value): value is Record<string, unknown> =>
        !!value && typeof value === 'object' && 'ok' in value
    );
}

async function expectOracle(file: string, label: string): Promise<void> {
  const [result] = await pool.query(await migration(file));
  const row = oracleRow(result);
  assert.equal(Number(row?.ok), 1, `${label}: ${JSON.stringify(row)}`);
}

async function expectNamedGuard(
  file: string,
  guardName: string,
  label: string
): Promise<void> {
  let failure: unknown;
  try {
    await pool.query(await migration(file));
  } catch (error) {
    failure = error;
  }
  assert.ok(
    failure instanceof Error,
    `${label}: expected the named guard to reject drift`
  );
  assert.match(
    failure.message,
    new RegExp(guardName, 'u'),
    `${label}: ${failure.message}`
  );
}

function solve(challenge: {
  readonly parameters: {
    readonly nonce: string;
    readonly salt: string;
    readonly cost: number;
    readonly keyLength: number;
    readonly keyPrefix: string;
  };
}): { readonly counter: number; readonly derivedKey: string } {
  const nonce = Buffer.from(challenge.parameters.nonce, 'hex');
  const salt = Buffer.from(challenge.parameters.salt, 'hex');
  for (let counter = 0; counter <= 50_000; counter += 1) {
    const password = Buffer.alloc(nonce.byteLength + 4);
    nonce.copy(password);
    password.writeUInt32BE(counter, nonce.byteLength);
    const derivedKey = pbkdf2Sync(
      password,
      salt,
      challenge.parameters.cost,
      challenge.parameters.keyLength,
      'sha256'
    ).toString('hex');
    if (derivedKey.startsWith(challenge.parameters.keyPrefix))
      return { counter, derivedKey };
  }
  throw new Error('The bounded runtime challenge could not be solved.');
}

async function count(
  statement: string,
  values: readonly unknown[] = []
): Promise<number> {
  const [rows] = await pool.query(statement, values as unknown[] as never[]);
  const row = (rows as Array<{ count: number | string }>)[0];
  return Number(row?.count ?? 0);
}

async function dropFixture(): Promise<void> {
  await pool.query('DROP TABLE IF EXISTS altcha_challenges');
}

let ownsFixture = false;
try {
  const [existing] = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 7) = 'altcha_'"
  );
  if (!Array.isArray(existing) || existing.length > 0) {
    throw new Error(
      `Refusing to use non-empty ALTCHA namespace in "${databaseName}".`
    );
  }
  ownsFixture = true;
  await expectOracle(
    '0001-altcha-challenge-ledger.preflight.sql',
    'fresh preflight'
  );
  await pool.query(await migration('0001-altcha-challenge-ledger.sql'));
  await expectOracle(
    '0001-altcha-challenge-ledger.postflight.sql',
    'fresh postflight'
  );
  await expectOracle(
    '0001-altcha-challenge-ledger.adoption-postflight.sql',
    'adoption postflight'
  );

  await pool.query(
    'DROP INDEX altcha_challenges_expiry_idx ON altcha_challenges'
  );
  await expectNamedGuard(
    '0001-altcha-challenge-ledger.postflight.sql',
    'altcha_0001_postflight_guard_ck',
    'expiry-index drift'
  );
  await pool.query(
    'CREATE INDEX altcha_challenges_expiry_idx ON altcha_challenges (expires_at, id)'
  );
  await expectOracle(
    '0001-altcha-challenge-ledger.postflight.sql',
    'restored postflight'
  );

  const repository = createAltchaChallengeRepository(database);
  const protocolId = 'booking.public-reservation.submit';
  const partition = 'runtime-private-partition';
  const integration = createAltchaIntegration({
    masterSecret: 'runtime ALTCHA verification secret with sufficient entropy',
    repository,
    protocols: {
      [protocolId]: {
        cost: 1_000,
        counterMinimum: 1_000,
        counterMaximum: 1_000,
        ttlSeconds: 5 * 60
      }
    }
  });
  const challenge = await integration.issueChallenge({ protocolId, partition });
  const token = Buffer.from(
    JSON.stringify({ challenge, solution: solve(challenge) }),
    'utf8'
  ).toString('base64');
  const input = {
    request: new Request('https://runtime.example.test/booking', {
      method: 'POST'
    }),
    protocolId,
    partition,
    correlationId: randomUUID(),
    token
  };
  const results = await Promise.all([
    integration.abuseProof.verify(input),
    integration.abuseProof.verify(input)
  ]);
  assert.deepEqual(
    results.map((result) => result.outcome).sort(),
    ['accepted', 'rejected'],
    'atomic single-use verification'
  );
  assert.equal(
    await count(
      'SELECT COUNT(*) AS count FROM altcha_challenges WHERE consumed_at IS NOT NULL AND lock_version = 2'
    ),
    1,
    'one consumed challenge row'
  );
  const [persistedRows] = await pool.query(
    'SELECT protocol_id, challenge_key_hash FROM altcha_challenges'
  );
  const persistedJson = JSON.stringify(persistedRows);
  assert.equal(
    persistedJson.includes(partition),
    false,
    'raw partition is not persisted'
  );
  assert.match(
    persistedJson,
    /^[\s\S]*[0-9a-f]{64}[\s\S]*$/u,
    'keyed challenge commitment'
  );

  const now = new Date();
  await repository.issue({
    id: randomUUID(),
    protocolId,
    challengeKeyHash: 'b'.repeat(64),
    issuedAt: new Date(now.getTime() - 120_000),
    expiresAt: new Date(now.getTime() - 60_000)
  });
  await repository.issue({
    id: randomUUID(),
    protocolId,
    challengeKeyHash: 'c'.repeat(64),
    issuedAt: now,
    expiresAt: new Date(now.getTime() + 60_000)
  });
  assert.equal(
    await repository.purgeExpired({ at: now, limit: 1 }),
    1,
    'bounded expiry cleanup'
  );
  assert.equal(
    await count(
      'SELECT COUNT(*) AS count FROM altcha_challenges WHERE challenge_key_hash = ?',
      ['c'.repeat(64)]
    ),
    1,
    'unexpired challenge retained'
  );

  const rowsBeforeUnsafeRollback = await count(
    'SELECT COUNT(*) AS count FROM altcha_challenges'
  );
  assert.ok(
    rowsBeforeUnsafeRollback > 0,
    'unsafe rollback fixture contains durable rows'
  );
  await expectNamedGuard(
    '0001-altcha-challenge-ledger.rollback.sql',
    'altcha_0001_rollback_guard_ck',
    'unsafe rollback'
  );
  assert.equal(
    await count('SELECT COUNT(*) AS count FROM altcha_challenges'),
    rowsBeforeUnsafeRollback,
    'unsafe rollback preserves the table and all rows'
  );

  await pool.query('DELETE FROM altcha_challenges');
  await pool.query(
    await migration('0001-altcha-challenge-ledger.rollback.sql')
  );
  await expectOracle(
    '0001-altcha-challenge-ledger.post-rollback.sql',
    'safe post-rollback'
  );

  console.log('ALTCHA runtime verifier passed.');
} finally {
  if (ownsFixture) {
    await dropFixture();
    console.log(
      `cleanup: ${await count("SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 7) = 'altcha_'")} tables.`
    );
  }
  await pool.end();
}
