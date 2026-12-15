SELECT
  CASE WHEN (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
      AND column_name = 'request_id' AND column_type = 'varchar(128)'
      AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin'
      AND is_nullable = 'NO' AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_nonblank_ck') = 1
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions'
      AND column_name = 'request_id' AND column_type = 'varchar(128)'
      AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin'
      AND is_nullable = 'NO' AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE() AND table_name = 'consent_preference_actions'
        AND constraint_name = 'consent_preference_actions_request_nonblank_ck') = 1
  THEN 'ready' ELSE 'Consent 0005 rollback did not restore the pre-migration request-id shape.' END AS message;
