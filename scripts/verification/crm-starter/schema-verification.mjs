import { createBookingSchemaExpectations } from './booking-schema.mjs';

/** Create CRM starter schema assertions with their existing verifier dependencies. */
export function createSchemaVerification(context) {
  const { expectedBookingScheduledMailDispatchColumnSignature } =
    createBookingSchemaExpectations();
  const {
    adoptedBookingSchemaVersion,
    assert,
    compareBinary,
    database,
    expectedBookingChecks,
    expectedBookingColumns,
    expectedBookingCommunicationDispatchColumnSignature,
    expectedBookingCompletionProofColumnSignature,
    expectedBookingForeignKeys,
    expectedBookingIndexes,
    expectedBookingTables,
    expectedPaymentsChecks,
    expectedPaymentsColumns,
    expectedPaymentsForeignKeys,
    expectedPaymentsIndexes,
    includesConsent,
    queryDatabase
  } = context;

  async function assertBookingSchemaShape() {
    const expectedTableCount = 27;
    const expectedIndexCount = 147;
    const expectedForeignKeyPartCount = 113;
    const expectedMariaDbCheckCount = 294;
    const expectedMySqlCheckCount = 285;
    const expectedMariaDbSnapshotJsonCheckCount = 6;
    const expectedMariaDbBindingsJsonCheckCount = 1;
    const expectedMariaDbFinancialProofJsonCheckCount = 1;
    const expectedMariaDbResolutionJsonCheckCount = 1;
    const expectedBookingMySqlChecks = expectedBookingChecks.filter(
      (name) =>
        name !== 'snapshot' &&
        name !== 'bindings' &&
        name !== 'financial_proof' &&
        name !== 'resolution'
    );
    assert(
      expectedBookingTables.length === expectedTableCount,
      `Booking v${adoptedBookingSchemaVersion} verifier table-count expectation drifted.`
    );
    assert(
      expectedBookingIndexes.length === expectedIndexCount,
      `Booking v${adoptedBookingSchemaVersion} verifier index-count expectation drifted.`
    );
    assert(
      expectedBookingForeignKeys.length === expectedForeignKeyPartCount,
      `Booking v${adoptedBookingSchemaVersion} verifier foreign-key-count expectation drifted.`
    );
    assert(
      expectedBookingChecks.length === expectedMariaDbCheckCount,
      `Booking v${adoptedBookingSchemaVersion} verifier MariaDB check-count expectation drifted.`
    );
    assert(
      expectedBookingMySqlChecks.length === expectedMySqlCheckCount,
      `Booking v${adoptedBookingSchemaVersion} verifier MySQL check-count expectation drifted.`
    );
    assert(
      expectedBookingChecks.filter((name) => name === 'snapshot').length ===
        expectedMariaDbSnapshotJsonCheckCount &&
        expectedBookingChecks.filter((name) => name === 'bindings').length ===
          expectedMariaDbBindingsJsonCheckCount &&
        expectedBookingChecks.filter((name) => name === 'financial_proof')
          .length === expectedMariaDbFinancialProofJsonCheckCount &&
        expectedBookingChecks.filter((name) => name === 'resolution').length ===
          expectedMariaDbResolutionJsonCheckCount,
      `Booking v${adoptedBookingSchemaVersion} verifier MariaDB implicit JSON check expectation drifted.`
    );
    const bookingTablePlaceholders = expectedBookingTables
      .map(() => '?')
      .join(', ');
    const tables = await queryDatabase(
      "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'booking_%' ORDER BY BINARY table_name",
      [database.name]
    );
    assert(
      JSON.stringify(tables.map((row) => row.tableName)) ===
        JSON.stringify(expectedBookingTables.slice().sort(compareBinary)),
      `Generated Booking schema tables differ from the exact package contract: ${tables.map((row) => row.tableName).join(', ')}`
    );
    const bookingTableColumnPlaceholders = expectedBookingColumns
      .map(() => '?')
      .join(', ');
    const columns = await queryDatabase(
      `SELECT table_name AS tableName,
       GROUP_CONCAT(column_name ORDER BY ordinal_position SEPARATOR ',') AS columns
     FROM information_schema.columns
     WHERE table_schema = ? AND table_name IN (${bookingTableColumnPlaceholders})
     GROUP BY table_name
     ORDER BY BINARY table_name`,
      [database.name, ...expectedBookingColumns.map(([tableName]) => tableName)]
    );
    assert(
      JSON.stringify(columns.map((row) => [row.tableName, row.columns])) ===
        JSON.stringify(expectedBookingColumns),
      `Generated Booking columns differ from the exact package contract: ${JSON.stringify(columns)}`
    );
    const dispatchColumnSignature = (
      await queryDatabase(
        `SELECT CONCAT(
        column_name, '=', ordinal_position, ':',
        CASE WHEN LOWER(data_type) = 'int' THEN
          CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned'
               WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill'
               ELSE 'int' END
        ELSE LOWER(column_type) END,
        ':', is_nullable, ':',
        CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
             ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END,
        ':', CASE
          WHEN column_name IN ('party_id', 'rendered_subject', 'rendered_text', 'provider_message_reference')
            THEN CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
          WHEN LOWER(character_set_name) = 'ascii'
            THEN CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
          WHEN character_set_name IS NULL OR LOWER(collation_name) = LOWER(schema_defaults.default_collation_name)
            THEN '<DEFAULT>'
          ELSE CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
        END
      ) AS component
     FROM information_schema.columns AS column_catalog
     INNER JOIN information_schema.schemata AS schema_defaults
       ON schema_defaults.schema_name = column_catalog.table_schema
     WHERE table_schema = ? AND table_name = 'booking_communication_dispatches'
     ORDER BY ordinal_position`,
        [database.name]
      )
    )
      .map((row) => row.component)
      .join('|');
    assert(
      dispatchColumnSignature ===
        expectedBookingCommunicationDispatchColumnSignature,
      `Generated Booking communication-dispatch columns, defaults, or binary collations differ from the exact v${adoptedBookingSchemaVersion} contract.`
    );
    const completionProofColumnSignature = (
      await queryDatabase(
        `SELECT CONCAT(
        column_name, '=', ordinal_position, ':',
        CASE WHEN LOWER(data_type) = 'int' THEN
          CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned'
               WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill'
               ELSE 'int' END
        ELSE LOWER(column_type) END,
        ':', is_nullable, ':',
        CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
             ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END,
        ':', CASE
          WHEN LOWER(character_set_name) = 'ascii'
            THEN CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
          WHEN character_set_name IS NULL OR LOWER(collation_name) = LOWER(schema_defaults.default_collation_name)
            THEN '<DEFAULT>'
          ELSE CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
        END
      ) AS component
     FROM information_schema.columns AS column_catalog
     INNER JOIN information_schema.schemata AS schema_defaults
       ON schema_defaults.schema_name = column_catalog.table_schema
     WHERE table_schema = ? AND table_name = 'booking_public_reservation_completion_proofs'
     ORDER BY ordinal_position`,
        [database.name]
      )
    )
      .map((row) => row.component)
      .join('|');
    assert(
      completionProofColumnSignature ===
        expectedBookingCompletionProofColumnSignature,
      `Generated Booking completion-proof columns differ from the exact v${adoptedBookingSchemaVersion} contract.`
    );
    const scheduledMailDispatchColumnSignature = (
      await queryDatabase(
        `SELECT CONCAT(
        column_name, '=', ordinal_position, ':',
        CASE WHEN LOWER(data_type) = 'int' THEN
          CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned'
               WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill'
               ELSE 'int' END
        ELSE LOWER(column_type) END,
        ':', is_nullable, ':',
        CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
             WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
             ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END,
        ':', CASE
          WHEN column_name IN ('party_id', 'rendered_subject', 'rendered_text', 'provider_message_reference')
            THEN CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
          WHEN LOWER(character_set_name) = 'ascii'
            THEN CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
          WHEN character_set_name IS NULL OR LOWER(collation_name) = LOWER(schema_defaults.default_collation_name)
            THEN '<DEFAULT>:<DEFAULT>'
          ELSE CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
        END
      ) AS component
     FROM information_schema.columns AS column_catalog
     INNER JOIN information_schema.schemata AS schema_defaults
       ON schema_defaults.schema_name = column_catalog.table_schema
     WHERE table_schema = ? AND table_name = 'booking_scheduled_mail_dispatches'
     ORDER BY ordinal_position`,
        [database.name]
      )
    )
      .map((row) => row.component)
      .join('|');
    assert(
      scheduledMailDispatchColumnSignature ===
        expectedBookingScheduledMailDispatchColumnSignature,
      `Generated Booking scheduled-mail dispatch columns, defaults, or binary collations differ from the exact v${adoptedBookingSchemaVersion} contract.`
    );
    const indexes = await queryDatabase(
      `SELECT table_name AS tableName, index_name AS indexName, non_unique AS nonUnique,
       GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
     FROM information_schema.statistics
     WHERE table_schema = ? AND table_name IN (${bookingTablePlaceholders})
     GROUP BY table_name, index_name, non_unique
     ORDER BY BINARY table_name, BINARY index_name`,
      [database.name, ...expectedBookingTables]
    );
    const actualIndexes = indexes.map((row) => [
      row.tableName,
      row.indexName,
      Number(row.nonUnique),
      row.columns
    ]);
    assert(
      JSON.stringify(actualIndexes) === JSON.stringify(expectedBookingIndexes),
      `Generated Booking indexes differ from the exact package contract: ${JSON.stringify(actualIndexes)}`
    );
    const foreignKeys = await queryDatabase(
      `SELECT kcu.constraint_name AS constraintName, kcu.table_name AS tableName,
       kcu.column_name AS columnName, kcu.referenced_table_name AS referencedTableName,
       kcu.referenced_column_name AS referencedColumnName,
       rc.delete_rule AS deleteRule, rc.update_rule AS updateRule
     FROM information_schema.key_column_usage kcu
     JOIN information_schema.referential_constraints rc
       ON rc.constraint_schema = kcu.constraint_schema
      AND rc.constraint_name = kcu.constraint_name
      AND rc.table_name = kcu.table_name
     WHERE kcu.constraint_schema = ? AND kcu.table_name IN (${bookingTablePlaceholders})
       AND kcu.referenced_table_name IS NOT NULL
     ORDER BY BINARY kcu.constraint_name, kcu.ordinal_position`,
      [database.name, ...expectedBookingTables]
    );
    const actualForeignKeys = foreignKeys.map((row) => [
      row.constraintName,
      row.tableName,
      row.columnName,
      row.referencedTableName,
      row.referencedColumnName,
      row.deleteRule,
      row.updateRule
    ]);
    assert(
      JSON.stringify(actualForeignKeys) ===
        JSON.stringify(expectedBookingForeignKeys),
      `Generated Booking foreign keys differ from the exact package contract: ${JSON.stringify(actualForeignKeys)}`
    );
    const checks = await queryDatabase(
      `SELECT tc.constraint_name AS constraintName
     FROM information_schema.table_constraints tc
     WHERE tc.constraint_schema = ?
       AND tc.constraint_type = 'CHECK'
       AND tc.table_name IN (${bookingTablePlaceholders})
     ORDER BY BINARY tc.constraint_name`,
      [database.name, ...expectedBookingTables]
    );
    const actualChecks = checks.map((row) => row.constraintName);
    assert(
      [expectedBookingChecks, expectedBookingMySqlChecks].some(
        (expected) => JSON.stringify(actualChecks) === JSON.stringify(expected)
      ),
      `Generated Booking checks differ from the exact package contract: ${actualChecks.join(', ')}`
    );
    const resolutionCheckClauses = await queryDatabase(
      `SELECT cc.check_clause AS checkClause
     FROM information_schema.table_constraints tc
     JOIN information_schema.check_constraints cc
       ON cc.constraint_schema = tc.constraint_schema
       AND cc.constraint_name = tc.constraint_name
     WHERE tc.constraint_schema = ?
       AND tc.table_name = 'booking_cancellation_requests'
       AND tc.constraint_type = 'CHECK'
       AND tc.constraint_name = 'booking_cancellation_requests_resolution_ck'`,
      [database.name]
    );
    const normalizeCheckClause = (clause) =>
      clause.toLowerCase().replace(/\s+/gu, '').replaceAll('`', '');
    const expectedResolutionCheckClauses = new Set([
      '((resolutionisnull)or(json_valid(resolution)and(length(cast(resolutionascharcharsetutf8mb4))between1and1024)))',
      'resolutionisnullorjson_valid(resolution)andoctet_length(cast(resolutionascharcharsetutf8mb4))between1and1024'
    ]);
    assert(
      resolutionCheckClauses.length === 1 &&
        expectedResolutionCheckClauses.has(
          normalizeCheckClause(resolutionCheckClauses[0].checkClause)
        ),
      'Generated Booking cancellation resolution CHECK differs from the exact MySQL/MariaDB contract.'
    );
    if (!includesConsent) {
      const consentTables = await queryDatabase(
        "SELECT table_name AS tableName FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'consent_%' ORDER BY BINARY table_name",
        [database.name]
      );
      assert(
        consentTables.length === 0,
        'CRM-Booking generated schema unexpectedly contains Consent tables.'
      );
    }
  }

  async function assertPaymentsSchemaShape() {
    const expectedTables = Object.keys(expectedPaymentsColumns).sort(
      compareBinary
    );
    const placeholders = expectedTables.map(() => '?').join(', ');
    const tables = await queryDatabase(
      "SELECT table_name AS tableName, engine AS tableEngine FROM information_schema.tables WHERE table_schema = ? AND table_name LIKE 'payments_%' ORDER BY BINARY table_name",
      [database.name]
    );
    assert(
      JSON.stringify(tables.map((row) => row.tableName)) ===
        JSON.stringify(expectedTables),
      `Generated Payments schema tables differ from the exact v3 package contract: ${tables.map((row) => row.tableName).join(', ')}`
    );
    assert(
      tables.every((row) => String(row.tableEngine).toUpperCase() === 'INNODB'),
      'Generated Payments schema contains a non-InnoDB table.'
    );
    const columns = await queryDatabase(
      `SELECT table_name AS tableName, GROUP_CONCAT(column_name ORDER BY ordinal_position SEPARATOR ',') AS columns
       FROM information_schema.columns WHERE table_schema = ? AND table_name IN (${placeholders})
       GROUP BY table_name ORDER BY BINARY table_name`,
      [database.name, ...expectedTables]
    );
    assert(
      JSON.stringify(columns.map((row) => [row.tableName, row.columns])) ===
        JSON.stringify(
          expectedTables.map((tableName) => [
            tableName,
            expectedPaymentsColumns[tableName].join(',')
          ])
        ),
      `Generated Payments columns differ from the exact v3 package contract: ${JSON.stringify(columns)}`
    );
    const indexes = await queryDatabase(
      `SELECT table_name AS tableName, index_name AS indexName, non_unique AS nonUnique,
       GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
       FROM information_schema.statistics WHERE table_schema = ? AND table_name IN (${placeholders})
       GROUP BY table_name, index_name, non_unique ORDER BY BINARY table_name, BINARY index_name`,
      [database.name, ...expectedTables]
    );
    assert(
      JSON.stringify(
        indexes.map((row) => [
          row.tableName,
          row.indexName,
          Number(row.nonUnique),
          row.columns
        ])
      ) === JSON.stringify(expectedPaymentsIndexes),
      `Generated Payments indexes differ from the exact v3 package contract: ${JSON.stringify(indexes)}`
    );
    const foreignKeys = await queryDatabase(
      `SELECT kcu.constraint_name AS constraintName, kcu.table_name AS tableName,
       kcu.column_name AS columnName, kcu.referenced_table_name AS referencedTableName,
       kcu.referenced_column_name AS referencedColumnName, rc.delete_rule AS deleteRule,
       rc.update_rule AS updateRule
       FROM information_schema.key_column_usage kcu
       JOIN information_schema.referential_constraints rc
         ON rc.constraint_schema = kcu.constraint_schema
        AND rc.constraint_name = kcu.constraint_name AND rc.table_name = kcu.table_name
       WHERE kcu.constraint_schema = ? AND kcu.table_name IN (${placeholders})
         AND kcu.referenced_table_name IS NOT NULL
       ORDER BY BINARY kcu.constraint_name, kcu.ordinal_position`,
      [database.name, ...expectedTables]
    );
    assert(
      JSON.stringify(
        foreignKeys.map((row) => [
          row.constraintName,
          row.tableName,
          row.columnName,
          row.referencedTableName,
          row.referencedColumnName,
          row.deleteRule,
          row.updateRule
        ])
      ) === JSON.stringify(expectedPaymentsForeignKeys),
      `Generated Payments foreign keys differ from the exact v3 package contract: ${JSON.stringify(foreignKeys)}`
    );
    const checks = await queryDatabase(
      `SELECT constraint_name AS constraintName FROM information_schema.table_constraints
       WHERE constraint_schema = ? AND constraint_type = 'CHECK' AND table_name IN (${placeholders})
       ORDER BY BINARY constraint_name`,
      [database.name, ...expectedTables]
    );
    assert(
      JSON.stringify(checks.map((row) => row.constraintName)) ===
        JSON.stringify(expectedPaymentsChecks),
      `Generated Payments CHECK constraints differ from the exact v3 package contract: ${checks.map((row) => row.constraintName).join(', ')}`
    );
  }

  async function assertCalendarSchemaShape() {
    const counts = await queryDatabase(
      `SELECT
        (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = ? AND table_name LIKE 'calendar_%') AS columnCount,
        (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = ? AND table_name LIKE 'calendar_%') AS indexPartCount,
        (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE table_schema = ? AND table_name LIKE 'calendar_%' AND referenced_table_name IS NOT NULL) AS foreignKeyPartCount,
        (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = ? AND table_name LIKE 'calendar_%' AND constraint_type = 'CHECK') AS checkCount`,
      [database.name, database.name, database.name, database.name]
    );
    assert(
      counts.length === 1 &&
        Number(counts[0].columnCount) === 96 &&
        Number(counts[0].indexPartCount) === 44 &&
        Number(counts[0].foreignKeyPartCount) === 3 &&
        Number(counts[0].checkCount) === 48,
      `Generated Calendar v2 schema aggregate counts differ: ${JSON.stringify(counts)}`
    );
  }

  return {
    assertBookingSchemaShape,
    assertPaymentsSchemaShape,
    assertCalendarSchemaShape
  };
}
