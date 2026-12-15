import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';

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
const referenceMigrationRoot = path.join(
  repositoryRoot,
  'apps',
  'reference-site',
  'drizzle'
);
const databaseUrl = process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!databaseUrl)
  throw new Error(
    'MIGRATION_TEST_DATABASE_URL must identify an empty, disposable MariaDB or MySQL database.'
  );
const parsedUrl = new URL(databaseUrl);
const database = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsedUrl.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsedUrl.hostname) ||
  !parsedUrl.username ||
  !/^[A-Za-z0-9_]+$/u.test(database) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
) {
  throw new Error(
    'The verifier requires a loopback mysql:// or mariadb:// URL and a disposable database name containing test or verify.'
  );
}

const migration = async (file) =>
  readFile(path.join(migrationRoot, file), 'utf8');
const referenceSiteMigration = async () => {
  const candidates = (await readdir(referenceMigrationRoot)).filter((file) =>
    /^0008_[^/]+\.sql$/u.test(file)
  );
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one generated reference-site schema-v7-to-v8 migration, found ${candidates.length}.`
    );
  }
  return (
    await readFile(path.join(referenceMigrationRoot, candidates[0]), 'utf8')
  ).replaceAll('--> statement-breakpoint', '');
};
const files = {
  v5: {
    apply: await migration('0005-public-protocol-infrastructure.sql'),
    postflight: await migration(
      '0005-public-protocol-infrastructure.postflight.sql'
    )
  },
  v6: {
    apply: await migration('0006-public-protocol-first-received.sql'),
    postflight: await migration(
      '0006-public-protocol-first-received.postflight.sql'
    )
  },
  v7: {
    preflight: await migration(
      '0007-public-protocol-retryable-claims.preflight.sql'
    ),
    apply: await migration('0007-public-protocol-retryable-claims.sql'),
    postflight: await migration(
      '0007-public-protocol-retryable-claims.postflight.sql'
    ),
    adoption: await migration(
      '0007-public-protocol-retryable-claims.adoption-postflight.sql'
    ),
    rollback: await migration(
      '0007-public-protocol-retryable-claims.rollback.sql'
    ),
    postRollback: await migration(
      '0007-public-protocol-retryable-claims.post-rollback.sql'
    ),
    referenceSite: await referenceSiteMigration()
  }
};
const connection = await createConnection({
  host: parsedUrl.hostname,
  port: Number(parsedUrl.port || 3306),
  user: decodeURIComponent(parsedUrl.username),
  password: decodeURIComponent(parsedUrl.password),
  database,
  multipleStatements: true
});

function resultRow(rows) {
  const candidates = Array.isArray(rows)
    ? rows.flatMap((candidate) =>
        Array.isArray(candidate) ? candidate : [candidate]
      )
    : [];
  return [...candidates]
    .reverse()
    .find(
      (candidate) =>
        candidate && typeof candidate === 'object' && 'ok' in candidate
    );
}

async function expectOracle(statement, expected, label) {
  const [rows] = await connection.query(statement);
  const row = resultRow(rows);
  if (!row || Number(row.ok) !== expected) {
    throw new Error(
      `${label} returned ${JSON.stringify(row)}; expected ok=${expected}.`
    );
  }
}

async function expectReject(statement, label) {
  try {
    await connection.query(statement);
  } catch {
    return;
  }
  throw new Error(`${label} unexpectedly succeeded.`);
}

async function clearFixture() {
  await connection.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS public_protocol_audit_events;
    DROP TABLE IF EXISTS public_protocol_idempotency_claims;
    DROP TABLE IF EXISTS public_protocol_rate_limits;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

async function applyV7() {
  await connection.query(files.v5.apply);
  await connection.query(files.v6.apply);
  await expectOracle(files.v7.preflight, 1, 'v7 preflight');
  await connection.query(files.v7.apply);
  await expectOracle(files.v7.postflight, 1, 'v8 postflight');
}

let ownsFixture = false;
try {
  const [existingTables] = await connection.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (!Array.isArray(existingTables) || existingTables.length > 0) {
    throw new Error(`Refusing to use non-empty database "${database}".`);
  }
  ownsFixture = true;

  // Fresh package installation: v5 and v6 are applied, then the v8 claim
  // state transition is checked through its guarded pre/postflight contract.
  await applyV7();
  await expectOracle(files.v7.adoption, 1, 'fresh v8 adoption postflight');

  // Adoption must validate the already-installed v7 shape without applying
  // the DDL again. Rebuild the disposable fixture to exercise that path.
  await clearFixture();
  await connection.query(files.v5.apply);
  await connection.query(files.v6.apply);
  await connection.query(files.v7.referenceSite);
  await expectOracle(
    files.v7.adoption,
    1,
    'reference-site v8 adoption postflight'
  );

  // A near-miss state must be rejected by the aggregate postflight and become
  // acceptable again only after the exact v8 check is restored.
  await connection.query(
    'ALTER TABLE public_protocol_audit_events DROP CONSTRAINT public_protocol_audit_outcome_ck'
  );
  await connection.query(
    "ALTER TABLE public_protocol_audit_events ADD CONSTRAINT public_protocol_audit_outcome_ck CHECK (outcome IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed'))"
  );
  await expectOracle(
    files.v7.postflight,
    0,
    'v8 postflight rejects audit outcome drift'
  );
  await connection.query(
    'ALTER TABLE public_protocol_audit_events DROP CONSTRAINT public_protocol_audit_outcome_ck'
  );
  await connection.query(
    "ALTER TABLE public_protocol_audit_events ADD CONSTRAINT public_protocol_audit_outcome_ck CHECK (outcome IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed', 'retry-released'))"
  );
  await expectOracle(
    files.v7.postflight,
    1,
    'v8 postflight after audit repair'
  );

  // Runtime lifecycle: retryable rows are response-less, preserve the
  // original claim window, and accept the new audit outcome. Invalid lifecycle
  // combinations remain rejected by the database CHECK constraints.
  await connection.query(`
    INSERT INTO public_protocol_idempotency_claims
      (id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
       status, claim_token_hash, received_at, claimed_at, expires_at)
    VALUES
      ('runtime-retryable', 'verify.runtime', REPEAT('a', 64), REPEAT('b', 64),
       REPEAT('c', 64), 'runtime-correlation', 'retryable', REPEAT('d', 64),
       '2026-08-24 00:00:00.123456', '2026-08-24 00:00:01.123456',
       '2026-08-24 00:05:01.123456');
    INSERT INTO public_protocol_audit_events
      (id, protocol_id, correlation_id, outcome, facts)
    VALUES ('runtime-retry-audit', 'verify.runtime', 'runtime-correlation',
      'retry-released', JSON_OBJECT('transientRetry', TRUE));
  `);
  const [runtimeRows] = await connection.query(`
    SELECT
      status,
      response_status,
      response,
      completed_at,
      DATE_FORMAT(received_at, '%Y-%m-%d %H:%i:%s.%f') AS received_at,
      DATE_FORMAT(claimed_at, '%Y-%m-%d %H:%i:%s.%f') AS claimed_at,
      DATE_FORMAT(expires_at, '%Y-%m-%d %H:%i:%s.%f') AS expires_at
    FROM public_protocol_idempotency_claims WHERE id = 'runtime-retryable'
  `);
  const runtime = Array.isArray(runtimeRows) ? runtimeRows[0] : undefined;
  if (
    !runtime ||
    runtime.status !== 'retryable' ||
    runtime.response_status !== null ||
    runtime.response !== null ||
    runtime.completed_at !== null ||
    runtime.received_at !== '2026-08-24 00:00:00.123456' ||
    runtime.claimed_at !== '2026-08-24 00:00:01.123456' ||
    runtime.expires_at !== '2026-08-24 00:05:01.123456'
  ) {
    throw new Error(
      `Retryable runtime lifecycle did not preserve its durable timestamps: ${JSON.stringify(runtime)}.`
    );
  }
  await expectReject(
    `
    INSERT INTO public_protocol_idempotency_claims
      (id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
       status, claim_token_hash, received_at, claimed_at, expires_at,
       response_status, response, completed_at)
    VALUES ('runtime-invalid', 'verify.runtime', REPEAT('e', 64), REPEAT('f', 64),
      REPEAT('1', 64), 'invalid-correlation', 'retryable', REPEAT('2', 64),
      '2026-08-24 00:00:00.000000', '2026-08-24 00:00:01.000000',
      '2026-08-24 00:05:01.000000', 200, JSON_OBJECT('result', JSON_OBJECT('code', 'bad')), NOW())
  `,
    'retryable response lifecycle'
  );

  // Rollback is refused while retryable work exists, and its retry-released
  // audit evidence is an equally durable downgrade barrier. Only after both
  // the transient row and its audit evidence are explicitly handled may the
  // exact v7 contract be restored.
  await expectReject(files.v7.rollback, 'guarded v8 rollback');
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS sveltekit_0007_rollback_guard'
  );
  await expectOracle(files.v7.postflight, 1, 'v8 shape after refused rollback');
  await connection.query(
    "DELETE FROM public_protocol_idempotency_claims WHERE id = 'runtime-retryable'"
  );
  await expectReject(
    files.v7.rollback,
    'guarded rollback with retained retry audit evidence'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS sveltekit_0007_rollback_guard'
  );
  await expectOracle(
    files.v7.postflight,
    1,
    'v8 shape after retained audit refusal'
  );
  await connection.query(
    "DELETE FROM public_protocol_audit_events WHERE id = 'runtime-retry-audit'"
  );
  await connection.query(files.v7.rollback);
  await expectOracle(files.v7.postRollback, 1, 'v7 post-rollback shape');
  await clearFixture();
  console.log(
    'Public protocol retryable-claims migration verification passed.'
  );
} finally {
  if (ownsFixture) {
    try {
      await clearFixture();
    } catch {
      // Preserve the original verification failure; cleanup is best effort.
    }
  }
  await connection.end();
}
