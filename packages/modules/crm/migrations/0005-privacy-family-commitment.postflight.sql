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
  SELECT constraint_name,
    CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
      THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
      ELSE compact_clause END AS compact_clause
  FROM raw_checks
), canonical_checks AS (
  SELECT constraint_name,
    CASE constraint_name
      WHEN 'crm_privacy_actions_family_commitment_ck' THEN REPLACE(compact_clause, 'regexp_like(family_commitment,''^[0-9a-f]{64}$'')', 'family_commitmentregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_privacy_actions_request_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(request_hash,''^[0-9a-f]{64}$'')', 'request_hashregexp''^[0-9a-f]{64}$''')
      ELSE compact_clause
    END AS normalized_clause
  FROM base_checks
)
SELECT
  CASE WHEN contract_ok = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM 0005 privacy actions must expose the exact non-null ASCII/binary family commitment, global opaque request-id evidence, named checks, and original ordered indexes/FK.'
  END AS message
FROM (
  SELECT CASE WHEN
    table_contract = 1
    AND column_contract = 11
    AND column_contract_exact = 11
    AND family_commitment_contract = 1
    AND request_id_contract = 1
    AND index_contract = 'crm_privacy_actions_operation_created_idx=1:operation|crm_privacy_actions_operation_created_idx=1:created_at|crm_privacy_actions_operation_created_idx=1:id|crm_privacy_actions_party_created_idx=1:party_id|crm_privacy_actions_party_created_idx=1:created_at|crm_privacy_actions_party_created_idx=1:id|crm_privacy_actions_request_id_unique=0:request_id|PRIMARY=0:id'
    AND foreign_key_contract = 'crm_party_privacy_actions_party_fk:crm_party_privacy_actions.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND binary_identifier_contract = 3
    AND ascii_identifier_contract = 1
    AND check_count = 9
    AND checks_contract = 'crm_privacy_actions_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_actions_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_actions_family_commitment_ck=family_commitmentregexp''^[0-9a-f]{64}$''|crm_privacy_actions_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_actions_operation_ck=operationin(''export'',''restrict'',''rectify'',''anonymize'',''place-legal-hold'',''release-legal-hold'')|crm_privacy_actions_outcome_ck=outcomein(''completed'',''pending'',''blocked'',''unavailable'',''not-found'')|crm_privacy_actions_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|crm_privacy_actions_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_actions_subject_version_ck=subject_version>0'
  THEN 1 ELSE 0 END AS contract_ok
  FROM (
    SELECT
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND UPPER(engine) = 'INNODB') AS table_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions') AS column_contract,
      (SELECT SUM(
        (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'party_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'operation' AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'family_commitment' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'outcome' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'crm_party_privacy_actions') AS column_contract_exact,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name = 'family_commitment'
          AND data_type = 'varchar'
          AND character_maximum_length = 64
          AND is_nullable = 'NO'
          AND character_set_name = 'ascii'
          AND collation_name = 'ascii_bin'
          AND column_default IS NULL) AS family_commitment_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name = 'request_id'
          AND data_type = 'varchar'
          AND character_maximum_length = 128
          AND is_nullable = 'NO'
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin'
          AND column_default IS NULL) AS request_id_contract,
      (SELECT GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', column_name)
          ORDER BY index_name, seq_in_index SEPARATOR '|')
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions') AS index_contract,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.table_name = 'crm_party_privacy_actions') AS foreign_key_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name IN ('request_id', 'request_hash', 'audit_correlation_id')
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS binary_identifier_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_privacy_actions'
          AND column_name = 'family_commitment'
          AND character_set_name = 'ascii'
          AND collation_name = 'ascii_bin') AS ascii_identifier_contract,
      (SELECT COUNT(*)
         FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_type = 'CHECK'
          AND table_name = 'crm_party_privacy_actions') AS check_count,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
          ORDER BY constraint_name SEPARATOR '|')
         FROM canonical_checks) AS checks_contract
  ) AS measured_contract
) AS evaluated_contract;
