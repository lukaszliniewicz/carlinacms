SELECT
  contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM party merge redirects/reviews, origin-party provenance, exact binary identifiers, keys, checks, foreign keys, or transactional engines are incomplete.'
  END AS message
FROM (
  SELECT CASE WHEN
    owned_table_count = 2
    AND transactional_table_count = 2
    AND redirects_columns = 'id:varchar(36):NO:null|loser_party_id:varchar(36):NO:null|survivor_party_id:varchar(36):NO:null|request_id:varchar(128):NO:null|loser_commitment_version:int:NO:null|survivor_commitment_version:int:NO:null|plan_hash:varchar(64):NO:null|actor_id:varchar(120):NO:null|audit_correlation_id:varchar(128):NO:null|merged_at:datetime:NO:current_timestamp'
    AND reviews_columns = 'id:varchar(36):NO:null|token_hash:varchar(64):NO:null|request_id:varchar(128):NO:null|loser_party_id:varchar(36):NO:null|survivor_party_id:varchar(36):NO:null|loser_commitment_version:int:NO:null|survivor_commitment_version:int:NO:null|plan_hash:varchar(64):NO:null|actor_id:varchar(120):NO:null|expires_at:datetime:NO:null|consumed_at:datetime:YES:null|created_at:datetime:NO:current_timestamp'
    AND origin_column = 'origin_party_id:varchar(36):YES:null'
    AND primary_contract = 2
    AND redirect_index_count = 4
    AND review_index_count = 6
    AND origin_index_contract = '1:origin_party_id'
    AND redirect_index_contract = '0:loser_party_id|1:merged_at|1:id|0:request_id|1:survivor_party_id'
    AND review_index_contract = '1:created_at|1:id|1:expires_at|1:consumed_at|1:loser_party_id|0:request_id|1:survivor_party_id|0:token_hash'
    AND foreign_key_contract = 'crm_interactions_origin_party_fk:crm_interactions.origin_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_redirects_loser_fk:crm_party_merge_redirects.loser_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_redirects_survivor_fk:crm_party_merge_redirects.survivor_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_reviews_loser_fk:crm_party_merge_reviews.loser_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_reviews_survivor_fk:crm_party_merge_reviews.survivor_party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND binary_identifier_contract = 6
    AND check_contract = 3
  THEN 1 ELSE 0 END AS contract_ok
  FROM (
    SELECT
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN ('crm_party_merge_redirects', 'crm_party_merge_reviews')) AS owned_table_count,
      (SELECT COUNT(*)
         FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN ('crm_party_merge_redirects', 'crm_party_merge_reviews')
          AND UPPER(engine) = 'INNODB') AS transactional_table_count,
      (SELECT GROUP_CONCAT(
          CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
          ORDER BY ordinal_position SEPARATOR '|')
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_redirects') AS redirects_columns,
      (SELECT GROUP_CONCAT(
          CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
          ORDER BY ordinal_position SEPARATOR '|')
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_reviews') AS reviews_columns,
      (SELECT GROUP_CONCAT(
          CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
          ORDER BY ordinal_position SEPARATOR '|')
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_interactions'
          AND column_name = 'origin_party_id') AS origin_column,
      (SELECT COUNT(*)
         FROM (
           SELECT table_name, index_name
             FROM information_schema.statistics
            WHERE table_schema = DATABASE()
              AND index_name = 'PRIMARY'
              AND table_name IN ('crm_party_merge_redirects', 'crm_party_merge_reviews')
            GROUP BY table_name, index_name
           HAVING GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') = '0:id'
         ) AS primary_indexes) AS primary_contract,
      (SELECT COUNT(DISTINCT index_name)
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_redirects'
          AND index_name <> 'PRIMARY'
          AND index_name IN (
            'crm_party_merge_redirects_loser_unique',
            'crm_party_merge_redirects_merged_idx',
            'crm_party_merge_redirects_survivor_idx',
            'crm_party_merge_redirects_request_id_unique'
          )) AS redirect_index_count,
      (SELECT COUNT(DISTINCT index_name)
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_reviews'
          AND index_name <> 'PRIMARY'
          AND index_name IN (
            'crm_party_merge_reviews_token_hash_unique',
            'crm_party_merge_reviews_request_id_unique',
            'crm_party_merge_reviews_expiry_idx',
            'crm_party_merge_reviews_created_idx',
            'crm_party_merge_reviews_loser_idx',
            'crm_party_merge_reviews_survivor_idx'
          )) AS review_index_count,
      (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_interactions'
          AND index_name = 'crm_interactions_origin_party_idx') AS origin_index_contract,
      (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY index_name, seq_in_index SEPARATOR '|')
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_redirects'
          AND index_name <> 'PRIMARY') AS redirect_index_contract,
      (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY index_name, seq_in_index SEPARATOR '|')
         FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = 'crm_party_merge_reviews'
          AND index_name <> 'PRIMARY') AS review_index_contract,
      (SELECT GROUP_CONCAT(
          CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.constraint_name IN (
            'crm_interactions_origin_party_fk',
            'crm_party_merge_redirects_loser_fk',
            'crm_party_merge_redirects_survivor_fk',
            'crm_party_merge_reviews_loser_fk',
            'crm_party_merge_reviews_survivor_fk'
          )) AS foreign_key_contract,
      (SELECT COUNT(*)
         FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND (
            (table_name = 'crm_party_merge_redirects' AND column_name IN ('request_id', 'plan_hash', 'audit_correlation_id'))
            OR (table_name = 'crm_party_merge_reviews' AND column_name IN ('token_hash', 'request_id', 'plan_hash'))
          )
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS binary_identifier_contract,
      (SELECT COUNT(*)
         FROM (
           SELECT
             constraint_name,
             CASE
               WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
               THEN LOWER(SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2))
               ELSE LOWER(compact_clause)
             END AS normalized_clause
           FROM (
             SELECT
               tc.constraint_name,
               REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, '`', ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '') AS compact_clause
             FROM information_schema.table_constraints AS tc
           JOIN information_schema.check_constraints AS cc
             ON cc.constraint_schema = tc.constraint_schema
            AND cc.constraint_name = tc.constraint_name
          WHERE tc.constraint_schema = DATABASE()
            AND tc.constraint_name IN (
                'crm_parties_state_ck',
                'crm_party_merge_redirects_distinct_parties_ck',
                'crm_party_merge_reviews_distinct_parties_ck'
              )
           ) AS compact_checks
         ) AS normalized_checks
        WHERE (constraint_name = 'crm_parties_state_ck' AND normalized_clause = 'statein(''active'',''restricted'',''anonymized'',''merged'')')
           OR (constraint_name = 'crm_party_merge_redirects_distinct_parties_ck' AND normalized_clause = 'loser_party_id<>survivor_party_id')
           OR (constraint_name = 'crm_party_merge_reviews_distinct_parties_ck' AND normalized_clause = 'loser_party_id<>survivor_party_id')) AS check_contract
  ) AS evaluated_contract
) AS merge_contract;
