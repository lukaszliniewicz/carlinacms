/* Exact post-apply contract for the new subject ordering column. */
WITH normalized_checks AS (
  SELECT
    tc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')
      AS normalized_clause
  FROM information_schema.table_constraints AS tc
  JOIN information_schema.check_constraints AS cc
    ON cc.constraint_schema = tc.constraint_schema
   AND cc.constraint_name = tc.constraint_name
  WHERE tc.constraint_schema = DATABASE()
    AND tc.table_name = 'consent_purpose_events'
    AND tc.constraint_type = 'CHECK'
), measured AS (
  SELECT
    (SELECT engine FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events') AS column_count,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'subject_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'purpose_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'action' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'document_localization_id' AND column_type = 'varchar(36)' AND is_nullable = 'YES'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'notice_document_code' AND column_type = 'varchar(128)' AND is_nullable = 'YES'
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'notice_version_label' AND column_type = 'varchar(64)' AND is_nullable = 'YES'
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'notice_locale' AND column_type = 'varchar(35)' AND is_nullable = 'YES'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'notice_content_hash' AND column_type = 'varchar(64)' AND is_nullable = 'YES'
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'channel_code' AND column_type = 'varchar(32)' AND is_nullable = 'NO'
        AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
      OR (column_name = 'request_id' AND column_type = 'varchar(128)' AND is_nullable = 'NO'
        AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
      OR (column_name = 'subject_sequence' AND data_type = 'bigint' AND column_type LIKE 'bigint%unsigned'
        AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'occurred_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO'
        AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events') AS column_contract,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events') AS index_count,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events' AND index_name = 'PRIMARY') AS primary_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events' AND index_name = 'consent_purpose_events_request_id_unique') AS request_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events' AND index_name = 'consent_purpose_events_subject_sequence_unique') AS sequence_index,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events' AND index_name = 'consent_purpose_events_subject_purpose_idx') AS subject_purpose_index,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_purpose_events' AND constraint_type = 'CHECK') AS check_count,
    (SELECT COUNT(DISTINCT constraint_name) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_purpose_events' AND constraint_type = 'CHECK'
        AND constraint_name IN (
          'consent_purpose_events_action_ck',
          'consent_purpose_events_channel_nonblank_ck',
          'consent_purpose_events_subject_sequence_ck',
          'consent_purpose_events_notice_tuple_ck',
          'consent_purpose_events_grant_notice_ck',
          'consent_purpose_events_notice_hash_ck'
        )) AS named_check_count,
    (SELECT COUNT(*) FROM normalized_checks
      WHERE constraint_name = 'consent_purpose_events_subject_sequence_ck'
        AND REPLACE(REPLACE(normalized_clause, '(', ''), ')', '') = 'subject_sequence>=1') AS sequence_check_count,
    (SELECT COUNT(*) FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_purpose_events') AS foreign_key_count
)
SELECT
  CASE WHEN UPPER(table_engine) = 'INNODB'
    AND column_count = 14 AND column_contract = 14
    AND index_count = 6
    AND primary_index = '0:id'
    AND request_index = '0:request_id'
    AND sequence_index = '0:subject_id,0:subject_sequence'
    AND subject_purpose_index = '1:subject_id,1:purpose_id,1:occurred_at,1:id'
    AND check_count = 6 AND named_check_count = 6 AND sequence_check_count = 1
    AND foreign_key_count = 3
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
    AND column_count = 14 AND column_contract = 14
    AND index_count = 6
    AND primary_index = '0:id'
    AND request_index = '0:request_id'
    AND sequence_index = '0:subject_id,0:subject_sequence'
    AND subject_purpose_index = '1:subject_id,1:purpose_id,1:occurred_at,1:id'
    AND check_count = 6 AND named_check_count = 6 AND sequence_check_count = 1
    AND foreign_key_count = 3
  THEN 'ready' ELSE 'Consent 0004 purpose-event subject ordering contract is incomplete or weakened.' END AS message,
  table_engine, column_count, column_contract, index_count, check_count,
  named_check_count, sequence_check_count, foreign_key_count
FROM measured;
