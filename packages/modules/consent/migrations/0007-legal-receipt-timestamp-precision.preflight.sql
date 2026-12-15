/*
 * Consent 0007 accepts the exact v6 receipt table, including the v6
 * microsecond occurred_at column and correlation evidence. Existing rows are
 * allowed only when they are sub-second inversions attributable to the legacy
 * whole-second default. Larger inversions fail closed for audited remediation.
 */
WITH normalized_checks AS (
  SELECT cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '') AS clause
  FROM information_schema.check_constraints cc
  JOIN information_schema.table_constraints tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE()
    AND tc.table_name = 'consent_document_receipts'
), measured AS (
  SELECT
    (SELECT engine FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS column_count,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'subject_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'document_localization_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'document_code' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'version_label' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'locale' AND column_type = 'varchar(35)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'content_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'kind' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'channel_code' AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin')
      OR (column_name = 'correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin')
      OR (column_name = 'occurred_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS column_contract,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_count,
    (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_part_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256)
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_fingerprint,
    (SELECT COUNT(*) FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts') AS foreign_key_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256)
      FROM information_schema.referential_constraints rc
      JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_schema = rc.constraint_schema
       AND kcu.constraint_name = rc.constraint_name
       AND kcu.table_name = rc.table_name
      WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'consent_document_receipts') AS foreign_key_fingerprint,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts' AND constraint_type = 'CHECK') AS check_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(clause, 256)) ORDER BY BINARY constraint_name SEPARATOR '|'), 256)
      FROM normalized_checks) AS check_fingerprint,
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts' AND column_name = 'correlation_id') AS correlation_column_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts'
        AND constraint_name = 'consent_document_receipts_timestamp_order_ck') AS chronology_check_count,
    (SELECT COUNT(*) FROM consent_document_receipts
      WHERE created_at < occurred_at
        AND occurred_at >= DATE_ADD(created_at, INTERVAL 1 SECOND)) AS unrepairable_chronology_count
)
SELECT CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13 AND column_contract = 13
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 5
  AND check_fingerprint IN ('6dc58cf063e8e4359dd457f119998d31f1a3ac0b8200f0059327ee40a1b4b9c7', '7e32a0d724ec376d871ec53c6558257019d5f2b5b4cef7d21b7611334d16ddbc')
  AND correlation_column_count = 1 AND chronology_check_count = 0
  AND unrepairable_chronology_count = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13 AND column_contract = 13
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 5
  AND check_fingerprint IN ('6dc58cf063e8e4359dd457f119998d31f1a3ac0b8200f0059327ee40a1b4b9c7', '7e32a0d724ec376d871ec53c6558257019d5f2b5b4cef7d21b7611334d16ddbc')
  AND correlation_column_count = 1 AND chronology_check_count = 0
  AND unrepairable_chronology_count = 0
  THEN 'ready' ELSE 'Consent 0007 requires the exact v6 receipt table and no unrepairable timestamp inversions before the precision repair.' END AS message,
  table_engine, column_count, column_contract, index_count, index_part_count,
  index_fingerprint, foreign_key_count, foreign_key_fingerprint,
  check_count, check_fingerprint, correlation_column_count, chronology_check_count,
  unrepairable_chronology_count
FROM measured;
