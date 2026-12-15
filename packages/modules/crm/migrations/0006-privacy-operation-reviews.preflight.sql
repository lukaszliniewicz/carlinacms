/*
 * CRM:0006 may run only against the exact, unused CRM:0004 review table.
 * family_hash is deliberately not interpreted or copied: there is no safe
 * migration from that legacy value to the canonical family commitment.
 * The retired name is reserved so a previously interrupted handoff cannot be
 * mistaken for a fresh migration target.
 * Dynamic row probing keeps malformed/partial databases fail-closed without
 * referring to a missing table.
 */
SET @crm_0006_legacy_rows = 0;
SET @crm_0006_legacy_row_probe = IF(
  (SELECT COUNT(*)
     FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND table_name = 'crm_party_privacy_export_reviews') = 1,
  'SELECT COUNT(*) INTO @crm_0006_legacy_rows FROM crm_party_privacy_export_reviews',
  'SELECT 0 INTO @crm_0006_legacy_rows'
);
PREPARE crm_0006_legacy_row_probe_stmt FROM @crm_0006_legacy_row_probe;
EXECUTE crm_0006_legacy_row_probe_stmt;
DEALLOCATE PREPARE crm_0006_legacy_row_probe_stmt;

WITH raw_checks AS (
  SELECT
    tc.constraint_name,
    LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS compact_clause
  FROM information_schema.table_constraints AS tc
  JOIN information_schema.check_constraints AS cc
    ON cc.constraint_schema = tc.constraint_schema
   AND cc.constraint_name = tc.constraint_name
  WHERE tc.constraint_schema = DATABASE()
    AND tc.constraint_type = 'CHECK'
    AND tc.table_name = 'crm_party_privacy_export_reviews'
), base_checks AS (
  SELECT
    constraint_name,
    CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
      THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
      ELSE compact_clause
    END AS compact_clause
  FROM raw_checks
), canonical_checks AS (
  SELECT
    constraint_name,
    CASE constraint_name
      WHEN 'crm_privacy_export_reviews_family_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(family_hash,''^[0-9a-f]{64}$'')', 'family_hashregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_privacy_export_reviews_token_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(token_hash,''^[0-9a-f]{64}$'')', 'token_hashregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_privacy_export_reviews_consumed_ck' THEN REPLACE(compact_clause, '(consumed_atisnull)or((consumed_at>=created_at)and(consumed_at<=expires_at))', 'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at')
      ELSE compact_clause
    END AS normalized_clause
  FROM base_checks
)
SELECT
  CASE WHEN contract_ok = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM 0006 requires the exact empty CRM 0004 export-review table, no apply- or rollback-retired handoff table, and no operation-review table; rows, malformed legacy evidence, and partial replacement shapes are rejected without mutation.'
  END AS message
FROM (
  SELECT CASE WHEN
    legacy_table_contract = 1
    AND legacy_table_engine_contract = 1
    AND legacy_columns = 11
    AND legacy_column_contract = 11
    AND legacy_indexes_contract = 'crm_privacy_export_reviews_expiry_idx=1:expires_at|crm_privacy_export_reviews_expiry_idx=1:consumed_at|crm_privacy_export_reviews_party_created_idx=1:party_id|crm_privacy_export_reviews_party_created_idx=1:created_at|crm_privacy_export_reviews_party_created_idx=1:id|crm_privacy_export_reviews_request_id_unique=0:request_id|crm_privacy_export_reviews_token_hash_unique=0:token_hash|PRIMARY=0:id'
    AND legacy_foreign_key_contract = 'crm_party_privacy_export_reviews_party_fk:crm_party_privacy_export_reviews.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND legacy_binary_identifier_contract = 4
    AND legacy_check_count = 9
    AND legacy_checks_contract = 'crm_privacy_export_reviews_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_export_reviews_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_export_reviews_consumed_ck=consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at|crm_privacy_export_reviews_expiry_ck=expires_at>created_at|crm_privacy_export_reviews_family_hash_ck=family_hashregexp''^[0-9a-f]{64}$''|crm_privacy_export_reviews_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_export_reviews_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_export_reviews_subject_version_ck=subject_version>0|crm_privacy_export_reviews_token_hash_ck=token_hashregexp''^[0-9a-f]{64}$'''
    AND @crm_0006_legacy_rows = 0
    AND retired_table_contract = 0
    AND rollback_retired_table_contract = 0
    AND replacement_table_contract = 0
  THEN 1 ELSE 0 END AS contract_ok
  FROM (
    SELECT
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews') AS legacy_table_contract,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews'
          AND UPPER(engine) = 'INNODB') AS legacy_table_engine_contract,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews') AS legacy_columns,
      (SELECT SUM(
        (column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'token_hash' AND ordinal_position = 2 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_id' AND ordinal_position = 3 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'party_id' AND ordinal_position = 4 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND ordinal_position = 5 AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'family_hash' AND ordinal_position = 6 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND ordinal_position = 7 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND ordinal_position = 8 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'expires_at' AND ordinal_position = 9 AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'consumed_at' AND ordinal_position = 10 AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND ordinal_position = 11 AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      )
        FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'crm_party_privacy_export_reviews') AS legacy_column_contract,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name)
          ORDER BY s.index_name, s.seq_in_index SEPARATOR '|')
         FROM information_schema.statistics AS s
        WHERE s.table_schema = DATABASE()
          AND s.table_name = 'crm_party_privacy_export_reviews') AS legacy_indexes_contract,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.table_name = 'crm_party_privacy_export_reviews') AS legacy_foreign_key_contract,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews'
          AND column_name IN ('token_hash', 'request_id', 'family_hash', 'audit_correlation_id')
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS legacy_binary_identifier_contract,
      (SELECT COUNT(*)
         FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews'
          AND constraint_type = 'CHECK') AS legacy_check_count,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
          ORDER BY BINARY constraint_name SEPARATOR '|')
         FROM canonical_checks) AS legacy_checks_contract,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_export_reviews__0006_retired') AS retired_table_contract,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_operation_reviews__0006_rollback_retired') AS rollback_retired_table_contract,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_operation_reviews') AS replacement_table_contract
  ) AS measured_contract
) AS evaluated_contract;
