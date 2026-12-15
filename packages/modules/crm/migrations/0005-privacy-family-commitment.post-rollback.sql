SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_party_privacy_actions'
        AND column_name = 'family_commitment') = 0
    AND (SELECT COUNT(*) FROM information_schema.check_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name = 'crm_privacy_actions_family_commitment_ck') = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_party_privacy_actions'
        AND column_name = 'family_commitment') = 0
    AND (SELECT COUNT(*) FROM information_schema.check_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name = 'crm_privacy_actions_family_commitment_ck') = 0
  THEN 'ready'
  ELSE 'CRM 0005 family commitment column or check remains after rollback.'
  END AS message;
