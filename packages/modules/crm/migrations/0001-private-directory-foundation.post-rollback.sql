SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
  ELSE 'One or more rolled-back CRM directory tables remain.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'crm_parties',
    'crm_party_names',
    'crm_contact_points',
    'crm_addresses',
    'crm_party_addresses',
    'crm_party_relationships',
    'crm_tags',
    'crm_party_tags',
    'crm_interactions',
    'crm_party_sources'
  );
