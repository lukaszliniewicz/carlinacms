/*
 * Fresh 0007 preflight. The existing namespace must be the exact clean v6
 * Booking schema; no privacy tables or new intake columns may already exist.
 * Existing v6 rows are intentionally allowed: the new privacy_state defaults
 * to active and the v6 lifecycle is replaced only after this proof succeeds.
 */
SET SESSION group_concat_max_len = 1048576;
SET @booking_0007_preflight_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @booking_0007_preflight_check_enforcement_metadata_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @booking_0007_preflight_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' AND constraint_type = 'CHECK'
);
SET @booking_0007_preflight_enforced_check_count = 0;
SET @booking_0007_preflight_enforcement_probe = CASE
  WHEN @booking_0007_preflight_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @booking_0007_preflight_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @booking_0007_preflight_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @booking_0007_preflight_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'''
  ELSE 'SELECT 0 INTO @booking_0007_preflight_enforced_check_count'
END;
PREPARE booking_0007_preflight_enforcement_stmt FROM @booking_0007_preflight_enforcement_probe;
EXECUTE booking_0007_preflight_enforcement_stmt;
DEALLOCATE PREPARE booking_0007_preflight_enforcement_stmt;
SET @booking_0007_preflight_unenforced_check_count = @booking_0007_preflight_check_count - @booking_0007_preflight_enforced_check_count;

SET @booking_0007_preflight_check_table_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'CHECK_CONSTRAINTS'
    AND UPPER(column_name) = 'TABLE_NAME'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0007_preflight_check_rows;
CREATE TEMPORARY TABLE carlinacms_0007_preflight_check_rows (
  table_name VARCHAR(64) NOT NULL,
  constraint_name VARCHAR(64) NOT NULL,
  check_clause LONGTEXT NOT NULL
) ENGINE=InnoDB;
SET @booking_0007_preflight_check_rows_query = CASE
  WHEN @booking_0007_preflight_check_table_metadata_capable = 1 THEN
    'INSERT INTO carlinacms_0007_preflight_check_rows (table_name, constraint_name, check_clause) SELECT tc.table_name, cc.constraint_name, cc.check_clause FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.table_name = cc.table_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 8) = ''booking_'''
  ELSE
    'INSERT INTO carlinacms_0007_preflight_check_rows (table_name, constraint_name, check_clause) SELECT tc.table_name, cc.constraint_name, cc.check_clause FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 8) = ''booking_'''
END;
PREPARE booking_0007_preflight_check_rows_stmt FROM @booking_0007_preflight_check_rows_query;
EXECUTE booking_0007_preflight_check_rows_stmt;
DEALLOCATE PREPARE booking_0007_preflight_check_rows_stmt;

WITH column_tables AS (
  SELECT table_name, COUNT(*) AS item_count,
    SHA2(GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':',
      CASE WHEN LOWER(data_type) = 'int' THEN
        CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned' WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill' ELSE 'int' END
      ELSE LOWER(column_type) END, ':', is_nullable, ':',
      CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
        ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END, ':',
      CASE WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('booking_resources', 'code'), ('booking_resources', 'create_request_id'), ('booking_availability_blocks', 'source_code'), ('booking_availability_blocks', 'source_key'), ('booking_availability_blocks', 'create_request_id'), ('booking_availability_blocks', 'release_request_id'), ('booking_command_receipts', 'request_id'), ('booking_quotes', 'resource_code'), ('booking_reservation_intakes', 'party_id'), ('booking_reservation_guest_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'version_label'), ('booking_reservation_legal_receipt_snapshots', 'request_id'), ('booking_reservation_legal_receipt_snapshots', 'correlation_id'), ('booking_quotes', 'snapshot'), ('booking_reservation_policies', 'snapshot'), ('booking_reservation_intakes', 'snapshot'), ('booking_reservation_guest_snapshots', 'snapshot'), ('booking_reservation_legal_receipt_snapshots', 'snapshot')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END
    ) ORDER BY ordinal_position SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' GROUP BY table_name
), columns_contract AS (
  SELECT COUNT(*) AS table_count, SUM(item_count) AS item_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', item_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM column_tables
), index_tables AS (
  SELECT table_name, COUNT(DISTINCT index_name) AS index_count, COUNT(*) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.statistics WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' GROUP BY table_name
), indexes_contract AS (
  SELECT SUM(index_count) AS index_count, SUM(part_count) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', index_count, ':', part_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM index_tables
), foreign_key_tables AS (
  SELECT rc.table_name, COUNT(DISTINCT rc.constraint_name) AS foreign_key_count, COUNT(*) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.referential_constraints AS rc JOIN information_schema.key_column_usage AS kcu
    ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
  WHERE rc.constraint_schema = DATABASE() AND LEFT(rc.table_name, 8) = 'booking_' GROUP BY rc.table_name
), foreign_keys_contract AS (
  SELECT SUM(foreign_key_count) AS foreign_key_count, SUM(part_count) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', foreign_key_count, ':', part_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM foreign_key_tables
), normalized_check_rows AS (
  SELECT table_name, constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '') AS normalized_clause
  FROM carlinacms_0007_preflight_check_rows
), check_tables AS (
  SELECT table_name, COUNT(*) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(normalized_clause, 256)) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) AS table_fingerprint
  FROM normalized_check_rows GROUP BY table_name
), checks_contract AS (
  SELECT SUM(check_count) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', check_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM check_tables
), namespace_contract AS (
  SELECT COUNT(*) AS table_count, COALESCE(SUM(UPPER(engine) = 'INNODB'), 0) AS innodb_count
  FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
), target_absence AS (
  SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence')) AS privacy_table_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes' AND column_name IN ('privacy_state', 'anonymized_at')) AS privacy_column_count
), evaluated AS (
  SELECT CASE WHEN target.privacy_table_count = 0 AND target.privacy_column_count = 0
      AND namespace.table_count = 13 AND namespace.innodb_count = 13
      AND columns.table_count = 13 AND columns.item_count = 197
      AND columns.namespace_fingerprint IN ('42a14520645972672db36ebf31d8d78eeacbd9e4d7b89c8263ac0491e314d6d2', 'b2439efd498653186f07e1fab098e80bd26d18710729169980125e7d171786bb')
      AND indexes.index_count = 60 AND indexes.part_count = 160 AND indexes.namespace_fingerprint = '38bd058456b1be38dd829c4c0d8bdbb78faffb410c6df447257d3e394852084e'
      AND foreign_keys.foreign_key_count = 19 AND foreign_keys.part_count = 46 AND foreign_keys.namespace_fingerprint = '3d499e870f75a8538c1b1db90215ea2d43adffbdba40032d3736ef9ff19106d5'
      AND ((checks.check_count = 117 AND checks.namespace_fingerprint = '34ee2e884848a3a29dd155936058ce5ece9860f37c85c671f83e676211077b50') OR (checks.check_count = 112 AND checks.namespace_fingerprint = '41ce06801478dbf189fe6d54acb45a44e8dc34ef6a04a52d151299b099aa8c56'))
      AND (@booking_0007_preflight_check_enforcement_metadata_capable = 1 OR @booking_0007_preflight_check_enforcement_metadata_mariadb = 1)
      AND @booking_0007_preflight_unenforced_check_count = 0
    THEN 1 ELSE 0 END AS contract_ok,
    target.privacy_table_count, target.privacy_column_count, namespace.table_count, namespace.innodb_count,
    columns.item_count AS column_count, columns.namespace_fingerprint AS column_fingerprint,
    indexes.index_count, indexes.part_count AS index_part_count, indexes.namespace_fingerprint AS index_fingerprint,
    foreign_keys.foreign_key_count, foreign_keys.part_count AS foreign_key_part_count, foreign_keys.namespace_fingerprint AS foreign_key_fingerprint,
    checks.check_count, checks.namespace_fingerprint AS check_fingerprint
  FROM target_absence AS target CROSS JOIN namespace_contract AS namespace CROSS JOIN columns_contract AS columns
    CROSS JOIN indexes_contract AS indexes CROSS JOIN foreign_keys_contract AS foreign_keys CROSS JOIN checks_contract AS checks
)
SELECT contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready' ELSE 'Booking 0007 requires an exact clean v6 namespace with no privacy objects or intake privacy columns.' END AS message,
  privacy_table_count, privacy_column_count, table_count AS owned_table_count, innodb_count AS owned_table_engine_count,
  column_count AS owned_column_count, column_fingerprint, index_count AS owned_index_count, index_part_count, index_fingerprint,
  foreign_key_count, foreign_key_part_count, foreign_key_fingerprint, check_count, check_fingerprint,
  @booking_0007_preflight_enforced_check_count AS enforced_check_count, @booking_0007_preflight_unenforced_check_count AS unenforced_check_count
FROM evaluated;
DROP TEMPORARY TABLE carlinacms_0007_preflight_check_rows;
