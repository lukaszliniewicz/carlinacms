SELECT
  contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'crm_interactions.request_id must be a nullable utf8mb4 binary-collated VARCHAR(128) with the exact globally unique request-id index.'
  END AS message
FROM (
  SELECT CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_interactions'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'request_id') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'request_id'
            AND LOWER(column_type) = 'varchar(128)'
            AND is_nullable = 'YES'
            AND character_set_name = 'utf8mb4'
            AND collation_name = 'utf8mb4_bin'
            AND COALESCE(
              UPPER(REPLACE(column_default, '''', '')),
              'NULL'
            ) = 'NULL') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = 1
    AND (SELECT GROUP_CONCAT(
             CONCAT(non_unique, ':', column_name)
             ORDER BY seq_in_index SEPARATOR ',')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = '0:request_id'
  THEN 1 ELSE 0 END AS contract_ok
) AS interaction_request_id_contract;
