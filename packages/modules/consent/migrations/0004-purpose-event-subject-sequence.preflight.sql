/*
 * Consent 0004 is an additive ordering repair for the 0003 event ledger.
 * Refuse partial or already-mutated attempts; the executor must not guess
 * whether an existing subject_sequence can safely be adopted.
 */
SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND column_name = 'occurred_at'
        AND column_type = 'datetime(6)'
        AND is_nullable = 'NO'
        AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND column_name = 'subject_sequence') = 0
    AND (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND index_name = 'consent_purpose_events_subject_sequence_unique') = 0
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND constraint_name = 'consent_purpose_events_subject_sequence_ck') = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND column_name = 'occurred_at'
        AND column_type = 'datetime(6)'
        AND is_nullable = 'NO'
        AND column_default IS NULL) = 1
    AND (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND column_name = 'subject_sequence') = 0
    AND (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND index_name = 'consent_purpose_events_subject_sequence_unique') = 0
    AND (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'consent_purpose_events'
        AND constraint_name = 'consent_purpose_events_subject_sequence_ck') = 0
  THEN 'ready'
  ELSE 'Consent 0004 requires the exact 0003 purpose-event timestamp contract and no partial subject-sequence attempt.' END AS message;
