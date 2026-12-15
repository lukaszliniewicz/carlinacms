SELECT
  CASE WHEN (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') = 0
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events'
        AND column_name = 'occurred_at' AND column_type = 'datetime'
        AND is_nullable = 'NO' AND column_default IS NULL) = 1
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = 'consent_preference_actions') = 0
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'consent_purpose_events'
        AND column_name = 'occurred_at' AND column_type = 'datetime'
        AND is_nullable = 'NO' AND column_default IS NULL) = 1
  THEN 'ready' ELSE 'Consent 0003 rollback left the preference ledger or timestamp precision behind.' END AS message;
