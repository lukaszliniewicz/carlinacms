/* Exact post-apply contract for the Consent v6 legal-receipt trace column. */
SET @consent_0006_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @consent_0006_check_enforcement_metadata_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @consent_0006_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts'
    AND constraint_type = 'CHECK'
);
SET @consent_0006_enforced_check_count = 0;
SET @consent_0006_enforcement_probe = CASE
  WHEN @consent_0006_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @consent_0006_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''consent_document_receipts'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @consent_0006_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @consent_0006_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''consent_document_receipts'' AND constraint_type = ''CHECK'''
  ELSE 'SELECT 0 INTO @consent_0006_enforced_check_count'
END;
PREPARE consent_0006_enforcement_probe_stmt FROM @consent_0006_enforcement_probe;
EXECUTE consent_0006_enforcement_probe_stmt;
DEALLOCATE PREPARE consent_0006_enforcement_probe_stmt;
SET @consent_0006_unenforced_check_count = @consent_0006_check_count - @consent_0006_enforced_check_count;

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
    (SELECT SHA2(GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', CASE WHEN column_default IS NULL OR UPPER(CAST(column_default AS CHAR)) = 'NULL' THEN '<NULL>' WHEN REPLACE(LOWER(CAST(column_default AS CHAR)), '()', '') = 'current_timestamp' THEN 'CURRENT_TIMESTAMP' ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END, ':', CASE WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('consent_document_versions','published_by'),('consent_subjects','party_id'),('consent_document_receipts','request_id'),('consent_document_receipts','correlation_id'),('consent_purpose_events','request_id'),('consent_privacy_actions','request_id'),('consent_privacy_actions','actor_id'),('consent_privacy_actions','audit_correlation_id'),('consent_legal_hold_states','party_id')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END) ORDER BY ordinal_position SEPARATOR '|'), 256) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS column_fingerprint,
    (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_part_count,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_document_receipts') AS index_fingerprint,
    (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts') AS foreign_key_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256) FROM information_schema.referential_constraints rc JOIN information_schema.key_column_usage kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'consent_document_receipts') AS foreign_key_fingerprint,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_document_receipts' AND constraint_type = 'CHECK') AS check_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(clause, 256)) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) FROM normalized_checks) AS check_fingerprint
)
SELECT CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13
  AND column_fingerprint = '20307aa1f04a91c1a2c9270b2293af8424c3babb8dad93e98547de81022420e2'
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 5
  AND check_fingerprint IN ('6dc58cf063e8e4359dd457f119998d31f1a3ac0b8200f0059327ee40a1b4b9c7', '7e32a0d724ec376d871ec53c6558257019d5f2b5b4cef7d21b7611334d16ddbc')
  AND (@consent_0006_check_enforcement_metadata_capable = 1 OR @consent_0006_check_enforcement_metadata_mariadb = 1)
  AND @consent_0006_unenforced_check_count = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 13
  AND column_fingerprint = '20307aa1f04a91c1a2c9270b2293af8424c3babb8dad93e98547de81022420e2'
  AND index_count = 4 AND index_part_count = 6
  AND index_fingerprint = '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2'
  AND foreign_key_count = 2
  AND foreign_key_fingerprint = '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20'
  AND check_count = 5
  AND check_fingerprint IN ('6dc58cf063e8e4359dd457f119998d31f1a3ac0b8200f0059327ee40a1b4b9c7', '7e32a0d724ec376d871ec53c6558257019d5f2b5b4cef7d21b7611334d16ddbc')
  AND (@consent_0006_check_enforcement_metadata_capable = 1 OR @consent_0006_check_enforcement_metadata_mariadb = 1)
  AND @consent_0006_unenforced_check_count = 0
  THEN 'ready' ELSE 'Consent 0006 legal-receipt correlation contract is incomplete or weakened.' END AS message,
  table_engine, column_count, column_fingerprint, index_count, index_part_count,
  index_fingerprint, foreign_key_count, foreign_key_fingerprint,
  check_count, check_fingerprint, @consent_0006_unenforced_check_count AS unenforced_check_count
FROM measured;
