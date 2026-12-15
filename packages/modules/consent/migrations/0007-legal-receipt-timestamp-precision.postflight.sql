/* Exact post-apply contract for the Consent v7 legal-receipt timestamps. */
SET @consent_0007_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @consent_0007_check_enforcement_metadata_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @consent_0007_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts'
    AND constraint_type = 'CHECK'
);
SET @consent_0007_enforced_check_count = 0;
SET @consent_0007_enforcement_probe = CASE
  WHEN @consent_0007_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @consent_0007_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''consent_document_receipts'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @consent_0007_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @consent_0007_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''consent_document_receipts'' AND constraint_type = ''CHECK'''
  ELSE 'SELECT 0 INTO @consent_0007_enforced_check_count'
END;
PREPARE consent_0007_enforcement_probe_stmt FROM @consent_0007_enforcement_probe;
EXECUTE consent_0007_enforcement_probe_stmt;
DEALLOCATE PREPARE consent_0007_enforcement_probe_stmt;
SET @consent_0007_unenforced_check_count = @consent_0007_check_count - @consent_0007_enforced_check_count;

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
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS column_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', CASE WHEN column_default IS NULL OR UPPER(CAST(column_default AS CHAR)) = 'NULL' THEN '<NULL>' WHEN REPLACE(LOWER(CAST(column_default AS CHAR)), '()', '') = 'current_timestamp' THEN 'CURRENT_TIMESTAMP' WHEN REPLACE(REPLACE(LOWER(CAST(column_default AS CHAR)), '()', ''), '(6)', '') = 'current_timestamp' THEN 'CURRENT_TIMESTAMP(6)' ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END, ':', CASE WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('consent_document_versions','published_by'),('consent_subjects','party_id'),('consent_document_receipts','request_id'),('consent_document_receipts','correlation_id'),('consent_purpose_events','request_id'),('consent_privacy_actions','request_id'),('consent_privacy_actions','actor_id'),('consent_privacy_actions','audit_correlation_id'),('consent_legal_hold_states','party_id')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END) ORDER BY ordinal_position SEPARATOR '|'), 256) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS column_fingerprint,
    (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_part_count,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_fingerprint,
    (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts') AS foreign_key_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256) FROM information_schema.referential_constraints rc JOIN information_schema.key_column_usage kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'consent_document_receipts') AS foreign_key_fingerprint,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts' AND constraint_type = 'CHECK') AS check_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(clause, 256)) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) FROM normalized_checks) AS check_fingerprint,
    (SELECT COUNT(*) FROM consent_document_receipts WHERE created_at < occurred_at) AS chronology_violation_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts' AND constraint_name = 'consent_document_receipts_timestamp_order_ck' AND constraint_type = 'CHECK') AS chronology_check_count
)
SELECT CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13
  AND column_fingerprint = '975d787b8b5f93ca7c81c962a4cb519f7ac2653962032403e214d7365819cd68'
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 6
  AND check_fingerprint IN ('476cd6ec3b3427f5cde59b4ff41471a644abfa2703e06d88974afa185f8d1d29', '6ef42f29107ebf5bc7ca5e9be5c0624d64f9e51daa3fa18cab1034ce5c6493b2')
  AND chronology_violation_count = 0 AND chronology_check_count = 1
  AND (@consent_0007_check_enforcement_metadata_capable = 1 OR @consent_0007_check_enforcement_metadata_mariadb = 1)
  AND @consent_0007_unenforced_check_count = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13
  AND column_fingerprint = '975d787b8b5f93ca7c81c962a4cb519f7ac2653962032403e214d7365819cd68'
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 6
  AND check_fingerprint IN ('476cd6ec3b3427f5cde59b4ff41471a644abfa2703e06d88974afa185f8d1d29', '6ef42f29107ebf5bc7ca5e9be5c0624d64f9e51daa3fa18cab1034ce5c6493b2')
  AND chronology_violation_count = 0 AND chronology_check_count = 1
  AND (@consent_0007_check_enforcement_metadata_capable = 1 OR @consent_0007_check_enforcement_metadata_mariadb = 1)
  AND @consent_0007_unenforced_check_count = 0
  THEN 'ready' ELSE 'Consent 0007 legal-receipt timestamp contract is incomplete or weakened.' END AS message,
  table_engine, column_count, column_fingerprint, index_count, index_part_count,
  index_fingerprint, foreign_key_count, foreign_key_fingerprint,
  check_count, check_fingerprint, chronology_violation_count, chronology_check_count,
  @consent_0007_unenforced_check_count AS unenforced_check_count
FROM measured;
