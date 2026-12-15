/*
 * Consent 0005 removes public retry identities from durable evidence. The old
 * column shape is required so a partial or already-adopted attempt is rejected
 * rather than guessed at.
 */
SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND column_name = 'request_id'
        AND column_type = 'varchar(128)'
        AND character_set_name = 'utf8mb4'
        AND collation_name = 'utf8mb4_bin'
        AND is_nullable = 'NO'
        AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_nonblank_ck') = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_id_uuid_ck') = 0
    AND (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'consent_preference_actions_protocol_correlation_unique') = 0
    AND (SELECT COUNT(*) FROM (
      SELECT protocol_id, correlation_id
      FROM consent_preference_actions
      GROUP BY protocol_id, correlation_id
      HAVING COUNT(*) > 1
    ) AS duplicate_correlations) = 0
    AND (SELECT COUNT(*) FROM consent_preference_actions) = 0
    AND (SELECT COUNT(*) FROM consent_purpose_events) = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND column_name = 'request_id'
        AND column_type = 'varchar(128)'
        AND character_set_name = 'utf8mb4'
        AND collation_name = 'utf8mb4_bin'
        AND is_nullable = 'NO'
        AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_nonblank_ck') = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_id_uuid_ck') = 0
    AND (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND index_name = 'consent_preference_actions_protocol_correlation_unique') = 0
    AND (SELECT COUNT(*) FROM (
      SELECT protocol_id, correlation_id
      FROM consent_preference_actions
      GROUP BY protocol_id, correlation_id
      HAVING COUNT(*) > 1
    ) AS duplicate_correlations) = 0
    AND (SELECT COUNT(*) FROM consent_preference_actions) = 0
    AND (SELECT COUNT(*) FROM consent_purpose_events) = 0
  THEN 'ready' ELSE 'Consent 0005 requires the exact pre-0005 contract and an empty preference/evidence ledger; non-empty installations need audited remediation.' END AS message;
