SELECT
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_interactions'
        AND column_name = 'request_id') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_interactions'
        AND column_name = 'request_id') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = 0
  THEN 'ready'
  ELSE 'The CRM request_id column or its unique index remains after rollback.'
  END AS message;
