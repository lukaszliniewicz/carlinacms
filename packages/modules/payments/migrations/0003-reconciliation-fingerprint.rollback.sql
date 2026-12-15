/* Guarded rollback: remove the v3 commitment only when the exact new column
 * and named CHECK are present. A drifted v3 schema must remain untouched. */
DROP TEMPORARY TABLE IF EXISTS payments_0003_rollback_guard;
CREATE TEMPORARY TABLE payments_0003_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT payments_0003_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
/* The nullable column is exposed as SQL NULL by MySQL and as the literal
 * string NULL by MariaDB. Accept only those engine-specific representations;
 * any configured default remains a rollback blocker. */
SET @payments_0003_rollback_is_mariadb =
  IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
INSERT INTO payments_0003_rollback_guard (violation)
SELECT CASE WHEN (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'payments_provider_events'
      AND column_name = 'reconciliation_fingerprint'
      AND ordinal_position = 8
      AND LOWER(data_type) = 'char'
      AND LOWER(column_type) = 'char(64)'
      AND character_maximum_length = 64
      AND UPPER(is_nullable) = 'YES'
      AND LOWER(character_set_name) = 'ascii'
      AND LOWER(collation_name) = 'ascii_bin'
      AND (
        (@payments_0003_rollback_is_mariadb = 0 AND column_default IS NULL)
        OR
        (@payments_0003_rollback_is_mariadb = 1 AND column_default = 'NULL')
      )
  ) = 1
  AND (
    SELECT COUNT(*)
    FROM information_schema.check_constraints AS cc
    JOIN information_schema.table_constraints AS tc
      ON tc.constraint_schema = cc.constraint_schema
     AND tc.constraint_name = cc.constraint_name
     AND tc.constraint_type = 'CHECK'
    WHERE cc.constraint_schema = DATABASE()
      AND tc.table_name = 'payments_provider_events'
      AND cc.constraint_name = 'payments_provider_events_reconciliation_fingerprint_ck'
      AND LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
        cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
        '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), ''))
        IN (
          'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$''',
          '(reconciliation_fingerprintisnull)or(reconciliation_fingerprintregexp''^[0-9a-f]{64}$'')',
          'reconciliation_fingerprintisnullorregexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$'')',
          '(reconciliation_fingerprintisnull)or(regexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$''))',
          '((reconciliation_fingerprintisnull)orregexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$''))'
        )
  ) = 1
THEN 0 ELSE 1 END;

/* Never discard a commitment already written by v3. Use a dynamic probe so a
 * malformed or pre-v3 table fails closed without referring to a missing
 * column. */
SET @payments_0003_fingerprint_column_present = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'payments_provider_events'
    AND column_name = 'reconciliation_fingerprint'
);
SET @payments_0003_data_guard_sql = IF(
  @payments_0003_fingerprint_column_present = 1,
  'INSERT INTO payments_0003_rollback_guard (violation) SELECT CASE WHEN EXISTS (SELECT 1 FROM payments_provider_events WHERE reconciliation_fingerprint IS NOT NULL LIMIT 1) THEN 1 ELSE 0 END',
  'INSERT INTO payments_0003_rollback_guard (violation) VALUES (1)'
);
PREPARE payments_0003_data_guard_stmt FROM @payments_0003_data_guard_sql;
EXECUTE payments_0003_data_guard_stmt;
DEALLOCATE PREPARE payments_0003_data_guard_stmt;
DROP TEMPORARY TABLE payments_0003_rollback_guard;

SET @payments_0003_drop_check_sql = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE payments_provider_events DROP CONSTRAINT payments_provider_events_reconciliation_fingerprint_ck',
  'ALTER TABLE payments_provider_events DROP CHECK payments_provider_events_reconciliation_fingerprint_ck'
);
PREPARE payments_0003_drop_check_stmt FROM @payments_0003_drop_check_sql;
EXECUTE payments_0003_drop_check_stmt;
DEALLOCATE PREPARE payments_0003_drop_check_stmt;

ALTER TABLE payments_provider_events
  DROP COLUMN reconciliation_fingerprint;
