import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { finishVerification } from './verifier-cleanup.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationRoot = path.join(root, 'packages/modules/payments/migrations');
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
    'Payments migration verification requires a loopback disposable test/verify database.'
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

const [v1, v2, v3, manifestText] = await Promise.all([
  migrationFiles('0001-payments-foundation'),
  migrationFiles('0002-provider-attempt-reference'),
  migrationFiles('0003-reconciliation-fingerprint'),
  readFile(path.join(migrationRoot, 'manifest.json'), 'utf8')
]);

const manifest = JSON.parse(manifestText);
const migrationEntries = manifest.migrations;
const expectedMigrationIds = [
  '@carlinacms/module-payments:0001',
  '@carlinacms/module-payments:0002',
  '@carlinacms/module-payments:0003'
];

function assertExactList(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} is missing, reordered, or unexpected.`);
  }
}

function assertManifestShape() {
  if (
    manifest.formatVersion !== 1 ||
    manifest.owner !== '@carlinacms/module-payments'
  ) {
    throw new Error(
      'Payments migration manifest format or owner is unexpected.'
    );
  }
  if (manifest.schemaVersion !== 3) {
    throw new Error('Payments migration schema version is not 3.');
  }
  if (!Array.isArray(migrationEntries) || migrationEntries.length !== 3) {
    throw new Error(
      'Payments migration manifest must contain exactly the 0001-0002-0003 chain.'
    );
  }
  assertExactList(
    migrationEntries.map((entry) => entry?.id),
    expectedMigrationIds,
    'Payments migration order'
  );

  const expected = [
    {
      introducedIn: '0.6.0',
      file: 'migrations/0001-payments-foundation.sql',
      dependsOn: ['@carlinacms/sveltekit:0001'],
      adoption: ['@carlinacms/module-payments:0001'],
      preflight: 'migrations/0001-payments-foundation.preflight.sql',
      postflight: 'migrations/0001-payments-foundation.postflight.sql',
      rollback: 'migrations/0001-payments-foundation.rollback.sql',
      postRollback: 'migrations/0001-payments-foundation.post-rollback.sql',
      adoptionPostflight:
        'migrations/0001-payments-foundation.adoption-postflight.sql'
    },
    {
      introducedIn: '0.6.0',
      file: 'migrations/0002-provider-attempt-reference.sql',
      dependsOn: ['@carlinacms/module-payments:0001'],
      adoption: [
        '@carlinacms/module-payments:0001',
        '@carlinacms/module-payments:0002'
      ],
      preflight: 'migrations/0002-provider-attempt-reference.preflight.sql',
      postflight: 'migrations/0002-provider-attempt-reference.postflight.sql',
      rollback: 'migrations/0002-provider-attempt-reference.rollback.sql',
      postRollback:
        'migrations/0002-provider-attempt-reference.post-rollback.sql',
      adoptionPostflight:
        'migrations/0002-provider-attempt-reference.adoption-postflight.sql'
    },
    {
      introducedIn: '0.6.0',
      file: 'migrations/0003-reconciliation-fingerprint.sql',
      dependsOn: ['@carlinacms/module-payments:0002'],
      adoption: [
        '@carlinacms/module-payments:0001',
        '@carlinacms/module-payments:0002',
        '@carlinacms/module-payments:0003'
      ],
      preflight: 'migrations/0003-reconciliation-fingerprint.preflight.sql',
      postflight: 'migrations/0003-reconciliation-fingerprint.postflight.sql',
      rollback: 'migrations/0003-reconciliation-fingerprint.rollback.sql',
      postRollback:
        'migrations/0003-reconciliation-fingerprint.post-rollback.sql',
      adoptionPostflight:
        'migrations/0003-reconciliation-fingerprint.adoption-postflight.sql'
    }
  ];

  migrationEntries.forEach((entry, index) => {
    const shape = expected[index];
    if (
      entry.introducedIn !== shape.introducedIn ||
      entry.file !== shape.file
    ) {
      throw new Error(
        `Payments migration ${expectedMigrationIds[index]} metadata is unexpected.`
      );
    }
    assertExactList(
      entry.dependsOn,
      shape.dependsOn,
      `${expectedMigrationIds[index]} dependencies`
    );
    assertExactList(
      entry.adoption?.coversPostflightOf,
      shape.adoption,
      `${expectedMigrationIds[index]} adoption coverage`
    );
    const artifactPaths = [
      ['safety.preflight', entry.safety?.preflight?.file, shape.preflight],
      ['safety.postflight', entry.safety?.postflight?.file, shape.postflight],
      ['safety.rollback', entry.safety?.rollback?.file, shape.rollback],
      [
        'safety.postRollback',
        entry.safety?.postRollback?.file,
        shape.postRollback
      ],
      [
        'adoption.postflight',
        entry.adoption?.postflight?.file,
        shape.adoptionPostflight
      ]
    ];
    for (const [label, actual, expectedPath] of artifactPaths) {
      if (actual !== expectedPath) {
        throw new Error(
          `Payments migration ${expectedMigrationIds[index]} ${label} path is unexpected.`
        );
      }
    }
  });
}

assertManifestShape();

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function verifyStaticMigrationFiles() {
  const migrations = [v1, v2, v3];
  migrationEntries.forEach((entry, index) => {
    const migration = migrations[index];
    const expected = {
      file: sha256(migration.apply),
      preflight: sha256(migration.preflight),
      postflight: sha256(migration.postflight),
      rollback: sha256(migration.rollback),
      postRollback: sha256(migration.postRollback),
      adoption: sha256(migration.adoption)
    };
    const recorded = {
      file: entry.checksum,
      preflight: entry.safety?.preflight?.checksum,
      postflight: entry.safety?.postflight?.checksum,
      rollback: entry.safety?.rollback?.checksum,
      postRollback: entry.safety?.postRollback?.checksum,
      adoption: entry.adoption?.postflight?.checksum
    };
    for (const [label, digest] of Object.entries(expected)) {
      if (recorded[label] !== digest) {
        throw new Error(
          `Manifest checksum mismatch for ${expectedMigrationIds[index]} ${label}: ${recorded[label]} != ${digest}.`
        );
      }
    }
    if (migration.postflight !== migration.adoption) {
      throw new Error(
        `Fresh and adoption postflight files for ${expectedMigrationIds[index]} are not byte-identical.`
      );
    }
  });
}

verifyStaticMigrationFiles();

const connection = await createConnection({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database,
  multipleStatements: true
});

let serverRows;
try {
  [serverRows] = await connection.query(
    'SELECT @@version AS version, @@version_comment AS version_comment'
  );
} catch (error) {
  await connection.end();
  throw error;
}
const serverInfo = Array.isArray(serverRows) ? serverRows[0] : undefined;
const serverIdentity = `${serverInfo?.version ?? ''} ${serverInfo?.version_comment ?? ''}`;
const isMariaDb = /mariadb/iu.test(serverIdentity);
const dropCheckClause = isMariaDb ? 'DROP CONSTRAINT' : 'DROP CHECK';

function oracle(rows) {
  const values = Array.isArray(rows)
    ? rows.flatMap((item) => (Array.isArray(item) ? item : [item]))
    : [];
  return [...values]
    .reverse()
    .find((item) => item && typeof item === 'object' && 'ok' in item);
}

async function expectOracle(statement, expected, label) {
  const [rows] = await connection.query(statement);
  const value = oracle(rows);
  if (!value || Number(value.ok) !== expected) {
    throw new Error(
      `${label} returned ${JSON.stringify(value)}; expected ok=${expected}.`
    );
  }
  return value;
}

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

const expectedIntegrityErrors = new Map([
  ['ER_CHECK_CONSTRAINT_VIOLATED', 3819],
  ['ER_CONSTRAINT_FAILED', 4025],
  ['ER_DUP_ENTRY', 1062],
  ['ER_NO_REFERENCED_ROW', 1216],
  ['ER_NO_REFERENCED_ROW_2', 1452],
  ['ER_ROW_IS_REFERENCED', 1217],
  ['ER_ROW_IS_REFERENCED_2', 1451],
  ['ER_BAD_NULL_ERROR', 1048],
  ['ER_TRUNCATED_WRONG_VALUE', 1292],
  ['ER_WRONG_VALUE', 1525],
  ['ER_WARN_DATA_OUT_OF_RANGE', 1264]
]);

function isExpectedIntegrityError(error) {
  const { code, errno } = databaseErrorInfo(error);
  const expectedErrno = expectedIntegrityErrors.get(code);
  if (expectedErrno !== undefined) return errno === expectedErrno;
  return (
    errno !== undefined && [...expectedIntegrityErrors.values()].includes(errno)
  );
}

function isNamedCheckViolation(error, constraintName) {
  const { code, errno, message } = databaseErrorInfo(error);
  const checkViolation =
    errno === 3819 ||
    errno === 4025 ||
    (errno === undefined &&
      (code === 'ER_CHECK_CONSTRAINT_VIOLATED' ||
        code === 'ER_CONSTRAINT_FAILED'));
  return (
    checkViolation &&
    message.toLowerCase().includes(constraintName.toLowerCase())
  );
}

async function expectReject(
  statement,
  label,
  constraintName,
  expectedKind = 'integrity'
) {
  try {
    await connection.query(statement);
  } catch (error) {
    const expectedError =
      expectedKind === 'duplicate'
        ? databaseErrorInfo(error).code === 'ER_DUP_ENTRY' &&
          databaseErrorInfo(error).errno === 1062
        : isExpectedIntegrityError(error);
    if (!expectedError) {
      const { code, errno, sqlState, message } = databaseErrorInfo(error);
      throw new Error(
        `${label} failed with unexpected database error (${code || 'unknown'}${errno === undefined ? '' : `/${errno}`}${sqlState ? `/${sqlState}` : ''}): ${message}`,
        { cause: error }
      );
    }
    const acceptableConstraintNames = constraintName
      ? Array.isArray(constraintName)
        ? constraintName
        : [constraintName]
      : [];
    if (
      acceptableConstraintNames.length > 0 &&
      !acceptableConstraintNames.some((name) =>
        isNamedCheckViolation(error, name)
      )
    ) {
      const details = databaseErrorInfo(error);
      throw new Error(
        `${label} failed with an integrity error that did not identify ${acceptableConstraintNames.join(' or ')}: ${details.message}`,
        { cause: error }
      );
    }
    return databaseErrorInfo(error);
  }
  throw new Error(`${label} did not fail closed.`);
}

const tableColumns = {
  payments_obligations: [
    'id',
    'owner_reference',
    'kind',
    'amount_minor',
    'currency',
    'settled_minor',
    'refunded_minor',
    'state',
    'due_at',
    'expires_at',
    'lock_version',
    'created_at',
    'updated_at'
  ],
  payments_collection_attempts: [
    'id',
    'obligation_id',
    'provider_key',
    'idempotency_key',
    'amount_minor',
    'currency',
    'state',
    'provider_attempt_reference',
    'lock_version',
    'created_at',
    'updated_at'
  ],
  payments_provider_events: [
    'id',
    'provider_key',
    'provider_event_reference',
    'event_kind',
    'payload_hash',
    'state',
    'occurred_at',
    'reconciled_at',
    'rejection_code',
    'lock_version',
    'received_at',
    'updated_at'
  ],
  payments_settlements: [
    'id',
    'obligation_id',
    'attempt_id',
    'provider_event_id',
    'provider_key',
    'amount_minor',
    'currency',
    'state',
    'provider_settlement_reference',
    'settled_at',
    'reversed_at',
    'created_at'
  ],
  payments_refunds: [
    'id',
    'settlement_id',
    'provider_key',
    'amount_minor',
    'currency',
    'state',
    'provider_refund_reference',
    'request_id',
    'requested_at',
    'updated_at'
  ],
  payments_disputes: [
    'id',
    'settlement_id',
    'provider_key',
    'provider_dispute_reference',
    'amount_minor',
    'currency',
    'state',
    'opened_at',
    'resolved_at',
    'lock_version'
  ],
  payments_transition_audits: [
    'id',
    'request_id',
    'request_hash',
    'action',
    'entity_type',
    'entity_id',
    'previous_state',
    'next_state',
    'correlation_id',
    'actor_kind',
    'actor_reference',
    'occurred_at'
  ]
};
const tableColumnsV3 = {
  ...tableColumns,
  payments_provider_events: [
    ...tableColumns.payments_provider_events.slice(0, 7),
    'reconciliation_fingerprint',
    ...tableColumns.payments_provider_events.slice(7)
  ]
};

const tableIndexes = {
  payments_obligations: ['PRIMARY', 'payments_obligations_owner_state_idx'],
  payments_collection_attempts: [
    'PRIMARY',
    'payments_attempts_obligation_state_idx',
    'payments_attempts_provider_idempotency_unique'
  ],
  payments_provider_events: [
    'PRIMARY',
    'payments_provider_events_provider_reference_unique',
    'payments_provider_events_state_received_idx'
  ],
  payments_settlements: [
    'PRIMARY',
    'payments_settlements_attempt_unique',
    'payments_settlements_event_unique',
    'payments_settlements_provider_reference_unique',
    'payments_settlements_obligation_idx'
  ],
  payments_refunds: [
    'PRIMARY',
    'payments_refunds_provider_reference_unique',
    'payments_refunds_request_unique',
    'payments_refunds_settlement_state_idx'
  ],
  payments_disputes: [
    'PRIMARY',
    'payments_disputes_provider_reference_unique',
    'payments_disputes_settlement_idx'
  ],
  payments_transition_audits: [
    'PRIMARY',
    'payments_audits_request_unique',
    'payments_audits_entity_idx'
  ]
};
const tableIndexesV2 = {
  ...tableIndexes,
  payments_collection_attempts: [
    ...tableIndexes.payments_collection_attempts,
    'payments_attempts_provider_reference_unique'
  ]
};

const tableForeignKeys = {
  payments_collection_attempts: ['payments_attempts_obligation_fk'],
  payments_settlements: [
    'payments_settlements_obligation_fk',
    'payments_settlements_attempt_fk',
    'payments_settlements_event_fk'
  ],
  payments_refunds: ['payments_refunds_settlement_fk'],
  payments_disputes: ['payments_disputes_settlement_fk']
};

const tableChecks = {
  payments_obligations: [
    'payments_obligations_owner_nonblank_ck',
    'payments_obligations_kind_ck',
    'payments_obligations_currency_ck',
    'payments_obligations_amount_ck',
    'payments_obligations_state_ck',
    'payments_obligations_state_amount_ck',
    'payments_obligations_timestamp_ck',
    'payments_obligations_lock_ck'
  ],
  payments_collection_attempts: [
    'payments_attempts_provider_nonblank_ck',
    'payments_attempts_currency_ck',
    'payments_attempts_amount_ck',
    'payments_attempts_state_ck',
    'payments_attempts_lock_ck',
    'payments_attempts_timestamp_ck'
  ],
  payments_provider_events: [
    'payments_provider_events_nonblank_ck',
    'payments_provider_events_hash_ck',
    'payments_provider_events_state_ck',
    'payments_provider_events_lifecycle_ck',
    'payments_provider_events_lock_ck',
    'payments_provider_events_timestamp_ck'
  ],
  payments_settlements: [
    'payments_settlements_currency_ck',
    'payments_settlements_provider_nonblank_ck',
    'payments_settlements_amount_ck',
    'payments_settlements_state_ck',
    'payments_settlements_lifecycle_ck'
  ],
  payments_refunds: [
    'payments_refunds_provider_nonblank_ck',
    'payments_refunds_currency_ck',
    'payments_refunds_amount_ck',
    'payments_refunds_state_ck',
    'payments_refunds_timestamp_ck'
  ],
  payments_disputes: [
    'payments_disputes_provider_nonblank_ck',
    'payments_disputes_currency_ck',
    'payments_disputes_amount_ck',
    'payments_disputes_state_ck',
    'payments_disputes_lifecycle_ck',
    'payments_disputes_lock_ck'
  ],
  payments_transition_audits: [
    'payments_audits_hash_ck',
    'payments_audits_nonblank_ck',
    'payments_audits_actor_kind_ck'
  ]
};
const tableChecksV3 = {
  ...tableChecks,
  payments_provider_events: [
    'payments_provider_events_nonblank_ck',
    'payments_provider_events_hash_ck',
    'payments_provider_events_reconciliation_fingerprint_ck',
    'payments_provider_events_state_ck',
    'payments_provider_events_lifecycle_ck',
    'payments_provider_events_lock_ck',
    'payments_provider_events_timestamp_ck'
  ]
};

const expectedTables = Object.keys(tableColumns).sort();
const ownedTableList = expectedTables.join(', ');

async function assertConcreteSchema({
  columnsExpected = tableColumns,
  indexesExpected = tableIndexes,
  checksExpected = tableChecks
} = {}) {
  const [tables] = await connection.query(
    "SELECT table_name AS carlinacms_table_name, engine AS carlinacms_engine FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_' ORDER BY BINARY table_name"
  );
  const actualTables = Array.isArray(tables)
    ? tables.map((row) => row.carlinacms_table_name).sort()
    : [];
  if (JSON.stringify(actualTables) !== JSON.stringify(expectedTables)) {
    throw new Error(
      `Payments tables mismatch: ${JSON.stringify(actualTables)}.`
    );
  }
  if (
    tables.some(
      (row) => String(row.carlinacms_engine).toUpperCase() !== 'INNODB'
    )
  ) {
    throw new Error('Payments tables are not all InnoDB.');
  }

  const [columns] = await connection.query(
    "SELECT table_name AS carlinacms_table_name, column_name AS carlinacms_column_name, ordinal_position AS carlinacms_ordinal_position FROM information_schema.columns WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_' ORDER BY BINARY table_name, ordinal_position"
  );
  for (const [table, expected] of Object.entries(columnsExpected)) {
    const actual = columns
      .filter((row) => row.carlinacms_table_name === table)
      .map((row) => row.carlinacms_column_name);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(
        `Columns mismatch for ${table}: ${JSON.stringify(actual)}.`
      );
    }
  }

  const [indexes] = await connection.query(
    "SELECT table_name AS carlinacms_table_name, index_name AS carlinacms_index_name, seq_in_index AS carlinacms_seq_in_index, column_name AS carlinacms_column_name FROM information_schema.statistics WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_' ORDER BY BINARY table_name, BINARY index_name, seq_in_index"
  );
  for (const [table, expected] of Object.entries(indexesExpected)) {
    const actualNames = [
      ...new Set(
        indexes
          .filter((row) => row.carlinacms_table_name === table)
          .map((row) => row.carlinacms_index_name)
      )
    ];
    if (
      JSON.stringify(actualNames) !== JSON.stringify(expected.slice().sort())
    ) {
      throw new Error(
        `Indexes mismatch for ${table}: ${JSON.stringify(actualNames)}.`
      );
    }
  }
  const disputeSettlementParts = indexes
    .filter(
      (row) =>
        row.carlinacms_table_name === 'payments_disputes' &&
        row.carlinacms_index_name === 'payments_disputes_settlement_idx'
    )
    .map((row) => row.carlinacms_column_name);
  if (
    JSON.stringify(disputeSettlementParts) !== JSON.stringify(['settlement_id'])
  ) {
    throw new Error(
      `Dispute settlement index keyparts mismatch: ${JSON.stringify(disputeSettlementParts)}.`
    );
  }
  const refundProviderReferenceParts = indexes
    .filter(
      (row) =>
        row.carlinacms_table_name === 'payments_refunds' &&
        row.carlinacms_index_name ===
          'payments_refunds_provider_reference_unique'
    )
    .map((row) => row.carlinacms_column_name);
  if (
    JSON.stringify(refundProviderReferenceParts) !==
    JSON.stringify(['provider_key', 'provider_refund_reference'])
  ) {
    throw new Error(
      `Refund provider/reference index keyparts mismatch: ${JSON.stringify(refundProviderReferenceParts)}.`
    );
  }

  const [foreignKeys] = await connection.query(
    "SELECT rc.table_name AS carlinacms_table_name, rc.constraint_name AS carlinacms_constraint_name, kcu.column_name AS carlinacms_column_name, kcu.referenced_table_name AS carlinacms_referenced_table_name, kcu.referenced_column_name AS carlinacms_referenced_column_name, rc.delete_rule AS carlinacms_delete_rule, rc.update_rule AS carlinacms_update_rule FROM information_schema.referential_constraints AS rc JOIN information_schema.key_column_usage AS kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name WHERE rc.constraint_schema = DATABASE() AND LEFT(rc.table_name, 9) = 'payments_' ORDER BY BINARY rc.table_name, BINARY rc.constraint_name"
  );
  const actualForeignKeys = new Set(
    foreignKeys.map((row) => row.carlinacms_constraint_name)
  );
  const expectedForeignKeyNames = Object.values(tableForeignKeys).flat();
  if (
    JSON.stringify([...actualForeignKeys].sort()) !==
    JSON.stringify(expectedForeignKeyNames.slice().sort())
  ) {
    throw new Error(
      `Foreign-key names mismatch: ${JSON.stringify([...actualForeignKeys].sort())}.`
    );
  }
  for (const row of foreignKeys) {
    if (
      row.carlinacms_delete_rule !== 'RESTRICT' ||
      row.carlinacms_update_rule !== 'RESTRICT'
    ) {
      throw new Error(
        `Foreign-key action drift for ${row.carlinacms_constraint_name}.`
      );
    }
  }

  const [checks] = await connection.query(
    "SELECT table_name AS carlinacms_table_name, constraint_name AS carlinacms_constraint_name FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_' AND constraint_type = 'CHECK' ORDER BY BINARY table_name, BINARY constraint_name"
  );
  const actualChecks = {};
  for (const row of checks) {
    (actualChecks[row.carlinacms_table_name] ??= []).push(
      row.carlinacms_constraint_name
    );
  }
  for (const [table, expected] of Object.entries(checksExpected)) {
    if (
      JSON.stringify(actualChecks[table] ?? []) !==
      JSON.stringify(expected.slice().sort())
    ) {
      throw new Error(
        `CHECK names mismatch for ${table}: ${JSON.stringify(actualChecks[table] ?? [])}.`
      );
    }
  }
  const expectedCheckCount = Object.values(checksExpected).reduce(
    (count, names) => count + names.length,
    0
  );
  if (checks.length !== expectedCheckCount) {
    throw new Error(
      `Expected ${expectedCheckCount} CHECK constraints, found ${checks.length}.`
    );
  }
}

async function assertZeroTables(label) {
  const [rows] = await connection.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_'"
  );
  if (rows.length !== 0)
    throw new Error(`${label}: ${rows.length} owned tables remain.`);
}

async function cleanupOwnedTables() {
  // This verifier only marks a database owned after proving it was empty. If
  // a later assertion fails, remove only the known Payments namespace so the
  // disposable database is still safe to reuse and the original failure is
  // not hidden by leftover tables.
  await connection.query(
    `DROP TEMPORARY TABLE IF EXISTS payments_0001_rollback_guard; DROP TEMPORARY TABLE IF EXISTS payments_0002_rollback_guard; DROP TEMPORARY TABLE IF EXISTS payments_0003_rollback_guard; SET FOREIGN_KEY_CHECKS = 0; DROP TABLE IF EXISTS ${ownedTableList}; SET FOREIGN_KEY_CHECKS = 1;`
  );
  await assertZeroTables('Cleanup verification');
}

async function checkSchemaDrift() {
  await connection.query(
    'ALTER TABLE payments_obligations MODIFY owner_reference VARCHAR(119) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
  );
  await expectOracle(
    v1.adoption,
    0,
    'Payments 0001 adoption rejects column drift'
  );
  await connection.query(
    'ALTER TABLE payments_obligations MODIFY owner_reference VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 adoption accepts restored column'
  );

  await connection.query(
    'ALTER TABLE payments_obligations DROP INDEX payments_obligations_owner_state_idx'
  );
  await connection.query(
    'ALTER TABLE payments_obligations ADD INDEX payments_obligations_owner_state_idx (state,owner_reference,updated_at,id)'
  );
  await expectOracle(
    v1.adoption,
    0,
    'Payments 0001 adoption rejects named index keypart drift'
  );
  await connection.query(
    'ALTER TABLE payments_obligations DROP INDEX payments_obligations_owner_state_idx'
  );
  await connection.query(
    'ALTER TABLE payments_obligations ADD INDEX payments_obligations_owner_state_idx (owner_reference,state,updated_at,id)'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 adoption accepts restored index keyparts'
  );

  await connection.query(
    'ALTER TABLE payments_disputes DROP FOREIGN KEY payments_disputes_settlement_fk'
  );
  await connection.query(
    'ALTER TABLE payments_disputes ADD CONSTRAINT payments_disputes_settlement_fk FOREIGN KEY (settlement_id) REFERENCES payments_obligations(id) ON DELETE CASCADE ON UPDATE RESTRICT'
  );
  await expectOracle(
    v1.adoption,
    0,
    'Payments 0001 adoption rejects FK endpoint/action drift'
  );
  await connection.query(
    'ALTER TABLE payments_disputes DROP FOREIGN KEY payments_disputes_settlement_fk'
  );
  await connection.query(
    'ALTER TABLE payments_disputes ADD CONSTRAINT payments_disputes_settlement_fk FOREIGN KEY (settlement_id) REFERENCES payments_settlements(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 adoption accepts restored FK'
  );

  await connection.query(
    `ALTER TABLE payments_disputes ${dropCheckClause} payments_disputes_provider_nonblank_ck`
  );
  await connection.query(
    'ALTER TABLE payments_disputes ADD CONSTRAINT payments_disputes_provider_nonblank_ck CHECK (CHAR_LENGTH(TRIM(provider_key)) >= 0)'
  );
  await expectOracle(
    v1.adoption,
    0,
    'Payments 0001 adoption rejects named CHECK expression drift'
  );
  await connection.query(
    `ALTER TABLE payments_disputes ${dropCheckClause} payments_disputes_provider_nonblank_ck`
  );
  await connection.query(
    'ALTER TABLE payments_disputes ADD CONSTRAINT payments_disputes_provider_nonblank_ck CHECK (CHAR_LENGTH(TRIM(provider_key)) > 0 AND CHAR_LENGTH(TRIM(provider_dispute_reference)) > 0)'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 adoption accepts restored CHECK expression'
  );
}

async function checkV2SchemaDrift() {
  await connection.query(
    'ALTER TABLE payments_collection_attempts DROP INDEX payments_attempts_provider_reference_unique'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Payments 0002 adoption rejects missing provider-reference index'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts ADD UNIQUE KEY payments_attempts_provider_reference_unique (provider_key,provider_attempt_reference)'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Payments 0002 adoption accepts restored provider-reference index'
  );

  await connection.query(
    'ALTER TABLE payments_collection_attempts RENAME INDEX payments_attempts_provider_reference_unique TO payments_attempts_provider_reference_drifted'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Payments 0002 adoption rejects renamed provider-reference index'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts RENAME INDEX payments_attempts_provider_reference_drifted TO payments_attempts_provider_reference_unique'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Payments 0002 adoption accepts restored provider-reference index name'
  );

  await connection.query(
    'ALTER TABLE payments_collection_attempts DROP INDEX payments_attempts_provider_reference_unique'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts ADD UNIQUE KEY payments_attempts_provider_reference_unique (provider_attempt_reference,provider_key)'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Payments 0002 adoption rejects reversed provider-reference keyparts'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts DROP INDEX payments_attempts_provider_reference_unique'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts ADD UNIQUE KEY payments_attempts_provider_reference_unique (provider_key,provider_attempt_reference)'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Payments 0002 adoption accepts restored provider-reference keyparts'
  );
}

async function checkV2LegacyPreflightGuard() {
  const duplicateIds = [
    'legacy-duplicate-attempt-a',
    'legacy-duplicate-attempt-b'
  ];
  const nullableAndNamespacedIds = [
    'legacy-null-attempt-a',
    'legacy-null-attempt-b',
    'legacy-provider-attempt-a',
    'legacy-provider-attempt-b'
  ];
  const allFixtureIds = [...duplicateIds, ...nullableAndNamespacedIds];
  const idList = allFixtureIds.map((id) => `'${id}'`).join(',');

  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 exact schema before 0002 data guard'
  );
  try {
    await connection.query(
      "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, provider_attempt_reference, created_at, updated_at) VALUES ('legacy-duplicate-attempt-a', 'obligation-1', 'stripe', 'legacy-duplicate-idempotency-a', 100, 'EUR', 'created', 'legacy-duplicate-reference', '2026-09-01 12:01:00.000000', '2026-09-01 12:01:00.000000'), ('legacy-duplicate-attempt-b', 'obligation-1', 'stripe', 'legacy-duplicate-idempotency-b', 100, 'EUR', 'created', 'legacy-duplicate-reference', '2026-09-01 12:02:00.000000', '2026-09-01 12:02:00.000000')"
    );
    const [preflightRows] = await connection.query(v2.preflight);
    const preflightValue = oracle(preflightRows);
    if (
      !preflightValue ||
      Number(preflightValue.ok) !== 0 ||
      Number(preflightValue.duplicate_provider_reference_present) !== 1 ||
      preflightValue.message !==
        'Payments 0002 preflight rejected duplicate non-null provider attempt references.'
    ) {
      throw new Error(
        `Payments 0002 duplicate-data preflight diagnostic was unexpected: ${JSON.stringify(preflightValue)}.`
      );
    }
    const [indexRows] = await connection.query(
      "SELECT COUNT(*) AS provider_reference_index_count FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'payments_collection_attempts' AND index_name = 'payments_attempts_provider_reference_unique'"
    );
    if (Number(indexRows[0]?.provider_reference_index_count) !== 0) {
      throw new Error(
        'Payments 0002 duplicate-data preflight created the provider-reference index.'
      );
    }

    await connection.query(
      `DELETE FROM payments_collection_attempts WHERE id IN (${duplicateIds.map((id) => `'${id}'`).join(',')})`
    );
    await connection.query(
      "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, provider_attempt_reference, created_at, updated_at) VALUES ('legacy-null-attempt-a', 'obligation-1', 'stripe', 'legacy-null-idempotency-a', 100, 'EUR', 'created', NULL, '2026-09-01 12:03:00.000000', '2026-09-01 12:03:00.000000'), ('legacy-null-attempt-b', 'obligation-1', 'stripe', 'legacy-null-idempotency-b', 100, 'EUR', 'created', NULL, '2026-09-01 12:04:00.000000', '2026-09-01 12:04:00.000000'), ('legacy-provider-attempt-a', 'obligation-1', 'stripe', 'legacy-provider-idempotency-a', 100, 'EUR', 'created', 'legacy-shared-reference', '2026-09-01 12:05:00.000000', '2026-09-01 12:05:00.000000'), ('legacy-provider-attempt-b', 'obligation-1', 'adyen', 'legacy-provider-idempotency-b', 100, 'EUR', 'created', 'legacy-shared-reference', '2026-09-01 12:06:00.000000', '2026-09-01 12:06:00.000000')"
    );
    await expectOracle(
      v2.preflight,
      1,
      'Payments 0002 preflight accepts NULL and provider-namespaced references'
    );
  } finally {
    await connection.query(
      `DELETE FROM payments_collection_attempts WHERE id IN (${idList})`
    );
  }
}

async function checkIntegrityConstraints() {
  const now = '2026-09-01 12:00:00.000000';
  const later = '2026-09-01 12:00:01.000000';

  await expectReject(
    "INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state) VALUES ('bad-owner', ' ', 'deposit', 100, 'EUR', 'open')",
    'Obligation owner nonblank CHECK',
    'payments_obligations_owner_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state) VALUES ('bad-currency', 'owner', 'deposit', 100, 'eur', 'open')",
    'Obligation currency CHECK',
    'payments_obligations_currency_ck'
  );
  await expectReject(
    "INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state) VALUES ('bad-amount', 'owner', 'deposit', 0, 'EUR', 'open')",
    'Obligation amount CHECK',
    'payments_obligations_amount_ck'
  );
  await expectReject(
    "INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, settled_minor, currency, state) VALUES ('bad-state-amount', 'owner', 'deposit', 100, 0, 'EUR', 'settled')",
    'Obligation lifecycle CHECK',
    'payments_obligations_state_amount_ck'
  );
  await expectReject(
    `INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state, created_at, updated_at) VALUES ('bad-time', 'owner', 'deposit', 100, 'EUR', 'open', '${later}', '${now}')`,
    'Obligation timestamp CHECK',
    'payments_obligations_timestamp_ck'
  );
  await expectReject(
    `INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state, due_at, expires_at) VALUES ('bad-due-expiry', 'owner', 'deposit', 100, 'EUR', 'open', '${later}', '${now}')`,
    'Obligation due/expiry CHECK',
    'payments_obligations_timestamp_ck'
  );

  await connection.query(
    "INSERT INTO payments_obligations (id, owner_reference, kind, amount_minor, currency, state, created_at, updated_at) VALUES ('obligation-1', 'owner-1', 'deposit', 10000, 'EUR', 'open', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );
  await expectReject(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state) VALUES ('bad-attempt-provider', 'obligation-1', ' ', 'attempt-idem', 100, 'EUR', 'created')",
    'Attempt provider/idempotency CHECK',
    'payments_attempts_provider_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state) VALUES ('bad-attempt-currency', 'obligation-1', 'stripe', 'attempt-idem-currency', 100, 'eur', 'created')",
    'Attempt currency CHECK',
    'payments_attempts_currency_ck'
  );
  await expectReject(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state) VALUES ('bad-attempt-amount', 'obligation-1', 'stripe', 'attempt-idem-amount', 0, 'EUR', 'created')",
    'Attempt amount CHECK',
    'payments_attempts_amount_ck'
  );
  await expectReject(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state) VALUES ('bad-attempt-state', 'obligation-1', 'stripe', 'attempt-idem-state', 100, 'EUR', 'bogus')",
    'Attempt state CHECK',
    'payments_attempts_state_ck'
  );
  await expectReject(
    `INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, created_at, updated_at) VALUES ('bad-attempt-time', 'obligation-1', 'stripe', 'attempt-idem-time', 100, 'EUR', 'created', '${later}', '${now}')`,
    'Attempt timestamp CHECK',
    'payments_attempts_timestamp_ck'
  );
  await connection.query(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, created_at, updated_at) VALUES ('attempt-1', 'obligation-1', 'stripe', 'attempt-idem-1', 10000, 'EUR', 'authorized', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );

  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, occurred_at) VALUES ('bad-event-provider', ' ', 'event-ref', 'payment.succeeded', REPEAT('a', 64), UTC_TIMESTAMP(6))",
    'Provider event nonblank CHECK',
    'payments_provider_events_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, occurred_at) VALUES ('bad-event-hash', 'stripe', 'event-ref-hash', 'payment.succeeded', 'bad-hash', UTC_TIMESTAMP(6))",
    'Provider event hash CHECK',
    'payments_provider_events_hash_ck'
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, occurred_at, state) VALUES ('bad-event-state', 'stripe', 'event-ref-state', 'payment.succeeded', REPEAT('a', 64), UTC_TIMESTAMP(6), 'bogus')",
    'Provider event state CHECK',
    [
      'payments_provider_events_state_ck',
      'payments_provider_events_lifecycle_ck'
    ]
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, occurred_at, state, reconciled_at) VALUES ('bad-event-life', 'stripe', 'event-ref-life', 'payment.succeeded', REPEAT('a', 64), UTC_TIMESTAMP(6), 'received', UTC_TIMESTAMP(6))",
    'Provider event lifecycle CHECK',
    'payments_provider_events_lifecycle_ck'
  );
  await expectReject(
    `INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, occurred_at, received_at, updated_at) VALUES ('bad-event-time', 'stripe', 'event-ref-time', 'payment.succeeded', REPEAT('a', 64), '${now}', '${later}', '${now}')`,
    'Provider event timestamp CHECK',
    'payments_provider_events_timestamp_ck'
  );
  await connection.query(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, received_at, updated_at) VALUES ('event-1', 'stripe', 'event-ref-1', 'payment.succeeded', REPEAT('a', 64), 'received', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );

  await expectReject(
    "INSERT INTO payments_settlements (id, obligation_id, attempt_id, provider_event_id, provider_key, amount_minor, currency, provider_settlement_reference, settled_at) VALUES ('bad-settlement-currency', 'obligation-1', 'attempt-1', 'event-1', 'stripe', 100, 'eur', 'settlement-bad-currency', UTC_TIMESTAMP(6))",
    'Settlement currency CHECK',
    'payments_settlements_currency_ck'
  );
  await expectReject(
    "INSERT INTO payments_settlements (id, obligation_id, attempt_id, provider_event_id, provider_key, amount_minor, currency, provider_settlement_reference, settled_at) VALUES ('bad-settlement-amount', 'obligation-1', 'attempt-1', 'event-1', 'stripe', 0, 'EUR', 'settlement-bad-amount', UTC_TIMESTAMP(6))",
    'Settlement amount CHECK',
    'payments_settlements_amount_ck'
  );
  await connection.query(
    "INSERT INTO payments_settlements (id, obligation_id, attempt_id, provider_event_id, provider_key, amount_minor, currency, provider_settlement_reference, settled_at) VALUES ('settlement-1', 'obligation-1', 'attempt-1', 'event-1', 'stripe', 10000, 'EUR', 'settlement-1', '2026-09-01 12:00:00.000000')"
  );
  await expectReject(
    "INSERT INTO payments_settlements (id, obligation_id, attempt_id, provider_event_id, provider_key, amount_minor, currency, provider_settlement_reference, settled_at) VALUES ('settlement-duplicate', 'obligation-1', 'attempt-1', 'event-1', 'stripe', 10000, 'EUR', 'settlement-1', UTC_TIMESTAMP(6))",
    'Settlement provider/reference uniqueness',
    undefined,
    'duplicate'
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, request_id, requested_at, updated_at) VALUES ('bad-refund-provider', 'settlement-1', ' ', 100, 'EUR', 'requested', 'refund-bad-provider', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Refund provider nonblank CHECK',
    'payments_refunds_provider_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, provider_refund_reference, request_id, requested_at, updated_at) VALUES ('bad-refund-reference', 'settlement-1', 'stripe', 100, 'EUR', 'requested', '', 'refund-bad-reference', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Refund provider reference nonblank CHECK',
    'payments_refunds_provider_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, request_id, requested_at, updated_at) VALUES ('bad-refund-currency', 'settlement-1', 'stripe', 100, 'eur', 'requested', 'refund-bad-currency', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Refund currency CHECK',
    'payments_refunds_currency_ck'
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, request_id, requested_at, updated_at) VALUES ('bad-refund-amount', 'settlement-1', 'stripe', 0, 'EUR', 'requested', 'refund-bad-amount', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Refund amount CHECK',
    'payments_refunds_amount_ck'
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, request_id, requested_at, updated_at) VALUES ('bad-refund-state', 'settlement-1', 'stripe', 100, 'EUR', 'bogus', 'refund-bad-state', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))",
    'Refund state CHECK',
    'payments_refunds_state_ck'
  );
  await expectReject(
    `INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, request_id, requested_at, updated_at) VALUES ('bad-refund-time', 'settlement-1', 'stripe', 100, 'EUR', 'requested', 'refund-bad-time', '${later}', '${now}')`,
    'Refund timestamp CHECK',
    'payments_refunds_timestamp_ck'
  );
  await connection.query(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, provider_refund_reference, request_id, requested_at, updated_at) VALUES ('refund-1', 'settlement-1', 'stripe', 100, 'EUR', 'requested', 'refund-ref-1', 'refund-1', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );
  await expectReject(
    "INSERT INTO payments_refunds (id, settlement_id, provider_key, amount_minor, currency, state, provider_refund_reference, request_id, requested_at, updated_at) VALUES ('refund-duplicate-provider', 'settlement-1', 'stripe', 100, 'EUR', 'requested', 'refund-ref-1', 'refund-duplicate-provider', '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')",
    'Refund provider/reference uniqueness',
    undefined,
    'duplicate'
  );

  await expectReject(
    "INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at) VALUES ('bad-dispute-provider', 'settlement-1', 'stripe', '', 100, 'EUR', 'open', UTC_TIMESTAMP(6))",
    'Dispute provider/reference nonblank CHECK',
    'payments_disputes_provider_nonblank_ck'
  );
  await expectReject(
    "INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at) VALUES ('bad-dispute-currency', 'settlement-1', 'stripe', 'dispute-bad-currency', 100, 'eur', 'open', UTC_TIMESTAMP(6))",
    'Dispute currency CHECK',
    'payments_disputes_currency_ck'
  );
  await expectReject(
    "INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at) VALUES ('bad-dispute-state', 'settlement-1', 'stripe', 'dispute-bad-state', 100, 'EUR', 'bogus', UTC_TIMESTAMP(6))",
    'Dispute state CHECK',
    ['payments_disputes_state_ck', 'payments_disputes_lifecycle_ck']
  );
  await expectReject(
    `INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at, resolved_at) VALUES ('bad-dispute-life', 'settlement-1', 'stripe', 'dispute-bad-life', 100, 'EUR', 'open', '${now}', '${later}')`,
    'Dispute lifecycle CHECK',
    'payments_disputes_lifecycle_ck'
  );
  await connection.query(
    "INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at) VALUES ('dispute-1', 'settlement-1', 'stripe', 'dispute-1', 100, 'EUR', 'open', '2026-09-01 12:00:00.000000')"
  );
  await expectReject(
    "INSERT INTO payments_disputes (id, settlement_id, provider_key, provider_dispute_reference, amount_minor, currency, state, opened_at) VALUES ('dispute-duplicate', 'settlement-1', 'stripe', 'dispute-1', 100, 'EUR', 'open', UTC_TIMESTAMP(6))",
    'Dispute provider/reference uniqueness',
    undefined,
    'duplicate'
  );

  await expectReject(
    "INSERT INTO payments_transition_audits (id, request_id, request_hash, action, entity_type, entity_id, next_state, correlation_id, actor_kind, actor_reference, occurred_at) VALUES ('bad-audit-hash', 'audit-bad-hash', 'bad-hash', 'settle', 'obligation', 'obligation-1', 'settled', 'corr-1', 'system', 'worker', UTC_TIMESTAMP(6))",
    'Audit hash CHECK',
    'payments_audits_hash_ck'
  );
  await expectReject(
    "INSERT INTO payments_transition_audits (id, request_id, request_hash, action, entity_type, entity_id, next_state, correlation_id, actor_kind, actor_reference, occurred_at) VALUES ('bad-audit-actor', 'audit-bad-actor', REPEAT('a', 64), 'settle', 'obligation', 'obligation-1', 'settled', 'corr-2', 'user', 'worker', UTC_TIMESTAMP(6))",
    'Audit actor-kind CHECK',
    'payments_audits_actor_kind_ck'
  );
  await connection.query(
    "INSERT INTO payments_transition_audits (id, request_id, request_hash, action, entity_type, entity_id, next_state, correlation_id, actor_kind, actor_reference, occurred_at) VALUES ('audit-1', 'audit-1', REPEAT('a', 64), 'settle', 'obligation', 'obligation-1', 'settled', 'corr-1', 'system', 'worker', '2026-09-01 12:00:00.000000')"
  );
}

async function checkV2IntegrityConstraints() {
  await connection.query(
    "UPDATE payments_collection_attempts SET provider_attempt_reference = 'provider-attempt-1' WHERE id = 'attempt-1'"
  );
  await expectReject(
    "INSERT INTO payments_collection_attempts (id, obligation_id, provider_key, idempotency_key, amount_minor, currency, state, provider_attempt_reference) VALUES ('attempt-provider-duplicate', 'obligation-1', 'stripe', 'attempt-idem-provider-duplicate', 10000, 'EUR', 'authorized', 'provider-attempt-1')",
    'Payments 0002 provider-attempt-reference uniqueness',
    undefined,
    'duplicate'
  );
}

const v3FingerprintColumnDefinition =
  'reconciliation_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER occurred_at';
const v3FingerprintCheckDefinition =
  "CONSTRAINT payments_provider_events_reconciliation_fingerprint_ck CHECK (reconciliation_fingerprint IS NULL OR reconciliation_fingerprint REGEXP '^[0-9a-f]{64}$')";

async function checkV3SchemaDrift() {
  await connection.query(
    'ALTER TABLE payments_provider_events MODIFY reconciliation_fingerprint CHAR(63) CHARACTER SET ascii COLLATE ascii_bin NULL'
  );
  await expectOracle(
    v3.adoption,
    0,
    'Payments 0003 adoption rejects fingerprint column type drift'
  );
  await connection.query(
    'ALTER TABLE payments_provider_events MODIFY reconciliation_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL'
  );
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 adoption accepts restored fingerprint column'
  );

  await connection.query(
    `ALTER TABLE payments_provider_events ${dropCheckClause} payments_provider_events_reconciliation_fingerprint_ck`
  );
  await expectOracle(
    v3.adoption,
    0,
    'Payments 0003 adoption rejects missing fingerprint CHECK'
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ADD ${v3FingerprintCheckDefinition}`
  );
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 adoption accepts restored fingerprint CHECK'
  );

  await connection.query(
    `ALTER TABLE payments_provider_events ${dropCheckClause} payments_provider_events_reconciliation_fingerprint_ck`
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ADD ${v3FingerprintCheckDefinition.replace(
      "reconciliation_fingerprint REGEXP '^[0-9a-f]{64}$'",
      'CHAR_LENGTH(reconciliation_fingerprint) = 64'
    )}`
  );
  await expectOracle(
    v3.adoption,
    0,
    'Payments 0003 adoption rejects fingerprint CHECK expression drift'
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ${dropCheckClause} payments_provider_events_reconciliation_fingerprint_ck`
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ADD ${v3FingerprintCheckDefinition}`
  );
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 adoption accepts restored fingerprint CHECK expression'
  );

  await connection.query(
    `ALTER TABLE payments_provider_events ${dropCheckClause} payments_provider_events_reconciliation_fingerprint_ck`
  );
  await connection.query(
    'ALTER TABLE payments_provider_events DROP COLUMN reconciliation_fingerprint'
  );
  await expectOracle(
    v3.adoption,
    0,
    'Payments 0003 adoption rejects missing fingerprint column'
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ADD ${v3FingerprintColumnDefinition}`
  );
  await connection.query(
    `ALTER TABLE payments_provider_events ADD ${v3FingerprintCheckDefinition}`
  );
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 adoption accepts restored fingerprint column and CHECK'
  );
}

async function checkV3IntegrityConstraints() {
  await connection.query(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, reconciliation_fingerprint, received_at, updated_at) VALUES ('event-v3-null', 'stripe', 'event-ref-v3-null', 'payment.succeeded', REPEAT('a', 64), 'received', '2026-09-01 12:00:00.000000', NULL, '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );
  await connection.query(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, reconciliation_fingerprint, received_at, updated_at) VALUES ('event-v3-valid', 'stripe', 'event-ref-v3-valid', 'payment.succeeded', REPEAT('a', 64), 'received', '2026-09-01 12:00:00.000000', REPEAT('a', 64), '2026-09-01 12:00:00.000000', '2026-09-01 12:00:00.000000')"
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, reconciliation_fingerprint) VALUES ('bad-event-v3-uppercase', 'stripe', 'event-ref-v3-uppercase', 'payment.succeeded', REPEAT('a', 64), 'received', UTC_TIMESTAMP(6), REPEAT('A', 64))",
    'Payments 0003 uppercase fingerprint CHECK',
    'payments_provider_events_reconciliation_fingerprint_ck'
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, reconciliation_fingerprint) VALUES ('bad-event-v3-nonhex', 'stripe', 'event-ref-v3-nonhex', 'payment.succeeded', REPEAT('a', 64), 'received', UTC_TIMESTAMP(6), REPEAT('g', 64))",
    'Payments 0003 non-hex fingerprint CHECK',
    'payments_provider_events_reconciliation_fingerprint_ck'
  );
  await expectReject(
    "INSERT INTO payments_provider_events (id, provider_key, provider_event_reference, event_kind, payload_hash, state, occurred_at, reconciliation_fingerprint) VALUES ('bad-event-v3-length', 'stripe', 'event-ref-v3-length', 'payment.succeeded', REPEAT('a', 64), 'received', UTC_TIMESTAMP(6), REPEAT('a', 63))",
    'Payments 0003 fingerprint length CHECK',
    'payments_provider_events_reconciliation_fingerprint_ck'
  );
}

async function checkV2RollbackAndReapply() {
  await connection.query(
    'ALTER TABLE payments_collection_attempts RENAME INDEX payments_attempts_provider_reference_unique TO payments_attempts_provider_reference_drifted'
  );
  await expectReject(
    v2.rollback,
    'Payments 0002 rollback with missing named index',
    'payments_0002_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS payments_0002_rollback_guard'
  );
  await connection.query(
    'ALTER TABLE payments_collection_attempts RENAME INDEX payments_attempts_provider_reference_drifted TO payments_attempts_provider_reference_unique'
  );

  await connection.query(v2.rollback);
  await expectOracle(v2.postRollback, 1, 'Payments 0002 post-rollback');
  await expectOracle(
    v1.postflight,
    1,
    'Payments 0001 exact schema after 0002 rollback'
  );
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 adoption after 0002 rollback'
  );
  await expectOracle(
    v2.adoption,
    0,
    'Payments 0002 adoption rejects removed provider-reference index'
  );

  await expectOracle(v2.preflight, 1, 'Payments 0002 preflight before reapply');
  await connection.query(v2.apply);
  await expectOracle(
    v2.postflight,
    1,
    'Payments 0002 postflight after reapply'
  );
  await expectOracle(v2.adoption, 1, 'Payments 0002 adoption after reapply');
}

async function checkV3RollbackAndReapply() {
  await expectReject(
    v3.rollback,
    'Payments 0003 rollback with non-null reconciliation fingerprint',
    'payments_0003_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS payments_0003_rollback_guard'
  );
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 remains exact after guarded rollback rejection'
  );
  await assertConcreteSchema({
    columnsExpected: tableColumnsV3,
    indexesExpected: tableIndexesV2,
    checksExpected: tableChecksV3
  });

  await connection.query(
    "DELETE FROM payments_provider_events WHERE id = 'event-v3-valid'"
  );
  await connection.query(v3.rollback);
  await expectOracle(v3.postRollback, 1, 'Payments 0003 post-rollback');
  await expectOracle(
    v2.postflight,
    1,
    'Payments 0002 exact schema after 0003 rollback'
  );
  await expectOracle(
    v2.adoption,
    1,
    'Payments 0002 adoption after 0003 rollback'
  );
  await expectOracle(
    v3.adoption,
    0,
    'Payments 0003 adoption rejects removed fingerprint'
  );

  await expectOracle(v3.preflight, 1, 'Payments 0003 preflight before reapply');
  await connection.query(v3.apply);
  await expectOracle(
    v3.postflight,
    1,
    'Payments 0003 postflight after reapply'
  );
  await expectOracle(v3.adoption, 1, 'Payments 0003 adoption after reapply');
}

async function checkRollbackGuard() {
  // The 0001 namespace rollback is deliberately the final destructive step;
  // remove the additive versions in reverse order and prove each exact shape.
  await connection.query(v3.rollback);
  await expectOracle(v3.postRollback, 1, 'Payments 0003 final post-rollback');
  await expectOracle(
    v2.postflight,
    1,
    'Payments 0002 restored before final rollback'
  );
  await connection.query(v2.rollback);
  await expectOracle(v2.postRollback, 1, 'Payments 0002 final post-rollback');
  await expectOracle(
    v1.postflight,
    1,
    'Payments 0001 restored before namespace rollback'
  );
  await expectReject(
    v1.rollback,
    'Payments 0001 rollback with existing rows',
    'payments_0001_rollback_guard_ck'
  );
  await connection.query(
    'DROP TEMPORARY TABLE IF EXISTS payments_0001_rollback_guard'
  );
  await connection.query(
    'DELETE FROM payments_transition_audits; DELETE FROM payments_disputes; DELETE FROM payments_refunds; DELETE FROM payments_settlements; DELETE FROM payments_provider_events; DELETE FROM payments_collection_attempts; DELETE FROM payments_obligations;'
  );
  await connection.query(v1.rollback);
  await expectOracle(v1.postRollback, 1, 'Payments 0001 post-rollback');
  await assertZeroTables('Final cleanup');
}

let owned = false;
let verificationError;
try {
  await assertZeroTables('Initial database');
  owned = true;
  await expectOracle(v1.preflight, 1, 'Payments 0001 fresh preflight');
  await connection.query(v1.apply);
  await expectOracle(v1.postflight, 1, 'Payments 0001 fresh postflight');
  await expectOracle(
    v1.adoption,
    1,
    'Payments 0001 history-free adoption postflight'
  );
  await assertConcreteSchema();
  await checkSchemaDrift();
  await checkIntegrityConstraints();
  await checkV2LegacyPreflightGuard();

  await expectOracle(v2.preflight, 1, 'Payments 0002 fresh preflight');
  await connection.query(v2.apply);
  await expectOracle(v2.postflight, 1, 'Payments 0002 fresh postflight');
  await expectOracle(
    v2.adoption,
    1,
    'Payments 0002 history-free adoption postflight'
  );
  await checkV2SchemaDrift();
  await checkV2IntegrityConstraints();
  await assertConcreteSchema({ indexesExpected: tableIndexesV2 });
  await checkV2RollbackAndReapply();
  await expectOracle(v3.preflight, 1, 'Payments 0003 fresh preflight');
  await connection.query(v3.apply);
  await expectOracle(v3.postflight, 1, 'Payments 0003 fresh postflight');
  await expectOracle(
    v3.adoption,
    1,
    'Payments 0003 history-free adoption postflight'
  );
  await checkV3SchemaDrift();
  await checkV3IntegrityConstraints();
  await assertConcreteSchema({
    columnsExpected: tableColumnsV3,
    indexesExpected: tableIndexesV2,
    checksExpected: tableChecksV3
  });
  await checkV3RollbackAndReapply();
  await checkRollbackGuard();
  console.log(`Payments migration verifier passed (${serverIdentity.trim()}).`);
} catch (error) {
  verificationError = { error };
}

await finishVerification({
  failure: verificationError,
  cleanup: async () => {
    if (owned) {
      try {
        await cleanupOwnedTables();
        console.log('Payments verifier cleanup: 0 payments_ tables.');
      } catch (error) {
        console.error(`Payments verifier cleanup failed: ${error?.message}`);
        throw error;
      }
    }
  },
  close: [() => connection.end()]
});
