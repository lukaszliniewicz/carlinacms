import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { normalizePolicyTableDefinitionForComparison } from './booking-policy-ddl-comparator.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationRoot = path.join(root, 'packages/modules/booking/migrations');
const durableIntegrationMigration = await readFile(
  path.join(
    root,
    'packages/cms-sveltekit/migrations/0004-durable-integration-work.sql'
  ),
  'utf8'
);
const url = process.env.MIGRATION_TEST_DATABASE_URL?.trim();

if (!url) throw new Error('MIGRATION_TEST_DATABASE_URL is required.');
const parsed = new URL(url);
const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !/^[A-Za-z0-9_]+$/u.test(database) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
) {
  throw new Error(
    'Booking migration verification requires a loopback disposable test/verify database.'
  );
}

async function migrationFiles(base) {
  const file = (suffix) =>
    readFile(
      path.join(migrationRoot, `${base}${suffix ? `.${suffix}` : ''}.sql`),
      'utf8'
    );
  const [preflight, apply, postflight, adoption, rollback, postRollback] =
    await Promise.all([
      file('preflight'),
      file(''),
      file('postflight'),
      file('adoption-postflight'),
      file('rollback'),
      file('post-rollback')
    ]);
  return { preflight, apply, postflight, adoption, rollback, postRollback };
}

const v1 = await migrationFiles('0001-booking-resource-foundation');
const v2 = await migrationFiles('0002-booking-pricing-foundation');
const v3 = await migrationFiles('0003-booking-immutable-quotes');
const v4 = await migrationFiles('0004-booking-holds-and-reservations');
const v5 = await migrationFiles('0005-booking-reservation-policies');
const v6 = await migrationFiles('0006-trusted-reservation-intake');
const v7 = await migrationFiles('0007-booking-privacy-retention');
const v8 = await migrationFiles('0008-public-reservation-completion');
const v9 = await migrationFiles('0009-communication-dispatch-schema');
const v10 = await migrationFiles('0010-public-reservation-resume-flows');
const v11 = await migrationFiles('0011-booking-payment-domain');
const v12 = await migrationFiles('0012-public-payment-resume-flows');
const v13 = await migrationFiles('0013-external-availability-channels');
const v14 = await migrationFiles('0014-payment-schedule-snapshot-v2');
const v15 = await migrationFiles('0015-reservation-stay-lifecycle');
const v16 = await migrationFiles('0016-reservation-cancellation-requests');
const v17 = await migrationFiles('0017-reservation-cancellation-completion');
const v18 = await migrationFiles('0018-communication-delivery-safety');
const v19 = await migrationFiles('0019-scheduled-communications');
const v20 = await migrationFiles('0020-reservation-policy-security-deposit');
const v21 = await migrationFiles('0021-reservation-policy-retained-deposit');
const v22 = await migrationFiles('0022-stay-length-discounts');
const v23 = await migrationFiles('0023-minimum-stay-date-match');
const v24 = await migrationFiles('0024-reservation-price-adjustments');
if (v24.postflight !== v24.adoption) {
  throw new Error(
    'Booking 0024 postflight and adoption postflight must be byte-identical.'
  );
}
if (v12.postflight !== v12.adoption) {
  throw new Error(
    'Booking 0012 postflight and adoption postflight must be byte-identical.'
  );
}
if (v13.postflight !== v13.adoption) {
  throw new Error(
    'Booking 0013 postflight and adoption postflight must be byte-identical.'
  );
}
if (v14.postflight !== v14.adoption) {
  throw new Error(
    'Booking 0014 postflight and adoption postflight must be byte-identical.'
  );
}
if (v15.postflight !== v15.adoption) {
  throw new Error(
    'Booking 0015 postflight and adoption postflight must be byte-identical.'
  );
}
if (v16.postflight !== v16.adoption) {
  throw new Error(
    'Booking 0016 postflight and adoption postflight must be byte-identical.'
  );
}
if (v17.postflight !== v17.adoption) {
  throw new Error(
    'Booking 0017 postflight and adoption postflight must be byte-identical.'
  );
}
if (v18.postflight !== v18.adoption || v18.preflight !== v18.postRollback) {
  throw new Error(
    'Booking 0018 adoption and rollback oracles must match their primary counterparts.'
  );
}
const v20PreflightLeadComment =
  '/* Verify the complete v19 Booking schema before applying 0020. */\n';
const v20PostRollbackLeadComment =
  '/* Verify the complete v19 Booking schema after rollback of 0020. */\n';
const v20PreflightAsPostRollback = v20.preflight.startsWith(
  v20PreflightLeadComment
)
  ? v20.preflight
      .slice(v20PreflightLeadComment.length)
      .replaceAll('0020_preflight', '0020_post_rollback')
      .replaceAll('0020-preflight', '0020-post-rollback')
  : undefined;
const v20PostRollbackComparable = v20.postRollback.startsWith(
  v20PostRollbackLeadComment
)
  ? v20.postRollback.slice(v20PostRollbackLeadComment.length)
  : undefined;
if (
  v20.postflight !== v20.adoption ||
  v20PreflightAsPostRollback !== v20PostRollbackComparable
) {
  throw new Error(
    'Booking 0020 adoption and rollback oracles must match their primary counterparts.'
  );
}
const v21PreflightLeadComment =
  '/* Verify the complete v20 Booking schema before applying 0021. */\n';
const v21PostRollbackLeadComment =
  '/* Verify the complete v20 Booking schema after rollback of 0021. */\n';
const v21PreflightAsPostRollback = v21.preflight.startsWith(
  v21PreflightLeadComment
)
  ? v21.preflight
      .slice(v21PreflightLeadComment.length)
      .replaceAll('0021_preflight', '0021_post_rollback')
      .replaceAll('0021-preflight', '0021-post-rollback')
  : undefined;
const v21PostRollbackComparable = v21.postRollback.startsWith(
  v21PostRollbackLeadComment
)
  ? v21.postRollback.slice(v21PostRollbackLeadComment.length)
  : undefined;
if (
  v21.postflight !== v21.adoption ||
  v21PreflightAsPostRollback !== v21PostRollbackComparable
) {
  throw new Error(
    'Booking 0021 adoption and rollback oracles must match their primary counterparts.'
  );
}
const v19PreflightLeadComment =
  '/* Verify the complete v18 Booking schema before applying the v19 scheduled ledger. */\n';
const v19PostRollbackLeadComment =
  '/* Verify the complete v18 Booking schema after an empty-only v19 rollback. */\n';
const v19PreflightAsPostRollback = v19.preflight.startsWith(
  v19PreflightLeadComment
)
  ? v19.preflight
      .slice(v19PreflightLeadComment.length)
      .replaceAll('0019_preflight', '0019_post_rollback')
      .replaceAll('0019-preflight', '0019-post-rollback')
  : undefined;
const v19PostRollbackComparable = v19.postRollback.startsWith(
  v19PostRollbackLeadComment
)
  ? v19.postRollback.slice(v19PostRollbackLeadComment.length)
  : undefined;
if (
  v19.postflight !== v19.adoption ||
  v19PreflightAsPostRollback !== v19PostRollbackComparable
) {
  throw new Error(
    'Booking 0019 adoption and rollback oracles must match their primary counterparts.'
  );
}
const v7IntakeLifecycleExpression = `(state = 'draft' AND privacy_state = 'active' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NULL AND snapshot IS NULL AND prepared_at IS NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = 'prepared' AND privacy_state IN ('active', 'restricted') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = 'confirmed' AND privacy_state IN ('active', 'restricted') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NULL) OR (state = 'prepared' AND privacy_state = 'anonymized' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at) OR (state = 'confirmed' AND privacy_state = 'anonymized' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at)`;
const v11ScheduleItemBindingCheck = `(state = 'pending-binding' AND obligation_id IS NULL AND provisioning_started_at IS NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'provisioning' AND obligation_id IS NULL AND provisioning_started_at IS NOT NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state = 'expired-unprovisioned' AND obligation_id IS NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL) OR (state IN ('bound', 'bound-expired', 'partial', 'settled') AND obligation_id IS NOT NULL AND provisioning_started_at IS NOT NULL AND bound_at IS NOT NULL)`;
const v11ScheduleItemTimestampOrderCheck = `(provisioning_started_at IS NULL OR provisioning_started_at >= created_at) AND (bound_at IS NULL OR (provisioning_started_at IS NOT NULL AND bound_at >= provisioning_started_at)) AND (settled_at IS NULL OR (bound_at IS NOT NULL AND settled_at >= bound_at))`;
const connection = await createConnection({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database,
  multipleStatements: true
});
const [serverRows] = await connection.query(
  'SELECT @@version AS version, @@version_comment AS version_comment'
);
const serverInfo = Array.isArray(serverRows) ? serverRows[0] : undefined;
const serverIdentity = `${serverInfo?.version ?? ''} ${serverInfo?.version_comment ?? ''}`;
const isMariaDb = /mariadb/iu.test(serverIdentity);
const dropCheckClause = isMariaDb ? 'DROP CONSTRAINT' : 'DROP CHECK';

function oracle(rows) {
  const values = Array.isArray(rows)
    ? rows.flatMap((item) => (Array.isArray(item) ? item : [item]))
    : [];
  const candidates = values.filter(
    (item) => item && typeof item === 'object' && 'ok' in item
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

async function expectOracle(statement, expected, label) {
  let rows;
  try {
    [rows] = await connection.query(statement);
  } catch (error) {
    if (label === 'Booking 0021 exact v21 postflight') {
      try {
        const [summaryRows] = await connection.query(`SELECT
          @@version AS server_version,
          @booking_0015_engine AS engine,
          @booking_0017_predecessor_violation AS predecessor_violation,
          @booking_0017_check_count AS check_count,
          @booking_0017_matched_check_count AS matched_check_count,
          (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests') AS column_count`);
        const [columnRows] =
          await connection.query(`SELECT column_name, ordinal_position, column_type, is_nullable, character_set_name, collation_name
          FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests'
          ORDER BY ordinal_position`);
        const [checkRows] =
          await connection.query(`SELECT tc.constraint_name, cc.check_clause
          FROM information_schema.table_constraints AS tc
          JOIN information_schema.check_constraints AS cc
            ON cc.constraint_schema = tc.constraint_schema
           AND cc.constraint_name = tc.constraint_name
          WHERE tc.constraint_schema = DATABASE()
            AND tc.table_name = 'booking_cancellation_requests'
            AND tc.constraint_type = 'CHECK'
            AND tc.constraint_name IN ('booking_cancellation_requests_resolution_ck', 'resolution')
          ORDER BY tc.constraint_name`);
        const [resolutionMatchRows] =
          await connection.query(`SELECT actual.constraint_name, actual.normalized_clause,
            (expected.constraint_name IS NOT NULL) AS exact_expected_match
          FROM carlinacms_0017_checks AS actual
          LEFT JOIN carlinacms_0017_check_variants AS expected
            ON expected.constraint_name = actual.constraint_name
           AND expected.normalized_clause = actual.normalized_clause
          WHERE actual.constraint_name IN ('booking_cancellation_requests_resolution_ck', 'resolution')
          ORDER BY actual.constraint_name`);
        const [resolutionExpectedRows] =
          await connection.query(`SELECT constraint_name, normalized_clause
          FROM carlinacms_0017_check_variants
          WHERE constraint_name IN ('booking_cancellation_requests_resolution_ck', 'resolution')
          ORDER BY constraint_name, normalized_clause`);
        throw new Error(
          `${error.message}; v21 cancellation diagnostics=${JSON.stringify({ summaryRows, columnRows, checkRows, resolutionMatchRows, resolutionExpectedRows })}`,
          { cause: error }
        );
      } catch (diagnosticError) {
        if (
          diagnosticError instanceof Error &&
          diagnosticError.message.startsWith(
            `${error.message}; v21 cancellation diagnostics=`
          )
        ) {
          throw diagnosticError;
        }
        throw new Error(
          `${error.message}; v21 cancellation diagnostic query failed: ${diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError)}`,
          { cause: diagnosticError }
        );
      }
    }
    if (label === 'Booking 0020 exact v19 preflight') {
      try {
        const [summaryRows] = await connection.query(`SELECT
          @booking_0020_policy_columns_ok AS policy_columns_ok,
          @booking_0020_policy_columns AS policy_columns,
          @booking_0020_policy_indexes_ok AS policy_indexes_ok,
          @booking_0020_policy_indexes AS policy_indexes,
          @booking_0020_policy_foreign_keys_ok AS policy_foreign_keys_ok,
          @booking_0020_policy_foreign_keys AS policy_foreign_keys,
          @booking_0020_policy_check_names AS policy_check_names,
          @booking_0020_policy_check_clause_ok AS policy_check_clause_ok,
          @booking_0020_policy_checks_ok AS policy_checks_ok,
          @booking_0020_policy_schema_ok AS policy_schema_ok`);
        throw new Error(
          `${error.message}; v20 policy diagnostics=${JSON.stringify(summaryRows)}`,
          { cause: error }
        );
      } catch (diagnosticError) {
        if (
          diagnosticError instanceof Error &&
          diagnosticError.message.startsWith(
            `${error.message}; v20 policy diagnostics=`
          )
        ) {
          throw diagnosticError;
        }
        throw new Error(
          `${error.message}; v20 policy diagnostic query failed: ${diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError)}`,
          { cause: diagnosticError }
        );
      }
    }
    if (label === 'Booking 0015 exact v14 preflight') {
      try {
        const [summaryRows] = await connection.query(`SELECT
          @booking_0015_engine AS engine,
          @booking_0015_reservation_check_count AS reservation_check_count,
          @booking_0015_reservation_exact_check_count AS reservation_exact_check_count,
          @booking_0015_fk_count AS reservation_fk_count,
          @booking_0015_exact_fk_count AS reservation_exact_fk_count,
          (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_column_count,
          (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_index_count,
          (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_index_part_count,
          (SELECT COUNT(*) FROM booking_reservations WHERE NOT (state = 'confirmed' AND lock_version = 1 AND updated_at = created_at AND confirmed_at = created_at)) AS invalid_row_count`);
        const [unmatchedRows] =
          await connection.query(`SELECT actual.constraint_name, actual.normalized_clause
          FROM carlinacms_0015_predecessor_checks AS actual
          LEFT JOIN carlinacms_0015_predecessor_check_variants AS expected
            ON expected.constraint_name = actual.constraint_name
           AND expected.normalized_clause = actual.normalized_clause
          WHERE expected.constraint_name IS NULL
          ORDER BY actual.constraint_name`);
        throw new Error(
          `${error.message}; v14 diagnostics=${JSON.stringify({ summaryRows, unmatchedRows })}`,
          { cause: error }
        );
      } catch (diagnosticError) {
        if (
          diagnosticError instanceof Error &&
          diagnosticError.message.startsWith(
            `${error.message}; v14 diagnostics=`
          )
        ) {
          throw diagnosticError;
        }
        throw new Error(
          `${error.message}; v14 diagnostic query failed: ${diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError)}`,
          { cause: diagnosticError }
        );
      }
    }
    if (label === 'Booking 0015 exact v15 postflight') {
      try {
        const [summaryRows] = await connection.query(`SELECT
          @booking_0015_engine AS engine,
          @booking_0015_reservation_check_count AS reservation_check_count,
          @booking_0015_reservation_exact_check_count AS reservation_exact_check_count,
          @booking_0015_fk_count AS reservation_fk_count,
          @booking_0015_exact_fk_count AS reservation_exact_fk_count,
          (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND UPPER(engine) = 'INNODB') AS reservation_innodb_count,
          (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_column_count,
          (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND ((column_name = 'checked_in_at' AND ordinal_position = 16 AND column_type = 'datetime(6)' AND is_nullable = 'YES') OR (column_name = 'completed_at' AND ordinal_position = 17 AND column_type = 'datetime(6)' AND is_nullable = 'YES'))) AS reservation_new_column_count,
          (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_index_count,
          (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_index_part_count,
          (SELECT GROUP_CONCAT(DISTINCT index_name ORDER BY index_name SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_indexes,
          (SELECT GROUP_CONCAT(CONCAT(index_name, ':', seq_in_index, ':', column_name) ORDER BY index_name, seq_in_index SEPARATOR '|') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') AS reservation_index_signature,
          (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND (index_name, non_unique, seq_in_index, column_name) IN (('booking_reservations_created_id_idx', 1, 1, 'created_at'), ('booking_reservations_created_id_idx', 1, 2, 'id'), ('booking_reservations_resource_created_id_idx', 1, 1, 'resource_id'), ('booking_reservations_resource_created_id_idx', 1, 2, 'created_at'), ('booking_reservations_resource_created_id_idx', 1, 3, 'id'))) AS reservation_new_index_part_count,
          (SELECT COUNT(*) FROM booking_reservations WHERE NOT ((state = 'confirmed' AND checked_in_at IS NULL AND completed_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = 'checked-in' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = 'completed' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at))) AS reservation_invalid_row_count,
          (SELECT contract_ok FROM carlinacms_0015_reservation_contract LIMIT 1) AS reservation_contract_ok`);
        const [unmatchedRows] =
          await connection.query(`SELECT actual.constraint_name, actual.normalized_clause
          FROM carlinacms_0015_reservation_checks AS actual
          LEFT JOIN carlinacms_0015_reservation_check_variants AS expected
            ON expected.constraint_name = actual.constraint_name
           AND expected.normalized_clause = actual.normalized_clause
          WHERE expected.constraint_name IS NULL
          ORDER BY actual.constraint_name`);
        throw new Error(
          `${error.message}; diagnostics=${JSON.stringify({ summaryRows, unmatchedRows })}`,
          { cause: error }
        );
      } catch (diagnosticError) {
        if (
          diagnosticError instanceof Error &&
          diagnosticError.message.startsWith(`${error.message}; diagnostics=`)
        ) {
          throw diagnosticError;
        }
        throw new Error(
          `${error.message}; diagnostic query failed: ${diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError)}`,
          { cause: diagnosticError }
        );
      }
    }
    throw error;
  }
  const value = oracle(rows);
  if (!value || Number(value.ok) !== expected) {
    throw new Error(
      `${label} returned ${JSON.stringify(value)}; expected ok=${expected}.`
    );
  }
}

const expectedRejectionErrors = new Map([
  ['ER_CHECK_CONSTRAINT_VIOLATED', 3819],
  ['ER_CONSTRAINT_FAILED', 4025],
  ['ER_INVALID_JSON_TEXT', 3140],
  ['ER_DUP_ENTRY', 1062],
  ['ER_NO_REFERENCED_ROW', 1216],
  ['ER_NO_REFERENCED_ROW_2', 1452],
  ['ER_ROW_IS_REFERENCED', 1217],
  ['ER_ROW_IS_REFERENCED_2', 1451],
  ['ER_BAD_NULL_ERROR', 1048],
  ['ER_TRUNCATED_WRONG_VALUE', 1292],
  ['ER_WRONG_VALUE', 1525]
]);

function databaseErrorInfo(error) {
  if (!error || typeof error !== 'object') {
    return { code: '', errno: undefined, sqlState: '', message: String(error) };
  }
  return {
    code: typeof error.code === 'string' ? error.code : '',
    errno: error.errno === undefined ? undefined : Number(error.errno),
    sqlState: typeof error.sqlState === 'string' ? error.sqlState : '',
    message: [error.sqlMessage, error.message]
      .filter((value) => typeof value === 'string')
      .join(' ')
  };
}

function isExpectedRejectionError(error) {
  const { code, errno } = databaseErrorInfo(error);
  const expectedErrno = expectedRejectionErrors.get(code);
  if (expectedErrno !== undefined) {
    return errno === undefined || errno === expectedErrno;
  }
  // Some connector/error wrappers preserve only the engine errno. Keep this
  // fallback limited to the known integrity/data-validation errors above.
  return (
    errno !== undefined && [...expectedRejectionErrors.values()].includes(errno)
  );
}

function isNamedCheckConstraintViolation(error, constraintName) {
  const { code, errno, message } = databaseErrorInfo(error);
  // MariaDB 11.8 can surface its check-constraint errno (4025) through a
  // misleading mysql2 symbolic code. The errno and the expected named guard
  // below must both match; unrelated provider failures remain rejected.
  const checkViolation =
    errno === 3819 ||
    errno === 4025 ||
    (errno === undefined &&
      (code === 'ER_CHECK_CONSTRAINT_VIOLATED' ||
        code === 'ER_CONSTRAINT_FAILED'));
  const expectedNames = Array.isArray(constraintName)
    ? constraintName
    : [constraintName];
  const reportedNames = [
    ...message.matchAll(/(?:check\s+)?constraint\s+['"`]([^'"`]+)['"`]/giu)
  ].map((match) => match[1].toLowerCase());
  return (
    checkViolation &&
    expectedNames.some((name) => reportedNames.includes(name.toLowerCase()))
  );
}

async function expectOracleOrNamedGuard(statement, label, constraintName) {
  try {
    await expectOracle(statement, 0, label);
  } catch (error) {
    if (isNamedCheckConstraintViolation(error, constraintName)) {
      return;
    }
    throw error;
  }
}

async function expectReject(statement, label, values) {
  try {
    if (values === undefined) await connection.query(statement);
    else await connection.query(statement, values);
  } catch (error) {
    if (isExpectedRejectionError(error)) {
      return;
    }
    const { code, errno, sqlState, message } = databaseErrorInfo(error);
    throw new Error(
      `${label} failed with an unexpected database error (${code || 'unknown'}${errno === undefined ? '' : `/${errno}`}${sqlState ? `/${sqlState}` : ''}): ${message}`,
      { cause: error }
    );
  }
  throw new Error(`${label} did not fail closed.`);
}

async function expectRejectNamedCheck(
  statement,
  label,
  constraintName,
  values
) {
  try {
    if (values === undefined) await connection.query(statement);
    else await connection.query(statement, values);
  } catch (error) {
    if (isNamedCheckConstraintViolation(error, constraintName)) return;
    const { code, errno, sqlState, message } = databaseErrorInfo(error);
    throw new Error(
      `${label} failed with an unexpected database error (${code || 'unknown'}${errno === undefined ? '' : `/${errno}`}${sqlState ? `/${sqlState}` : ''}): ${message}`,
      { cause: error }
    );
  }
  throw new Error(`${label} did not fail closed.`);
}

const policyV2HashDomain =
  'carlinacms.booking.reservation.policy.snapshot.v2\u0000';
const quoteV2HashDomain = 'carlinacms.booking.quote.snapshot.v2\u0000';

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function snapshotHash(domain, value) {
  return createHash('sha256')
    .update(domain, 'utf8')
    .update(canonicalJson(value), 'utf8')
    .digest('hex');
}

function makePolicyV2(id, securityDeposit) {
  return {
    snapshotVersion: 'booking-reservation-policy-v2',
    id,
    resourceId: 'resource-1',
    version: 1,
    label: `Policy ${id}`,
    deposit: { mode: 'none' },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' },
    securityDeposit
  };
}

function makeQuoteSnapshotV2(policy) {
  const resource = {
    id: 'resource-1',
    version: 1,
    code: 'resource-1',
    label: 'Resource',
    timezone: 'UTC',
    currency: 'EUR'
  };
  const pricingRule = {
    id: 'test-nightly-base-v20',
    version: 1,
    priority: 0,
    kind: 'nightly-base',
    rateMinor: 100,
    weekdays: [1, 2, 3, 4, 5, 6, 7]
  };
  const evaluation = {
    evaluatorVersion: 'booking-pricing-v1',
    planId: 'plan-active',
    planVersion: 1,
    currency: 'EUR',
    request: {
      resourceId: 'resource-1',
      timezone: 'UTC',
      currency: 'EUR',
      arrival: '2026-09-05',
      departure: '2026-09-06',
      adults: 2,
      children: 0,
      pets: 0,
      payment: 'deposit',
      guests: 2,
      nights: 1
    },
    lineItems: [
      {
        category: 'accommodation',
        code: 'nightly-base',
        date: '2026-09-05',
        quantity: 1,
        unitMinor: 100,
        amountMinor: 100,
        ruleId: 'test-nightly-base-v20',
        ruleVersion: 1
      }
    ],
    traces: [],
    accommodationTotalMinor: 100,
    mandatoryFeesTotalMinor: 0,
    discountTotalMinor: 0,
    grandTotalMinor: 100,
    rounding: 'half-up'
  };
  return {
    snapshotVersion: 'booking-quote-snapshot-v2',
    resource,
    pricingPlan: {
      id: 'plan-active',
      resourceId: 'resource-1',
      version: 1,
      currency: 'EUR',
      rules: [pricingRule],
      label: 'Active'
    },
    evaluation,
    reservationPolicy: policy
  };
}

function stableJson(value) {
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('hex');
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableJson(value[key])])
    );
  }
  return value;
}

async function insertV2Policy(policy) {
  const policyHash = snapshotHash(policyV2HashDomain, policy);
  await connection.query(
    "INSERT INTO booking_reservation_policies (id, resource_id, label, state, snapshot_version, snapshot_hash, snapshot) VALUES (?, ?, ?, 'draft', ?, ?, ?)",
    [
      policy.id,
      policy.resourceId,
      policy.label,
      policy.snapshotVersion,
      policyHash,
      canonicalJson(policy)
    ]
  );
  return policyHash;
}

async function insertV2Quote({
  id,
  policy,
  headerPolicyId,
  headerPolicyVersion,
  headerPolicyHash
}) {
  const snapshot = makeQuoteSnapshotV2(policy);
  const snapshotJson = canonicalJson(snapshot);
  const quoteHash = snapshotHash(quoteV2HashDomain, snapshot);
  await connection.query(
    'INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(6))',
    [
      id,
      snapshot.resource.id,
      snapshot.resource.version,
      snapshot.resource.code,
      snapshot.resource.label,
      snapshot.resource.timezone,
      snapshot.resource.currency,
      snapshot.pricingPlan.id,
      snapshot.pricingPlan.version,
      headerPolicyId,
      headerPolicyVersion,
      headerPolicyHash,
      snapshot.evaluation.evaluatorVersion,
      snapshot.snapshotVersion,
      quoteHash,
      snapshotJson,
      snapshot.evaluation.request.arrival,
      snapshot.evaluation.request.departure,
      snapshot.evaluation.request.adults,
      snapshot.evaluation.request.children,
      snapshot.evaluation.request.pets,
      snapshot.evaluation.request.payment,
      snapshot.evaluation.accommodationTotalMinor,
      snapshot.evaluation.mandatoryFeesTotalMinor,
      snapshot.evaluation.discountTotalMinor,
      snapshot.evaluation.grandTotalMinor
    ]
  );
  return { snapshot, snapshotJson, quoteHash };
}

async function capturePolicyQuoteState() {
  const [policyRows] = await connection.query(
    'SELECT * FROM booking_reservation_policies ORDER BY id'
  );
  const [quoteRows] = await connection.query(
    'SELECT * FROM booking_quotes ORDER BY id'
  );
  const [policyDefinitionRows] = await connection.query(
    'SHOW CREATE TABLE booking_reservation_policies'
  );
  const [quoteDefinitionRows] = await connection.query(
    'SHOW CREATE TABLE booking_quotes'
  );
  return {
    policyDefinition: policyDefinitionRows[0]?.['Create Table'] ?? '',
    quoteDefinition: quoteDefinitionRows[0]?.['Create Table'] ?? '',
    policyQuoteDataHash: createHash('sha256')
      .update(JSON.stringify(stableJson({ policyRows, quoteRows })))
      .digest('hex')
  };
}

async function capturePolicyQuoteCancellationState({
  includeResolution = false
} = {}) {
  const policyQuote = await capturePolicyQuoteState();
  const [requestRows] = await connection.query(
    'SELECT id, reservation_id, schedule_id, reservation_version, quote_snapshot_hash, schedule_snapshot_hash, bindings, bindings_hash, request_id, request_hash, actor_reference, correlation_id, state, lock_version, requested_at, collection_stopped_at, updated_at, completed_at, financial_proof, financial_proof_hash FROM booking_cancellation_requests ORDER BY id'
  );
  const [requestDefinitionRows] = await connection.query(
    'SHOW CREATE TABLE booking_cancellation_requests'
  );
  let resolutionDataHash;
  if (includeResolution) {
    const [resolutionRows] = await connection.query(
      'SELECT id, resolution FROM booking_cancellation_requests ORDER BY id'
    );
    resolutionDataHash = createHash('sha256')
      .update(JSON.stringify(stableJson(resolutionRows)))
      .digest('hex');
  }
  return {
    ...policyQuote,
    cancellationDefinition: requestDefinitionRows[0]?.['Create Table'] ?? '',
    cancellationDataHash: createHash('sha256')
      .update(JSON.stringify(stableJson(requestRows)))
      .digest('hex'),
    ...(resolutionDataHash === undefined ? {} : { resolutionDataHash })
  };
}

let owned = false;
try {
  const [tables] = await connection.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (!Array.isArray(tables) || tables.length) {
    throw new Error(
      `Refusing to use non-empty Booking migration database "${database}".`
    );
  }
  owned = true;

  // Booking 0009 depends on the shared SvelteKit durable outbox. Apply the
  // canonical prerequisite into this verifier-owned scratch database so the
  // cross-package FK is exercised without requiring a second database.
  await connection.query(durableIntegrationMigration);

  await expectOracle(v1.preflight, 1, 'Booking 0001 fresh preflight');
  await connection.query(v1.apply);
  await expectOracle(v1.postflight, 1, 'Booking 0001 fresh postflight');
  await expectOracle(v1.adoption, 1, 'Booking 0001 adoption postflight');

  await connection.query(
    'ALTER TABLE booking_resources DROP INDEX booking_resources_code_unique'
  );
  await expectOracle(v1.adoption, 0, 'Booking 0001 missing named unique index');
  await connection.query(
    'ALTER TABLE booking_resources ADD CONSTRAINT booking_resources_code_unique UNIQUE (code)'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Booking 0001 restored named unique index'
  );

  await connection.query(
    'ALTER TABLE booking_resources MODIFY code VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL'
  );
  await expectOracle(
    v1.adoption,
    0,
    'Booking 0001 nonbinary resource-code collation'
  );
  await connection.query(
    'ALTER TABLE booking_resources MODIFY code VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Booking 0001 restored resource-code collation'
  );

  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(254) NOT NULL'
  );
  await expectOracle(v1.adoption, 0, 'Booking 0001 wrong resource-label type');
  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(255) NOT NULL'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Booking 0001 restored resource-label type'
  );

  await expectReject(
    "INSERT INTO booking_resources (id, code, label, timezone, default_currency, state, create_request_id, create_request_hash) VALUES ('bad-resource', 'bad-resource', 'Bad', 'UTC', 'eur', 'active', 'bad-request', REPEAT('a', 64))",
    'Booking 0001 currency check'
  );
  await connection.query(
    "INSERT INTO booking_resources (id, code, label, timezone, default_currency, state, create_request_id, create_request_hash) VALUES ('resource-1', 'resource-1', 'Resource', 'UTC', 'EUR', 'active', 'resource-request', REPEAT('a', 64))"
  );
  await expectReject(
    "INSERT INTO booking_availability_blocks (id, resource_id, origin, source_code, source_key, start_date, end_date, state, create_request_id, create_request_hash) VALUES ('bad-block', 'resource-1', 'manual', 'manual', 'bad', '2026-02-30', '2026-03-01', 'active', 'block-request', REPEAT('b', 64))",
    'Booking 0001 invalid-date check'
  );

  await expectOracle(v2.preflight, 1, 'Booking 0002 fresh preflight');
  await connection.query(v2.apply);
  await expectOracle(v2.postflight, 1, 'Booking 0002 fresh postflight');
  await expectOracle(
    v2.adoption,
    1,
    'Booking 0002 aggregate adoption postflight'
  );

  await connection.query(
    'ALTER TABLE booking_pricing_plans RENAME INDEX booking_pricing_plans_active_resource_unique TO booking_pricing_plans_active_resource_drifted'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Booking 0002 renamed active-plan unique index'
  );
  await connection.query(
    'ALTER TABLE booking_pricing_plans RENAME INDEX booking_pricing_plans_active_resource_drifted TO booking_pricing_plans_active_resource_unique'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Booking 0002 restored active-plan unique index'
  );

  await connection.query(
    'ALTER TABLE booking_pricing_plans MODIFY currency VARCHAR(3) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Booking 0002 nonbinary plan-currency collation'
  );
  await connection.query(
    'ALTER TABLE booking_pricing_plans MODIFY currency VARCHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Booking 0002 restored plan-currency collation'
  );

  await connection.query(
    "INSERT INTO booking_pricing_plans (id, resource_id, label, currency, state) VALUES ('plan-draft', 'resource-1', 'Draft', 'EUR', 'draft')"
  );
  await expectReject(
    "INSERT INTO booking_pricing_rules (id, plan_id, kind, priority, discount_mode) VALUES ('bad-null-shape', 'plan-draft', 'full-payment-discount', 0, NULL)",
    'Booking 0002 NULL discount shape check'
  );
  await expectReject(
    "INSERT INTO booking_pricing_rules (id, plan_id, kind, priority, rate_minor) VALUES ('bad-money', 'plan-draft', 'nightly-base', 0, 9007199254740992)",
    'Booking 0002 safe-integer money check'
  );
  await expectReject(
    "INSERT INTO booking_pricing_plans (id, resource_id, label, currency, state) VALUES ('bad-active', 'resource-1', 'Bad active', 'EUR', 'active')",
    'Booking 0002 active lifecycle check'
  );
  await connection.query(
    "INSERT INTO booking_pricing_plans (id, resource_id, label, currency, state, active_resource_id, published_at) VALUES ('plan-active', 'resource-1', 'Active', 'EUR', 'active', 'resource-1', CURRENT_TIMESTAMP(6))"
  );
  await expectReject(
    "INSERT INTO booking_pricing_plans (id, resource_id, label, currency, state, active_resource_id, published_at) VALUES ('plan-active-2', 'resource-1', 'Active 2', 'EUR', 'active', 'resource-1', CURRENT_TIMESTAMP(6))",
    'Booking 0002 single-active-plan uniqueness'
  );

  await expectOracle(v3.preflight, 1, 'Booking 0003 fresh preflight');
  await connection.query(v3.apply);
  await expectOracle(v3.postflight, 1, 'Booking 0003 fresh postflight');
  await expectOracle(v3.adoption, 1, 'Booking 0003 adoption postflight');

  await connection.query(
    'ALTER TABLE booking_quotes MODIFY resource_label VARCHAR(254) NOT NULL'
  );
  await expectOracle(v3.adoption, 0, 'Booking 0003 drifted quote column');
  await connection.query(
    'ALTER TABLE booking_quotes MODIFY resource_label VARCHAR(255) NOT NULL'
  );
  await expectOracle(v3.adoption, 1, 'Booking 0003 restored quote column');

  await connection.query(
    'ALTER TABLE booking_quotes DROP INDEX booking_quotes_resource_dates_idx, ADD INDEX booking_quotes_resource_dates_idx (resource_id, departure, arrival, id)'
  );
  await expectOracle(v3.adoption, 0, 'Booking 0003 reordered quote index');
  await connection.query(
    'ALTER TABLE booking_quotes DROP INDEX booking_quotes_resource_dates_idx, ADD INDEX booking_quotes_resource_dates_idx (resource_id, arrival, departure, id)'
  );
  await expectOracle(v3.adoption, 1, 'Booking 0003 restored quote index');

  await connection.query(
    `ALTER TABLE booking_quotes ${dropCheckClause} booking_quotes_payment_ck, ADD CONSTRAINT booking_quotes_payment_ck CHECK (payment IN ('deposit', 'full', 'cash'))`
  );
  await expectOracle(v3.adoption, 0, 'Booking 0003 drifted quote check');
  await connection.query(
    `ALTER TABLE booking_quotes ${dropCheckClause} booking_quotes_payment_ck, ADD CONSTRAINT booking_quotes_payment_ck CHECK (payment IN ('deposit', 'full'))`
  );
  await expectOracle(v3.adoption, 1, 'Booking 0003 restored quote check');

  await connection.query(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('quote-1', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'booking-pricing-v1', 'booking-quote-snapshot-v1', REPEAT('a', 64), JSON_OBJECT('snapshotVersion', 'booking-quote-snapshot-v1'), '2026-09-01', '2026-09-03', 2, 0, 0, 'deposit', 200, 0, 0, 200, CURRENT_TIMESTAMP(6))"
  );
  await expectReject(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at, offer_expires_at) VALUES ('bad-quote-expiry', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'booking-pricing-v1', 'booking-quote-snapshot-v1', REPEAT('b', 64), JSON_OBJECT('x', 1), '2026-09-01', '2026-09-03', 2, 0, 0, 'deposit', 200, 0, 0, 200, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))",
    'Booking 0003 expiry check'
  );
  await expectReject(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('bad-quote-total', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'booking-pricing-v1', 'booking-quote-snapshot-v1', REPEAT('c', 64), JSON_OBJECT('x', 1), '2026-09-01', '2026-09-03', 2, 0, 0, 'deposit', 200, 0, 0, 201, CURRENT_TIMESTAMP(6))",
    'Booking 0003 total equation check'
  );
  await expectOracle(v4.preflight, 1, 'Booking 0004 fresh preflight');
  await connection.query(v4.apply);
  await expectOracle(v4.postflight, 1, 'Booking 0004 fresh postflight');
  await expectOracle(v4.adoption, 1, 'Booking 0004 adoption postflight');
  await expectOracle(v5.preflight, 1, 'Booking 0005 fresh preflight');
  await connection.query(v5.apply);
  await expectOracle(v5.postflight, 1, 'Booking 0005 fresh postflight');
  await expectOracle(v5.adoption, 1, 'Booking 0005 adoption postflight');
  await connection.query(
    'ALTER TABLE booking_quotes DROP INDEX booking_quotes_policy_issued_idx'
  );
  await expectOracle(
    v5.adoption,
    0,
    'Booking 0005 adoption rejects a missing policy issued index'
  );
  await connection.query(
    'ALTER TABLE booking_quotes ADD INDEX booking_quotes_policy_issued_idx (reservation_policy_id, issued_at, id)'
  );
  await expectOracle(
    v5.postflight,
    1,
    'Booking 0005 postflight restored after policy issued index repair'
  );
  await expectOracle(v6.preflight, 1, 'Booking 0006 fresh preflight');
  await connection.query(v6.apply);
  await expectOracle(v6.postflight, 1, 'Booking 0006 fresh postflight');
  await expectOracle(v6.adoption, 1, 'Booking 0006 adoption postflight');
  await connection.query(
    `ALTER TABLE booking_reservation_legal_receipt_snapshots ${dropCheckClause} booking_reservation_legal_receipt_snapshots_timestamp_domain_ck, ADD CONSTRAINT booking_reservation_legal_receipt_snapshots_timestamp_domain_ck CHECK (recorded_at >= occurred_at)`
  );
  await expectOracle(
    v6.postflight,
    0,
    'Booking 0006 postflight rejects a weakened same-name receipt timestamp-domain check'
  );
  await expectOracle(
    v6.adoption,
    0,
    'Booking 0006 adoption rejects a weakened same-name receipt timestamp-domain check'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_legal_receipt_snapshots ${dropCheckClause} booking_reservation_legal_receipt_snapshots_timestamp_domain_ck, ADD CONSTRAINT booking_reservation_legal_receipt_snapshots_timestamp_domain_ck CHECK (occurred_at >= '1000-01-01 00:00:00.000000' AND occurred_at <= '9999-12-31 23:59:59.999999' AND recorded_at >= '1000-01-01 00:00:00.000000' AND recorded_at <= '9999-12-31 23:59:59.999999')`
  );
  await expectOracle(
    v6.adoption,
    1,
    'Booking 0006 adoption restored after exact receipt timestamp-domain check repair'
  );
  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(254) NOT NULL'
  );
  await expectOracle(
    v6.adoption,
    0,
    'Booking 0006 adoption rejects prior resource-schema drift'
  );
  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(255) NOT NULL'
  );
  await expectOracle(
    v6.postflight,
    1,
    'Booking 0006 postflight restored after prior resource-schema repair'
  );
  await connection.query(
    'ALTER TABLE booking_reservations DROP INDEX booking_reservations_intake_unique'
  );
  await expectOracle(
    v6.adoption,
    0,
    'Booking 0006 adoption rejects a missing intake unique index'
  );
  await connection.query(
    'ALTER TABLE booking_reservations ADD CONSTRAINT booking_reservations_intake_unique UNIQUE (intake_id)'
  );
  await expectOracle(
    v6.postflight,
    1,
    'Booking 0006 postflight restored after intake index repair'
  );
  await connection.query(
    "INSERT INTO booking_reservation_policies (id, resource_id, label, state, snapshot_version, snapshot_hash, snapshot, created_at, updated_at) VALUES ('policy-1', 'resource-1', 'Default', 'draft', 'booking-reservation-policy-v1', REPEAT('d', 64), JSON_OBJECT('snapshotVersion', 'booking-reservation-policy-v1'), CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))"
  );
  await expectReject(
    "INSERT INTO booking_reservation_policies (id, resource_id, label, state, snapshot_version, snapshot_hash, snapshot) VALUES ('bad-policy', 'resource-1', 'Bad', 'active', 'booking-reservation-policy-v1', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-reservation-policy-v1'))",
    'Booking 0005 policy lifecycle check'
  );
  await expectReject(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('bad-v2-quote', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'policy-1', NULL, NULL, 'booking-pricing-v1', 'booking-quote-snapshot-v2', REPEAT('f', 64), JSON_OBJECT('snapshotVersion', 'booking-quote-snapshot-v2'), '2026-09-05', '2026-09-06', 2, 0, 0, 'deposit', 100, 0, 0, 100, CURRENT_TIMESTAMP(6))",
    'Booking 0005 v2 policy header check'
  );
  await connection.query(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('quote-v2', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'policy-1', 1, REPEAT('d', 64), 'booking-pricing-v1', 'booking-quote-snapshot-v2', REPEAT('f', 64), JSON_OBJECT('snapshotVersion', 'booking-quote-snapshot-v2'), '2026-09-05', '2026-09-06', 2, 0, 0, 'deposit', 100, 0, 0, 100, CURRENT_TIMESTAMP(6))"
  );
  await expectReject(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('bad-v2-policy-version', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'policy-1', 2, REPEAT('d', 64), 'booking-pricing-v1', 'booking-quote-snapshot-v2', REPEAT('f', 64), JSON_OBJECT('snapshotVersion', 'booking-quote-snapshot-v2'), '2026-09-05', '2026-09-06', 2, 0, 0, 'deposit', 100, 0, 0, 100, CURRENT_TIMESTAMP(6))",
    'Booking 0005 v2 policy version evidence FK'
  );
  await expectReject(
    "INSERT INTO booking_quotes (id, resource_id, resource_version, resource_code, resource_label, resource_timezone, resource_currency, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, evaluator_version, snapshot_version, snapshot_hash, snapshot, arrival, departure, adults, children, pets, payment, accommodation_total_minor, mandatory_fees_total_minor, discount_total_minor, grand_total_minor, issued_at) VALUES ('bad-v2-policy-hash', 'resource-1', 1, 'resource-1', 'Resource', 'UTC', 'EUR', 'plan-active', 1, 'policy-1', 1, REPEAT('e', 64), 'booking-pricing-v1', 'booking-quote-snapshot-v2', REPEAT('f', 64), JSON_OBJECT('snapshotVersion', 'booking-quote-snapshot-v2'), '2026-09-05', '2026-09-06', 2, 0, 0, 'deposit', 100, 0, 0, 100, CURRENT_TIMESTAMP(6))",
    'Booking 0005 v2 policy hash evidence FK'
  );
  await connection.query(
    "SET @booking_v4_now = UTC_TIMESTAMP(6); SET @booking_v4_expiry = DATE_ADD(@booking_v4_now, INTERVAL 1 HOUR); INSERT INTO booking_holds (id, resource_id, quote_id, quote_snapshot_hash, arrival, departure, state, expires_at, created_at, updated_at) VALUES ('hold-1', 'resource-1', 'quote-1', REPEAT('a', 64), '2026-09-01', '2026-09-03', 'active', @booking_v4_expiry, @booking_v4_now, @booking_v4_now)"
  );
  await connection.query(
    "SET @booking_v6_now = UTC_TIMESTAMP(6); SET @booking_v6_expiry = DATE_ADD(@booking_v6_now, INTERVAL 1 HOUR); INSERT INTO booking_holds (id, resource_id, quote_id, quote_snapshot_hash, arrival, departure, state, expires_at, created_at, updated_at) VALUES ('hold-2', 'resource-1', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'active', @booking_v6_expiry, @booking_v6_now, @booking_v6_now)"
  );
  await expectReject(
    "INSERT INTO booking_holds (id, resource_id, quote_id, quote_snapshot_hash, arrival, departure, state, expires_at) VALUES ('bad-hold-fk', 'resource-1', 'quote-1', REPEAT('b', 64), '2026-09-01', '2026-09-03', 'active', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 HOUR))",
    'Booking 0004 composite quote identity FK'
  );
  await expectReject(
    "INSERT INTO booking_holds (id, resource_id, quote_id, quote_snapshot_hash, arrival, departure, state, expires_at) VALUES ('bad-hold-state', 'resource-1', 'quote-1', REPEAT('a', 64), '2026-09-01', '2026-09-03', 'unknown', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 HOUR))",
    'Booking 0004 hold lifecycle check'
  );
  await connection.query(
    "SET @booking_v4_reservation_now = UTC_TIMESTAMP(6); INSERT INTO booking_reservations (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, state, confirmed_at, created_at, updated_at) VALUES ('reservation-1', 'resource-1', 'hold-1', 'quote-1', REPEAT('a', 64), '2026-09-01', '2026-09-03', 'confirmed', @booking_v4_reservation_now, @booking_v4_reservation_now, @booking_v4_reservation_now)"
  );
  await expectReject(
    "INSERT INTO booking_reservations (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, state, confirmed_at, created_at, updated_at) VALUES ('bad-reservation-fk', 'resource-1', 'hold-1', 'quote-1', REPEAT('b', 64), '2026-09-01', '2026-09-03', 'confirmed', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0004 composite hold identity FK'
  );
  await expectReject(
    "INSERT INTO booking_reservations (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, state, confirmed_at, created_at, updated_at) VALUES ('bad-reservation-time', 'resource-1', 'hold-1', 'quote-1', REPEAT('a', 64), '2026-09-01', '2026-09-03', 'confirmed', '2026-09-01 00:00:00.000001', '2026-09-01 00:00:00.000000', '2026-09-01 00:00:00.000000')",
    'Booking 0004 reservation timestamp equality check'
  );
  await connection.query(
    "INSERT INTO booking_reservation_intakes (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, state) VALUES ('intake-1', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'draft')"
  );
  await expectReject(
    "INSERT INTO booking_reservation_intakes (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, state, party_id) VALUES ('bad-intake', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'prepared', 'party-1')",
    'Booking 0006 prepared lifecycle check'
  );
  await connection.query(
    "UPDATE booking_reservation_intakes SET state = 'prepared', party_id = 'party-1', party_version = 1, snapshot_version = 'booking-reservation-intake-v1', snapshot_hash = REPEAT('b', 64), snapshot = JSON_OBJECT('snapshotVersion', 'booking-reservation-intake-v1'), prepared_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6) WHERE id = 'intake-1'"
  );
  await expectReject(
    "INSERT INTO booking_reservation_guest_snapshots (intake_id, snapshot_id, party_id, party_version, preferred_locale, given_name, family_name, email, phone, street_address, postal_code, locality, country_code, snapshot_version, snapshot_hash, snapshot) VALUES ('intake-1', 'guest-wrong-party', 'party-2', 1, 'en', 'Ada', 'Lovelace', 'ada@example.test', '+48123456789', '1 Example Street', '00-001', 'Warsaw', 'PL', 'booking-guest-snapshot-v1', REPEAT('c', 64), JSON_OBJECT('snapshotVersion', 'booking-guest-snapshot-v1'))",
    'Booking 0006 guest party evidence binding'
  );
  await connection.query(
    "INSERT INTO booking_reservation_guest_snapshots (intake_id, snapshot_id, party_id, party_version, preferred_locale, given_name, family_name, email, phone, street_address, postal_code, locality, country_code, snapshot_version, snapshot_hash, snapshot) VALUES ('intake-1', 'guest-1', 'party-1', 1, 'en', 'Ada', 'Lovelace', 'ada@example.test', '+48123456789', '1 Example Street', '00-001', 'Warsaw', 'PL', 'booking-guest-snapshot-v1', REPEAT('c', 64), JSON_OBJECT('snapshotVersion', 'booking-guest-snapshot-v1'))"
  );
  await expectReject(
    "INSERT INTO booking_reservation_special_wishes (intake_id, content, content_hash) VALUES ('intake-1', '', REPEAT('d', 64))",
    'Booking 0006 special wishes bound check'
  );
  await expectReject(
    "INSERT INTO booking_reservation_legal_receipt_snapshots (intake_id, requirement_code, receipt_id, subject_id, party_id, document_code, version_label, locale, content_hash, kind, channel, request_id, occurred_at, recorded_at, correlation_id, snapshot_version, snapshot_hash, snapshot) VALUES ('intake-1', 'privacy', 'receipt-wrong-subject', 'other-intake', 'party-1', 'privacy', 'v1', 'en', REPEAT('d', 64), 'acknowledged', 'web', 'receipt-request-wrong-subject', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 'correlation-1', 'booking-legal-receipt-snapshot-v1', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-legal-receipt-snapshot-v1'))",
    'Booking 0006 legal receipt subject binding'
  );
  await expectReject(
    "INSERT INTO booking_reservation_legal_receipt_snapshots (intake_id, requirement_code, receipt_id, subject_id, party_id, document_code, version_label, locale, content_hash, kind, channel, request_id, occurred_at, recorded_at, correlation_id, snapshot_version, snapshot_hash, snapshot) VALUES ('intake-1', 'privacy', 'receipt-wrong-party', 'intake-1', 'party-2', 'privacy', 'v1', 'en', REPEAT('d', 64), 'acknowledged', 'web', 'receipt-request-wrong-party', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 'correlation-1', 'booking-legal-receipt-snapshot-v1', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-legal-receipt-snapshot-v1'))",
    'Booking 0006 legal receipt party evidence binding'
  );
  await connection.query(
    "INSERT INTO booking_reservation_legal_receipt_snapshots (intake_id, requirement_code, receipt_id, subject_id, party_id, document_code, version_label, locale, content_hash, kind, channel, request_id, occurred_at, recorded_at, correlation_id, snapshot_version, snapshot_hash, snapshot) VALUES ('intake-1', 'terms', 'receipt-1', 'intake-1', 'party-1', 'terms', 'v1', 'en', REPEAT('d', 64), 'acknowledged', 'web', 'receipt-request-1', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 'correlation-1', 'booking-legal-receipt-snapshot-v1', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-legal-receipt-snapshot-v1'))"
  );
  await connection.query(
    "UPDATE booking_reservation_intakes SET state = 'confirmed', confirmed_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6) WHERE id = 'intake-1'"
  );
  await connection.query(
    "INSERT INTO booking_reservations (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, intake_id, intake_snapshot_hash, state, confirmed_at, created_at, updated_at) VALUES ('reservation-intake-1', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'intake-1', REPEAT('b', 64), 'confirmed', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))"
  );
  await expectReject(
    "INSERT INTO booking_reservations (id, resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure, intake_id, intake_snapshot_hash, state, confirmed_at, created_at, updated_at) VALUES ('bad-reservation-intake', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'intake-1', REPEAT('f', 64), 'confirmed', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0006 exact intake evidence FK'
  );

  await expectOracle(v7.preflight, 1, 'Booking 0007 fresh preflight');
  await connection.query(v7.apply);
  await expectOracle(v7.postflight, 1, 'Booking 0007 aggregate postflight');
  await expectOracle(
    v7.adoption,
    1,
    'Booking 0007 aggregate adoption postflight'
  );

  await connection.query(
    `ALTER TABLE booking_reservation_intakes ${dropCheckClause} booking_reservation_intakes_lifecycle_ck, ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK (state IN ('draft', 'prepared', 'confirmed'))`
  );
  await expectOracle(
    v7.postflight,
    0,
    'Booking 0007 weakened same-name privacy lifecycle check'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects weakened same-name privacy lifecycle check'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_intakes ${dropCheckClause} booking_reservation_intakes_lifecycle_ck, ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK (${v7IntakeLifecycleExpression})`
  );
  await expectOracle(
    v7.adoption,
    1,
    'Booking 0007 restored privacy lifecycle check'
  );

  await connection.query(
    'ALTER TABLE booking_privacy_actions DROP INDEX booking_privacy_actions_request_unique'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects missing privacy action request unique'
  );
  await connection.query(
    'ALTER TABLE booking_privacy_actions ADD CONSTRAINT booking_privacy_actions_request_unique UNIQUE (request_id)'
  );
  await expectOracle(
    v7.adoption,
    1,
    'Booking 0007 restored privacy action request unique'
  );

  await connection.query(
    'ALTER TABLE booking_privacy_action_blockers DROP FOREIGN KEY booking_privacy_action_blockers_action_fk'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects missing blocker action FK'
  );
  await connection.query(
    'ALTER TABLE booking_privacy_action_blockers ADD CONSTRAINT booking_privacy_action_blockers_action_fk FOREIGN KEY (action_id) REFERENCES booking_privacy_actions(id) ON DELETE CASCADE ON UPDATE RESTRICT'
  );
  await expectOracle(v7.adoption, 1, 'Booking 0007 restored blocker action FK');

  await connection.query(
    'ALTER TABLE booking_reservation_retained_legal_evidence DROP INDEX booking_retained_legal_evidence_document_idx'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects missing retained-evidence index'
  );
  await connection.query(
    'ALTER TABLE booking_reservation_retained_legal_evidence ADD INDEX booking_retained_legal_evidence_document_idx (document_code, occurred_at, intake_id, requirement_code)'
  );
  await expectOracle(
    v7.adoption,
    1,
    'Booking 0007 restored retained-evidence index'
  );

  await connection.query(
    'ALTER TABLE booking_reservation_retained_legal_evidence ADD COLUMN request_id VARCHAR(128) NULL'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects retained-evidence PII column drift'
  );
  await connection.query(
    'ALTER TABLE booking_reservation_retained_legal_evidence DROP COLUMN request_id'
  );
  await expectOracle(
    v7.adoption,
    1,
    'Booking 0007 restored retained-evidence column set'
  );

  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(254) NOT NULL'
  );
  await expectOracle(
    v7.adoption,
    0,
    'Booking 0007 adoption rejects prior v6 schema drift'
  );
  await connection.query(
    'ALTER TABLE booking_resources MODIFY label VARCHAR(255) NOT NULL'
  );
  await expectOracle(v7.adoption, 1, 'Booking 0007 restored prior v6 schema');

  await expectReject(
    "INSERT INTO booking_privacy_actions (id, request_id, request_hash, operation, outcome, family_commitment, canonical_version, actor_id, audit_correlation_id, retain_evidence, created_at) VALUES ('privacy-bad-retain', 'privacy-bad-retain', REPEAT('a', 64), 'export', 'pending', REPEAT('b', 64), 1, 'actor-1', 'audit-1', TRUE, UTC_TIMESTAMP(6))",
    'Booking 0007 retain-evidence operation shape check'
  );
  await expectReject(
    "INSERT INTO booking_privacy_actions (id, request_id, request_hash, operation, outcome, family_commitment, canonical_version, actor_id, audit_correlation_id, retain_evidence, created_at) VALUES ('privacy-bad-boolean', 'privacy-bad-boolean', REPEAT('a', 64), 'anonymize', 'pending', REPEAT('b', 64), 1, 'actor-1', 'audit-1', 2, UTC_TIMESTAMP(6))",
    'Booking 0007 retain-evidence boolean-domain check'
  );
  await expectReject(
    "INSERT INTO booking_privacy_actions (id, request_id, request_hash, operation, outcome, family_commitment, canonical_version, actor_id, audit_correlation_id, retain_evidence) VALUES ('privacy-bad-completed', 'privacy-bad-completed', REPEAT('a', 64), 'anonymize', 'completed', REPEAT('b', 64), 1, 'actor-1', 'audit-1', TRUE)",
    'Booking 0007 completed-action timestamp pair check'
  );
  await connection.query(
    "SET @booking_0007_now = UTC_TIMESTAMP(6); INSERT INTO booking_privacy_actions (id, request_id, request_hash, operation, outcome, family_commitment, canonical_version, actor_id, audit_correlation_id, retain_evidence, created_at, completed_at) VALUES ('privacy-action-1', 'privacy-action-1', REPEAT('a', 64), 'anonymize', 'completed', REPEAT('b', 64), 1, 'actor-1', 'audit-1', TRUE, @booking_0007_now, @booking_0007_now)"
  );
  await expectReject(
    "INSERT INTO booking_privacy_action_blockers (action_id, blocker_code) VALUES ('privacy-action-1', 'not-a-real-blocker')",
    'Booking 0007 blocker closed enum check'
  );
  await connection.query(
    "SET @booking_0007_release_now = UTC_TIMESTAMP(6); INSERT INTO booking_privacy_actions (id, request_id, request_hash, operation, outcome, family_commitment, canonical_version, actor_id, audit_correlation_id, retain_evidence, created_at, completed_at) VALUES ('privacy-action-release', 'privacy-action-release', REPEAT('c', 64), 'release-legal-hold', 'completed', REPEAT('d', 64), 1, 'actor-1', 'audit-2', NULL, @booking_0007_release_now, @booking_0007_release_now)"
  );
  await expectReject(
    "INSERT INTO booking_party_legal_hold_states (party_id, active, reason_code, placed_action_id, placed_at, released_action_id, released_at, updated_at) VALUES ('party-1', TRUE, 'statutory-retention', 'privacy-action-1', @booking_0007_now, 'privacy-action-release', @booking_0007_release_now, @booking_0007_release_now)",
    'Booking 0007 active legal-hold release pair check'
  );
  await expectReject(
    "INSERT INTO booking_reservation_retained_legal_evidence (intake_id, requirement_code, document_code, version_label, locale, content_hash, kind, channel, occurred_at, recorded_at, retained_at) VALUES ('intake-1', 'terms', 'terms', 'v1', 'en', REPEAT('e', 64), 'acknowledged', 'web', '2026-09-06 00:00:00.000000', '2026-09-05 00:00:00.000000', '2026-09-05 00:00:00.000000')",
    'Booking 0007 retained-evidence chronology check'
  );
  await connection.query('DELETE FROM booking_privacy_actions');

  await expectOracle(v8.preflight, 1, 'Booking 0008 fresh preflight');
  await connection.query(v8.apply);
  await expectOracle(v8.postflight, 1, 'Booking 0008 aggregate postflight');
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 aggregate adoption postflight'
  );

  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('not-a-v4-proof', 'reservation-1', 'booking.public-reservation.submit', 'public-correlation-1', UTC_TIMESTAMP(6))",
    'Booking 0008 malformed handoff proof UUID check'
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('11111111-1111-4111-8111-111111111111', 'reservation-1', 'booking.other.submit', 'public-correlation-1', UTC_TIMESTAMP(6))",
    'Booking 0008 exact public protocol check'
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('22222222-2222-4222-8222-222222222222', 'reservation-1', 'booking.public-reservation.submit', 'bad correlation', UTC_TIMESTAMP(6))",
    'Booking 0008 malformed guard correlation check'
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, created_at, completed_at) VALUES ('33333333-3333-4333-8333-333333333333', 'reservation-1', 'booking.public-reservation.submit', 'public-correlation-1', '2026-09-02 00:00:00.000000', '2026-09-01 00:00:00.000000')",
    'Booking 0008 completion timestamp order check'
  );
  await connection.query(
    "SET @booking_0008_now = UTC_TIMESTAMP(6); INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, created_at, completed_at) VALUES ('44444444-4444-4444-8444-444444444444', 'reservation-1', 'booking.public-reservation.submit', 'public-correlation-1', @booking_0008_now, @booking_0008_now)"
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('55555555-5555-4555-8555-555555555555', 'reservation-intake-1', 'booking.public-reservation.submit', 'public-correlation-1', UTC_TIMESTAMP(6))",
    'Booking 0008 one-shot protocol correlation uniqueness'
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('55555555-5555-4555-8555-555555555555', 'reservation-1', 'booking.public-reservation.submit', 'public-correlation-2', UTC_TIMESTAMP(6))",
    'Booking 0008 single-proof reservation uniqueness'
  );
  await connection.query(
    'DELETE FROM booking_public_reservation_completion_proofs'
  );

  // InnoDB may use the only reservation index to enforce the FK, so remove the
  // FK before proving that the aggregate oracle rejects the missing UNIQUE.
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP FOREIGN KEY booking_public_reservation_completion_proofs_reservation_fk'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP INDEX booking_public_reservation_completion_proofs_reservation_unique'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects missing reservation unique index'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_reservation_unique UNIQUE (reservation_id)'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_reservation_fk FOREIGN KEY (reservation_id) REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored reservation unique index'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP INDEX booking_public_completion_protocol_correlation_unique'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects missing protocol correlation unique index'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_completion_protocol_correlation_unique UNIQUE (public_protocol_id, correlation_id)'
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored protocol correlation unique index'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs MODIFY public_protocol_id CHAR(33) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects nonbinary protocol collation'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs MODIFY public_protocol_id CHAR(33) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored protocol collation'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs MODIFY completed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects completed-at default drift'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs MODIFY completed_at DATETIME(6) NOT NULL'
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored completed-at default'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP FOREIGN KEY booking_public_reservation_completion_proofs_reservation_fk'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects missing reservation FK'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_reservation_fk FOREIGN KEY (reservation_id) REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(v8.adoption, 1, 'Booking 0008 restored reservation FK');

  await connection.query(
    `ALTER TABLE booking_public_reservation_completion_proofs ${dropCheckClause} booking_public_reservation_completion_proofs_protocol_ck`
  );
  await connection.query(
    "ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id = 'booking.other.submit')"
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects drifted public protocol check'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_completion_proofs ${dropCheckClause} booking_public_reservation_completion_proofs_protocol_ck`
  );
  await connection.query(
    "ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id = 'booking.public-reservation.submit')"
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored public protocol check'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP FOREIGN KEY booking_public_reservation_completion_proofs_reservation_fk'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ENGINE=MyISAM'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects non-InnoDB engine'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ENGINE=InnoDB'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD CONSTRAINT booking_public_reservation_completion_proofs_reservation_fk FOREIGN KEY (reservation_id) REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(v8.adoption, 1, 'Booking 0008 restored InnoDB engine');

  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs ADD COLUMN raw_token VARCHAR(128) NULL'
  );
  await expectOracle(
    v8.adoption,
    0,
    'Booking 0008 adoption rejects forbidden token column'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_completion_proofs DROP COLUMN raw_token'
  );
  await expectOracle(
    v8.adoption,
    1,
    'Booking 0008 restored PII-free proof columns'
  );

  await expectOracle(v9.preflight, 1, 'Booking 0009 fresh preflight');
  await connection.query(v9.apply);
  await expectOracle(v9.postflight, 1, 'Booking 0009 aggregate postflight');
  await expectOracle(
    v9.adoption,
    1,
    'Booking 0009 aggregate adoption postflight'
  );

  await connection.query(
    "INSERT INTO durable_outbox_jobs (id, owner, topic, payload, payload_classification, payload_hash, deduplication_key, status, available_at, retention_expires_at, correlation_id) VALUES ('outbox-communication-1', '@carlinacms/module-booking', 'reservation-confirmation', JSON_OBJECT('contractVersion', 'booking-communication-dispatch-v1', 'dispatchId', '77777777-7777-4777-8777-777777777777'), 'personal', REPEAT('a', 64), 'booking:reservation-1:confirmation', 'queued', UTC_TIMESTAMP(6), DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 'communication-correlation-1')"
  );
  await connection.query(
    "INSERT INTO durable_outbox_jobs (id, owner, topic, payload, payload_classification, payload_hash, deduplication_key, status, available_at, retention_expires_at, correlation_id) VALUES ('outbox-communication-2', '@carlinacms/module-booking', 'reservation-internal-notification', JSON_OBJECT('contractVersion', 'booking-communication-dispatch-v1', 'dispatchId', '88888888-8888-4888-8888-888888888888'), 'personal', REPEAT('a', 64), 'booking:reservation-1:internal-invalid', 'queued', UTC_TIMESTAMP(6), DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 'communication-correlation-2')"
  );
  await connection.query(
    "INSERT INTO booking_communication_dispatches (id, reservation_id, party_id, topic, recipient_kind, recipient, locale, template_id, template_version, template_hash, rendered_subject, rendered_text, rendered_hash, message_id, deduplication_key, correlation_id, outbox_job_id, retention_expires_at) VALUES ('77777777-7777-4777-8777-777777777777', 'reservation-1', 'party-1', 'reservation-confirmation', 'guest', 'ada@example.test', 'en', 'reservation-confirmation', 1, REPEAT('b', 64), 'Reservation confirmed', 'Your reservation is confirmed.', REPEAT('c', 64), '<booking-communication-1@example.test>', 'booking:reservation-1:confirmation', 'communication-correlation-1', 'outbox-communication-1', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY))"
  );
  await connection.query(
    `ALTER TABLE booking_communication_dispatches ${dropCheckClause} booking_communication_dispatches_topic_ck, ADD CONSTRAINT booking_communication_dispatches_topic_ck CHECK (topic IN ('reservation-confirmation'))`
  );
  await expectOracle(
    v9.adoption,
    0,
    'Booking 0009 adoption rejects weakened topic CHECK'
  );
  await connection.query(
    `ALTER TABLE booking_communication_dispatches ${dropCheckClause} booking_communication_dispatches_topic_ck, ADD CONSTRAINT booking_communication_dispatches_topic_ck CHECK (topic IN ('reservation-confirmation', 'reservation-internal-notification'))`
  );
  await expectOracle(v9.adoption, 1, 'Booking 0009 restored topic CHECK');

  await connection.query(
    'ALTER TABLE booking_communication_dispatches DROP INDEX booking_communication_dispatches_message_id_unique'
  );
  await expectOracle(
    v9.adoption,
    0,
    'Booking 0009 adoption rejects missing message-id unique index'
  );
  await connection.query(
    'ALTER TABLE booking_communication_dispatches ADD CONSTRAINT booking_communication_dispatches_message_id_unique UNIQUE (message_id)'
  );
  await expectOracle(
    v9.adoption,
    1,
    'Booking 0009 restored message-id unique index'
  );

  await expectReject(
    "INSERT INTO booking_communication_dispatches (id, reservation_id, party_id, topic, recipient_kind, recipient, locale, template_id, template_version, template_hash, rendered_subject, rendered_text, rendered_hash, message_id, deduplication_key, correlation_id, outbox_job_id, retention_expires_at) VALUES ('88888888-8888-4888-8888-888888888888', 'reservation-1', 'party-1', 'reservation-internal-notification', 'guest', 'ada@example.test', 'en', 'reservation-confirmation', 1, REPEAT('b', 64), 'Reservation confirmed', 'Your reservation is confirmed.', REPEAT('c', 64), '<booking-communication-2@example.test>', 'booking:reservation-1:internal', 'communication-correlation-2', 'outbox-communication-2', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY))",
    'Booking 0009 topic-recipient-kind shape check'
  );
  await expectReject(
    "UPDATE booking_communication_dispatches SET provider_message_reference = 'provider-before-acceptance' WHERE id = '77777777-7777-4777-8777-777777777777'",
    'Booking 0009 queued provider-reference acceptance check'
  );
  await connection.query(
    "UPDATE booking_communication_dispatches SET privacy_state = 'restricted', privacy_version = 2 WHERE id = '77777777-7777-4777-8777-777777777777'"
  );
  await connection.query(
    "SET @booking_0009_accepted_at = UTC_TIMESTAMP(6); UPDATE booking_communication_dispatches SET dispatch_state = 'accepted', accepted_at = @booking_0009_accepted_at, provider_message_reference = 'smtp-accepted-1', crm_recorded_at = @booking_0009_accepted_at WHERE id = '77777777-7777-4777-8777-777777777777'"
  );
  await connection.query(
    "SET @booking_0009_redacted_at = UTC_TIMESTAMP(6); UPDATE booking_communication_dispatches SET privacy_state = 'anonymized', privacy_version = 3, party_id = NULL, recipient = NULL, rendered_subject = NULL, rendered_text = NULL, rendered_hash = NULL, provider_message_reference = NULL, payload_redacted_at = @booking_0009_redacted_at WHERE id = '77777777-7777-4777-8777-777777777777'"
  );
  const [dispatchRows] = await connection.query(
    "SELECT privacy_state, dispatch_state, party_id, recipient, rendered_text, provider_message_reference, payload_redacted_at FROM booking_communication_dispatches WHERE id = '77777777-7777-4777-8777-777777777777'"
  );
  const dispatch = Array.isArray(dispatchRows) ? dispatchRows[0] : undefined;
  if (
    !dispatch ||
    dispatch.privacy_state !== 'anonymized' ||
    dispatch.dispatch_state !== 'accepted' ||
    dispatch.party_id !== null ||
    dispatch.recipient !== null ||
    dispatch.rendered_text !== null ||
    dispatch.provider_message_reference !== null ||
    dispatch.payload_redacted_at === null
  ) {
    throw new Error(
      `Booking 0009 anonymization DML did not clear the private payload: ${JSON.stringify(dispatch)}.`
    );
  }
  await expectReject(
    "UPDATE booking_communication_dispatches SET privacy_state = 'active' WHERE id = '77777777-7777-4777-8777-777777777777'",
    'Booking 0009 anonymized payload cannot return to active'
  );

  // Booking 0010 is the v9 -> v10 upgrade. Its adoption oracle is deliberately
  // aggregate-wide: run it after the fresh apply and again after each repaired
  // drift so an installation cannot appear healthy while a prior Booking
  // namespace has been silently altered.
  await expectOracle(v10.preflight, 1, 'Booking 0010 fresh v9 preflight');
  await connection.query(v10.apply);
  await expectOracle(v10.postflight, 1, 'Booking 0010 aggregate postflight');
  await expectOracle(v10.adoption, 1, 'Booking 0010 full adoption postflight');

  // Booking 0011 is deliberately a separate private domain: it preserves the
  // ordinary offer-hold path while adding opaque payment authority, immutable
  // schedules, and settlement/reconciliation evidence.
  await expectOracle(v11.preflight, 1, 'Booking 0011 exact v10 preflight');
  await connection.query(v11.apply);
  await expectOracle(
    v11.postflight,
    1,
    'Booking 0011 full payment-domain postflight'
  );
  await expectOracle(v11.adoption, 1, 'Booking 0011 full adoption postflight');
  if (!isMariaDb) {
    await connection.query(
      'ALTER TABLE booking_payment_schedules MODIFY snapshot LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
    );
    await expectOracleOrNamedGuard(
      v11.adoption,
      'Booking 0011 MySQL adoption rejects LONGTEXT snapshot drift',
      'booking_0011_postflight_guard_ck'
    );
    await connection.query(
      'ALTER TABLE booking_payment_schedules MODIFY snapshot JSON NOT NULL'
    );
    await expectOracle(
      v11.adoption,
      1,
      'Booking 0011 restored MySQL JSON snapshot type'
    );
  }
  await connection.query(
    "ALTER TABLE booking_payment_schedule_items MODIFY state VARCHAR(31) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending-binding'"
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects schedule-item state-width drift',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    "ALTER TABLE booking_payment_schedule_items MODIFY state VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending-binding'"
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored schedule-item state width'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME(6) NOT NULL'
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects nonnullable provisioning fence',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME(6) NULL'
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored nullable provisioning fence'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME NULL'
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects provisioning-fence precision drift',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME(6) NULL'
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored provisioning-fence precision'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME(6) NULL AFTER bound_at'
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects provisioning-fence ordinal drift',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY provisioning_started_at DATETIME(6) NULL AFTER created_at'
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored provisioning-fence ordinal'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_binding_ck, ADD CONSTRAINT booking_payment_schedule_items_binding_ck CHECK (state = 'pending-binding' AND obligation_id IS NULL AND provisioning_started_at IS NULL AND bound_at IS NULL AND settled_amount_minor = 0 AND settled_at IS NULL)`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened schedule-item lifecycle check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_binding_ck, ADD CONSTRAINT booking_payment_schedule_items_binding_ck CHECK (${v11ScheduleItemBindingCheck})`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored schedule-item lifecycle check'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_timestamp_order_ck, ADD CONSTRAINT booking_payment_schedule_items_timestamp_order_ck CHECK ((provisioning_started_at IS NULL OR provisioning_started_at >= created_at) AND (bound_at IS NULL OR bound_at >= created_at) AND (settled_at IS NULL OR (bound_at IS NOT NULL AND settled_at >= bound_at)))`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened schedule-item timestamp-order check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_timestamp_order_ck, ADD CONSTRAINT booking_payment_schedule_items_timestamp_order_ck CHECK (${v11ScheduleItemTimestampOrderCheck})`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored schedule-item timestamp-order check'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_binding_ck, ${dropCheckClause} booking_payment_schedule_items_timestamp_order_ck, DROP COLUMN provisioning_started_at`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects missing provisioning fence',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ADD COLUMN provisioning_started_at DATETIME(6) NULL AFTER created_at, ADD CONSTRAINT booking_payment_schedule_items_binding_ck CHECK (${v11ScheduleItemBindingCheck}), ADD CONSTRAINT booking_payment_schedule_items_timestamp_order_ck CHECK (${v11ScheduleItemTimestampOrderCheck})`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored missing provisioning fence'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items DROP INDEX booking_payment_schedule_items_obligation_unique'
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects missing obligation unique index',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items ADD CONSTRAINT booking_payment_schedule_items_obligation_unique UNIQUE (obligation_id)'
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored obligation unique index'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedules DROP FOREIGN KEY booking_payment_schedules_intake_fk'
  );
  await connection.query(
    'ALTER TABLE booking_reservation_intakes DROP INDEX booking_reservation_intakes_payment_hold_identity_unique'
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects missing intake payment-hold identity unique index',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_reservation_intakes ADD CONSTRAINT booking_reservation_intakes_payment_hold_identity_unique UNIQUE (resource_id, id, quote_id, quote_snapshot_hash, arrival, departure)'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedules ADD CONSTRAINT booking_payment_schedules_intake_fk FOREIGN KEY (resource_id, intake_id, quote_id, quote_snapshot_hash, arrival, departure) REFERENCES booking_reservation_intakes(resource_id, id, quote_id, quote_snapshot_hash, arrival, departure) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored intake payment-hold identity unique index'
  );
  await connection.query(
    `ALTER TABLE booking_payment_holds ${dropCheckClause} booking_payment_holds_state_ck, ADD CONSTRAINT booking_payment_holds_state_ck CHECK (state IN ('active', 'released', 'confirmed'))`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened payment-hold state check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_holds ${dropCheckClause} booking_payment_holds_state_ck, ADD CONSTRAINT booking_payment_holds_state_ck CHECK (state IN ('active', 'released', 'confirmed', 'expired'))`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored payment-hold state check'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_amount_ck, ADD CONSTRAINT booking_payment_schedule_items_amount_ck CHECK (amount_minor BETWEEN 0 AND 9007199254740991 AND settled_amount_minor BETWEEN 0 AND amount_minor)`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened schedule-item amount check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_amount_ck, ADD CONSTRAINT booking_payment_schedule_items_amount_ck CHECK (amount_minor BETWEEN 1 AND 9007199254740991 AND settled_amount_minor BETWEEN 0 AND amount_minor)`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored schedule-item amount check'
  );
  await connection.query(
    `ALTER TABLE booking_payment_settlement_receipts ${dropCheckClause} booking_payment_settlement_receipts_hash_ck, ADD CONSTRAINT booking_payment_settlement_receipts_hash_ck CHECK (evidence_hash REGEXP '^[0-9a-f]+$')`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened settlement evidence-hash check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_settlement_receipts ${dropCheckClause} booking_payment_settlement_receipts_hash_ck, ADD CONSTRAINT booking_payment_settlement_receipts_hash_ck CHECK (evidence_hash REGEXP '^[0-9a-f]{64}$')`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored settlement evidence-hash check'
  );
  await connection.query(
    `ALTER TABLE booking_payment_reconciliation_cases ${dropCheckClause} booking_payment_reconciliation_cases_code_ck, ADD CONSTRAINT booking_payment_reconciliation_cases_code_ck CHECK (case_code IN ('late-settlement'))`
  );
  await expectOracleOrNamedGuard(
    v11.adoption,
    'Booking 0011 adoption rejects weakened reconciliation check',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_reconciliation_cases ${dropCheckClause} booking_payment_reconciliation_cases_code_ck, ADD CONSTRAINT booking_payment_reconciliation_cases_code_ck CHECK (case_code IN ('late-settlement', 'excess-settlement', 'inactive-hold', 'availability-conflict', 'confirmation-unavailable'))`
  );
  await expectOracle(
    v11.adoption,
    1,
    'Booking 0011 restored reconciliation check'
  );

  // Booking 0012 advances only the opaque resume record. Its preflight uses
  // the v11 aggregate oracle, while its postflight/adoption proof retains that
  // oracle and adds exact resume-flow columns, keyparts, FK, named CHECKs and
  // row-state compatibility on both supported engines.
  await expectOracle(v12.preflight, 1, 'Booking 0012 exact v11 preflight');
  await connection.query(v12.apply);
  await expectOracle(v12.postflight, 1, 'Booking 0012 exact v12 postflight');
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 exact v12 adoption postflight'
  );
  await connection.query(
    "ALTER TABLE booking_public_reservation_resume_flows MODIFY stage VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'offer-review'"
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects stage collation drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    "ALTER TABLE booking_public_reservation_resume_flows MODIFY stage VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'offer-review'"
  );
  await expectOracle(v12.adoption, 1, 'Booking 0012 restored stage collation');
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(119) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects payment correlation type/length drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment correlation type/length'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects payment correlation nullability drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment correlation nullability'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_general_ci NULL AFTER public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects payment correlation ascii_bin drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment correlation ascii_bin collation'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_payment_correlation_ck, ADD CONSTRAINT booking_public_resume_flows_payment_correlation_ck CHECK (payment_public_protocol_correlation_id IS NULL OR payment_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$')`
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects weakened payment correlation CHECK',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_payment_correlation_ck, ADD CONSTRAINT booking_public_resume_flows_payment_correlation_ck CHECK (payment_public_protocol_correlation_id IS NULL OR payment_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$')`
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment correlation CHECK'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(119) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects details correlation type/length drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored details correlation type/length'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects details correlation nullability drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored details correlation nullability'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_general_ci NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects details correlation ascii_bin drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows MODIFY details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored details correlation ascii_bin collation'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_details_correlation_ck, ADD CONSTRAINT booking_public_resume_flows_details_correlation_ck CHECK (details_public_protocol_correlation_id IS NULL OR details_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$')`
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects weakened details correlation CHECK',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_details_correlation_ck, ADD CONSTRAINT booking_public_resume_flows_details_correlation_ck CHECK (details_public_protocol_correlation_id IS NULL OR details_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$')`
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored details correlation CHECK'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows DROP FOREIGN KEY booking_public_resume_flows_payment_hold_fk; ALTER TABLE booking_payment_holds DROP INDEX booking_payment_holds_resume_identity_unique'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects missing payment-hold resume identity key',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_payment_holds ADD CONSTRAINT booking_payment_holds_resume_identity_unique UNIQUE (resource_id, id, quote_id, quote_snapshot_hash); ALTER TABLE booking_public_reservation_resume_flows ADD CONSTRAINT booking_public_resume_flows_payment_hold_fk FOREIGN KEY (resource_id, payment_hold_id, quote_id, quote_snapshot_hash) REFERENCES booking_payment_holds(resource_id, id, quote_id, quote_snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment-hold resume identity key'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows DROP FOREIGN KEY booking_public_resume_flows_payment_hold_fk, DROP INDEX booking_public_resume_flows_payment_hold_fk_idx'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects payment-hold keypart drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows ADD KEY booking_public_resume_flows_payment_hold_fk_idx (resource_id, payment_hold_id, quote_id, quote_snapshot_hash), ADD CONSTRAINT booking_public_resume_flows_payment_hold_fk FOREIGN KEY (resource_id, payment_hold_id, quote_id, quote_snapshot_hash) REFERENCES booking_payment_holds(resource_id, id, quote_id, quote_snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored payment-hold keyparts'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows DROP FOREIGN KEY booking_public_resume_flows_payment_hold_fk'
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects payment-hold FK drift',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows ADD CONSTRAINT booking_public_resume_flows_payment_hold_fk FOREIGN KEY (resource_id, payment_hold_id, quote_id, quote_snapshot_hash) REFERENCES booking_payment_holds(resource_id, id, quote_id, quote_snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v12.adoption,
    1,
    'Booking 0012 restored composite payment-hold FK'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_stage_ck, ADD CONSTRAINT booking_public_resume_flows_stage_ck CHECK (stage IN ('offer-review'))`
  );
  await expectOracleOrNamedGuard(
    v12.adoption,
    'Booking 0012 adoption rejects weakened stage CHECK',
    'booking_0012_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_stage_ck, ADD CONSTRAINT booking_public_resume_flows_stage_ck CHECK (stage IN ('offer-review', 'payment-pending'))`
  );
  await expectOracle(v12.adoption, 1, 'Booking 0012 restored stage CHECK');
  await connection.query(
    "SET @booking_0012_now = UTC_TIMESTAMP(6); INSERT INTO booking_payment_holds (id, resource_id, offer_hold_id, quote_id, quote_snapshot_hash, arrival, departure, currency, state, expires_at, lock_version, created_at, updated_at, released_at, confirmed_at) VALUES ('payment-hold-v12-1', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'EUR', 'active', DATE_ADD(@booking_0012_now, INTERVAL 1 HOUR), 1, @booking_0012_now, @booking_0012_now, NULL, NULL)"
  );
  await expectRejectNamedCheck(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, payment_hold_id, intake_id, locale, public_protocol_correlation_id, state, stage, expires_at, lock_version, created_at, updated_at) VALUES ('12121212-1212-4121-8121-121212121212', 'resume-key-v12-bad', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', NULL, 'intake-1', 'pl', 'resume-correlation-v12-bad', 'active', 'payment-pending', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0012 payment-stage data invariant',
    'booking_public_resume_flows_payment_stage_ck'
  );
  await expectRejectNamedCheck(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, payment_hold_id, intake_id, locale, public_protocol_correlation_id, payment_public_protocol_correlation_id, details_public_protocol_correlation_id, state, stage, expires_at, lock_version, created_at, updated_at) VALUES ('12121212-1212-4121-8121-121212121214', 'resume-key-v12-payment-invalid', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'payment-hold-v12-1', 'intake-1', 'pl', 'resume-correlation-v12-payment-invalid', '!invalid-payment-correlation', 'details-correlation-v12-valid', 'active', 'payment-pending', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0012 payment correlation data invariant',
    'booking_public_resume_flows_payment_correlation_ck'
  );
  await expectRejectNamedCheck(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, payment_hold_id, intake_id, locale, public_protocol_correlation_id, payment_public_protocol_correlation_id, details_public_protocol_correlation_id, state, stage, expires_at, lock_version, created_at, updated_at) VALUES ('12121212-1212-4121-8121-121212121215', 'resume-key-v12-details-invalid', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'payment-hold-v12-1', 'intake-1', 'pl', 'resume-correlation-v12-details-invalid', 'payment-correlation-v12-valid', '!invalid-details-correlation', 'active', 'payment-pending', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0012 details correlation data invariant',
    'booking_public_resume_flows_details_correlation_ck'
  );
  await connection.query(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, payment_hold_id, intake_id, locale, public_protocol_correlation_id, payment_public_protocol_correlation_id, details_public_protocol_correlation_id, state, stage, expires_at, lock_version, created_at, updated_at) VALUES ('12121212-1212-4121-8121-121212121213', 'resume-key-v12-rollback', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'payment-hold-v12-1', 'intake-1', 'pl', 'resume-correlation-v12-rollback', 'payment-correlation-v12-rollback', 'details-correlation-v12-rollback', 'active', 'payment-pending', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))"
  );
  await expectRejectNamedCheck(
    v12.rollback,
    'Booking 0012 guarded payment-stage rollback',
    'booking_0012_rollback_guard_ck'
  );
  await expectOracle(
    v12.postflight,
    1,
    'Booking 0012 schema unchanged after refused rollback'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0012_rollback_guard'
  );
  await connection.query(
    "DELETE FROM booking_public_reservation_resume_flows WHERE id = '12121212-1212-4121-8121-121212121213'; DELETE FROM booking_payment_holds WHERE id = 'payment-hold-v12-1'"
  );

  await expectOracle(v13.preflight, 1, 'Booking 0013 exact v12 preflight');
  await connection.query(v13.apply);
  await expectOracle(v13.postflight, 1, 'Booking 0013 exact v13 postflight');
  await expectOracle(v13.adoption, 1, 'Booking 0013 full adoption postflight');

  // Booking 0014 widens only the payment-schedule snapshot-version CHECK.
  // Run the fresh preflight/apply/postflight path first, then the aggregate
  // adoption path against the same v13-shaped database so both execution
  // modes record exactly the same v14 contract.
  await expectOracle(v14.preflight, 1, 'Booking 0014 exact v13 preflight');
  await connection.query(v14.apply);
  await expectOracle(v14.postflight, 1, 'Booking 0014 exact v14 postflight');
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 exact v14 adoption postflight'
  );

  await connection.query(
    "INSERT INTO booking_payment_holds (id, resource_id, offer_hold_id, quote_id, quote_snapshot_hash, arrival, departure, currency, state, expires_at, lock_version, created_at, updated_at, released_at, confirmed_at) VALUES ('payment-hold-v14', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'EUR', 'active', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 HOUR), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), NULL, NULL)"
  );
  await connection.query(
    "INSERT INTO booking_payment_schedules (id, resource_id, intake_id, payment_hold_id, quote_id, quote_snapshot_version, quote_snapshot_hash, resource_version, resource_timezone, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, currency, arrival, departure, schedule_mode, total_minor, rounding, snapshot_version, snapshot_hash, snapshot, state, lock_version, created_at, closed_at) VALUES ('schedule-v14', 'resource-1', 'intake-1', 'payment-hold-v14', 'quote-v2', 'booking-quote-snapshot-v2', REPEAT('f', 64), 1, 'UTC', 'plan-active', 1, 'policy-1', 1, REPEAT('d', 64), 'EUR', '2026-09-05', '2026-09-06', 'deposit', 100, 'half-up', 'booking-payment-schedule-v1', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-payment-schedule-v1'), 'pending-binding', 1, UTC_TIMESTAMP(6), NULL)"
  );
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 accepts an existing v1 schedule row'
  );
  await connection.query(
    "UPDATE booking_payment_schedules SET snapshot_version = 'booking-payment-schedule-v2' WHERE id = 'schedule-v14'"
  );
  await expectOracle(
    v14.postflight,
    1,
    'Booking 0014 accepts a v2 schedule row'
  );
  await connection.query(
    "UPDATE booking_payment_schedules SET snapshot_version = 'booking-payment-schedule-v1' WHERE id = 'schedule-v14'"
  );
  await expectRejectNamedCheck(
    "UPDATE booking_payment_schedules SET snapshot_version = 'booking-payment-schedule-v3' WHERE id = 'schedule-v14'",
    'Booking 0014 rejects an unsupported schedule snapshot version',
    'booking_payment_schedules_snapshot_version_ck'
  );
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 retains the v1 row after rejected v3 update'
  );

  // A same-name weakened or widened CHECK must fail the exact v14 oracle and
  // become healthy only after the exact v1/v2 contract is restored.
  await connection.query(
    `ALTER TABLE booking_payment_schedules ${dropCheckClause} booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version = 'booking-payment-schedule-v1')`
  );
  await expectOracleOrNamedGuard(
    v14.adoption,
    'Booking 0014 adoption rejects a v1-only snapshot CHECK',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedules ${dropCheckClause} booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2'))`
  );
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 restored the exact snapshot CHECK'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedules ${dropCheckClause} booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2', 'booking-payment-schedule-v3'))`
  );
  await expectOracleOrNamedGuard(
    v14.adoption,
    'Booking 0014 adoption rejects an extra snapshot version',
    'booking_0011_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedules ${dropCheckClause} booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2'))`
  );
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 restored after extra snapshot version drift'
  );

  // The carried v13 aggregate remains active: a v13 availability-block drift
  // must still fail the v14 adoption oracle and recover only after repair.
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
  );
  await expectOracleOrNamedGuard(
    v14.adoption,
    'Booking 0014 adoption rejects carried v13 source-key drift',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
  );
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 restored carried v13 source-key contract'
  );

  // An unsafe rollback must execute every prepared conditional branch as a
  // no-op while preserving both the exact table definition and v2 data.
  await connection.query(
    "UPDATE booking_payment_schedules SET snapshot_version = 'booking-payment-schedule-v2' WHERE id = 'schedule-v14'"
  );
  const capturePaymentScheduleState = async () => {
    const [definitionRows] = await connection.query(
      'SHOW CREATE TABLE booking_payment_schedules'
    );
    const [dataRows] = await connection.query(
      'SELECT * FROM booking_payment_schedules ORDER BY id'
    );
    return {
      definition: definitionRows[0]?.['Create Table'] ?? '',
      data: JSON.stringify(dataRows)
    };
  };
  const beforeUnsafeV14Rollback = await capturePaymentScheduleState();
  await expectRejectNamedCheck(
    v14.rollback,
    'Booking 0014 guarded v2 rollback',
    'booking_0014_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0014_rollback_guard'
  );
  const afterUnsafeV14Rollback = await capturePaymentScheduleState();
  if (
    beforeUnsafeV14Rollback.definition !== afterUnsafeV14Rollback.definition ||
    beforeUnsafeV14Rollback.data !== afterUnsafeV14Rollback.data
  ) {
    throw new Error(
      'Booking 0014 unsafe rollback changed the schedule shape or v2 data.'
    );
  }
  await expectOracle(
    v14.postflight,
    1,
    'Booking 0014 schema unchanged after refused rollback'
  );

  await connection.query(
    "UPDATE booking_payment_schedules SET snapshot_version = 'booking-payment-schedule-v1' WHERE id = 'schedule-v14'"
  );
  await connection.query(v14.rollback);
  await expectOracle(
    v14.postRollback,
    1,
    'Booking 0014 exact v13 post rollback'
  );
  await connection.query(
    "DELETE FROM booking_payment_schedules WHERE id = 'schedule-v14'"
  );
  await connection.query(
    "DELETE FROM booking_payment_holds WHERE id = 'payment-hold-v14'"
  );

  // v15's preflight is the exact v14 oracle. The v14 rollback above restores
  // v13 so the rollback contract can be checked independently; reapply v14
  // before testing the next immutable migration in sequence.
  await expectOracle(
    v14.preflight,
    1,
    'Booking 0014 exact v13 preflight before v15'
  );
  await connection.query(v14.apply);
  await expectOracle(v14.postflight, 1, 'Booking 0014 restored before v15');
  await expectOracle(
    v14.adoption,
    1,
    'Booking 0014 adoption restored before v15'
  );

  const captureReservationRows = async (includeLifecycleColumns) => {
    const fields = includeLifecycleColumns
      ? 'id, resource_id, hold_id, payment_hold_id, quote_id, quote_snapshot_hash, arrival, departure, intake_id, intake_snapshot_hash, state, lock_version, confirmed_at, created_at, updated_at, checked_in_at, completed_at'
      : 'id, resource_id, hold_id, payment_hold_id, quote_id, quote_snapshot_hash, arrival, departure, intake_id, intake_snapshot_hash, state, lock_version, confirmed_at, created_at, updated_at';
    const [rows] = await connection.query(
      `SELECT ${fields} FROM booking_reservations ORDER BY id`
    );
    return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  };
  const v14ReservationRowsHash = await captureReservationRows(false);
  await expectOracle(v15.preflight, 1, 'Booking 0015 exact v14 preflight');
  await connection.query(v15.apply);
  await expectOracleOrNamedGuard(
    v15.preflight,
    'Booking 0015 preflight rejects the applied v15 schema',
    'booking_0015_preflight_guard_ck'
  );
  await expectOracleOrNamedGuard(
    v15.postRollback,
    'Booking 0015 post-rollback oracle rejects the applied v15 schema',
    'booking_0015_preflight_guard_ck'
  );
  await expectOracle(v15.postflight, 1, 'Booking 0015 exact v15 postflight');
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 exact v15 adoption postflight'
  );
  if (v14ReservationRowsHash !== (await captureReservationRows(false))) {
    throw new Error(
      'Booking 0015 changed existing reservation fields while adding nullable lifecycle columns.'
    );
  }

  // v16 adds one independent cancellation fence table, then rolls it back before v15.
  const [beforeV16ReservationDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_reservations'
  );
  const [beforeV16ScheduleDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_payment_schedules'
  );
  await connection.query(
    "INSERT INTO booking_payment_holds (id, resource_id, offer_hold_id, quote_id, quote_snapshot_hash, arrival, departure, currency, state, expires_at, lock_version, created_at, updated_at, released_at, confirmed_at) VALUES ('payment-hold-v16', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'EUR', 'active', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 HOUR), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), NULL, NULL)"
  );
  await connection.query(
    "INSERT INTO booking_payment_schedules (id, resource_id, intake_id, payment_hold_id, quote_id, quote_snapshot_version, quote_snapshot_hash, resource_version, resource_timezone, pricing_plan_id, pricing_plan_version, reservation_policy_id, reservation_policy_version, reservation_policy_hash, currency, arrival, departure, schedule_mode, total_minor, rounding, snapshot_version, snapshot_hash, snapshot, state, lock_version, created_at, closed_at) VALUES ('schedule-v16', 'resource-1', 'intake-1', 'payment-hold-v16', 'quote-v2', 'booking-quote-snapshot-v2', REPEAT('f', 64), 1, 'UTC', 'plan-active', 1, 'policy-1', 1, REPEAT('d', 64), 'EUR', '2026-09-05', '2026-09-06', 'deposit', 100, 'half-up', 'booking-payment-schedule-v2', REPEAT('e', 64), JSON_OBJECT('snapshotVersion', 'booking-payment-schedule-v2'), 'pending-binding', 1, UTC_TIMESTAMP(6), NULL)"
  );
  await expectOracle(v16.preflight, 1, 'Booking 0016 exact v15 preflight');
  await connection.query(v16.apply);
  await expectOracleOrNamedGuard(
    v16.preflight,
    'Booking 0016 preflight rejects applied schema',
    'booking_0011_postflight_guard_ck'
  );
  await expectOracle(v16.postflight, 1, 'Booking 0016 exact v16 postflight');
  await expectOracle(
    v16.adoption,
    1,
    'Booking 0016 exact v16 adoption postflight'
  );
  const [afterV16ReservationDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_reservations'
  );
  const [afterV16ScheduleDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_payment_schedules'
  );
  if (
    beforeV16ReservationDefinition[0]?.['Create Table'] !==
      afterV16ReservationDefinition[0]?.['Create Table'] ||
    beforeV16ScheduleDefinition[0]?.['Create Table'] !==
      afterV16ScheduleDefinition[0]?.['Create Table'] ||
    v14ReservationRowsHash !== (await captureReservationRows(false))
  ) {
    throw new Error(
      'Booking 0016 changed existing reservation or schedule shape or reservation data.'
    );
  }
  await connection.query(
    "SET @booking_0016_now = UTC_TIMESTAMP(6); INSERT INTO booking_cancellation_requests (id, reservation_id, schedule_id, reservation_version, quote_snapshot_hash, schedule_snapshot_hash, bindings, bindings_hash, request_id, request_hash, actor_reference, correlation_id, state, lock_version, requested_at, updated_at) VALUES ('16161616-1616-4616-8616-161616161616', 'reservation-1', 'schedule-v16', 1, REPEAT('a', 64), REPEAT('e', 64), JSON_OBJECT('obligations', JSON_ARRAY()), REPEAT('b', 64), 'booking-v16-request', REPEAT('c', 64), 'admin-1', 'booking-v16-correlation', 'requested', 1, @booking_0016_now, @booking_0016_now)"
  );
  await expectOracle(
    v16.adoption,
    1,
    'Booking 0016 accepts cancellation initiation'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_cancellation_requests SET state = 'collection-stopped' WHERE id = '16161616-1616-4616-8616-161616161616'",
    'Booking 0016 refuses unfenced collection stop',
    'booking_cancellation_requests_lifecycle_ck'
  );
  await connection.query(
    "UPDATE booking_cancellation_requests SET state = 'collection-stopped', lock_version = 2, collection_stopped_at = DATE_ADD(requested_at, INTERVAL 1 SECOND), updated_at = DATE_ADD(requested_at, INTERVAL 1 SECOND) WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  await expectOracle(v16.postflight, 1, 'Booking 0016 accepts collection stop');
  // v17 completes a cancellation after collection stop and restores v16 before its rollback.
  await expectOracle(v17.preflight, 1, 'Booking 0017 exact v16 preflight');
  const [beforeV17ScheduleDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_payment_schedules'
  );
  await connection.query(v17.apply);
  await expectOracleOrNamedGuard(
    v17.preflight,
    'Booking 0017 preflight rejects applied schema',
    'booking_0015_postflight_guard_ck'
  );
  await expectOracle(v17.postflight, 1, 'Booking 0017 exact v17 postflight');
  await expectOracle(v17.adoption, 1, 'Booking 0017 exact v17 adoption');
  await expectOracle(v18.preflight, 1, 'Booking 0018 exact v17 preflight');
  await connection.query(v18.apply);
  await expectOracleOrNamedGuard(
    v18.preflight,
    'Booking 0018 preflight rejects applied schema',
    'booking_0018_preflight_guard_ck'
  );
  await expectOracle(v18.postflight, 1, 'Booking 0018 exact v18 postflight');
  await expectOracle(v18.adoption, 1, 'Booking 0018 exact v18 adoption');
  const communicationStateCheck = 'booking_communication_dispatches_state_ck';
  const stateCheckSql = (queuedLiteral) =>
    `ALTER TABLE booking_communication_dispatches ${dropCheckClause} ${communicationStateCheck}, ADD CONSTRAINT ${communicationStateCheck} CHECK (dispatch_state IN ('${queuedLiteral}', 'sending', 'accepted', 'suppressed', 'failed', 'uncertain'))`;
  await connection.query(stateCheckSql('QUEUED'));
  try {
    await expectOracleOrNamedGuard(
      v18.postflight,
      'Booking 0018 rejects uppercase dispatch state literal',
      'booking_0018_postflight_guard_ck'
    );
  } finally {
    await connection.query(stateCheckSql('queued'));
  }
  await expectOracle(
    v18.postflight,
    1,
    'Booking 0018 restored exact state CHECK'
  );
  await connection.query(
    "INSERT INTO durable_outbox_jobs (id, owner, topic, payload, payload_classification, payload_hash, deduplication_key, status, available_at, retention_expires_at, correlation_id) VALUES ('outbox-communication-v18', '@carlinacms/module-booking', 'payment-reminder', JSON_OBJECT('contractVersion', 'booking-communication-dispatch-v1', 'dispatchId', '18181818-1818-4818-8818-181818181818'), 'personal', REPEAT('a', 64), 'booking:reservation-1:payment-reminder', 'queued', UTC_TIMESTAMP(6), DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 'communication-correlation-v18')"
  );
  await connection.query(
    "INSERT INTO booking_communication_dispatches (id, reservation_id, party_id, topic, recipient_kind, recipient, locale, template_id, template_version, template_hash, rendered_subject, rendered_text, rendered_hash, message_id, deduplication_key, correlation_id, outbox_job_id, retention_expires_at) VALUES ('18181818-1818-4818-8818-181818181818', 'reservation-1', 'party-1', 'payment-reminder', 'guest', 'ada@example.test', 'en', 'payment-reminder', 1, REPEAT('b', 64), 'Payment reminder', 'Payment is due.', REPEAT('c', 64), '<booking-communication-v18@example.test>', 'booking:reservation-1:payment-reminder', 'communication-correlation-v18', 'outbox-communication-v18', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY))"
  );
  await expectReject(
    "UPDATE booking_communication_dispatches SET dispatch_state = 'sending', send_started_at = UTC_TIMESTAMP(6), send_attempt_id = NULL WHERE id = '18181818-1818-4818-8818-181818181818'",
    'Booking 0018 refuses half send intent'
  );
  await expectReject(
    "UPDATE booking_communication_dispatches SET dispatch_state = 'failed', send_started_at = UTC_TIMESTAMP(6), send_attempt_id = '18181818-1818-4818-8818-181818181819', failure_code = NULL WHERE id = '18181818-1818-4818-8818-181818181818'",
    'Booking 0018 refuses failed state without code'
  );
  await connection.query(
    "UPDATE booking_communication_dispatches SET dispatch_state = 'sending', send_started_at = UTC_TIMESTAMP(6), send_attempt_id = '18181818-1818-4818-8818-181818181819' WHERE id = '18181818-1818-4818-8818-181818181818'"
  );
  await expectOracle(
    v18.adoption,
    1,
    'Booking 0018 accepts durable send intent'
  );
  await expectRejectNamedCheck(
    v18.rollback,
    'Booking 0018 refuses rollback with send evidence and new topic',
    'booking_0018_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0018_rollback_guard'
  );
  await expectOracle(
    v18.adoption,
    1,
    'Booking 0018 unchanged after refused rollback'
  );
  await connection.query(
    "DELETE FROM booking_communication_dispatches WHERE id = '18181818-1818-4818-8818-181818181818'; DELETE FROM durable_outbox_jobs WHERE id = 'outbox-communication-v18'"
  );
  await connection.query(v18.rollback);
  await expectOracle(v18.postRollback, 1, 'Booking 0018 exact v17 restoration');
  await expectOracle(
    v18.preflight,
    1,
    'Booking 0018 reapply preflight after round trip'
  );
  await connection.query(v18.apply);
  await expectOracleOrNamedGuard(
    v18.preflight,
    'Booking 0018 reapply preflight rejects its applied schema',
    'booking_0018_preflight_guard_ck'
  );
  await expectOracle(v18.postflight, 1, 'Booking 0018 reapply postflight');
  await expectOracle(v18.adoption, 1, 'Booking 0018 reapply adoption');

  await connection.query('SET @booking_0019_now = UTC_TIMESTAMP(6)');
  const existingV18DispatchId = '18181818-1818-4818-8818-181818181818';
  const existingV18OutboxId = '18181818-1818-4818-8818-181818181819';
  const [existingV18PreservationTupleRows] = await connection.query(
    "SELECT COUNT(*) AS count FROM booking_communication_dispatches WHERE reservation_id = 'reservation-1' AND topic = 'reservation-cancellation' AND recipient_kind = 'guest'"
  );
  if (Number(existingV18PreservationTupleRows[0]?.count) !== 0) {
    throw new Error(
      'Booking 0019 preservation fixture selected an occupied v18 reservation/topic/recipient tuple.'
    );
  }
  await connection.query(
    "INSERT INTO durable_outbox_jobs (id, owner, topic, payload, payload_classification, payload_hash, deduplication_key, status, available_at, retention_expires_at, correlation_id) VALUES (?, '@carlinacms/module-booking', 'reservation-cancellation', JSON_OBJECT('contractVersion', 'booking-communication-dispatch-v1', 'dispatchId', ?), 'personal', REPEAT('a', 64), 'booking:reservation-1:confirmation-v19', 'queued', @booking_0019_now, DATE_ADD(@booking_0019_now, INTERVAL 1 DAY), 'communication-correlation-v19')",
    [existingV18OutboxId, existingV18DispatchId]
  );
  await connection.query(
    "INSERT INTO booking_communication_dispatches (id, reservation_id, party_id, topic, recipient_kind, recipient, locale, template_id, template_version, template_hash, rendered_subject, rendered_text, rendered_hash, message_id, deduplication_key, correlation_id, outbox_job_id, retention_expires_at) VALUES (?, 'reservation-1', 'party-1', 'reservation-cancellation', 'guest', 'ada@example.test', 'en', 'reservation-cancellation', 1, REPEAT('b', 64), 'Reservation cancellation received', 'Your reservation cancellation has been recorded.', REPEAT('c', 64), '<booking-cancellation-v19@example.test>', 'booking:reservation-1:confirmation-v19', 'communication-correlation-v19', ?, DATE_ADD(@booking_0019_now, INTERVAL 1 DAY))",
    [existingV18DispatchId, existingV18OutboxId]
  );
  const captureExistingV18Dispatch = async () => {
    const [definitionRows] = await connection.query(
      'SHOW CREATE TABLE booking_communication_dispatches'
    );
    const [dispatchRows] = await connection.query(
      'SELECT * FROM booking_communication_dispatches WHERE id = ?',
      [existingV18DispatchId]
    );
    const [outboxRows] = await connection.query(
      'SELECT * FROM durable_outbox_jobs WHERE id = ?',
      [existingV18OutboxId]
    );
    if (dispatchRows.length !== 1 || outboxRows.length !== 1) {
      throw new Error(
        'Booking 0019 preservation fixture lost its existing dispatch or outbox row.'
      );
    }
    return createHash('sha256')
      .update(
        JSON.stringify({
          definition: definitionRows[0]?.['Create Table'] ?? '',
          dispatch: dispatchRows[0],
          outbox: outboxRows[0]
        })
      )
      .digest('hex');
  };
  const existingV18DispatchHash = await captureExistingV18Dispatch();

  await connection.query(
    "INSERT INTO booking_payment_schedule_items (id, schedule_id, position, owner_reference, kind, obligation_create_request_id, obligation_create_request_hash, obligation_id, due_kind, amount_minor, settled_amount_minor, required_to_confirm, state, lock_version, created_at, provisioning_started_at, bound_at) VALUES ('19191919-1919-4919-8919-191919191901', 'schedule-v16', 1, 'booking:19191919-1919-4919-8919-191919191901:1', 'deposit', 'booking-v19-obligation-create', REPEAT('a', 64), 'booking-v19-obligation', 'immediate', 100, 0, TRUE, 'bound', 1, @booking_0019_now, @booking_0019_now, @booking_0019_now)"
  );

  await expectOracle(v19.preflight, 1, 'Booking 0019 exact v18 preflight');
  await connection.query(v19.apply);
  await expectOracleOrNamedGuard(
    v19.preflight,
    'Booking 0019 preflight rejects the applied schema',
    'booking_0011_postflight_guard_ck'
  );
  await expectOracle(v19.postflight, 1, 'Booking 0019 exact v19 postflight');
  await expectOracle(v19.adoption, 1, 'Booking 0019 exact v19 adoption');

  const scheduledBasisCheck = 'booking_scheduled_mail_dispatches_basis_ck';
  const scheduledBasisCheckSql = (basisValues) =>
    `ALTER TABLE booking_scheduled_mail_dispatches ${dropCheckClause} ${scheduledBasisCheck}, ADD CONSTRAINT ${scheduledBasisCheck} CHECK (basis IN (${basisValues}))`;
  await connection.query(
    scheduledBasisCheckSql("'payment', 'arrival', 'future'")
  );
  await expectOracleOrNamedGuard(
    v19.postflight,
    'Booking 0019 rejects an expanded scheduled basis enum',
    'booking_0019_postflight_guard_ck'
  );
  await connection.query(scheduledBasisCheckSql("'payment', 'arrival'"));
  await expectOracle(
    v19.postflight,
    1,
    'Booking 0019 restored the exact scheduled basis enum'
  );

  const scheduledIdToOutboxId = (id) => `2${id.slice(1)}`;
  async function insertScheduledOutbox(id, topic) {
    const outboxId = scheduledIdToOutboxId(id);
    await connection.query(
      "INSERT INTO durable_outbox_jobs (id, owner, topic, payload, payload_classification, payload_hash, deduplication_key, status, available_at, retention_expires_at, correlation_id) VALUES (?, 'carlinacms.booking.scheduled-communication', ?, JSON_OBJECT('contractVersion', 'booking-scheduled-communication-v1', 'dispatchId', ?), 'personal', REPEAT('a', 64), ?, 'queued', @booking_0019_now, DATE_ADD(@booking_0019_now, INTERVAL 1 DAY), ?)",
      [
        outboxId,
        topic,
        id,
        `scheduled:${topic}:${id}`,
        `scheduled-correlation:${id}`
      ]
    );
    return outboxId;
  }
  function scheduledDispatchInsert({
    id,
    outboxId,
    topic,
    recipientKind,
    recipient,
    basis,
    reservationId = null,
    paymentScheduleId = null,
    paymentScheduleItemId = null,
    paymentHoldId = null
  }) {
    return {
      statement:
        "INSERT INTO booking_scheduled_mail_dispatches (id, party_id, topic, recipient_kind, recipient, locale, template_id, template_version, template_hash, rendered_subject, rendered_text, rendered_hash, message_id, deduplication_key, correlation_id, outbox_job_id, retention_expires_at, basis, resource_id, intake_id, reservation_id, payment_schedule_id, payment_schedule_item_id, payment_hold_id, source_hash, policy_version, policy_hash, available_at, eligible_until, created_at) VALUES (?, 'party-1', ?, ?, ?, 'en', ?, 1, REPEAT('b', 64), 'Synthetic scheduled message', 'Synthetic scheduled message body', REPEAT('c', 64), ?, ?, ?, ?, DATE_ADD(@booking_0019_now, INTERVAL 2 DAY), ?, 'resource-1', 'intake-1', ?, ?, ?, ?, REPEAT('d', 64), 1, REPEAT('e', 64), @booking_0019_now, DATE_ADD(@booking_0019_now, INTERVAL 1 HOUR), @booking_0019_now)",
      values: [
        id,
        topic,
        recipientKind,
        recipient,
        topic,
        `<${id}@example.test>`,
        `booking:scheduled:${topic}:${id}`,
        `scheduled-correlation:${id}`,
        outboxId,
        basis,
        reservationId,
        paymentScheduleId,
        paymentScheduleItemId,
        paymentHoldId
      ]
    };
  }
  async function insertScheduledDispatch(fields) {
    const { statement, values } = scheduledDispatchInsert(fields);
    await connection.query(statement, values);
  }

  const scheduledPaymentReminderId = '19191919-1919-4919-8919-191919191911';
  const scheduledPaymentOverdueId = '19191919-1919-4919-8919-191919191912';
  const scheduledPaymentReminderOutboxId = await insertScheduledOutbox(
    scheduledPaymentReminderId,
    'payment-reminder'
  );
  await insertScheduledDispatch({
    id: scheduledPaymentReminderId,
    outboxId: scheduledPaymentReminderOutboxId,
    topic: 'payment-reminder',
    recipientKind: 'guest',
    recipient: 'guest@example.test',
    basis: 'payment',
    paymentScheduleId: 'schedule-v16',
    paymentScheduleItemId: '19191919-1919-4919-8919-191919191901',
    paymentHoldId: 'payment-hold-v16'
  });
  const scheduledPaymentOverdueOutboxId = await insertScheduledOutbox(
    scheduledPaymentOverdueId,
    'payment-overdue-internal-notification'
  );
  await insertScheduledDispatch({
    id: scheduledPaymentOverdueId,
    outboxId: scheduledPaymentOverdueOutboxId,
    topic: 'payment-overdue-internal-notification',
    recipientKind: 'internal',
    recipient: 'ops@example.test',
    basis: 'payment',
    paymentScheduleId: 'schedule-v16',
    paymentScheduleItemId: '19191919-1919-4919-8919-191919191901',
    paymentHoldId: 'payment-hold-v16'
  });
  await expectOracle(
    v19.adoption,
    1,
    'Booking 0019 accepts valid payment-basis dispatches'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_scheduled_mail_dispatches SET reservation_id = 'reservation-1' WHERE id = '19191919-1919-4919-8919-191919191911'",
    'Booking 0019 refuses a reservation link on a payment-basis row',
    'booking_scheduled_mail_dispatches_basis_linkage_ck'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_scheduled_mail_dispatches SET recipient_kind = 'internal' WHERE id = '19191919-1919-4919-8919-191919191911'",
    'Booking 0019 refuses internal recipient mapping on a payment reminder',
    'booking_scheduled_mail_dispatches_topic_recipient_kind_ck'
  );
  await expectReject(
    "UPDATE booking_scheduled_mail_dispatches SET dispatch_state = 'sending', send_started_at = @booking_0019_now, send_attempt_id = NULL WHERE id = '19191919-1919-4919-8919-191919191911'",
    'Booking 0019 refuses half send intent'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_scheduled_mail_dispatches SET eligible_until = available_at WHERE id = '19191919-1919-4919-8919-191919191911'",
    'Booking 0019 refuses an empty scheduled eligibility interval',
    'booking_scheduled_mail_dispatches_timestamp_order_ck'
  );
  for (const [column, invalidValue, label] of [
    ['resource_id', 'missing-resource-v19', 'resource'],
    ['intake_id', 'missing-intake-v19', 'intake'],
    ['payment_schedule_id', 'missing-schedule-v19', 'payment schedule'],
    [
      'payment_schedule_item_id',
      'missing-schedule-item-v19',
      'payment schedule item'
    ],
    ['payment_hold_id', 'missing-payment-hold-v19', 'payment hold'],
    ['outbox_job_id', '29292929-2929-4929-8929-292929292999', 'outbox job']
  ]) {
    await expectReject(
      `UPDATE booking_scheduled_mail_dispatches SET ${column} = '${invalidValue}' WHERE id = '${scheduledPaymentReminderId}'`,
      `Booking 0019 enforces the ${label} foreign key`
    );
  }
  const duplicatePaymentId = '19191919-1919-4919-8919-191919191913';
  const duplicatePaymentOutboxId = await insertScheduledOutbox(
    duplicatePaymentId,
    'payment-reminder'
  );
  const duplicatePaymentInsert = scheduledDispatchInsert({
    id: duplicatePaymentId,
    outboxId: duplicatePaymentOutboxId,
    topic: 'payment-reminder',
    recipientKind: 'guest',
    recipient: 'guest@example.test',
    basis: 'payment',
    paymentScheduleId: 'schedule-v16',
    paymentScheduleItemId: '19191919-1919-4919-8919-191919191901',
    paymentHoldId: 'payment-hold-v16'
  });
  await expectReject(
    duplicatePaymentInsert.statement,
    'Booking 0019 enforces one payment notice per item and topic',
    duplicatePaymentInsert.values
  );
  await connection.query('DELETE FROM durable_outbox_jobs WHERE id = ?', [
    duplicatePaymentOutboxId
  ]);
  await expectRejectNamedCheck(
    "UPDATE booking_scheduled_mail_dispatches SET dispatch_state = 'scheduled' WHERE id = '19191919-1919-4919-8919-191919191911'",
    'Booking 0019 rejects a state outside the scheduled dispatch enum',
    // The invalid state also violates acceptance_ck; engines may report either.
    [
      'booking_scheduled_mail_dispatches_state_ck',
      'booking_scheduled_mail_dispatches_acceptance_ck'
    ]
  );
  await expectRejectNamedCheck(
    v19.rollback,
    'Booking 0019 refuses nonempty payment-basis rollback',
    'booking_0019_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0019_rollback_guard'
  );
  await expectOracle(
    v19.adoption,
    1,
    'Booking 0019 unchanged after payment rollback refusal'
  );
  await connection.query(
    'DELETE FROM booking_scheduled_mail_dispatches WHERE id IN (?, ?)',
    [scheduledPaymentReminderId, scheduledPaymentOverdueId]
  );
  await connection.query('DELETE FROM durable_outbox_jobs WHERE id IN (?, ?)', [
    scheduledPaymentReminderOutboxId,
    scheduledPaymentOverdueOutboxId
  ]);

  const scheduledArrivalId = '19191919-1919-4919-8919-191919191921';
  const scheduledArrivalOutboxId = await insertScheduledOutbox(
    scheduledArrivalId,
    'arrival-instructions'
  );
  await insertScheduledDispatch({
    id: scheduledArrivalId,
    outboxId: scheduledArrivalOutboxId,
    topic: 'arrival-instructions',
    recipientKind: 'guest',
    recipient: 'guest@example.test',
    basis: 'arrival',
    reservationId: 'reservation-1'
  });
  await expectOracle(
    v19.adoption,
    1,
    'Booking 0019 accepts a valid arrival-basis dispatch'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_scheduled_mail_dispatches SET payment_schedule_item_id = '19191919-1919-4919-8919-191919191901' WHERE id = '19191919-1919-4919-8919-191919191921'",
    'Booking 0019 refuses a payment link on an arrival-basis row',
    'booking_scheduled_mail_dispatches_basis_linkage_ck'
  );
  await expectReject(
    "UPDATE booking_scheduled_mail_dispatches SET reservation_id = 'missing-reservation-v19' WHERE id = '19191919-1919-4919-8919-191919191921'",
    'Booking 0019 enforces the reservation foreign key'
  );
  const duplicateArrivalId = '19191919-1919-4919-8919-191919191922';
  const duplicateArrivalOutboxId = await insertScheduledOutbox(
    duplicateArrivalId,
    'arrival-instructions'
  );
  const duplicateArrivalInsert = scheduledDispatchInsert({
    id: duplicateArrivalId,
    outboxId: duplicateArrivalOutboxId,
    topic: 'arrival-instructions',
    recipientKind: 'guest',
    recipient: 'guest@example.test',
    basis: 'arrival',
    reservationId: 'reservation-1'
  });
  await expectReject(
    duplicateArrivalInsert.statement,
    'Booking 0019 enforces one arrival notice per reservation and topic',
    duplicateArrivalInsert.values
  );
  await connection.query('DELETE FROM durable_outbox_jobs WHERE id = ?', [
    duplicateArrivalOutboxId
  ]);
  await expectRejectNamedCheck(
    v19.rollback,
    'Booking 0019 refuses nonempty arrival-basis rollback',
    'booking_0019_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0019_rollback_guard'
  );
  await expectOracle(
    v19.adoption,
    1,
    'Booking 0019 unchanged after arrival rollback refusal'
  );
  await connection.query(
    'DELETE FROM booking_scheduled_mail_dispatches WHERE id = ?',
    [scheduledArrivalId]
  );
  await connection.query('DELETE FROM durable_outbox_jobs WHERE id = ?', [
    scheduledArrivalOutboxId
  ]);

  const v20Before = await capturePolicyQuoteState();
  await expectOracle(v20.preflight, 1, 'Booking 0020 exact v19 preflight');
  await connection.query(v20.apply);
  await expectOracle(v20.postflight, 1, 'Booking 0020 exact v20 postflight');
  await expectOracle(v20.adoption, 1, 'Booking 0020 exact v20 adoption');
  const v20AfterApply = await capturePolicyQuoteState();
  if (
    v20Before.policyQuoteDataHash !== v20AfterApply.policyQuoteDataHash ||
    normalizePolicyTableDefinitionForComparison(v20Before.policyDefinition) !==
      normalizePolicyTableDefinitionForComparison(
        v20AfterApply.policyDefinition
      ) ||
    v20Before.quoteDefinition !== v20AfterApply.quoteDefinition
  ) {
    throw new Error(
      'Booking 0020 apply changed policy/quote data or schema outside the named policy version CHECK.'
    );
  }

  const policyVersionCheck = 'booking_reservation_policies_snapshot_version_ck';
  const policyVersionCheckSql = (versions, constraint = policyVersionCheck) =>
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}, ADD CONSTRAINT ${constraint} CHECK (snapshot_version IN (${versions}))`;
  await connection.query(
    policyVersionCheckSql(
      "'booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3'"
    )
  );
  await expectOracleOrNamedGuard(
    v20.postflight,
    'Booking 0020 rejects a widened v3 policy snapshot CHECK',
    'booking_0020_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0020_postflight_guard'
  );
  await connection.query(
    policyVersionCheckSql(
      "'booking-reservation-policy-v1', 'booking-reservation-policy-v2'"
    )
  );
  await expectOracle(
    v20.postflight,
    1,
    'Booking 0020 restored exact v1/v2 policy CHECK'
  );

  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}`
  );
  await expectOracleOrNamedGuard(
    v20.adoption,
    'Booking 0020 rejects an absent policy snapshot CHECK',
    'booking_0020_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0020_postflight_guard'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_policies ADD CONSTRAINT ${policyVersionCheck} CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2'))`
  );
  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}, ADD CONSTRAINT booking_reservation_policies_snapshot_version_drifted_ck CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2'))`
  );
  await expectOracleOrNamedGuard(
    v20.adoption,
    'Booking 0020 rejects a renamed policy snapshot CHECK',
    'booking_0020_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0020_postflight_guard'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} booking_reservation_policies_snapshot_version_drifted_ck, ADD CONSTRAINT ${policyVersionCheck} CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2'))`
  );
  await expectOracle(
    v20.postflight,
    1,
    'Booking 0020 restored its exact named policy snapshot CHECK'
  );

  const rejectedV3Policy = {
    snapshotVersion: 'booking-reservation-policy-v3',
    id: 'policy-v20-rejected-v3',
    resourceId: 'resource-1',
    version: 1,
    label: 'Rejected policy v3',
    deposit: { mode: 'none' },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' },
    securityDeposit: { mode: 'none' }
  };
  await expectRejectNamedCheck(
    'INSERT INTO booking_reservation_policies (id, resource_id, label, snapshot_version, snapshot_hash, snapshot) VALUES (?, ?, ?, ?, ?, ?)',
    'Booking 0020 rejects inserting a v3 policy snapshot',
    policyVersionCheck,
    [
      rejectedV3Policy.id,
      rejectedV3Policy.resourceId,
      rejectedV3Policy.label,
      rejectedV3Policy.snapshotVersion,
      'a'.repeat(64),
      canonicalJson(rejectedV3Policy)
    ]
  );

  const policyV2None = makePolicyV2('policy-v20-none', { mode: 'none' });
  const policyV2NoneHash = await insertV2Policy(policyV2None);
  const quoteV2None = await insertV2Quote({
    id: 'quote-v20-none',
    policy: policyV2None,
    headerPolicyId: policyV2None.id,
    headerPolicyVersion: policyV2None.version,
    headerPolicyHash: policyV2NoneHash
  });
  const policyV2Fixed = makePolicyV2('policy-v20-fixed', {
    mode: 'fixed-minor',
    amountMinor: 2_500,
    collection: 'manual-on-arrival',
    returnWithinDays: 14
  });
  const policyV2FixedHash = await insertV2Policy(policyV2Fixed);
  const quoteV2Fixed = await insertV2Quote({
    id: 'quote-v20-fixed',
    policy: policyV2Fixed,
    headerPolicyId: policyV2Fixed.id,
    headerPolicyVersion: policyV2Fixed.version,
    headerPolicyHash: policyV2FixedHash
  });
  const [storedPolicyV2Rows] = await connection.query(
    'SELECT id, snapshot_version, snapshot_hash, snapshot FROM booking_reservation_policies WHERE id IN (?, ?) ORDER BY id',
    [policyV2None.id, policyV2Fixed.id]
  );
  const [storedQuoteV2Rows] = await connection.query(
    'SELECT id, reservation_policy_id, reservation_policy_version, reservation_policy_hash, snapshot_version, snapshot_hash, snapshot FROM booking_quotes WHERE id IN (?, ?) ORDER BY id',
    ['quote-v20-none', 'quote-v20-fixed']
  );
  const expectedDepositModes = new Map([
    [policyV2None.id, 'none'],
    [policyV2Fixed.id, 'fixed-minor']
  ]);
  if (
    storedPolicyV2Rows.length !== 2 ||
    storedQuoteV2Rows.length !== 2 ||
    storedPolicyV2Rows.some((row) => {
      const snapshot =
        typeof row.snapshot === 'string'
          ? JSON.parse(row.snapshot)
          : row.snapshot;
      return (
        row.snapshot_version !== 'booking-reservation-policy-v2' ||
        snapshot.snapshotVersion !== row.snapshot_version ||
        snapshotHash(policyV2HashDomain, snapshot) !== row.snapshot_hash ||
        snapshot.securityDeposit.mode !== expectedDepositModes.get(row.id)
      );
    }) ||
    storedQuoteV2Rows.some((row) => {
      const snapshot =
        typeof row.snapshot === 'string'
          ? JSON.parse(row.snapshot)
          : row.snapshot;
      const nestedPolicy = snapshot.reservationPolicy;
      const nestedPolicyHash = snapshotHash(policyV2HashDomain, nestedPolicy);
      return (
        row.snapshot_version !== 'booking-quote-snapshot-v2' ||
        snapshot.snapshotVersion !== row.snapshot_version ||
        snapshotHash(quoteV2HashDomain, snapshot) !== row.snapshot_hash ||
        row.reservation_policy_id !== nestedPolicy.id ||
        Number(row.reservation_policy_version) !== nestedPolicy.version ||
        row.reservation_policy_hash !== nestedPolicyHash ||
        nestedPolicy.securityDeposit.mode !==
          expectedDepositModes.get(nestedPolicy.id)
      );
    }) ||
    quoteV2None.snapshot.reservationPolicy.securityDeposit.mode !== 'none' ||
    quoteV2Fixed.snapshot.reservationPolicy.securityDeposit.mode !==
      'fixed-minor'
  ) {
    throw new Error(
      'Booking 0020 v2 policy/quote fixtures failed their stored hash and security-deposit round-trip checks.'
    );
  }

  const v20V2HistoryState = await capturePolicyQuoteState();
  await expectRejectNamedCheck(
    v20.rollback,
    'Booking 0020 refuses rollback with v2 policy and quote history',
    'booking_0020_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0020_rollback_guard'
  );
  const v20AfterPolicyQuoteRefusal = await capturePolicyQuoteState();
  if (
    JSON.stringify(v20AfterPolicyQuoteRefusal) !==
    JSON.stringify(v20V2HistoryState)
  ) {
    throw new Error(
      'Booking 0020 v2-policy rollback refusal changed persistent schema or data.'
    );
  }

  await connection.query('DELETE FROM booking_quotes WHERE id IN (?, ?)', [
    'quote-v20-none',
    'quote-v20-fixed'
  ]);
  await connection.query(
    'DELETE FROM booking_reservation_policies WHERE id IN (?, ?)',
    [policyV2None.id, policyV2Fixed.id]
  );

  const corruptNestedPolicy = makePolicyV2('policy-v20-nested-corrupt', {
    mode: 'fixed-minor',
    amountMinor: 1_000,
    collection: 'manual-on-arrival',
    returnWithinDays: 7
  });
  const corruptNestedQuote = makeQuoteSnapshotV2(corruptNestedPolicy);
  const corruptQuoteHash = snapshotHash(quoteV2HashDomain, corruptNestedQuote);
  await insertV2Quote({
    id: 'quote-v20-corrupt-nested',
    policy: corruptNestedPolicy,
    headerPolicyId: 'policy-1',
    headerPolicyVersion: 1,
    headerPolicyHash: 'd'.repeat(64)
  });
  const [corruptQuoteRows] = await connection.query(
    'SELECT reservation_policy_id, reservation_policy_hash, snapshot_hash FROM booking_quotes WHERE id = ?',
    ['quote-v20-corrupt-nested']
  );
  if (
    corruptQuoteRows.length !== 1 ||
    corruptQuoteRows[0].reservation_policy_id !== 'policy-1' ||
    corruptQuoteRows[0].reservation_policy_hash !== 'd'.repeat(64) ||
    corruptQuoteRows[0].snapshot_hash !== corruptQuoteHash
  ) {
    throw new Error(
      'Booking 0020 corrupt-history fixture did not persist as a SQL-valid, hash-valid quote with a nested policy/header mismatch.'
    );
  }
  const v20CorruptHistoryState = await capturePolicyQuoteState();
  await expectRejectNamedCheck(
    v20.rollback,
    'Booking 0020 refuses nested v2 quote history without a v2 policy row',
    'booking_0020_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0020_rollback_guard'
  );
  const v20AfterNestedHistoryRefusal = await capturePolicyQuoteState();
  if (
    JSON.stringify(v20AfterNestedHistoryRefusal) !==
    JSON.stringify(v20CorruptHistoryState)
  ) {
    throw new Error(
      'Booking 0020 nested-quote rollback refusal changed persistent schema or data.'
    );
  }
  await connection.query('DELETE FROM booking_quotes WHERE id = ?', [
    'quote-v20-corrupt-nested'
  ]);

  // The 0020 rollback fixtures are removed above; seed v2 history again so
  // 0021 exercises preservation and rollback with both supported versions.
  await insertV2Policy(policyV2None);
  await insertV2Quote({
    id: 'quote-v21-retained-v2',
    policy: policyV2None,
    headerPolicyId: policyV2None.id,
    headerPolicyVersion: policyV2None.version,
    headerPolicyHash: policyV2NoneHash
  });

  const v21BeforeApply = await capturePolicyQuoteCancellationState();
  await expectOracle(v21.preflight, 1, 'Booking 0021 exact v20 preflight');
  await connection.query(v21.apply);
  await expectOracle(v21.postflight, 1, 'Booking 0021 exact v21 postflight');
  await expectOracle(v21.adoption, 1, 'Booking 0021 exact v21 adoption');
  const v21AfterApply = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  const [v21ResolutionRows] = await connection.query(
    'SELECT id, resolution FROM booking_cancellation_requests ORDER BY id'
  );
  const [v21PolicyVersions] = await connection.query(
    "SELECT snapshot_version, COUNT(*) AS row_count FROM booking_reservation_policies WHERE snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2') GROUP BY snapshot_version ORDER BY snapshot_version"
  );
  if (
    v21BeforeApply.policyQuoteDataHash !== v21AfterApply.policyQuoteDataHash ||
    normalizePolicyTableDefinitionForComparison(
      v21BeforeApply.policyDefinition
    ) !==
      normalizePolicyTableDefinitionForComparison(
        v21AfterApply.policyDefinition
      ) ||
    v21BeforeApply.quoteDefinition !== v21AfterApply.quoteDefinition ||
    v21BeforeApply.cancellationDataHash !==
      v21AfterApply.cancellationDataHash ||
    v21ResolutionRows.some((row) => row.resolution !== null) ||
    v21PolicyVersions.length !== 2 ||
    v21PolicyVersions.some((row) => Number(row.row_count) < 1)
  ) {
    throw new Error(
      'Booking 0021 apply changed pre-existing history, failed to preserve null resolutions, or rejected existing v1/v2 policy rows.'
    );
  }

  const v21PolicyCheckSql = (versions, constraint = policyVersionCheck) =>
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}, ADD CONSTRAINT ${constraint} CHECK (snapshot_version IN (${versions}))`;
  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}`
  );
  await expectOracleOrNamedGuard(
    v21.postflight,
    'Booking 0021 rejects a missing policy snapshot CHECK',
    'booking_0021_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_postflight_guard'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_policies ADD CONSTRAINT ${policyVersionCheck} CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3'))`
  );

  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} ${policyVersionCheck}, ADD CONSTRAINT booking_reservation_policies_snapshot_version_drifted_ck CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3'))`
  );
  await expectOracleOrNamedGuard(
    v21.adoption,
    'Booking 0021 rejects a renamed policy snapshot CHECK',
    'booking_0021_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_postflight_guard'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_policies ${dropCheckClause} booking_reservation_policies_snapshot_version_drifted_ck, ADD CONSTRAINT ${policyVersionCheck} CHECK (snapshot_version IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3'))`
  );

  await connection.query(
    v21PolicyCheckSql(
      "'booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3', 'booking-reservation-policy-v4'"
    )
  );
  await expectOracleOrNamedGuard(
    v21.postflight,
    'Booking 0021 rejects a widened v4 policy snapshot CHECK',
    'booking_0021_postflight_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_postflight_guard'
  );
  await connection.query(
    v21PolicyCheckSql(
      "'booking-reservation-policy-v1', 'booking-reservation-policy-v2', 'booking-reservation-policy-v3'"
    )
  );
  await expectOracle(
    v21.postflight,
    1,
    'Booking 0021 restored exact policy CHECK'
  );

  const v21BeforeRollbackWithV2 = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await connection.query(v21.rollback);
  await expectOracle(
    v21.postRollback,
    1,
    'Booking 0021 safe rollback restores exact v20 shape with v1/v2 history'
  );
  await expectOracle(
    v20.postflight,
    1,
    'Booking 0020 shape after 0021 rollback'
  );
  const v21AfterRollbackWithV2 = await capturePolicyQuoteCancellationState();
  if (
    v21BeforeRollbackWithV2.policyQuoteDataHash !==
      v21AfterRollbackWithV2.policyQuoteDataHash ||
    normalizePolicyTableDefinitionForComparison(
      v21BeforeRollbackWithV2.policyDefinition
    ) !==
      normalizePolicyTableDefinitionForComparison(
        v21AfterRollbackWithV2.policyDefinition
      ) ||
    v21BeforeRollbackWithV2.quoteDefinition !==
      v21AfterRollbackWithV2.quoteDefinition ||
    v21BeforeRollbackWithV2.cancellationDataHash !==
      v21AfterRollbackWithV2.cancellationDataHash
  ) {
    throw new Error(
      'Booking 0021 safe rollback changed v1/v2 policy, quote, or cancellation history.'
    );
  }
  await expectOracle(
    v21.preflight,
    1,
    'Booking 0021 exact v20 preflight before reapply'
  );
  await connection.query(v21.apply);
  await expectOracle(v21.postflight, 1, 'Booking 0021 reapply exact v21 shape');
  const v21AfterReapply = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  if (
    v21AfterReapply.policyQuoteDataHash !==
      v21BeforeRollbackWithV2.policyQuoteDataHash ||
    v21AfterReapply.cancellationDataHash !==
      v21BeforeRollbackWithV2.cancellationDataHash ||
    v21AfterReapply.resolutionDataHash !==
      v21BeforeRollbackWithV2.resolutionDataHash
  ) {
    throw new Error(
      'Booking 0021 reapply changed policy, quote, or cancellation evidence.'
    );
  }

  const policyV3ForRollback = {
    ...makePolicyV2('policy-v21-rollback-v3', { mode: 'none' }),
    snapshotVersion: 'booking-reservation-policy-v3'
  };
  await insertV2Policy(policyV3ForRollback);
  const v21PolicyV3RefusalBefore = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await expectRejectNamedCheck(
    v21.rollback,
    'Booking 0021 refuses policy v3 history',
    'booking_0021_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0021_rollback_guard'
  );
  const v21PolicyV3RefusalAfter = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  if (
    JSON.stringify(v21PolicyV3RefusalAfter) !==
    JSON.stringify(v21PolicyV3RefusalBefore)
  ) {
    throw new Error(
      'Booking 0021 policy-v3 rollback refusal changed persistent schema or data.'
    );
  }
  await connection.query(
    'DELETE FROM booking_reservation_policies WHERE id = ?',
    [policyV3ForRollback.id]
  );

  const policyV3InQuote = {
    ...makePolicyV2('policy-v21-quote-v3', { mode: 'none' }),
    snapshotVersion: 'booking-reservation-policy-v3'
  };
  await insertV2Quote({
    id: 'quote-v21-nested-v3',
    policy: policyV3InQuote,
    headerPolicyId: 'policy-1',
    headerPolicyVersion: 1,
    headerPolicyHash: 'd'.repeat(64)
  });
  const v21QuoteV3RefusalBefore = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await expectRejectNamedCheck(
    v21.rollback,
    'Booking 0021 refuses nested quote v3 history',
    'booking_0021_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0021_rollback_guard'
  );
  const v21QuoteV3RefusalAfter = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  if (
    JSON.stringify(v21QuoteV3RefusalAfter) !==
    JSON.stringify(v21QuoteV3RefusalBefore)
  ) {
    throw new Error(
      'Booking 0021 nested-quote-v3 rollback refusal changed persistent schema or data.'
    );
  }
  await connection.query('DELETE FROM booking_quotes WHERE id = ?', [
    'quote-v21-nested-v3'
  ]);

  await expectReject(
    'UPDATE booking_cancellation_requests SET resolution = ? WHERE id = ?',
    'Booking 0021 rejects malformed cancellation resolution JSON',
    ['{', '16161616-1616-4616-8616-161616161616']
  );
  await expectRejectNamedCheck(
    "UPDATE booking_cancellation_requests SET resolution = JSON_OBJECT('mode', 'policy', 'padding', REPEAT('x', 1024)) WHERE id = '16161616-1616-4616-8616-161616161616'",
    'Booking 0021 rejects oversized cancellation resolution JSON',
    'booking_cancellation_requests_resolution_ck'
  );
  await connection.query(
    "UPDATE booking_cancellation_requests SET resolution = JSON_OBJECT('mode', 'policy') WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  const v21ResolutionRefusalBefore = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await expectRejectNamedCheck(
    v21.rollback,
    'Booking 0021 refuses any nonnull cancellation resolution history',
    'booking_0021_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0021_rollback_guard'
  );
  const v21ResolutionRefusalAfter = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  if (
    JSON.stringify(v21ResolutionRefusalAfter) !==
    JSON.stringify(v21ResolutionRefusalBefore)
  ) {
    throw new Error(
      'Booking 0021 nonnull-resolution rollback refusal changed persistent schema or data.'
    );
  }
  await connection.query(
    "UPDATE booking_cancellation_requests SET resolution = NULL WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  await expectOracle(
    v21.postflight,
    1,
    'Booking 0021 restored after refusal fixtures'
  );

  // Keep historical migration receipts immutable; verify the new cumulative head.
  await expectOracle(v22.preflight, 1, 'Booking 0022 upgrade preflight');
  await connection.query(v22.apply);
  await expectOracle(v22.postflight, 1, 'Booking 0022 upgrade postflight');
  await expectOracle(v23.preflight, 1, 'Booking 0023 upgrade preflight');
  const beforeV23 = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await connection.query(v23.apply);
  await expectOracle(v23.postflight, 1, 'Booking 0023 exact postflight');
  await expectOracle(v23.adoption, 1, 'Booking 0023 exact adoption');
  if (
    JSON.stringify(beforeV23) !==
    JSON.stringify(
      await capturePolicyQuoteCancellationState({ includeResolution: true })
    )
  ) {
    throw new Error('Booking 0023 apply changed financial history.');
  }
  await connection.query(v23.rollback);
  await expectOracle(v23.postRollback, 1, 'Booking 0023 safe rollback');
  await connection.query(v23.apply);
  for (const mode of ['arrival', 'any-night']) {
    await connection.query(
      "INSERT INTO booking_pricing_rules (id, plan_id, kind, priority, minimum_nights, date_match) VALUES ('v23-minimum', 'plan-draft', 'minimum-stay', 0, 4, ?)",
      [mode]
    );
    const before = await capturePolicyQuoteCancellationState({
      includeResolution: true
    });
    await expectRejectNamedCheck(
      v23.rollback,
      `Booking 0023 refuses ${mode} rules`,
      'booking_0023_rollback_guard_ck'
    );
    await connection.query(
      'DROP TEMPORARY TABLE IF EXISTS booking_0023_rollback_guard'
    );
    if (
      JSON.stringify(before) !==
      JSON.stringify(
        await capturePolicyQuoteCancellationState({ includeResolution: true })
      )
    )
      throw new Error('Booking 0023 refusal changed financial history.');
    const [rules] = await connection.query(
      "SELECT date_match FROM booking_pricing_rules WHERE id = 'v23-minimum'"
    );
    if (rules[0]?.date_match !== mode)
      throw new Error('Booking 0023 refusal changed matching rules.');
    await expectOracle(
      v23.postflight,
      1,
      'Booking 0023 shape retained after rule refusal'
    );
    await connection.query(
      "DELETE FROM booking_pricing_rules WHERE id = 'v23-minimum'"
    );
  }
  await expectReject(
    "INSERT INTO booking_pricing_rules (id, plan_id, kind, priority, minimum_nights, date_match) VALUES ('v23-invalid', 'plan-draft', 'minimum-stay', 0, 4, 'ANY-NIGHT')",
    'Booking 0023 exact mode enum'
  );
  await expectReject(
    "INSERT INTO booking_pricing_rules (id, plan_id, kind, priority, rate_minor, date_match) VALUES ('v23-invalid', 'plan-draft', 'nightly-base', 0, 100, 'arrival')",
    'Booking 0023 foreign field rejected'
  );
  const [v23QuoteFixtures] = await connection.query(
    'SELECT id, snapshot_version, snapshot FROM booking_quotes ORDER BY id'
  );
  // A multi-quote fixture is essential: MySQL can mis-evaluate a nested
  // correlated JSON_TABLE/EXISTS predicate that works for a single quote.
  if (v23QuoteFixtures.length < 2)
    throw new Error('Booking 0023 requires multiple quote rollback fixtures.');
  for (const version of [
    'booking-quote-snapshot-v1',
    'booking-quote-snapshot-v2'
  ]) {
    const row = v23QuoteFixtures.find(
      (quote) => quote.snapshot_version === version
    );
    if (!row)
      throw new Error(`Booking 0023 requires ${version} rollback fixture.`);
    for (const mode of ['arrival', 'any-night', null]) {
      // Deliberately modify only disposable corruption fixtures; even null key presence must fence old binaries.
      const original =
        typeof row.snapshot === 'string'
          ? row.snapshot
          : JSON.stringify(row.snapshot);
      const changed = JSON.parse(original);
      // Historical verifier rows include deliberately minimal snapshot bodies.
      changed.pricingPlan ??= { rules: [] };
      changed.pricingPlan.rules ??= [];
      changed.pricingPlan.rules.push({
        id: 'v23-snapshot-rule',
        version: 1,
        priority: 0,
        kind: 'minimum-stay',
        minimumNights: 4,
        dateMatch: mode
      });
      await connection.query(
        'UPDATE booking_quotes SET snapshot = ? WHERE id = ?',
        [JSON.stringify(changed), row.id]
      );
      const [storedFields] = await connection.query(
        "SELECT JSON_CONTAINS_PATH(snapshot, 'one', '$.pricingPlan.rules[*].dateMatch') AS present FROM booking_quotes WHERE id = ?",
        [row.id]
      );
      if (Number(storedFields[0]?.present) !== 1)
        throw new Error(
          'Booking 0023 quote key-presence fixture was not saved.'
        );
      const before = await capturePolicyQuoteCancellationState({
        includeResolution: true
      });
      await expectRejectNamedCheck(
        v23.rollback,
        `Booking 0023 refuses ${version} quote field ${mode}`,
        'booking_0023_rollback_guard_ck'
      );
      await connection.query(
        'DROP TEMPORARY TABLE IF EXISTS booking_0023_rollback_guard'
      );
      if (
        JSON.stringify(before) !==
        JSON.stringify(
          await capturePolicyQuoteCancellationState({ includeResolution: true })
        )
      )
        throw new Error(
          'Booking 0023 quote refusal changed financial history.'
        );
      await expectOracle(
        v23.postflight,
        1,
        'Booking 0023 shape retained after quote refusal'
      );
      await connection.query(
        'UPDATE booking_quotes SET snapshot = ? WHERE id = ?',
        [original, row.id]
      );
    }
  }
  await expectOracle(v24.preflight, 1, 'Booking 0024 upgrade preflight');
  const v24BeforeFinance = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  const v24ScheduleColumns =
    'id, schedule_id, position, owner_reference, kind, obligation_create_request_id, obligation_create_request_hash, obligation_id, due_kind, due_rule, due_at, due_offset_hours, due_timezone, due_local_date, due_utc_offset_seconds, amount_minor, settled_amount_minor, required_to_confirm, state, lock_version, created_at, provisioning_started_at, bound_at, settled_at';
  const [v24BeforeScheduleRows] = await connection.query(
    `SELECT ${v24ScheduleColumns} FROM booking_payment_schedule_items ORDER BY id`
  );
  await connection.query(v24.apply);
  await expectOracle(v24.postflight, 1, 'Booking 0024 exact postflight');
  await expectOracle(v24.adoption, 1, 'Booking 0024 exact adoption');
  if (
    JSON.stringify(v24BeforeFinance) !==
    JSON.stringify(
      await capturePolicyQuoteCancellationState({ includeResolution: true })
    )
  ) {
    throw new Error(
      'Booking 0024 apply changed policy, quote, or cancellation history.'
    );
  }
  const [v24AfterScheduleRows] = await connection.query(
    `SELECT ${v24ScheduleColumns} FROM booking_payment_schedule_items ORDER BY id`
  );
  if (
    JSON.stringify(v24BeforeScheduleRows) !==
    JSON.stringify(v24AfterScheduleRows)
  ) {
    throw new Error(
      'Booking 0024 apply changed existing schedule-item history.'
    );
  }
  const [v24NonZeroAdjustments] = await connection.query(
    'SELECT COUNT(*) AS count FROM booking_payment_schedule_items WHERE adjusted_minor <> 0'
  );
  if (Number(v24NonZeroAdjustments[0]?.count) !== 0) {
    throw new Error(
      'Booking 0024 apply left non-zero schedule-item adjustments.'
    );
  }
  const v24AdjustmentDefaults = {
    id: '24242424-2424-4424-8424-242424242401',
    reservation_id: 'reservation-1',
    intake_id: null,
    sequence: 1,
    kind: 'charge',
    basis_points: null,
    delta_minor: 500,
    total_minor: 1500,
    currency: 'EUR',
    adults: 2,
    children: 0,
    pets: 0,
    reason: null,
    state: 'pending',
    rejection_code: null,
    schedule_item_id: null,
    item_delta_minor: 500,
    item_released: false,
    refund_minor: 0,
    refund_state: 'none',
    refunded_minor: 0,
    request_id: 'booking-v24-request-1',
    request_hash: 'a'.repeat(64),
    actor_reference: 'admin-v24',
    correlation_id: 'booking-v24-correlation',
    applied_at: null
  };
  const v24AdjustmentColumnNames = Object.keys(v24AdjustmentDefaults);
  const v24AdjustmentInsertSql = `INSERT INTO booking_reservation_adjustments (${v24AdjustmentColumnNames.join(', ')}, created_at, updated_at) VALUES (${v24AdjustmentColumnNames.map(() => '?').join(', ')}, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))`;
  const v24AdjustmentValues = (overrides = {}) => {
    const row = { ...v24AdjustmentDefaults, ...overrides };
    return v24AdjustmentColumnNames.map((name) => row[name]);
  };
  const v24InsertAdjustment = async (overrides = {}) => {
    await connection.query(
      v24AdjustmentInsertSql,
      v24AdjustmentValues(overrides)
    );
  };
  await expectRejectNamedCheck(
    "UPDATE booking_payment_schedule_items SET adjusted_minor = 9007199254740992 WHERE id = '19191919-1919-4919-8919-191919191901'",
    'Booking 0024 rejects an out-of-range schedule adjustment',
    'booking_payment_schedule_items_adjusted_ck'
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects an invalid adjustment sequence',
    'booking_reservation_adjustments_sequence_ck',
    v24AdjustmentValues({ sequence: 0 })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects an invalid adjustment kind',
    'booking_reservation_adjustments_kind_ck',
    v24AdjustmentValues({ kind: 'fee' })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects an inconsistent adjustment state',
    'booking_reservation_adjustments_state_ck',
    v24AdjustmentValues({ state: 'pending', rejection_code: 'declined' })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects an inconsistent refund state',
    'booking_reservation_adjustments_refund_ck',
    v24AdjustmentValues({ refund_minor: 100 })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects out-of-range adjustment amounts',
    'booking_reservation_adjustments_amounts_ck',
    v24AdjustmentValues({ delta_minor: 9007199254740992 })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects a malformed adjustment request hash',
    'booking_reservation_adjustments_hash_ck',
    v24AdjustmentValues({ request_hash: 'A'.repeat(64) })
  );
  await expectReject(
    v24AdjustmentInsertSql,
    'Booking 0024 enforces the adjustment reservation foreign key',
    v24AdjustmentValues({ reservation_id: 'missing-reservation-v24' })
  );
  await expectRejectNamedCheck(
    v24AdjustmentInsertSql,
    'Booking 0024 rejects an adjustment of no booking',
    'booking_reservation_adjustments_booking_ck',
    v24AdjustmentValues({ reservation_id: null })
  );
  await expectReject(
    v24AdjustmentInsertSql,
    'Booking 0024 enforces the adjustment intake foreign key',
    v24AdjustmentValues({ intake_id: 'missing-intake-v24' })
  );
  await expectReject(
    v24AdjustmentInsertSql,
    'Booking 0024 enforces the adjustment schedule-item foreign key',
    v24AdjustmentValues({ schedule_item_id: 'missing-item-v24' })
  );
  await connection.query(
    `ALTER TABLE booking_payment_schedule_items ${dropCheckClause} booking_payment_schedule_items_adjusted_ck`
  );
  await expectOracleOrNamedGuard(
    v24.postflight,
    'Booking 0024 rejects a missing schedule adjustment CHECK',
    'booking_0024_guard_ck'
  );
  await connection.query('DROP TEMPORARY TABLE IF EXISTS booking_0024_guard');
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items ADD CONSTRAINT booking_payment_schedule_items_adjusted_ck CHECK (adjusted_minor BETWEEN -9007199254740991 AND 9007199254740991)'
  );
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY adjusted_minor BIGINT NOT NULL DEFAULT 1'
  );
  await expectOracleOrNamedGuard(
    v24.postflight,
    'Booking 0024 rejects a schedule adjustment default drift',
    'booking_0024_guard_ck'
  );
  await connection.query('DROP TEMPORARY TABLE IF EXISTS booking_0024_guard');
  await connection.query(
    'ALTER TABLE booking_payment_schedule_items MODIFY adjusted_minor BIGINT NOT NULL DEFAULT 0'
  );
  await connection.query(
    `ALTER TABLE booking_reservation_adjustments ${dropCheckClause} booking_reservation_adjustments_kind_ck, ADD CONSTRAINT booking_reservation_adjustments_kind_ck CHECK (kind IN ('discount', 'charge', 'guests', 'fee'))`
  );
  await expectOracleOrNamedGuard(
    v24.postflight,
    'Booking 0024 rejects a weakened adjustment kind CHECK',
    'booking_0024_guard_ck'
  );
  await connection.query('DROP TEMPORARY TABLE IF EXISTS booking_0024_guard');
  await connection.query(
    `ALTER TABLE booking_reservation_adjustments ${dropCheckClause} booking_reservation_adjustments_kind_ck, ADD CONSTRAINT booking_reservation_adjustments_kind_ck CHECK (kind IN ('discount', 'charge', 'guests'))`
  );
  await expectOracle(
    v24.postflight,
    1,
    'Booking 0024 restored checks and columns'
  );
  const captureV24State = async () => {
    const [scheduleDefinition] = await connection.query(
      'SHOW CREATE TABLE booking_payment_schedule_items'
    );
    const [adjustmentDefinition] = await connection.query(
      'SHOW CREATE TABLE booking_reservation_adjustments'
    );
    const [scheduleRows] = await connection.query(
      'SELECT * FROM booking_payment_schedule_items ORDER BY id'
    );
    const [adjustmentRows] = await connection.query(
      'SELECT * FROM booking_reservation_adjustments ORDER BY id'
    );
    return JSON.stringify({
      scheduleDefinition: scheduleDefinition[0]?.['Create Table'] ?? '',
      adjustmentDefinition: adjustmentDefinition[0]?.['Create Table'] ?? '',
      scheduleRows,
      adjustmentRows
    });
  };
  await v24InsertAdjustment();
  const v24BeforeRowRefusal = await captureV24State();
  await expectRejectNamedCheck(
    v24.rollback,
    'Booking 0024 refuses rollback with an adjustment row',
    'booking_0024_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0024_rollback_guard'
  );
  if (v24BeforeRowRefusal !== (await captureV24State())) {
    throw new Error(
      'Booking 0024 adjustment-row refusal changed schema or rows.'
    );
  }
  await connection.query('DELETE FROM booking_reservation_adjustments');
  await connection.query(
    "UPDATE booking_payment_schedule_items SET adjusted_minor = 5 WHERE id = '19191919-1919-4919-8919-191919191901'"
  );
  const v24BeforeAmountRefusal = await captureV24State();
  await expectRejectNamedCheck(
    v24.rollback,
    'Booking 0024 refuses rollback with a non-zero adjusted amount',
    'booking_0024_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0024_rollback_guard'
  );
  if (v24BeforeAmountRefusal !== (await captureV24State())) {
    throw new Error('Booking 0024 amount refusal changed schema or rows.');
  }
  await connection.query(
    "UPDATE booking_payment_schedule_items SET adjusted_minor = 0 WHERE id = '19191919-1919-4919-8919-191919191901'"
  );
  await connection.query(v24.rollback);
  await expectOracle(v24.postRollback, 1, 'Booking 0024 safe rollback');
  await connection.query(v23.rollback);
  await expectOracle(v23.postRollback, 1, 'Booking 0023 final safe rollback');
  await connection.query(v22.rollback);
  await expectOracle(v22.postRollback, 1, 'Booking 0022 final safe rollback');

  const v21BeforeSafeRollback = await capturePolicyQuoteCancellationState({
    includeResolution: true
  });
  await connection.query(v21.rollback);
  await expectOracle(
    v21.postRollback,
    1,
    'Booking 0021 exact v20 post-rollback'
  );
  const v21AfterSafeRollback = await capturePolicyQuoteCancellationState();
  if (
    v21BeforeSafeRollback.policyQuoteDataHash !==
      v21AfterSafeRollback.policyQuoteDataHash ||
    normalizePolicyTableDefinitionForComparison(
      v21BeforeSafeRollback.policyDefinition
    ) !==
      normalizePolicyTableDefinitionForComparison(
        v21AfterSafeRollback.policyDefinition
      ) ||
    v21BeforeSafeRollback.quoteDefinition !==
      v21AfterSafeRollback.quoteDefinition ||
    v21BeforeSafeRollback.cancellationDataHash !==
      v21AfterSafeRollback.cancellationDataHash
  ) {
    throw new Error(
      'Booking 0021 safe rollback after refusal fixtures changed pre-existing history.'
    );
  }
  await expectOracle(
    v20.postflight,
    1,
    'Booking 0020 exact shape before safe rollback'
  );

  await connection.query('DELETE FROM booking_quotes WHERE id = ?', [
    'quote-v21-retained-v2'
  ]);
  await connection.query(
    'DELETE FROM booking_reservation_policies WHERE id = ?',
    [policyV2None.id]
  );

  const v20BeforeSafeRollback = await capturePolicyQuoteState();
  if (
    v20BeforeSafeRollback.policyQuoteDataHash !== v20Before.policyQuoteDataHash
  ) {
    throw new Error(
      'Booking 0020 test cleanup did not restore every pre-migration policy/quote row.'
    );
  }
  await connection.query(v20.rollback);
  await expectOracle(
    v20.postRollback,
    1,
    'Booking 0020 exact v19 post-rollback'
  );
  await expectOracle(
    v19.adoption,
    1,
    'Booking 0019 adoption after safe 0020 rollback'
  );
  const v20AfterSafeRollback = await capturePolicyQuoteState();
  if (
    v20AfterSafeRollback.policyQuoteDataHash !==
      v20Before.policyQuoteDataHash ||
    normalizePolicyTableDefinitionForComparison(v20Before.policyDefinition) !==
      normalizePolicyTableDefinitionForComparison(
        v20AfterSafeRollback.policyDefinition
      ) ||
    v20Before.quoteDefinition !== v20AfterSafeRollback.quoteDefinition
  ) {
    throw new Error(
      'Booking 0020 safe rollback changed pre-existing policy/quote rows or schema outside the named policy version CHECK.'
    );
  }

  await connection.query(v19.rollback);
  await expectOracle(v19.postRollback, 1, 'Booking 0019 exact v18 restoration');
  await expectOracle(
    v18.adoption,
    1,
    'Booking 0018 restored after v19 rollback'
  );
  const [scheduledTables] = await connection.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches'"
  );
  if (
    scheduledTables.length !== 0 ||
    existingV18DispatchHash !== (await captureExistingV18Dispatch())
  ) {
    throw new Error(
      'Booking 0019 rollback did not remove only its empty table or changed an existing v18 dispatch.'
    );
  }
  await connection.query(
    'DELETE FROM booking_communication_dispatches WHERE id = ?',
    [existingV18DispatchId]
  );
  await connection.query('DELETE FROM durable_outbox_jobs WHERE id = ?', [
    existingV18OutboxId
  ]);
  await connection.query(
    "DELETE FROM booking_payment_schedule_items WHERE id = '19191919-1919-4919-8919-191919191901'"
  );
  await connection.query(v18.rollback);
  await expectOracle(
    v18.postRollback,
    1,
    'Booking 0018 exact v17 restoration after v19'
  );
  await expectOracle(
    v17.adoption,
    1,
    'Booking 0017 restored after v18 rollback'
  );
  const [afterV17ScheduleDefinition] = await connection.query(
    'SHOW CREATE TABLE booking_payment_schedules'
  );
  if (
    beforeV17ScheduleDefinition[0]?.['Create Table'] !==
    afterV17ScheduleDefinition[0]?.['Create Table']
  ) {
    throw new Error('Booking 0017 changed payment schedule shape.');
  }
  await expectRejectNamedCheck(
    "UPDATE booking_cancellation_requests SET state = 'completed' WHERE id = '16161616-1616-4616-8616-161616161616'",
    'Booking 0017 refuses completion without proof',
    'booking_cancellation_requests_lifecycle_ck'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_reservations SET state = 'cancelled' WHERE id = 'reservation-1'",
    'Booking 0017 refuses unfenced reservation cancellation',
    'booking_reservations_lifecycle_ck'
  );
  await connection.query(
    "UPDATE booking_cancellation_requests SET state = 'completed', lock_version = 3, completed_at = DATE_ADD(collection_stopped_at, INTERVAL 1 SECOND), updated_at = DATE_ADD(collection_stopped_at, INTERVAL 1 SECOND), financial_proof = JSON_OBJECT('obligations', JSON_ARRAY()), financial_proof_hash = REPEAT('d', 64) WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  await connection.query(
    "UPDATE booking_reservations SET state = 'cancelled', lock_version = 2, cancelled_at = DATE_ADD(confirmed_at, INTERVAL 1 SECOND), updated_at = DATE_ADD(confirmed_at, INTERVAL 1 SECOND) WHERE id = 'reservation-1'"
  );
  await expectOracle(
    v17.adoption,
    1,
    'Booking 0017 accepts completed cancellation'
  );
  const [v17ReservationBeforeRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_reservations'
  );
  const [v17RequestBeforeRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_cancellation_requests'
  );
  const [v17RowsBeforeRefusedRollback] = await connection.query(
    "SELECT r.state AS reservation_state, r.cancelled_at, c.state AS request_state, c.completed_at, c.financial_proof_hash FROM booking_reservations r JOIN booking_cancellation_requests c ON c.reservation_id = r.id WHERE r.id = 'reservation-1'"
  );
  await expectRejectNamedCheck(
    v17.rollback,
    'Booking 0017 refuses rollback with completed cancellation evidence',
    'booking_0017_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0017_rollback_guard'
  );
  const [v17ReservationAfterRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_reservations'
  );
  const [v17RequestAfterRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_cancellation_requests'
  );
  const [v17RowsAfterRefusedRollback] = await connection.query(
    "SELECT r.state AS reservation_state, r.cancelled_at, c.state AS request_state, c.completed_at, c.financial_proof_hash FROM booking_reservations r JOIN booking_cancellation_requests c ON c.reservation_id = r.id WHERE r.id = 'reservation-1'"
  );
  if (
    v17ReservationBeforeRefusedRollback[0]?.['Create Table'] !==
      v17ReservationAfterRefusedRollback[0]?.['Create Table'] ||
    v17RequestBeforeRefusedRollback[0]?.['Create Table'] !==
      v17RequestAfterRefusedRollback[0]?.['Create Table'] ||
    JSON.stringify(v17RowsBeforeRefusedRollback) !==
      JSON.stringify(v17RowsAfterRefusedRollback)
  ) {
    throw new Error('Booking 0017 guarded rollback changed schema or rows.');
  }
  await connection.query(
    'ALTER TABLE booking_cancellation_requests DROP INDEX booking_cancellation_requests_state_requested_idx'
  );
  await expectOracleOrNamedGuard(
    v17.adoption,
    'Booking 0017 adoption rejects index drift',
    'booking_0017_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_cancellation_requests ADD INDEX booking_cancellation_requests_state_requested_idx (state, requested_at, id)'
  );
  await expectOracle(v17.adoption, 1, 'Booking 0017 restored exact index');
  await connection.query(
    "UPDATE booking_reservations SET state = 'confirmed', lock_version = 1, cancelled_at = NULL, updated_at = created_at WHERE id = 'reservation-1'"
  );
  await connection.query(
    "UPDATE booking_cancellation_requests SET state = 'collection-stopped', lock_version = 2, completed_at = NULL, financial_proof = NULL, financial_proof_hash = NULL, updated_at = collection_stopped_at WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  await connection.query(v17.rollback);
  await expectOracle(v17.postRollback, 1, 'Booking 0017 exact v16 restoration');
  await expectOracle(
    v16.adoption,
    1,
    'Booking 0016 restored after v17 rollback'
  );
  const [v16DefinitionBeforeRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_cancellation_requests'
  );
  const [v16RowsBeforeRefusedRollback] = await connection.query(
    'SELECT * FROM booking_cancellation_requests ORDER BY id'
  );
  await expectRejectNamedCheck(
    v16.rollback,
    'Booking 0016 guarded nonempty rollback',
    'booking_0016_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0016_rollback_guard'
  );
  const [v16DefinitionAfterRefusedRollback] = await connection.query(
    'SHOW CREATE TABLE booking_cancellation_requests'
  );
  const [v16RowsAfterRefusedRollback] = await connection.query(
    'SELECT * FROM booking_cancellation_requests ORDER BY id'
  );
  if (
    v16DefinitionBeforeRefusedRollback[0]?.['Create Table'] !==
      v16DefinitionAfterRefusedRollback[0]?.['Create Table'] ||
    JSON.stringify(v16RowsBeforeRefusedRollback) !==
      JSON.stringify(v16RowsAfterRefusedRollback)
  ) {
    throw new Error(
      'Booking 0016 nonempty rollback changed the table or its rows.'
    );
  }
  await expectOracle(
    v16.adoption,
    1,
    'Booking 0016 unchanged after refused rollback'
  );
  await connection.query(
    'ALTER TABLE booking_cancellation_requests DROP INDEX booking_cancellation_requests_state_requested_idx'
  );
  await expectOracleOrNamedGuard(
    v16.adoption,
    'Booking 0016 adoption rejects index drift',
    'booking_0016_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_cancellation_requests ADD INDEX booking_cancellation_requests_state_requested_idx (state, requested_at, id)'
  );
  await expectOracle(v16.adoption, 1, 'Booking 0016 restored exact index');
  await connection.query(
    "DELETE FROM booking_cancellation_requests WHERE id = '16161616-1616-4616-8616-161616161616'"
  );
  await connection.query(v16.rollback);
  await expectOracle(
    v16.postRollback,
    1,
    'Booking 0016 exact v15 post rollback'
  );
  await connection.query(
    "DELETE FROM booking_payment_schedules WHERE id = 'schedule-v16'"
  );
  await connection.query(
    "DELETE FROM booking_payment_holds WHERE id = 'payment-hold-v16'"
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 restored after Booking 0016 rollback'
  );

  const v15LifecycleCheck =
    "(state = 'confirmed' AND checked_in_at IS NULL AND completed_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = 'checked-in' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = 'completed' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at)";
  await connection.query(
    "UPDATE booking_reservations SET state = 'checked-in', lock_version = 2, checked_in_at = DATE_ADD(confirmed_at, INTERVAL 1 SECOND), updated_at = DATE_ADD(confirmed_at, INTERVAL 1 SECOND) WHERE id = 'reservation-1'"
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 accepts confirmed to checked-in transition'
  );
  await connection.query(
    "UPDATE booking_reservations SET state = 'completed', lock_version = 3, completed_at = DATE_ADD(checked_in_at, INTERVAL 1 SECOND), updated_at = DATE_ADD(checked_in_at, INTERVAL 1 SECOND) WHERE id = 'reservation-1'"
  );
  await expectOracle(
    v15.postflight,
    1,
    'Booking 0015 accepts checked-in to completed transition'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_reservations SET state = 'cancelled' WHERE id = 'reservation-1'",
    'Booking 0015 rejects an unsupported reservation state',
    ['booking_reservations_state_ck', 'booking_reservations_lifecycle_ck']
  );
  await expectRejectNamedCheck(
    "UPDATE booking_reservations SET completed_at = confirmed_at, updated_at = created_at WHERE id = 'reservation-1'",
    'Booking 0015 rejects a completion timestamp before check-in',
    'booking_reservations_lifecycle_ck'
  );
  await expectRejectNamedCheck(
    "UPDATE booking_reservations SET lock_version = 2 WHERE id = 'reservation-1'",
    'Booking 0015 rejects a completed reservation with the wrong lock version',
    'booking_reservations_lifecycle_ck'
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 row unchanged after rejected state, timestamp, and version updates'
  );

  await connection.query(
    `ALTER TABLE booking_reservations ${dropCheckClause} booking_reservations_lifecycle_ck, ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK (state IN ('confirmed', 'checked-in', 'completed'))`
  );
  await expectOracleOrNamedGuard(
    v15.adoption,
    'Booking 0015 adoption rejects a weakened lifecycle CHECK',
    'booking_0015_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_reservations ${dropCheckClause} booking_reservations_lifecycle_ck, ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK (${v15LifecycleCheck})`
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 restored the exact lifecycle CHECK'
  );
  await connection.query(
    'ALTER TABLE booking_reservations DROP INDEX booking_reservations_created_id_idx'
  );
  await expectOracleOrNamedGuard(
    v15.adoption,
    'Booking 0015 adoption rejects a missing created cursor index',
    'booking_0015_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_reservations ADD INDEX booking_reservations_created_id_idx (created_at, id)'
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 restored the created cursor index'
  );

  const captureRollbackState = async () => {
    const [reservationDefinition] = await connection.query(
      'SHOW CREATE TABLE booking_reservations'
    );
    const [receiptDefinition] = await connection.query(
      'SHOW CREATE TABLE booking_command_receipts'
    );
    const [reservationRows] = await connection.query(
      'SELECT * FROM booking_reservations ORDER BY id'
    );
    const [receiptRows] = await connection.query(
      'SELECT * FROM booking_command_receipts ORDER BY id'
    );
    return {
      reservationDefinition: reservationDefinition[0]?.['Create Table'] ?? '',
      receiptDefinition: receiptDefinition[0]?.['Create Table'] ?? '',
      reservationDataHash: createHash('sha256')
        .update(JSON.stringify(reservationRows))
        .digest('hex'),
      receiptDataHash: createHash('sha256')
        .update(JSON.stringify(receiptRows))
        .digest('hex')
    };
  };
  const assertRollbackUnchanged = async (before, label) => {
    await connection.query(
      'DROP TEMPORARY TABLE IF EXISTS booking_0015_rollback_guard'
    );
    const after = await captureRollbackState();
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error(
        `${label} changed reservation/receipt table shape or row-data hashes.`
      );
    }
  };
  const beforeTransitionRollback = await captureRollbackState();
  await expectRejectNamedCheck(
    v15.rollback,
    'Booking 0015 guarded nonempty lifecycle rollback',
    'booking_0015_rollback_guard_ck'
  );
  await assertRollbackUnchanged(
    beforeTransitionRollback,
    'Booking 0015 unsafe transitioned-row rollback'
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 schema unchanged after refused transitioned-row rollback'
  );

  await connection.query(
    "UPDATE booking_reservations SET state = 'confirmed', lock_version = 1, checked_in_at = NULL, completed_at = NULL, updated_at = created_at WHERE id = 'reservation-1'"
  );
  await connection.query(
    "INSERT INTO booking_command_receipts (id, operation_id, request_id, request_hash, entity_type, entity_id, outcome) VALUES ('15151515-1515-4515-8515-151515151515', 'booking.reservation.complete', 'booking-v15-rollback-receipt', REPEAT('a', 64), 'booking_reservation', 'reservation-1', 'updated')"
  );
  const beforeReceiptRollback = await captureRollbackState();
  await expectRejectNamedCheck(
    v15.rollback,
    'Booking 0015 guarded lifecycle-receipt rollback',
    'booking_0015_rollback_guard_ck'
  );
  await assertRollbackUnchanged(
    beforeReceiptRollback,
    'Booking 0015 unsafe receipt-row rollback'
  );
  await expectOracle(
    v15.adoption,
    1,
    'Booking 0015 schema unchanged after refused lifecycle-receipt rollback'
  );
  await connection.query(
    "DELETE FROM booking_command_receipts WHERE id = '15151515-1515-4515-8515-151515151515'"
  );

  const beforeSafeRollbackRows = await captureReservationRows(false);
  await connection.query(v15.rollback);
  await expectOracle(
    v15.postRollback,
    1,
    'Booking 0015 exact v14 post rollback'
  );
  const [postRollbackShapeRows] = await connection.query(`SELECT
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND column_name IN ('checked_in_at', 'completed_at')) AS lifecycle_column_count,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND index_name IN ('booking_reservations_created_id_idx', 'booking_reservations_resource_created_id_idx')) AS cursor_index_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservations' AND constraint_type = 'CHECK' AND constraint_name IN ('booking_reservations_checked_in_domain_ck', 'booking_reservations_completed_domain_ck', 'booking_reservations_lifecycle_ck')) AS lifecycle_check_count`);
  const postRollbackShape = postRollbackShapeRows[0];
  if (
    Number(postRollbackShape?.lifecycle_column_count) !== 0 ||
    Number(postRollbackShape?.cursor_index_count) !== 0 ||
    Number(postRollbackShape?.lifecycle_check_count) !== 0
  ) {
    throw new Error(
      'Booking 0015 safe rollback left lifecycle columns, checks, or cursor indexes installed.'
    );
  }
  if (beforeSafeRollbackRows !== (await captureReservationRows(false))) {
    throw new Error(
      'Booking 0015 safe rollback changed existing reservation field data.'
    );
  }

  await connection.query(v14.rollback);
  await expectOracle(
    v14.postRollback,
    1,
    'Booking 0014 exact v13 post rollback after v15'
  );

  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
  );
  await expectOracleOrNamedGuard(
    v13.adoption,
    'Booking 0013 adoption rejects source-key width drift',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
  );
  await expectOracle(v13.adoption, 1, 'Booking 0013 restored source-key width');

  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_revision BIGINT NOT NULL DEFAULT 0'
  );
  await expectOracleOrNamedGuard(
    v13.adoption,
    'Booking 0013 adoption rejects signed revision drift',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_revision BIGINT UNSIGNED NOT NULL DEFAULT 0'
  );
  await expectOracle(
    v13.adoption,
    1,
    'Booking 0013 restored unsigned revision'
  );

  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_evidence_hash CHAR(63) CHARACTER SET ascii COLLATE ascii_bin NULL'
  );
  await expectOracleOrNamedGuard(
    v13.adoption,
    'Booking 0013 adoption rejects evidence-hash width drift',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_evidence_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL'
  );
  await expectOracle(
    v13.adoption,
    1,
    'Booking 0013 restored evidence-hash width'
  );

  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_observed_at DATETIME NULL'
  );
  await expectOracleOrNamedGuard(
    v13.adoption,
    'Booking 0013 adoption rejects observed-at precision drift',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_availability_blocks MODIFY source_observed_at DATETIME(6) NULL'
  );
  await expectOracle(
    v13.adoption,
    1,
    'Booking 0013 restored observed-at precision'
  );

  await connection.query(
    `ALTER TABLE booking_availability_blocks ${dropCheckClause} booking_blocks_source_evidence_ck, ADD CONSTRAINT booking_blocks_source_evidence_ck CHECK ((origin = 'manual' AND source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL) OR (origin = 'external' AND CHAR_LENGTH(source_code) <= 65 AND ((source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL) OR (source_revision BETWEEN 1 AND 9007199254740991 AND source_evidence_hash REGEXP '^[0-9a-f]{64}$' AND source_observed_at IS NOT NULL))))`
  );
  await expectOracleOrNamedGuard(
    v13.adoption,
    'Booking 0013 adoption rejects weakened source-evidence CHECK',
    'booking_0013_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_availability_blocks ${dropCheckClause} booking_blocks_source_evidence_ck, ADD CONSTRAINT booking_blocks_source_evidence_ck CHECK ((origin = 'manual' AND source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL) OR (origin = 'external' AND CHAR_LENGTH(source_code) <= 64 AND ((source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL) OR (source_revision BETWEEN 1 AND 9007199254740991 AND source_evidence_hash REGEXP '^[0-9a-f]{64}$' AND source_observed_at IS NOT NULL))))`
  );
  await expectOracle(
    v13.adoption,
    1,
    'Booking 0013 restored source-evidence CHECK'
  );

  await expectRejectNamedCheck(
    "INSERT INTO booking_availability_blocks (id, resource_id, origin, source_code, source_key, source_revision, start_date, end_date, create_request_id, create_request_hash) VALUES ('block-v13-invalid-manual', 'resource-1', 'manual', 'manual', 'block-v13-invalid-manual', 1, '2026-10-01', '2026-10-02', 'block-v13-invalid-manual', REPEAT('a', 64))",
    'Booking 0013 manual source-evidence data invariant',
    'booking_blocks_source_evidence_ck'
  );
  await expectRejectNamedCheck(
    "INSERT INTO booking_availability_blocks (id, resource_id, origin, source_code, source_key, source_revision, source_evidence_hash, source_observed_at, start_date, end_date, create_request_id, create_request_hash) VALUES ('block-v13-invalid-external', 'resource-1', 'external', REPEAT('x', 65), 'block-v13-invalid-external', 1, REPEAT('a', 64), UTC_TIMESTAMP(6), '2026-10-01', '2026-10-02', 'block-v13-invalid-external', REPEAT('b', 64))",
    'Booking 0013 external source-code data invariant',
    'booking_blocks_source_evidence_ck'
  );

  await connection.query(
    "INSERT INTO booking_availability_blocks (id, resource_id, origin, source_code, source_key, source_revision, source_evidence_hash, source_observed_at, start_date, end_date, create_request_id, create_request_hash) VALUES ('block-v13-rollback', 'resource-1', 'external', 'calendar-channel', 'external-event-1', 1, REPEAT('a', 64), UTC_TIMESTAMP(6), '2026-10-01', '2026-10-02', 'block-v13-rollback', REPEAT('b', 64))"
  );
  await expectRejectNamedCheck(
    v13.rollback,
    'Booking 0013 guarded external-evidence rollback',
    'booking_0013_rollback_guard_ck'
  );
  await expectOracle(
    v13.postflight,
    1,
    'Booking 0013 schema unchanged after refused rollback'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0013_rollback_guard'
  );
  await connection.query(
    "DELETE FROM booking_availability_blocks WHERE id = 'block-v13-rollback'"
  );
  await connection.query(v13.rollback);
  await expectOracle(
    v13.postRollback,
    1,
    'Booking 0013 exact v12 post rollback'
  );

  await connection.query(v12.rollback);
  await expectOracle(
    v12.postRollback,
    1,
    'Booking 0012 exact v11 post rollback'
  );
  await connection.query(
    "SET @booking_0011_rollback_now = UTC_TIMESTAMP(6); INSERT INTO booking_payment_holds (id, resource_id, offer_hold_id, quote_id, quote_snapshot_hash, arrival, departure, currency, state, expires_at, lock_version, created_at, updated_at, released_at, confirmed_at) VALUES ('payment-hold-rollback-1', 'resource-1', 'hold-2', 'quote-v2', REPEAT('f', 64), '2026-09-05', '2026-09-06', 'EUR', 'active', DATE_ADD(@booking_0011_rollback_now, INTERVAL 1 HOUR), 1, @booking_0011_rollback_now, @booking_0011_rollback_now, NULL, NULL)"
  );
  await expectRejectNamedCheck(
    v11.rollback,
    'Booking 0011 guarded payment-history rollback',
    'booking_0011_rollback_guard_ck'
  );
  await expectOracle(
    v11.postflight,
    1,
    'Booking 0011 schema unchanged after refused payment-history rollback'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_rollback_guard'
  );
  await connection.query(
    "DELETE FROM booking_payment_holds WHERE id = 'payment-hold-rollback-1'"
  );
  await connection.query(v11.rollback);
  await expectOracle(v11.postRollback, 1, 'Booking 0011 post rollback');

  // The new table is intentionally hash-only. A raw bearer column, a renamed
  // key/hash index, or a weakened lifecycle check must fail closed in the
  // adoption oracle and become healthy only after exact repair.
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows ADD COLUMN raw_token VARCHAR(128) NULL'
  );
  await expectOracleOrNamedGuard(
    v10.adoption,
    'Booking 0010 adoption rejects raw token column',
    'booking_0010_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows DROP COLUMN raw_token'
  );
  await expectOracle(
    v10.adoption,
    1,
    'Booking 0010 restored hash-only columns'
  );

  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows RENAME INDEX booking_public_resume_flows_key_hash_unique TO booking_public_resume_flows_key_hash_drifted'
  );
  await expectOracleOrNamedGuard(
    v10.adoption,
    'Booking 0010 adoption rejects renamed key/hash unique index',
    'booking_0010_postflight_guard_ck'
  );
  await connection.query(
    'ALTER TABLE booking_public_reservation_resume_flows RENAME INDEX booking_public_resume_flows_key_hash_drifted TO booking_public_resume_flows_key_hash_unique'
  );
  await expectOracle(
    v10.adoption,
    1,
    'Booking 0010 restored key/hash unique index'
  );

  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_state_ck, ADD CONSTRAINT booking_public_resume_flows_state_ck CHECK (state IN ('active', 'completed'))`
  );
  await expectOracleOrNamedGuard(
    v10.adoption,
    'Booking 0010 adoption rejects weakened state check',
    'booking_0010_postflight_guard_ck'
  );
  await connection.query(
    `ALTER TABLE booking_public_reservation_resume_flows ${dropCheckClause} booking_public_resume_flows_state_ck, ADD CONSTRAINT booking_public_resume_flows_state_ck CHECK (state IN ('active', 'completed', 'expired', 'revoked'))`
  );
  await expectOracle(v10.adoption, 1, 'Booking 0010 restored state check');

  // Check enforcement on both engines, including the timestamp ordering added
  // to the terminal-state contract. The row is a pseudonymous bearer record:
  // no raw token or guest/party fields exist anywhere in its shape.
  await expectReject(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, intake_id, locale, public_protocol_correlation_id, state, expires_at, lock_version, created_at, updated_at) VALUES ('99999999-9999-4999-8999-999999999999', 'resume-key-invalid', REPEAT('g', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'intake-1', 'pl', 'resume-correlation-invalid', 'active', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Booking 0010 hash check'
  );
  await expectReject(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, intake_id, locale, public_protocol_correlation_id, state, expires_at, completed_at, lock_version, created_at, updated_at) VALUES ('99999999-9999-4999-8999-999999999998', 'resume-key-invalid', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'intake-1', 'pl', 'resume-correlation-invalid', 'completed', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), UTC_TIMESTAMP(6), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6) - INTERVAL 1 SECOND)",
    'Booking 0010 terminal timestamp order check'
  );
  await connection.query(
    "INSERT INTO booking_public_reservation_resume_flows (id, resume_key_id, resume_token_hash, resource_id, quote_id, quote_snapshot_hash, hold_id, intake_id, locale, public_protocol_correlation_id, state, expires_at, lock_version, created_at, updated_at) VALUES ('99999999-9999-4999-8999-999999999997', 'resume-key-rollback', REPEAT('a', 64), 'resource-1', 'quote-v2', REPEAT('f', 64), 'hold-2', 'intake-1', 'pl', 'resume-correlation-rollback', 'active', DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 1 DAY), 1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))"
  );
  await expectReject(v10.rollback, 'Booking 0010 guarded flow rollback');
  await connection.query(
    "DELETE FROM booking_public_reservation_resume_flows WHERE id = '99999999-9999-4999-8999-999999999997'"
  );
  await connection.query(v10.rollback);
  await expectOracle(v10.postRollback, 1, 'Booking 0010 post rollback');

  await connection.query(
    "INSERT INTO booking_public_reservation_completion_proofs (handoff_proof_id, reservation_id, public_protocol_id, correlation_id, completed_at) VALUES ('66666666-6666-4666-8666-666666666666', 'reservation-1', 'booking.public-reservation.submit', 'public-correlation-rollback', UTC_TIMESTAMP(6))"
  );
  await expectReject(v8.rollback, 'Booking 0008 guarded proof-in-use rollback');
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0008_rollback_guard'
  );
  await connection.query(
    'DELETE FROM booking_public_reservation_completion_proofs'
  );
  await expectReject(v9.rollback, 'Booking 0009 guarded dispatch rollback');
  await connection.query(
    "DELETE FROM booking_communication_dispatches WHERE id = '77777777-7777-4777-8777-777777777777'; DELETE FROM durable_outbox_jobs WHERE id IN ('outbox-communication-1', 'outbox-communication-2')"
  );
  await connection.query(v9.rollback);
  await expectOracle(v9.postRollback, 1, 'Booking 0009 post rollback');
  await connection.query(v8.rollback);
  await expectOracle(v8.postRollback, 1, 'Booking 0008 post rollback');
  await expectOracle(
    v7.postflight,
    1,
    'Booking 0007 restored after 0008 rollback'
  );

  await connection.query(
    "UPDATE booking_reservation_intakes SET privacy_state = 'restricted' WHERE id = 'intake-1'"
  );
  await expectReject(
    v7.rollback,
    'Booking 0007 guarded restricted-intake rollback'
  );
  await connection.query(
    "UPDATE booking_reservation_intakes SET privacy_state = 'active' WHERE id = 'intake-1'"
  );
  await expectReject(
    v7.rollback,
    'Booking 0007 guarded linked-reservation rollback'
  );

  await expectReject(v6.rollback, 'Booking 0006 guarded linked rollback');
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0006_rollback_guard'
  );
  await connection.query(
    "DELETE FROM booking_reservations WHERE id = 'reservation-intake-1'; DELETE FROM booking_reservation_legal_receipt_snapshots; DELETE FROM booking_reservation_guest_snapshots; DELETE FROM booking_reservation_special_wishes; DELETE FROM booking_reservation_intakes"
  );
  await connection.query(v7.rollback);
  await expectOracle(v7.postRollback, 1, 'Booking 0007 post rollback');
  await expectOracle(
    v6.postflight,
    1,
    'Booking 0006 restored after 0007 rollback'
  );
  await connection.query(v6.rollback);
  await expectOracle(v6.postRollback, 1, 'Booking 0006 post rollback');
  await expectOracle(
    v5.postflight,
    1,
    'Booking 0005 restored after 0006 rollback'
  );
  await connection.query("DELETE FROM booking_holds WHERE id = 'hold-2'");
  await expectReject(v5.rollback, 'Booking 0005 guarded nonempty rollback');
  await connection.query(
    "DELETE FROM booking_quotes WHERE id = 'quote-v2'; DELETE FROM booking_reservation_policies"
  );
  await connection.query(v5.rollback);
  await expectOracle(v5.postRollback, 1, 'Booking 0005 post rollback');
  await expectOracle(
    v4.postflight,
    1,
    'Booking 0004 restored after 0005 rollback'
  );
  await expectReject(v4.rollback, 'Booking 0004 guarded nonempty rollback');
  await connection.query(
    "DELETE FROM booking_reservations; DELETE FROM booking_holds; DELETE FROM booking_command_receipts WHERE entity_type IN ('booking_hold', 'booking_reservation')"
  );
  await connection.query(v4.rollback);
  await expectOracle(v4.postRollback, 1, 'Booking 0004 post rollback');
  await expectOracle(
    v3.postflight,
    1,
    'Booking 0003 restored after 0004 rollback'
  );
  await expectReject(v3.rollback, 'Booking 0003 guarded nonempty rollback');
  await connection.query(
    "DELETE FROM booking_quotes; DELETE FROM booking_command_receipts WHERE entity_type = 'booking_quote'"
  );
  await connection.query(v3.rollback);
  await expectOracle(v3.postRollback, 1, 'Booking 0003 post rollback');
  await expectOracle(
    v2.postflight,
    1,
    'Booking 0002 restored after 0003 rollback'
  );

  await expectReject(v2.rollback, 'Booking 0002 guarded nonempty rollback');
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS booking_0002_rollback_guard'
  );
  await expectOracle(
    v2.postflight,
    1,
    'Booking 0002 schema after refused rollback'
  );
  await connection.query(
    "DELETE FROM booking_pricing_rules; DELETE FROM booking_pricing_plans; DELETE FROM booking_command_receipts WHERE entity_type = 'booking_pricing_plan'"
  );
  await connection.query(v2.rollback);
  await expectOracle(v2.postRollback, 1, 'Booking 0002 post rollback');
  await expectOracle(
    v1.postflight,
    1,
    'Booking 0001 restored after 0002 rollback'
  );

  await expectReject(v1.rollback, 'Booking 0001 guarded nonempty rollback');
  await connection.query(
    'DELETE FROM booking_availability_blocks; DELETE FROM booking_command_receipts; DELETE FROM booking_resources'
  );
  await connection.query(v1.rollback);
  await expectOracle(v1.postRollback, 1, 'Booking 0001 post rollback');
  process.stdout.write('Booking migration verifier passed.\n');
} finally {
  if (owned) {
    await connection.query(
      'SET FOREIGN_KEY_CHECKS = 0; DROP TABLE IF EXISTS booking_cancellation_requests; DROP TABLE IF EXISTS booking_scheduled_mail_dispatches; DROP TABLE IF EXISTS booking_payment_reconciliation_cases; DROP TABLE IF EXISTS booking_payment_settlement_receipts; DROP TABLE IF EXISTS booking_payment_schedule_items; DROP TABLE IF EXISTS booking_payment_schedules; DROP TABLE IF EXISTS booking_payment_holds; DROP TABLE IF EXISTS booking_communication_dispatches; DROP TABLE IF EXISTS booking_public_reservation_resume_flows; DROP TABLE IF EXISTS booking_public_reservation_completion_proofs; DROP TABLE IF EXISTS booking_reservation_retained_legal_evidence; DROP TABLE IF EXISTS booking_party_legal_hold_states; DROP TABLE IF EXISTS booking_privacy_action_blockers; DROP TABLE IF EXISTS booking_privacy_actions; DROP TABLE IF EXISTS booking_reservation_legal_receipt_snapshots; DROP TABLE IF EXISTS booking_reservation_special_wishes; DROP TABLE IF EXISTS booking_reservation_guest_snapshots; DROP TABLE IF EXISTS booking_reservation_intakes; DROP TABLE IF EXISTS booking_reservations; DROP TABLE IF EXISTS booking_holds; DROP TABLE IF EXISTS booking_quotes; DROP TABLE IF EXISTS booking_reservation_policies; DROP TABLE IF EXISTS booking_pricing_rules; DROP TABLE IF EXISTS booking_pricing_plans; DROP TABLE IF EXISTS booking_command_receipts; DROP TABLE IF EXISTS booking_availability_blocks; DROP TABLE IF EXISTS booking_resources; DROP TABLE IF EXISTS durable_outbox_jobs; DROP TABLE IF EXISTS durable_inbox_receipts; SET FOREIGN_KEY_CHECKS = 1;'
    );
  }
  await connection.end();
}
