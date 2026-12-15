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
    AND tc.table_name = 'crm_party_privacy_actions'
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
      WHEN 'crm_privacy_actions_request_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(request_hash,''^[0-9a-f]{64}$'')', 'request_hashregexp''^[0-9a-f]{64}$''')
      ELSE compact_clause
    END AS normalized_clause
  FROM base_checks
)
SELECT
  CASE WHEN contract_ok = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM 0005 requires the exact empty CRM 0004 privacy-action table with its global opaque request-id contract; existing action rows or a partial family-commitment shape are rejected because no safe family commitment can be inferred.'
  END AS message
FROM (
  SELECT CASE WHEN
    table_contract = 1
    AND table_engine_contract = 1
    AND actions_columns = 10
    AND actions_column_contract = 10
    AND binary_identifier_contract = 3
    AND indexes_contract = 'crm_privacy_actions_operation_created_idx=1:operation|crm_privacy_actions_operation_created_idx=1:created_at|crm_privacy_actions_operation_created_idx=1:id|crm_privacy_actions_party_created_idx=1:party_id|crm_privacy_actions_party_created_idx=1:created_at|crm_privacy_actions_party_created_idx=1:id|crm_privacy_actions_request_id_unique=0:request_id|PRIMARY=0:id'
    AND foreign_key_contract = 'crm_party_privacy_actions_party_fk:crm_party_privacy_actions.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND check_count = 8
    AND checks_contract = 'crm_privacy_actions_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_actions_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_actions_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_actions_operation_ck=operationin(''export'',''restrict'',''rectify'',''anonymize'',''place-legal-hold'',''release-legal-hold'')|crm_privacy_actions_outcome_ck=outcomein(''completed'',''pending'',''blocked'',''unavailable'',''not-found'')|crm_privacy_actions_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|crm_privacy_actions_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_actions_subject_version_ck=subject_version>0'
    AND action_rows = 0
    AND family_commitment_columns = 0
    AND family_commitment_checks = 0
    AND family_commitment_indexes = 0
  THEN 1 ELSE 0 END AS contract_ok
  FROM (
    SELECT
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions') AS table_contract,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND UPPER(engine) = 'INNODB') AS table_engine_contract,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions') AS actions_columns,
      (SELECT SUM(
        (column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'party_id' AND ordinal_position = 2 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'operation' AND ordinal_position = 3 AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'request_id' AND ordinal_position = 4 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_hash' AND ordinal_position = 5 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND ordinal_position = 6 AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'outcome' AND ordinal_position = 7 AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND ordinal_position = 8 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND ordinal_position = 9 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'created_at' AND ordinal_position = 10 AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      )
        FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'crm_party_privacy_actions') AS actions_column_contract,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name IN ('request_id', 'request_hash', 'audit_correlation_id')
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS binary_identifier_contract,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name)
          ORDER BY s.index_name, s.seq_in_index SEPARATOR '|')
         FROM information_schema.statistics AS s
        WHERE s.table_schema = DATABASE()
          AND s.table_name = 'crm_party_privacy_actions') AS indexes_contract,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.table_name = 'crm_party_privacy_actions') AS foreign_key_contract,
      (SELECT COUNT(*)
         FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND constraint_type = 'CHECK') AS check_count,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
          ORDER BY BINARY constraint_name SEPARATOR '|')
         FROM canonical_checks) AS checks_contract,
      (SELECT COUNT(*)
         FROM crm_party_privacy_actions) AS action_rows,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name = 'family_commitment') AS family_commitment_columns,
      (SELECT COUNT(*)
         FROM information_schema.check_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_name = 'crm_privacy_actions_family_commitment_ck') AS family_commitment_checks,
      (SELECT COUNT(*)
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND index_name = 'crm_privacy_actions_family_commitment_idx') AS family_commitment_indexes
  ) AS measured_contract
) AS evaluated_contract;
