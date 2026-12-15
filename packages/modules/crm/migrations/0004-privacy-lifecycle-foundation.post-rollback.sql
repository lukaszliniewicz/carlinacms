SELECT
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name IN (
          'crm_party_privacy_actions',
          'crm_party_privacy_action_blockers',
          'crm_party_privacy_action_fields',
          'crm_party_legal_hold_state',
          'crm_party_privacy_export_reviews'
        )) = 0
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name IN (
              'crm_party_privacy_actions',
              'crm_party_privacy_action_blockers',
              'crm_party_privacy_action_fields',
              'crm_party_legal_hold_state',
              'crm_party_privacy_export_reviews'
            )) = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name IN (
          'crm_party_privacy_actions',
          'crm_party_privacy_action_blockers',
          'crm_party_privacy_action_fields',
          'crm_party_legal_hold_state',
          'crm_party_privacy_export_reviews'
        )) = 0
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name IN (
              'crm_party_privacy_actions',
              'crm_party_privacy_action_blockers',
              'crm_party_privacy_action_fields',
              'crm_party_legal_hold_state',
              'crm_party_privacy_export_reviews'
            )) = 0
  THEN 'ready'
  ELSE 'CRM 0004 privacy tables or their columns remain after rollback.'
  END AS message;
