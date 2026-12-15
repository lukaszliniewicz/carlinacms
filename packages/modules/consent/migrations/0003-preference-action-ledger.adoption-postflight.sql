/* Existing site-history adoption must match 0003's owned preference ledger exactly. */
WITH normalized_checks AS (
  SELECT cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')
      AS normalized_clause
  FROM information_schema.check_constraints AS cc
  JOIN information_schema.table_constraints AS tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE() AND tc.table_name = 'consent_preference_actions'
), measured AS (
  SELECT
    (SELECT engine FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS column_count,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'handoff_proof_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO'
        AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO'
        AND column_default IS NULL AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin')
      OR (column_name = 'request_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO'
        AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'subject_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name IN ('protocol_id', 'correlation_id') AND column_type = 'varchar(120)'
        AND is_nullable = 'NO' AND column_default IS NULL
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'policy_version' AND column_type = 'varchar(64)' AND is_nullable = 'NO'
        AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'locale' AND column_type = 'varchar(35)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'channel_code' AND column_type = 'varchar(32)' AND is_nullable = 'NO'
        AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'occurred_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO'
        AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS column_contract,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS index_count,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'PRIMARY') AS primary_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'consent_preference_actions_handoff_proof_unique') AS handoff_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'consent_preference_actions_request_id_unique') AS request_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'consent_preference_actions_subject_occurred_idx') AS subject_index,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND constraint_type = 'CHECK') AS check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND constraint_type = 'CHECK' AND constraint_name IN (
          'consent_preference_actions_request_nonblank_ck',
          'consent_preference_actions_handoff_proof_ck',
          'consent_preference_actions_request_hash_ck',
          'consent_preference_actions_protocol_ck',
          'consent_preference_actions_correlation_ck',
          'consent_preference_actions_policy_nonblank_ck',
          'consent_preference_actions_channel_nonblank_ck'
        )) AS named_check_count,
    (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
      ORDER BY BINARY constraint_name SEPARATOR '|') FROM normalized_checks) AS check_clause_contract,
    (SELECT COUNT(*) FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_subject_fk'
        AND referenced_table_name = 'consent_subjects'
        AND update_rule = 'RESTRICT' AND delete_rule = 'RESTRICT') AS subject_fk_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND referenced_table_name LIKE 'crm\\_%') AS crm_foreign_key_count,
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events'
        AND column_name = 'occurred_at' AND column_type = 'datetime(6)'
        AND is_nullable = 'NO' AND column_default IS NULL) AS purpose_event_timestamp_contract
)
SELECT CASE WHEN UPPER(table_engine) = 'INNODB'
  AND column_count = 12 AND column_contract = 12 AND index_count = 4
  AND primary_index = '0:id' AND handoff_index = '0:handoff_proof_id'
  AND request_index = '0:request_id'
  AND subject_index = '1:subject_id,1:occurred_at,1:id'
  AND check_count = 7 AND named_check_count = 7
  AND check_clause_contract IN (
    'consent_preference_actions_channel_nonblank_ck=char_length(trim(channel_code))>0|consent_preference_actions_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|consent_preference_actions_handoff_proof_ck=handoff_proof_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''|consent_preference_actions_policy_nonblank_ck=char_length(trim(policy_version))>0|consent_preference_actions_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|consent_preference_actions_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|consent_preference_actions_request_nonblank_ck=char_length(trim(request_id))>0',
    'consent_preference_actions_channel_nonblank_ck=(char_length(trim(channel_code))>0)|consent_preference_actions_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|consent_preference_actions_handoff_proof_ck=regexp_like(handoff_proof_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')|consent_preference_actions_policy_nonblank_ck=(char_length(trim(policy_version))>0)|consent_preference_actions_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|consent_preference_actions_request_hash_ck=regexp_like(request_hash,''^[0-9a-f]{64}$'')|consent_preference_actions_request_nonblank_ck=(char_length(trim(request_id))>0)'
  )
  AND subject_fk_count = 1 AND crm_foreign_key_count = 0
  AND purpose_event_timestamp_contract = 1
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
    AND column_count = 12 AND column_contract = 12 AND index_count = 4
    AND primary_index = '0:id' AND handoff_index = '0:handoff_proof_id'
    AND request_index = '0:request_id'
    AND subject_index = '1:subject_id,1:occurred_at,1:id'
    AND check_count = 7 AND named_check_count = 7
    AND check_clause_contract IN (
      'consent_preference_actions_channel_nonblank_ck=char_length(trim(channel_code))>0|consent_preference_actions_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|consent_preference_actions_handoff_proof_ck=handoff_proof_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''|consent_preference_actions_policy_nonblank_ck=char_length(trim(policy_version))>0|consent_preference_actions_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|consent_preference_actions_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|consent_preference_actions_request_nonblank_ck=char_length(trim(request_id))>0',
      'consent_preference_actions_channel_nonblank_ck=(char_length(trim(channel_code))>0)|consent_preference_actions_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|consent_preference_actions_handoff_proof_ck=regexp_like(handoff_proof_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')|consent_preference_actions_policy_nonblank_ck=(char_length(trim(policy_version))>0)|consent_preference_actions_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|consent_preference_actions_request_hash_ck=regexp_like(request_hash,''^[0-9a-f]{64}$'')|consent_preference_actions_request_nonblank_ck=(char_length(trim(request_id))>0)'
    )
    AND subject_fk_count = 1 AND crm_foreign_key_count = 0
    AND purpose_event_timestamp_contract = 1
    THEN 'ready' ELSE 'Consent 0003 adoption requires the exact preference ledger contract.' END AS message,
  table_engine, column_count, column_contract, index_count, check_count,
  named_check_count, check_clause_contract, subject_fk_count, crm_foreign_key_count,
  purpose_event_timestamp_contract
FROM measured;
