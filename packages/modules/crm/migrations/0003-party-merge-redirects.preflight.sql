WITH raw_checks AS (
  SELECT
    tc.constraint_name,
    LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS compact_clause
  FROM information_schema.table_constraints AS tc
  JOIN information_schema.check_constraints AS cc
    ON cc.constraint_schema = tc.constraint_schema
   AND cc.constraint_name = tc.constraint_name
  WHERE tc.constraint_schema = DATABASE()
    AND tc.constraint_type = 'CHECK'
    AND tc.table_name = 'crm_parties'
), normalized_checks AS (
  SELECT
    constraint_name,
    CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
      THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
      ELSE compact_clause
    END AS normalized_clause
  FROM raw_checks
)
SELECT
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_parties'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'request_id'
            AND LOWER(column_type) = 'varchar(128)'
            AND is_nullable = 'YES'
            AND character_set_name = 'utf8mb4'
            AND collation_name = 'utf8mb4_bin') = 1
    AND (SELECT GROUP_CONCAT(
             CONCAT(non_unique, ':', column_name)
             ORDER BY seq_in_index SEPARATOR ',')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = '0:request_id'
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'origin_party_id') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_origin_party_idx') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name IN (
              'crm_party_merge_redirects',
              'crm_party_merge_reviews'
            )) = 0
    AND (SELECT COUNT(*)
           FROM normalized_checks
          WHERE constraint_name = 'crm_parties_state_ck'
            AND normalized_clause = 'statein(''active'',''restricted'',''anonymized'')') = 1
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*)
       FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'crm_parties'
        AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'request_id'
            AND LOWER(column_type) = 'varchar(128)'
            AND is_nullable = 'YES'
            AND character_set_name = 'utf8mb4'
            AND collation_name = 'utf8mb4_bin') = 1
    AND (SELECT GROUP_CONCAT(
             CONCAT(non_unique, ':', column_name)
             ORDER BY seq_in_index SEPARATOR ',')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_request_id_unique') = '0:request_id'
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'origin_party_id') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_origin_party_idx') = 0
    AND (SELECT COUNT(*)
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name IN (
              'crm_party_merge_redirects',
              'crm_party_merge_reviews'
            )) = 0
    AND (SELECT COUNT(*)
           FROM normalized_checks
          WHERE constraint_name = 'crm_parties_state_ck'
            AND normalized_clause = 'statein(''active'',''restricted'',''anonymized'')') = 1
  THEN 'ready'
  ELSE 'CRM 0003 requires the v2 directory/timeline shape, the old party-state check, and no existing merge tables or origin-party column.'
  END AS message;
