SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
       ELSE 'Consent 0001 rollback left one or more owned tables behind.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'consent_documents',
    'consent_document_versions',
    'consent_document_localizations',
    'consent_purposes',
    'consent_subjects',
    'consent_document_receipts',
    'consent_purpose_events',
    'consent_privacy_actions',
    'consent_privacy_action_blockers',
    'consent_legal_hold_states'
  );
