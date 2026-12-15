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
    AND tc.table_name IN ('crm_parties', 'crm_party_merge_redirects', 'crm_party_merge_reviews')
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
  CASE WHEN contract_ok = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
       ELSE 'CRM 0004 requires the exact CRM 0003 merge/origin contract and no existing privacy tables; partial or incompatible privacy tables are rejected.'
  END AS message
FROM (
  SELECT CASE WHEN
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
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name IN ('crm_party_merge_redirects', 'crm_party_merge_reviews')
            AND UPPER(engine) = 'INNODB') = 2
    AND (SELECT GROUP_CONCAT(
             CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':',
                    LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
           ORDER BY ordinal_position SEPARATOR '|')
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_party_merge_redirects')
      = 'id:varchar(36):NO:null|loser_party_id:varchar(36):NO:null|survivor_party_id:varchar(36):NO:null|request_id:varchar(128):NO:null|loser_commitment_version:int:NO:null|survivor_commitment_version:int:NO:null|plan_hash:varchar(64):NO:null|actor_id:varchar(120):NO:null|audit_correlation_id:varchar(128):NO:null|merged_at:datetime:NO:current_timestamp'
    AND (SELECT GROUP_CONCAT(
             CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':',
                    LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
           ORDER BY ordinal_position SEPARATOR '|')
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_party_merge_reviews')
      = 'id:varchar(36):NO:null|token_hash:varchar(64):NO:null|request_id:varchar(128):NO:null|loser_party_id:varchar(36):NO:null|survivor_party_id:varchar(36):NO:null|loser_commitment_version:int:NO:null|survivor_commitment_version:int:NO:null|plan_hash:varchar(64):NO:null|actor_id:varchar(120):NO:null|expires_at:datetime:NO:null|consumed_at:datetime:YES:null|created_at:datetime:NO:current_timestamp'
    AND (SELECT GROUP_CONCAT(
             CONCAT(column_name, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':',
                    LOWER(REPLACE(REPLACE(COALESCE(column_default, 'NULL'), '''', ''), '()', '')))
           ORDER BY ordinal_position SEPARATOR '|')
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND column_name = 'origin_party_id') = 'origin_party_id:varchar(36):YES:null'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_interactions'
            AND index_name = 'crm_interactions_origin_party_idx') = '1:origin_party_id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY index_name, seq_in_index SEPARATOR '|')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_party_merge_redirects'
            AND index_name <> 'PRIMARY')
      = '0:loser_party_id|1:merged_at|1:id|0:request_id|1:survivor_party_id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY index_name, seq_in_index SEPARATOR '|')
           FROM information_schema.statistics
          WHERE table_schema = DATABASE()
            AND table_name = 'crm_party_merge_reviews'
            AND index_name <> 'PRIMARY')
      = '1:created_at|1:id|1:expires_at|1:consumed_at|1:loser_party_id|0:request_id|1:survivor_party_id|0:token_hash'
    AND (SELECT GROUP_CONCAT(
             CONCAT(rc.constraint_name, ':', kcu.table_name, '.', kcu.column_name, '>',
                    kcu.referenced_table_name, '.', kcu.referenced_column_name, ':',
                    rc.delete_rule, ':', rc.update_rule)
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
            ))
      = 'crm_interactions_origin_party_fk:crm_interactions.origin_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_redirects_loser_fk:crm_party_merge_redirects.loser_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_redirects_survivor_fk:crm_party_merge_redirects.survivor_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_reviews_loser_fk:crm_party_merge_reviews.loser_party_id>crm_parties.id:RESTRICT:RESTRICT|crm_party_merge_reviews_survivor_fk:crm_party_merge_reviews.survivor_party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND (SELECT COUNT(*)
           FROM information_schema.columns
          WHERE table_schema = DATABASE()
            AND ((table_name = 'crm_party_merge_redirects' AND column_name IN ('request_id', 'plan_hash', 'audit_correlation_id'))
              OR (table_name = 'crm_party_merge_reviews' AND column_name IN ('token_hash', 'request_id', 'plan_hash')))
            AND character_set_name = 'utf8mb4'
            AND collation_name = 'utf8mb4_bin') = 6
    AND (SELECT COUNT(*)
           FROM normalized_checks
          WHERE (constraint_name = 'crm_parties_state_ck'
                 AND normalized_clause = 'statein(''active'',''restricted'',''anonymized'',''merged'')')
             OR (constraint_name = 'crm_party_merge_redirects_distinct_parties_ck'
                 AND normalized_clause = 'loser_party_id<>survivor_party_id')
             OR (constraint_name = 'crm_party_merge_reviews_distinct_parties_ck'
                 AND normalized_clause = 'loser_party_id<>survivor_party_id')) = 3
    AND (SELECT COUNT(*)
           FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name IN (
              'crm_party_privacy_actions',
              'crm_party_privacy_action_blockers',
              'crm_party_privacy_action_fields',
              'crm_party_legal_hold_state',
              'crm_party_privacy_export_reviews'
            )) = 0
  THEN 1 ELSE 0 END AS contract_ok
) AS evaluated_contract;
