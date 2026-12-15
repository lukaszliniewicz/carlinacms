WITH normalized_checks AS (
  SELECT cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '') AS clause
  FROM information_schema.check_constraints cc
  JOIN information_schema.table_constraints tc
    ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE() AND tc.table_name = 'consent_preference_actions'
), measured AS (
  SELECT
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS column_count,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'handoff_proof_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'request_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'request_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'subject_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name IN ('protocol_id', 'correlation_id') AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'policy_version' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'locale' AND column_type = 'varchar(35)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'channel_code' AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'occurred_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS column_contract,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') AS index_count,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions' AND index_name = 'PRIMARY') AS primary_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions' AND index_name = 'consent_preference_actions_handoff_proof_unique') AS handoff_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions' AND index_name = 'consent_preference_actions_request_id_unique') AS request_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions' AND index_name = 'consent_preference_actions_protocol_correlation_unique') AS correlation_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions' AND index_name = 'consent_preference_actions_subject_occurred_idx') AS subject_index,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions' AND constraint_type = 'CHECK') AS check_count,
    (SELECT SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(clause, 256))
      ORDER BY BINARY constraint_name SEPARATOR '|'), 256) FROM normalized_checks) AS check_fingerprint,
    (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions' AND constraint_name = 'consent_preference_actions_subject_fk' AND referenced_table_name = 'consent_subjects' AND update_rule = 'RESTRICT' AND delete_rule = 'RESTRICT') AS subject_fk_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions' AND referenced_table_name LIKE 'crm\\_%') AS crm_foreign_key_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events' AND column_name = 'occurred_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL) AS purpose_event_timestamp_contract
)
SELECT CASE WHEN UPPER(table_engine) = 'INNODB' AND column_count = 12 AND column_contract = 12
  AND index_count = 5 AND primary_index = '0:id' AND handoff_index = '0:handoff_proof_id'
  AND request_index = '0:request_id' AND correlation_index = '0:protocol_id,0:correlation_id'
  AND subject_index = '1:subject_id,1:occurred_at,1:id' AND check_count = 7
  AND check_fingerprint IN ('5e68849221fac7b499ef05c52d54c2e4d9253ef1135522aec26e1df779e60df5', '26d0bf3dcfdbfe6d173f9d497fc67f4adcd838152e7c5394632a677ad8ebcb5d')
  AND subject_fk_count = 1 AND crm_foreign_key_count = 0 AND purpose_event_timestamp_contract = 1
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB' AND column_count = 12 AND column_contract = 12
  AND index_count = 5 AND primary_index = '0:id' AND handoff_index = '0:handoff_proof_id'
  AND request_index = '0:request_id' AND correlation_index = '0:protocol_id,0:correlation_id'
  AND subject_index = '1:subject_id,1:occurred_at,1:id' AND check_count = 7
  AND check_fingerprint IN ('5e68849221fac7b499ef05c52d54c2e4d9253ef1135522aec26e1df779e60df5', '26d0bf3dcfdbfe6d173f9d497fc67f4adcd838152e7c5394632a677ad8ebcb5d')
  AND subject_fk_count = 1 AND crm_foreign_key_count = 0 AND purpose_event_timestamp_contract = 1
  THEN 'ready' ELSE 'Consent 0005 private identity contract is incomplete or weakened.' END AS message,
  table_engine, column_count, column_contract, index_count, primary_index, handoff_index,
  request_index, correlation_index, subject_index, check_count, check_fingerprint,
  subject_fk_count, crm_foreign_key_count, purpose_event_timestamp_contract
FROM measured;
