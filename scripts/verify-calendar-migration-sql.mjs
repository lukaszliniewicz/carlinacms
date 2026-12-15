import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { parseDisposableDatabaseUrl } from './verification/disposable-database.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationRoot = path.join(root, 'packages/modules/calendar/migrations');
const target = parseDisposableDatabaseUrl(
  process.env.MIGRATION_TEST_DATABASE_URL,
  'MIGRATION_TEST_DATABASE_URL'
);
const databaseName = target.databaseName;
const migrationFile = (name) =>
  readFile(path.join(migrationRoot, name), 'utf8');

const v1 = {
  preflight: await migrationFile('0001-calendar-sync-foundation.preflight.sql'),
  apply: await migrationFile('0001-calendar-sync-foundation.sql'),
  postflight: await migrationFile(
    '0001-calendar-sync-foundation.postflight.sql'
  )
};
const v2Files = {
  preflight: '0002-publication-range-evidence.preflight.sql',
  apply: '0002-publication-range-evidence.sql',
  postflight: '0002-publication-range-evidence.postflight.sql',
  adoption: '0002-publication-range-evidence.adoption-postflight.sql',
  rollback: '0002-publication-range-evidence.rollback.sql',
  postRollback: '0002-publication-range-evidence.post-rollback.sql'
};
const v2 = Object.fromEntries(
  await Promise.all(
    Object.entries(v2Files).map(async ([key, name]) => [
      key,
      await migrationFile(name)
    ])
  )
);
const manifest = JSON.parse(await migrationFile('manifest.json'));
const v2Manifest = manifest.migrations?.find(
  (item) => item.id === '@carlinacms/module-calendar:0002'
);
const manifestChecksums = {
  preflight: v2Manifest?.safety?.preflight?.checksum,
  apply: v2Manifest?.checksum,
  postflight: v2Manifest?.safety?.postflight?.checksum,
  adoption: v2Manifest?.adoption?.postflight?.checksum,
  rollback: v2Manifest?.safety?.rollback?.checksum,
  postRollback: v2Manifest?.safety?.postRollback?.checksum
};
for (const [key, sql] of Object.entries(v2)) {
  if (
    createHash('sha256').update(sql).digest('hex') !== manifestChecksums[key]
  ) {
    throw new Error(
      `Calendar 0002 ${key} SQL does not match its migration manifest.`
    );
  }
}
if (manifest.schemaVersion !== 2 || v2.postflight !== v2.adoption) {
  throw new Error(
    'Calendar 0002 migration metadata or adoption oracle is invalid.'
  );
}

const rangeConstraint =
  /ADD CONSTRAINT calendar_publications_dates_ck CHECK \([\s\S]*\)\s*;\s*$/u
    .exec(v2.apply)?.[0]
    .replace(/;\s*$/u, '');
if (!rangeConstraint)
  throw new Error(
    'Calendar 0002 range CHECK cannot be restored from apply SQL.'
  );

const connection = await createConnection({
  host: target.host,
  port: target.port,
  user: target.username,
  password: target.password,
  database: databaseName,
  multipleStatements: true
});

function oracleRows(result) {
  if (!Array.isArray(result)) return [];
  return result
    .flatMap((item) => (Array.isArray(item) ? item : [item]))
    .filter(
      (item) => item && typeof item === 'object' && Object.hasOwn(item, 'ok')
    );
}

async function expectOracle(sql, label, message) {
  const [result] = await connection.query(sql);
  const rows = oracleRows(result);
  if (
    rows.length !== 1 ||
    Number(rows[0].ok) !== 1 ||
    rows[0].message !== message
  ) {
    throw new Error(
      `${label} did not return its one exact aggregate success row.`
    );
  }
  console.log(`Passed: ${label}`);
}

async function expectNamedGuard(sql, name, label) {
  try {
    await connection.query(sql);
  } catch (error) {
    const errno = Number(error?.errno);
    const detail = String(error?.sqlMessage ?? error?.message ?? '');
    if ((errno === 3819 || errno === 4025) && detail.includes(name)) {
      console.log(`Passed: ${label} rejected by ${name}`);
      return;
    }
    throw new Error(`${label} failed for an unexpected database reason.`, {
      cause: error
    });
  }
  throw new Error(`${label} accepted schema or rows that must be rejected.`);
}

async function publicationSnapshot() {
  const [rows] = await connection.query(`
    SELECT COUNT(*) AS rowCount,
      COALESCE(SUM(start_date IS NOT NULL), 0) AS rangedCount,
      SHA2(GROUP_CONCAT(CONCAT_WS('|', id,
        COALESCE(CAST(start_date AS CHAR), '<NULL>'),
        COALESCE(CAST(end_date AS CHAR), '<NULL>'),
        source_revision, state, evidence_hash)
        ORDER BY BINARY id SEPARATOR ';'), 256) AS rowHash
    FROM calendar_publications
  `);
  const [columnRows] = await connection.query(`
    SELECT COUNT(*) AS columnCount FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'calendar_publications'
  `);
  const [checkRows] = await connection.query(`
    SELECT COUNT(*) AS checkCount FROM information_schema.table_constraints
    WHERE constraint_schema = DATABASE() AND table_name = 'calendar_publications'
      AND constraint_type = 'CHECK'
  `);
  return {
    rowCount: Number(rows[0]?.rowCount),
    rangedCount: Number(rows[0]?.rangedCount),
    rowHash: rows[0]?.rowHash,
    columnCount: Number(columnRows[0]?.columnCount),
    checkCount: Number(checkRows[0]?.checkCount)
  };
}

function assertSnapshot(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label} changed the publication rows or schema unexpectedly.`
    );
  }
}

async function assertLegacyRow(label) {
  const [rows] = await connection.query(`
    SELECT id, connection_id AS connectionId, source_revision AS sourceRevision,
      state, evidence_hash AS evidenceHash FROM calendar_publications
    ORDER BY BINARY id
  `);
  if (
    JSON.stringify(rows) !==
    JSON.stringify([
      {
        id: 'legacy-publication',
        connectionId: 'range-connection',
        sourceRevision: 1,
        state: 'active',
        evidenceHash: 'c'.repeat(64)
      }
    ])
  ) {
    throw new Error(
      `${label} did not preserve the original legacy publication.`
    );
  }
}

async function cleanupFixture() {
  await connection.query(`
    DROP TABLE IF EXISTS calendar_transition_audits,
      calendar_command_receipts, calendar_publications, calendar_events,
      calendar_sync_states, calendar_connections
  `);
}

let ownsFixture = false;
let failure;
try {
  const [existing] = await connection.query(`
    SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()
  `);
  if (!Array.isArray(existing) || existing.length !== 0) {
    throw new Error(
      `Refusing non-empty Calendar verification schema ${databaseName}.`
    );
  }
  ownsFixture = true;
  const [engineRows] = await connection.query(
    'SELECT @@version AS version, @@version_comment AS versionComment'
  );
  const engine = `${engineRows[0]?.version ?? 'unknown'} ${engineRows[0]?.versionComment ?? ''}`;
  console.log(
    `Calendar migration SQL verifier: ${engine.trim()}, owned schema ${databaseName}`
  );

  await expectOracle(v1.preflight, 'v1 preflight', 'ready');
  await connection.query(v1.apply);
  await expectOracle(
    v1.postflight,
    'v1 exact oracle after apply',
    'exact-calendar-v1'
  );
  await expectOracle(
    v2.preflight,
    'v2 preflight against v1',
    'ready-calendar-v1'
  );

  await connection.query(`
    INSERT INTO calendar_connections (
      id, code, label, provider_key, provider_calendar_key,
      credential_reference, resource_reference, direction, timezone,
      staleness_threshold_seconds
    ) VALUES (
      'range-connection', 'range-code', 'Range probe', 'test-provider',
      REPEAT('a', 64), 'test-credential', 'test-resource', 'export', 'UTC', 300
    )
  `);
  await connection.query(`
    INSERT INTO calendar_publications (
      id, connection_id, publication_key_hash, source_revision, state,
      evidence_hash, last_published_at, last_observed_at
    ) VALUES (
      'legacy-publication', 'range-connection', REPEAT('b', 64), 1,
      'active', REPEAT('c', 64), '2026-10-12 10:00:00', '2026-10-12 10:00:00'
    )
  `);

  await connection.query(v2.apply);
  await expectOracle(v2.postflight, 'v2 exact postflight', 'exact-calendar-v2');
  await expectOracle(v2.adoption, 'v2 exact adoption', 'exact-calendar-v2');
  await expectNamedGuard(
    v2.postRollback,
    'calendar_0002_postflight_guard_ck',
    'v2 post-rollback against applied v2'
  );
  const legacyAfterApply = await publicationSnapshot();
  if (
    legacyAfterApply.rowCount !== 1 ||
    legacyAfterApply.rangedCount !== 0 ||
    legacyAfterApply.columnCount !== 19 ||
    legacyAfterApply.checkCount !== 9
  ) {
    throw new Error('Calendar v2 did not retain the unknown legacy row.');
  }

  await connection.query(`
    INSERT INTO calendar_publications (
      id, connection_id, publication_key_hash, source_revision, state,
      evidence_hash, start_date, end_date, last_published_at, last_observed_at
    ) VALUES (
      'known-publication', 'range-connection', REPEAT('d', 64), 1,
      'active', REPEAT('e', 64), '2026-10-15', '2026-10-17',
      '2026-10-12 10:00:00', '2026-10-12 10:00:00'
    )
  `);
  const beforeRefusal = await publicationSnapshot();
  if (
    beforeRefusal.rowCount !== 2 ||
    beforeRefusal.rangedCount !== 1 ||
    beforeRefusal.columnCount !== 19 ||
    beforeRefusal.checkCount !== 9 ||
    !/^[0-9a-f]{64}$/u.test(beforeRefusal.rowHash)
  ) {
    throw new Error('Calendar rollback refusal fixture has the wrong shape.');
  }
  await expectNamedGuard(
    v2.rollback,
    'calendar_0002_rollback_guard_ck',
    'v2 rollback with range evidence'
  );
  assertSnapshot(
    await publicationSnapshot(),
    beforeRefusal,
    'Refused Calendar rollback'
  );
  await expectOracle(
    v2.postflight,
    'v2 exact oracle after refused rollback',
    'exact-calendar-v2'
  );
  console.log(
    `Passed: range-bearing rollback preserved row hash ${beforeRefusal.rowHash}`
  );

  await connection.query(
    "DELETE FROM calendar_publications WHERE id = 'known-publication'"
  );
  await connection.query(v2.rollback);
  await expectOracle(
    v2.postRollback,
    'v1 exact post-rollback',
    'exact-calendar-v1'
  );
  await expectOracle(
    v1.postflight,
    'v1 exact oracle after rollback',
    'exact-calendar-v1'
  );
  await assertLegacyRow('First rollback');
  console.log('Passed: unknown legacy publication survived rollback');

  await expectOracle(v2.preflight, 'v2 reapply preflight', 'ready-calendar-v1');
  await connection.query(v2.apply);
  await expectOracle(
    v2.postflight,
    'v2 exact oracle after reapply',
    'exact-calendar-v2'
  );
  const afterReapply = await publicationSnapshot();
  if (afterReapply.rowCount !== 1 || afterReapply.rangedCount !== 0) {
    throw new Error(
      'Calendar v2 reapply changed the unknown legacy publication.'
    );
  }

  await connection.query(
    'ALTER TABLE calendar_publications DROP CONSTRAINT calendar_publications_dates_ck'
  );
  await expectNamedGuard(
    v2.postflight,
    'calendar_0002_postflight_guard_ck',
    'v2 oracle with missing range CHECK'
  );
  await connection.query(
    `ALTER TABLE calendar_publications ${rangeConstraint}`
  );
  await expectOracle(
    v2.postflight,
    'v2 oracle after restoring range CHECK',
    'exact-calendar-v2'
  );

  await connection.query(`
    UPDATE calendar_publications
    SET start_date = '2026-10-20', end_date = '2026-10-21'
    WHERE id = 'legacy-publication'
  `);
  await connection.query(
    'ALTER TABLE calendar_publications MODIFY start_date DATE NOT NULL'
  );
  await expectNamedGuard(
    v2.postflight,
    'calendar_0002_postflight_guard_ck',
    'v2 oracle with wrong start_date nullability'
  );
  await connection.query(
    'ALTER TABLE calendar_publications MODIFY start_date DATE NULL'
  );
  await connection.query(`
    UPDATE calendar_publications SET start_date = NULL, end_date = NULL
    WHERE id = 'legacy-publication'
  `);
  await expectOracle(
    v2.postflight,
    'v2 oracle after restoring date nullability',
    'exact-calendar-v2'
  );

  const beforeFinalRollback = await publicationSnapshot();
  if (
    beforeFinalRollback.rowCount !== 1 ||
    beforeFinalRollback.rangedCount !== 0
  ) {
    throw new Error('Final Calendar rollback fixture is not unknown-only.');
  }
  await connection.query(v2.rollback);
  await expectOracle(
    v2.postRollback,
    'final v1 exact post-rollback',
    'exact-calendar-v1'
  );
  await assertLegacyRow('Final rollback');
  console.log(
    'Passed: final unknown-only rollback preserved legacy publication'
  );
} catch (error) {
  failure = error;
} finally {
  if (ownsFixture) {
    try {
      await cleanupFixture();
      console.log(`Cleaned Calendar fixture from ${databaseName}`);
    } catch (error) {
      failure = failure
        ? new AggregateError(
            [failure, error],
            'Calendar verifier and cleanup failed.'
          )
        : error;
    }
  }
  try {
    await connection.end();
  } catch (error) {
    failure = failure
      ? new AggregateError(
          [failure, error],
          'Calendar verifier and connection close failed.'
        )
      : error;
  }
}
if (failure) throw failure;
