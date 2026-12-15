/*
 * Adoption is deliberately exact: this query is the independent contract
 * oracle for both freshly-created and independently-authored installations.
 * Complete index, FK, and named CHECK sets reject additive legacy constraints
 * as well as missing or weakened constraints.
 */
WITH raw_checks AS (
  SELECT
    tc.table_name,
    cc.constraint_name,
    LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS compact_clause
  FROM information_schema.check_constraints AS cc
  JOIN information_schema.table_constraints AS tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE()
), base_checks AS (
  SELECT table_name, constraint_name,
    CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
      THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
      ELSE compact_clause END AS compact_clause
  FROM raw_checks
), canonical_checks AS (
  SELECT table_name, constraint_name,
    CASE constraint_name
      WHEN 'crm_privacy_actions_request_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(request_hash,''^[0-9a-f]{64}$'')', 'request_hashregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_privacy_action_blockers_code_ck' THEN REPLACE(compact_clause, 'regexp_like(code,''^[a-z][a-z0-9-]{0,127}$'')', 'coderegexp''^[a-z][a-z0-9-]{0,127}$''')
      WHEN 'crm_privacy_action_fields_code_ck' THEN REPLACE(compact_clause, 'regexp_like(field_code,''^[a-za-z][a-za-z0-9._-]{0,127}$'')', 'field_coderegexp''^[a-za-z][a-za-z0-9._-]{0,127}$''')
      WHEN 'crm_privacy_export_reviews_family_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(family_hash,''^[0-9a-f]{64}$'')', 'family_hashregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_privacy_export_reviews_token_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(token_hash,''^[0-9a-f]{64}$'')', 'token_hashregexp''^[0-9a-f]{64}$''')
      WHEN 'crm_legal_hold_release_consistency_ck' THEN REPLACE(REPLACE(REPLACE(compact_clause, 'true', '1'), 'false', '0'), '((active=1)and(released_atisnull)and(released_byisnull)and(released_audit_correlation_idisnull))or((active=0)and(released_atisnotnull)and(released_at>=placed_at)and(released_byisnotnull)and(released_audit_correlation_idisnotnull))', 'active=1andreleased_atisnullandreleased_byisnullandreleased_audit_correlation_idisnulloractive=0andreleased_atisnotnullandreleased_at>=placed_atandreleased_byisnotnullandreleased_audit_correlation_idisnotnull')
      WHEN 'crm_legal_hold_released_audit_nonblank_ck' THEN REPLACE(compact_clause, '(released_audit_correlation_idisnull)or(char_length(trim(released_audit_correlation_id))>0)', 'released_audit_correlation_idisnullorchar_length(trim(released_audit_correlation_id))>0')
      WHEN 'crm_legal_hold_released_by_nonblank_ck' THEN REPLACE(compact_clause, '(released_byisnull)or(char_length(trim(released_by))>0)', 'released_byisnullorchar_length(trim(released_by))>0')
      WHEN 'crm_privacy_export_reviews_consumed_ck' THEN REPLACE(compact_clause, '(consumed_atisnull)or((consumed_at>=created_at)and(consumed_at<=expires_at))', 'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at')
      ELSE compact_clause
    END AS normalized_clause
  FROM base_checks
)
SELECT
  CASE WHEN contract_ok = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM 0004 privacy tables, exact columns/defaults, binary identifiers, ordered indexes, foreign keys, checks, or transactional engines are incomplete.'
  END AS message
FROM (
  SELECT CASE WHEN
    owned_table_count = 5
    AND transactional_table_count = 5
    AND actions_columns = 10
    AND blockers_columns = 3
    AND fields_columns = 3
    AND hold_columns = 11
    AND reviews_columns = 11
    AND actions_column_contract = 10
    AND blockers_column_contract = 3
    AND fields_column_contract = 3
    AND hold_column_contract = 11
    AND reviews_column_contract = 11
    AND check_count = 27
    AND actions_indexes = 'crm_privacy_actions_operation_created_idx=1:operation|crm_privacy_actions_operation_created_idx=1:created_at|crm_privacy_actions_operation_created_idx=1:id|crm_privacy_actions_party_created_idx=1:party_id|crm_privacy_actions_party_created_idx=1:created_at|crm_privacy_actions_party_created_idx=1:id|crm_privacy_actions_request_id_unique=0:request_id|PRIMARY=0:id' AND actions_index_count = 8
    AND blockers_indexes = 'crm_privacy_action_blockers_action_code_unique=0:action_id|crm_privacy_action_blockers_action_code_unique=0:code|PRIMARY=0:action_id|PRIMARY=0:position' AND blockers_index_count = 4
    AND fields_indexes = 'crm_privacy_action_fields_action_code_unique=0:action_id|crm_privacy_action_fields_action_code_unique=0:field_code|PRIMARY=0:action_id|PRIMARY=0:position' AND fields_index_count = 4
    AND hold_indexes = 'crm_legal_hold_active_party_idx=1:active|crm_legal_hold_active_party_idx=1:party_id|PRIMARY=0:party_id' AND hold_index_count = 3
    AND reviews_indexes = 'crm_privacy_export_reviews_expiry_idx=1:expires_at|crm_privacy_export_reviews_expiry_idx=1:consumed_at|crm_privacy_export_reviews_party_created_idx=1:party_id|crm_privacy_export_reviews_party_created_idx=1:created_at|crm_privacy_export_reviews_party_created_idx=1:id|crm_privacy_export_reviews_request_id_unique=0:request_id|crm_privacy_export_reviews_token_hash_unique=0:token_hash|PRIMARY=0:id' AND reviews_index_count = 8
    AND foreign_key_contract = 'crm_legal_hold_party_fk:crm_party_legal_hold_state.party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_privacy_action_blockers_action_fk:crm_party_privacy_action_blockers.action_id>crm_party_privacy_actions.id:RESTRICT:RESTRICT|crm_party_privacy_action_fields_action_fk:crm_party_privacy_action_fields.action_id>crm_party_privacy_actions.id:RESTRICT:RESTRICT|crm_party_privacy_actions_party_fk:crm_party_privacy_actions.party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_privacy_export_reviews_party_fk:crm_party_privacy_export_reviews.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND binary_identifier_contract = 9
    AND actions_checks = 'crm_privacy_actions_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_actions_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_actions_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_actions_operation_ck=operationin(''export'',''restrict'',''rectify'',''anonymize'',''place-legal-hold'',''release-legal-hold'')|crm_privacy_actions_outcome_ck=outcomein(''completed'',''pending'',''blocked'',''unavailable'',''not-found'')|crm_privacy_actions_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|crm_privacy_actions_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_actions_subject_version_ck=subject_version>0'
    AND blockers_checks = 'crm_privacy_action_blockers_code_ck=coderegexp''^[a-z][a-z0-9-]{0,127}$''|crm_privacy_action_blockers_position_ck=positionbetween0and15'
    AND fields_checks = 'crm_privacy_action_fields_code_ck=field_coderegexp''^[a-za-z][a-za-z0-9._-]{0,127}$''|crm_privacy_action_fields_position_ck=positionbetween0and127'
    AND hold_checks = 'crm_legal_hold_lock_version_ck=lock_version>0|crm_legal_hold_placed_audit_nonblank_ck=char_length(trim(placed_audit_correlation_id))>0|crm_legal_hold_placed_by_nonblank_ck=char_length(trim(placed_by))>0|crm_legal_hold_release_consistency_ck=active=1andreleased_atisnullandreleased_byisnullandreleased_audit_correlation_idisnulloractive=0andreleased_atisnotnullandreleased_at>=placed_atandreleased_byisnotnullandreleased_audit_correlation_idisnotnull|crm_legal_hold_released_audit_nonblank_ck=released_audit_correlation_idisnullorchar_length(trim(released_audit_correlation_id))>0|crm_legal_hold_released_by_nonblank_ck=released_byisnullorchar_length(trim(released_by))>0'
    AND reviews_checks = 'crm_privacy_export_reviews_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_export_reviews_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_export_reviews_consumed_ck=consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at|crm_privacy_export_reviews_expiry_ck=expires_at>created_at|crm_privacy_export_reviews_family_hash_ck=family_hashregexp''^[0-9a-f]{64}$''|crm_privacy_export_reviews_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_export_reviews_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_export_reviews_subject_version_ck=subject_version>0|crm_privacy_export_reviews_token_hash_ck=token_hashregexp''^[0-9a-f]{64}$'''
  THEN 1 ELSE 0 END AS contract_ok
  FROM (
    SELECT
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name IN (
          'crm_party_privacy_actions', 'crm_party_privacy_action_blockers',
          'crm_party_privacy_action_fields', 'crm_party_legal_hold_state',
          'crm_party_privacy_export_reviews')) AS owned_table_count,
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name IN (
          'crm_party_privacy_actions', 'crm_party_privacy_action_blockers',
          'crm_party_privacy_action_fields', 'crm_party_legal_hold_state',
          'crm_party_privacy_export_reviews') AND UPPER(engine) = 'INNODB') AS transactional_table_count,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_actions') AS actions_columns,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_action_blockers') AS blockers_columns,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_action_fields') AS fields_columns,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_legal_hold_state') AS hold_columns,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews') AS reviews_columns,
      (SELECT SUM(
        (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'party_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'operation' AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'outcome' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_actions') AS actions_column_contract,
      (SELECT SUM(
        (column_name = 'action_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'position' AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'code' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
      ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_action_blockers') AS blockers_column_contract,
      (SELECT SUM(
        (column_name = 'action_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'position' AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'field_code' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
      ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_action_fields') AS fields_column_contract,
      (SELECT SUM(
        (column_name = 'party_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'active' AND data_type = 'tinyint' AND column_type = 'tinyint(1)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = '1')
        OR (column_name = 'lock_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '1')
        OR (column_name = 'placed_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'placed_by' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'placed_audit_correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'released_at' AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'released_by' AND column_type = 'varchar(120)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'released_audit_correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'YES' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
        OR (column_name = 'updated_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_legal_hold_state') AS hold_column_contract,
      (SELECT SUM(
        (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'token_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'party_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'family_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'expires_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'consumed_at' AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'crm_party_privacy_export_reviews') AS reviews_column_contract,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name) ORDER BY s.index_name, s.seq_in_index SEPARATOR '|') FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_actions') AS actions_indexes,
      (SELECT COUNT(*) FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_actions') AS actions_index_count,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name) ORDER BY s.index_name, s.seq_in_index SEPARATOR '|') FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_action_blockers') AS blockers_indexes,
      (SELECT COUNT(*) FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_action_blockers') AS blockers_index_count,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name) ORDER BY s.index_name, s.seq_in_index SEPARATOR '|') FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_action_fields') AS fields_indexes,
      (SELECT COUNT(*) FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_action_fields') AS fields_index_count,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name) ORDER BY s.index_name, s.seq_in_index SEPARATOR '|') FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_legal_hold_state') AS hold_indexes,
      (SELECT COUNT(*) FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_legal_hold_state') AS hold_index_count,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name) ORDER BY s.index_name, s.seq_in_index SEPARATOR '|') FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_export_reviews') AS reviews_indexes,
      (SELECT COUNT(*) FROM information_schema.statistics AS s WHERE s.table_schema = DATABASE() AND s.table_name = 'crm_party_privacy_export_reviews') AS reviews_index_count,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE() AND rc.table_name IN ('crm_party_privacy_actions', 'crm_party_privacy_action_blockers', 'crm_party_privacy_action_fields', 'crm_party_legal_hold_state', 'crm_party_privacy_export_reviews')) AS foreign_key_contract,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND ((table_name = 'crm_party_privacy_actions' AND column_name IN ('request_id', 'request_hash', 'audit_correlation_id')) OR (table_name = 'crm_party_legal_hold_state' AND column_name IN ('placed_audit_correlation_id', 'released_audit_correlation_id')) OR (table_name = 'crm_party_privacy_export_reviews' AND column_name IN ('token_hash', 'request_id', 'family_hash', 'audit_correlation_id'))) AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin') AS binary_identifier_contract,
      (SELECT COUNT(*)
         FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_type = 'CHECK'
          AND table_name IN ('crm_party_privacy_actions', 'crm_party_privacy_action_blockers', 'crm_party_privacy_action_fields', 'crm_party_legal_hold_state', 'crm_party_privacy_export_reviews')) AS check_count,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause) ORDER BY BINARY constraint_name SEPARATOR '|') FROM canonical_checks WHERE constraint_name LIKE 'crm_privacy_actions_%') AS actions_checks,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause) ORDER BY BINARY constraint_name SEPARATOR '|') FROM canonical_checks WHERE constraint_name LIKE 'crm_privacy_action_blockers_%') AS blockers_checks,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause) ORDER BY BINARY constraint_name SEPARATOR '|') FROM canonical_checks WHERE constraint_name LIKE 'crm_privacy_action_fields_%') AS fields_checks,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause) ORDER BY BINARY constraint_name SEPARATOR '|') FROM canonical_checks WHERE constraint_name LIKE 'crm_legal_hold_%') AS hold_checks,
      (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause) ORDER BY BINARY constraint_name SEPARATOR '|') FROM canonical_checks WHERE constraint_name LIKE 'crm_privacy_export_reviews_%') AS reviews_checks
  ) AS measured_contract
) AS evaluated_contract;
