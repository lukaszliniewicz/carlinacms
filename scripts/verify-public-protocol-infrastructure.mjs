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
  !/^[A-Za-z0-9_]+$/.test(database) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
) {
  throw new Error(
    'The verifier requires a loopback mysql:// or mariadb:// URL and a disposable database name containing test or verify.'
  );
}

const migration = (file) => readFile(path.join(migrationRoot, file), 'utf8');
const referenceMigrationRoot = path.join(
  repositoryRoot,
  'apps',
  'reference-site',
  'drizzle'
);
const referenceSiteMigration = async () => {
  const candidates = (await readdir(referenceMigrationRoot)).filter((file) =>
    /^0007_[^/]+\.sql$/u.test(file)
  );
  if (candidates.length !== 1) {
    throw new Error(
      `Expected exactly one generated reference-site schema-v6-to-v7 migration, found ${candidates.length}.`
    );
  }
  return (
    await readFile(path.join(referenceMigrationRoot, candidates[0]), 'utf8')
  ).replaceAll('--> statement-breakpoint', '');
};
const files = {
  preflight: await migration(
    '0005-public-protocol-infrastructure.preflight.sql'
  ),
  apply: await migration('0005-public-protocol-infrastructure.sql'),
  postflight: await migration(
    '0005-public-protocol-infrastructure.postflight.sql'
  ),
  adoption: await migration(
    '0005-public-protocol-infrastructure.adoption-postflight.sql'
  ),
  rollback: await migration('0005-public-protocol-infrastructure.rollback.sql'),
  postRollback: await migration(
    '0005-public-protocol-infrastructure.post-rollback.sql'
  ),
  firstReceived: {
    preflight: await migration(
      '0006-public-protocol-first-received.preflight.sql'
    ),
    apply: await migration('0006-public-protocol-first-received.sql'),
    postflight: await migration(
      '0006-public-protocol-first-received.postflight.sql'
    ),
    adoption: await migration(
      '0006-public-protocol-first-received.adoption-postflight.sql'
    ),
    rollback: await migration(
      '0006-public-protocol-first-received.rollback.sql'
    ),
    postRollback: await migration(
      '0006-public-protocol-first-received.post-rollback.sql'
    )
  },
  referenceSite: {
    apply: await referenceSiteMigration()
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

async function expectOracle(sql, expected, label) {
  const [rows] = await connection.query(sql);
  const row = resultRow(rows);
  if (!row || Number(row.ok) !== expected)
    throw new Error(
      `${label} returned ${JSON.stringify(row)}; expected ok=${expected}.`
    );
}

async function clearFixture() {
  await connection.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS public_protocol_audit_events;
    DROP TABLE IF EXISTS public_protocol_idempotency_claims;
    DROP TABLE IF EXISTS public_protocol_rate_limits;
    SET FOREIGN_KEY_CHECKS = 1
  `);
}

let ownsFixture = false;
let completed = false;
try {
  const [existingTables] = await connection.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (!Array.isArray(existingTables) || existingTables.length > 0)
    throw new Error(`Refusing to use non-empty database "${database}".`);
  ownsFixture = true;
  await expectOracle(files.preflight, 1, 'Public protocol fresh preflight');
  await connection.query(files.apply);
  await expectOracle(files.postflight, 1, 'Public protocol fresh postflight');
  await expectOracle(files.adoption, 1, 'Public protocol adoption postflight');

  // DATETIME without a fractional precision silently truncates a .900 start
  // to the preceding second. Prove both durable expiry columns retain the
  // complete one-second interval before exercising malformed-shape checks.
  await connection.query(`
    INSERT INTO public_protocol_rate_limits
      (id, protocol_id, partition_hash, window_started_at, window_expires_at)
    VALUES
      ('precision-rate', 'verify.precision', REPEAT('b', 64),
       '2026-08-24 00:00:00.900000', '2026-08-24 00:00:01.900000');
    INSERT INTO public_protocol_idempotency_claims
      (id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
       claim_token_hash, claimed_at, expires_at)
    VALUES
      ('precision-claim', 'verify.precision', REPEAT('c', 64), REPEAT('d', 64),
       REPEAT('e', 64), 'precision-correlation', REPEAT('f', 64),
       '2026-08-24 00:00:00.900000', '2026-08-24 00:00:01.900000')
  `);
  const [precisionRows] = await connection.query(`
    SELECT
      (SELECT COUNT(*) FROM public_protocol_rate_limits
        WHERE id = 'precision-rate' AND window_expires_at > '2026-08-24 00:00:01.899999') AS rate_before_expiry,
      (SELECT COUNT(*) FROM public_protocol_rate_limits
        WHERE id = 'precision-rate' AND window_expires_at <= '2026-08-24 00:00:01.899999') AS rate_premature_reset,
      (SELECT COUNT(*) FROM public_protocol_idempotency_claims
        WHERE id = 'precision-claim' AND expires_at > '2026-08-24 00:00:01.899999') AS claim_before_expiry,
      (SELECT COUNT(*) FROM public_protocol_idempotency_claims
        WHERE id = 'precision-claim' AND expires_at <= '2026-08-24 00:00:01.899999') AS claim_premature_reclaim,
      (SELECT DATE_FORMAT(window_started_at, '%Y-%m-%d %H:%i:%s.%f') FROM public_protocol_rate_limits WHERE id = 'precision-rate') AS rate_started,
      (SELECT DATE_FORMAT(window_expires_at, '%Y-%m-%d %H:%i:%s.%f') FROM public_protocol_rate_limits WHERE id = 'precision-rate') AS rate_expires,
      (SELECT DATE_FORMAT(claimed_at, '%Y-%m-%d %H:%i:%s.%f') FROM public_protocol_idempotency_claims WHERE id = 'precision-claim') AS claim_started,
      (SELECT DATE_FORMAT(expires_at, '%Y-%m-%d %H:%i:%s.%f') FROM public_protocol_idempotency_claims WHERE id = 'precision-claim') AS claim_expires
  `);
  const precision = Array.isArray(precisionRows) ? precisionRows[0] : undefined;
  if (
    !precision ||
    Number(precision.rate_before_expiry) !== 1 ||
    Number(precision.rate_premature_reset) !== 0 ||
    Number(precision.claim_before_expiry) !== 1 ||
    Number(precision.claim_premature_reclaim) !== 0 ||
    precision.rate_started !== '2026-08-24 00:00:00.900000' ||
    precision.rate_expires !== '2026-08-24 00:00:01.900000' ||
    precision.claim_started !== '2026-08-24 00:00:00.900000' ||
    precision.claim_expires !== '2026-08-24 00:00:01.900000'
  ) {
    throw new Error(
      `Public protocol fractional timestamp regression failed: ${JSON.stringify(precision)}.`
    );
  }
  await connection.query(
    "DELETE FROM public_protocol_idempotency_claims WHERE id = 'precision-claim'; DELETE FROM public_protocol_rate_limits WHERE id = 'precision-rate'"
  );

  // Adoption must not resolve JSON_VALID checks by bare constraint name: an
  // unrelated table can carry the same name while the target LONGTEXT column
  // remains unvalidated. Exercise response and facts independently because
  // MariaDB represents native JSON as LONGTEXT plus an implicit check.
  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims MODIFY response LONGTEXT NULL'
  );
  await connection.query(`
    CREATE TABLE public_protocol_unrelated_response_check (
      payload LONGTEXT,
      CONSTRAINT response CHECK (JSON_VALID(payload))
    ) ENGINE=InnoDB
  `);
  await expectOracle(
    files.postflight,
    0,
    'Public protocol fresh postflight unrelated response JSON check'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol adoption unrelated response JSON check'
  );
  await connection.query('DROP TABLE public_protocol_unrelated_response_check');
  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims MODIFY response JSON NULL'
  );

  await connection.query(
    'ALTER TABLE public_protocol_audit_events MODIFY facts LONGTEXT NOT NULL'
  );
  await connection.query(`
    CREATE TABLE public_protocol_unrelated_facts_check (
      payload LONGTEXT,
      CONSTRAINT facts CHECK (JSON_VALID(payload))
    ) ENGINE=InnoDB
  `);
  await expectOracle(
    files.postflight,
    0,
    'Public protocol fresh postflight unrelated facts JSON check'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol adoption unrelated facts JSON check'
  );
  await connection.query('DROP TABLE public_protocol_unrelated_facts_check');
  await connection.query(
    'ALTER TABLE public_protocol_audit_events MODIFY facts JSON NOT NULL'
  );
  await expectOracle(
    files.postflight,
    1,
    'Public protocol restored native JSON postflight'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol restored native JSON adoption'
  );

  await connection.query(
    'ALTER TABLE public_protocol_rate_limits DROP INDEX public_protocol_rate_limit_expiry_idx'
  );
  await expectOracle(files.postflight, 0, 'Public protocol malformed index');
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits ADD KEY public_protocol_rate_limit_expiry_idx (window_expires_at)'
  );
  await expectOracle(
    files.postflight,
    1,
    'Public protocol restored postflight'
  );

  await connection.query(
    'ALTER TABLE public_protocol_rate_limits MODIFY request_count int NULL DEFAULT 0'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol malformed adoption nullability'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits MODIFY request_count int NOT NULL DEFAULT 0'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol restored adoption nullability'
  );

  await connection.query(
    'ALTER TABLE public_protocol_rate_limits MODIFY request_count int NOT NULL DEFAULT 1'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol malformed adoption default'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits MODIFY request_count int NOT NULL DEFAULT 0'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol restored adoption default'
  );

  await connection.query(
    'ALTER TABLE public_protocol_rate_limits DROP CONSTRAINT public_protocol_rate_limit_count_ck'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits ADD CONSTRAINT public_protocol_rate_limit_count_ck CHECK (request_count > -1)'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol malformed adoption check clause'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits DROP CONSTRAINT public_protocol_rate_limit_count_ck'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits ADD CONSTRAINT public_protocol_rate_limit_count_ck CHECK (request_count >= 0)'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol restored adoption check clause'
  );

  await connection.query(
    'ALTER TABLE public_protocol_rate_limits DROP INDEX public_protocol_rate_limit_key_unique'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits ADD KEY public_protocol_rate_limit_key_unique (protocol_id, partition_hash)'
  );
  await expectOracle(
    files.adoption,
    0,
    'Public protocol malformed adoption index uniqueness'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits DROP INDEX public_protocol_rate_limit_key_unique'
  );
  await connection.query(
    'ALTER TABLE public_protocol_rate_limits ADD UNIQUE KEY public_protocol_rate_limit_key_unique (protocol_id, partition_hash)'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol restored adoption index uniqueness'
  );

  // A site-owned Drizzle journal can already have a v5 claim whose lease was
  // reclaimed. Its generated schema-v6-to-v7 migration must safely backfill first
  // receipt before the package-owned 0006 adoption oracle accepts the shape.
  await connection.query(`
    INSERT INTO public_protocol_idempotency_claims
      (id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
       claim_token_hash, status, claimed_at, expires_at, lock_version, created_at, updated_at)
    VALUES
      ('reference-legacy', 'verify.reference', REPEAT('a', 64), REPEAT('b', 64),
       REPEAT('c', 64), 'reference-correlation', REPEAT('d', 64), 'claimed',
       '2026-08-24 00:00:02.123456', '2026-08-24 00:00:03.123456', 2,
       '2026-08-24 00:00:00', '2026-08-24 00:00:02.123456')
  `);
  await connection.query(files.referenceSite.apply);
  await expectOracle(
    files.firstReceived.adoption,
    1,
    'Reference-site generated schema-v7 adoption postflight'
  );
  const [referenceRows] = await connection.query(`
    SELECT
      DATE_FORMAT(received_at, '%Y-%m-%d %H:%i:%s.%f') AS received_at,
      DATE_FORMAT(claimed_at, '%Y-%m-%d %H:%i:%s.%f') AS claimed_at,
      lock_version
    FROM public_protocol_idempotency_claims WHERE id = 'reference-legacy'
  `);
  const referenceClaim = Array.isArray(referenceRows)
    ? referenceRows[0]
    : undefined;
  if (
    !referenceClaim ||
    referenceClaim.received_at !== '2026-08-24 00:00:00.000000' ||
    referenceClaim.claimed_at !== '2026-08-24 00:00:02.123456' ||
    Number(referenceClaim.lock_version) !== 2
  ) {
    throw new Error(
      `Reference-site generated schema-v7 backfill failed: ${JSON.stringify(referenceClaim)}.`
    );
  }
  await connection.query(
    "DELETE FROM public_protocol_idempotency_claims WHERE id = 'reference-legacy'"
  );
  await clearFixture();
  await expectOracle(files.preflight, 1, 'Public protocol v5 reset preflight');
  await connection.query(files.apply);
  await expectOracle(
    files.postflight,
    1,
    'Public protocol v5 reset postflight'
  );
  await expectOracle(
    files.adoption,
    1,
    'Public protocol v5 reset adoption postflight'
  );

  // The schema-v7 upgrade backfills the first receipt from the earlier of the
  // second-precision immutable row creation time and the fractional lease
  // timestamp. Reclamation must never rewrite that value.
  await connection.query(`
    INSERT INTO public_protocol_idempotency_claims
      (id, protocol_id, partition_hash, key_hash, payload_hash, correlation_id,
       claim_token_hash, claimed_at, expires_at, created_at)
    VALUES
      ('legacy-claim', 'verify.legacy', REPEAT('a', 64), REPEAT('b', 64),
       REPEAT('c', 64), 'legacy-correlation', REPEAT('d', 64),
       '2026-08-24 00:00:01.123456', '2026-08-24 00:00:02.123456',
       '2026-08-24 00:00:00')
  `);
  await expectOracle(
    files.firstReceived.preflight,
    1,
    'Public protocol first-received schema-v7 preflight'
  );
  await connection.query(files.firstReceived.apply);
  await expectOracle(
    files.firstReceived.postflight,
    1,
    'Public protocol first-received schema-v7 postflight'
  );
  await expectOracle(
    files.firstReceived.adoption,
    1,
    'Public protocol first-received schema-v7 adoption postflight'
  );
  const [backfillRows] = await connection.query(`
    SELECT
      DATE_FORMAT(received_at, '%Y-%m-%d %H:%i:%s.%f') AS received_at,
      DATE_FORMAT(claimed_at, '%Y-%m-%d %H:%i:%s.%f') AS claimed_at
    FROM public_protocol_idempotency_claims WHERE id = 'legacy-claim'
  `);
  const backfill = Array.isArray(backfillRows) ? backfillRows[0] : undefined;
  if (
    !backfill ||
    backfill.received_at !== '2026-08-24 00:00:00.000000' ||
    backfill.claimed_at !== '2026-08-24 00:00:01.123456'
  ) {
    throw new Error(
      `Public protocol first-received backfill failed: ${JSON.stringify(backfill)}.`
    );
  }

  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims MODIFY received_at DATETIME(6) NULL'
  );
  await expectOracle(
    files.firstReceived.postflight,
    0,
    'Public protocol first-received malformed nullability'
  );
  await expectOracle(
    files.firstReceived.adoption,
    0,
    'Public protocol first-received malformed adoption nullability'
  );
  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims MODIFY received_at DATETIME(6) NOT NULL'
  );
  await expectOracle(
    files.firstReceived.postflight,
    1,
    'Public protocol first-received restored nullability'
  );

  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims DROP CONSTRAINT public_protocol_idempotency_received_claimed_ck'
  );
  await connection.query(
    "ALTER TABLE public_protocol_idempotency_claims ADD CONSTRAINT public_protocol_idempotency_received_claimed_ck CHECK (received_at >= '1000-01-01 00:00:00.000000')"
  );
  await expectOracle(
    files.firstReceived.postflight,
    0,
    'Public protocol first-received malformed chronology'
  );
  await expectOracle(
    files.firstReceived.adoption,
    0,
    'Public protocol first-received malformed adoption chronology'
  );
  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims DROP CONSTRAINT public_protocol_idempotency_received_claimed_ck'
  );
  await connection.query(
    'ALTER TABLE public_protocol_idempotency_claims ADD CONSTRAINT public_protocol_idempotency_received_claimed_ck CHECK (received_at <= claimed_at)'
  );
  await expectOracle(
    files.firstReceived.postflight,
    1,
    'Public protocol first-received restored chronology'
  );

  // A claimed row blocks rollback. The table lock and conditional no-op are
  // deliberately followed by UNLOCK TABLES before the guard raises, so a
  // refused rollback cannot strand the connection in a lock state.
  let firstReceivedRollbackRefused = false;
  try {
    await connection.query(files.firstReceived.rollback);
  } catch (error) {
    firstReceivedRollbackRefused = true;
    if (!/check|constraint/iu.test(String(error?.message ?? error)))
      throw error;
  }
  if (!firstReceivedRollbackRefused)
    throw new Error(
      'Public protocol first-received rollback removed a claimed row timestamp.'
    );
  await expectOracle(
    files.firstReceived.postflight,
    1,
    'Public protocol first-received refused rollback shape'
  );
  await connection.query(
    "UPDATE public_protocol_idempotency_claims SET status = 'completed', response_status = 200, response = JSON_OBJECT('result', JSON_OBJECT('code', 'accepted')), completed_at = claimed_at WHERE id = 'legacy-claim'"
  );
  await connection.query(files.firstReceived.rollback);
  await expectOracle(
    files.firstReceived.postRollback,
    1,
    'Public protocol first-received post-rollback'
  );
  const [completedRows] = await connection.query(
    "SELECT COUNT(*) AS count FROM public_protocol_idempotency_claims WHERE id = 'legacy-claim' AND status = 'completed'"
  );
  if (!Array.isArray(completedRows) || Number(completedRows[0]?.count) !== 1) {
    throw new Error(
      'Public protocol first-received rollback did not preserve completed rows.'
    );
  }
  await connection.query(
    "DELETE FROM public_protocol_idempotency_claims WHERE id = 'legacy-claim'"
  );

  await connection.query(
    "INSERT INTO public_protocol_rate_limits (id, protocol_id, partition_hash, window_started_at, window_expires_at) VALUES ('rollback-guard', 'verify.rollback', REPEAT('a', 64), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL 1 HOUR)"
  );
  let rollbackRefused = false;
  try {
    await connection.query(files.rollback);
  } catch (error) {
    rollbackRefused = true;
    if (!/check|constraint/iu.test(String(error?.message ?? error)))
      throw error;
  }
  if (!rollbackRefused)
    throw new Error(
      'Public protocol rollback unexpectedly removed nonempty durable tables.'
    );
  const [remainingRoutines] = await connection.query(
    'SELECT COUNT(*) AS count FROM information_schema.routines WHERE routine_schema = DATABASE()'
  );
  if (
    !Array.isArray(remainingRoutines) ||
    Number(remainingRoutines[0]?.count) !== 0
  ) {
    throw new Error(
      'A refused public protocol rollback left a persistent routine behind.'
    );
  }
  const [remainingTables] = await connection.query(
    "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('public_protocol_rate_limits', 'public_protocol_idempotency_claims', 'public_protocol_audit_events')"
  );
  if (
    !Array.isArray(remainingTables) ||
    Number(remainingTables[0]?.count) !== 3
  ) {
    throw new Error(
      'Public protocol rollback changed tables despite a nonempty durable row guard.'
    );
  }
  await connection.query(
    "DELETE FROM public_protocol_rate_limits WHERE id = 'rollback-guard'"
  );

  await connection.query(files.rollback);
  await expectOracle(files.postRollback, 1, 'Public protocol post-rollback');
  await clearFixture();
  completed = true;
  console.log(
    `Verified public-protocol 0005/0006 fresh apply, exact adoption, first-received backfill, malformed-shape rejection, and guarded rollback in disposable database "${database}".`
  );
} finally {
  if (ownsFixture && !completed) {
    try {
      await clearFixture();
    } catch {
      /* Preserve the original failure. */
    }
  }
  await connection.end();
}
