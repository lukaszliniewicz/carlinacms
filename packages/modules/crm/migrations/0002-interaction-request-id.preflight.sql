SELECT
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_interactions'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'id') = 1
    AND (SELECT COUNT(*)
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
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_interactions'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'id') = 1
    AND (SELECT COUNT(*)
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
  ELSE 'crm_interactions must be the transactional CRM timeline table without a request_id column or request-id index before this migration.'
  END AS message;
