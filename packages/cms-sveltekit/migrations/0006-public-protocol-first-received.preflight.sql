SET SESSION group_concat_max_len = 1048576;

SELECT
  CASE WHEN
    UPPER(rate_engine) = 'INNODB'
    AND UPPER(claim_engine) = 'INNODB'
    AND UPPER(audit_engine) = 'INNODB'
    AND rate_column_count = 9 AND claim_column_count = 16 AND claim_received_column_count = 0 AND audit_column_count = 6
    AND rate_column_contract = 9 AND claim_column_contract = 16 AND audit_column_contract = 6
    AND rate_check_count = 5 AND claim_check_count = 10 AND audit_check_count = 3
    AND rate_total_check_count = 5 AND claim_total_check_count = 10 + (response_check = 'json_valid(response)') AND audit_total_check_count = 3 + (facts_check = 'json_valid(facts)')
    AND rate_check_clauses IN (
      'public_protocol_rate_limit_count_ck=request_count>=0|public_protocol_rate_limit_lock_ck=lock_version>=1|public_protocol_rate_limit_partition_ck=partition_hashregexp''^[0-9a-f]{64}$''|public_protocol_rate_limit_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|public_protocol_rate_limit_window_ck=window_expires_at>window_started_at',
      'public_protocol_rate_limit_count_ck=(request_count>=0)|public_protocol_rate_limit_lock_ck=(lock_version>=1)|public_protocol_rate_limit_partition_ck=regexp_like(partition_hash,''^[0-9a-f]{64}$'')|public_protocol_rate_limit_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|public_protocol_rate_limit_window_ck=(window_expires_at>window_started_at)'
    )
    AND claim_check_clauses IN (
      'public_protocol_idempotency_claim_ck=claim_token_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_expiry_ck=expires_at>claimed_at|public_protocol_idempotency_key_ck=key_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_lifecycle_ck=status=''claimed''andresponse_statusisnullandresponseisnullandcompleted_atisnullorstatus=''completed''andresponse_statusbetween200and499andresponseisnotnullandcompleted_atisnotnull|public_protocol_idempotency_lock_ck=lock_version>=1|public_protocol_idempotency_partition_ck=partition_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_payload_ck=payload_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_status_ck=statusin(''claimed'',''completed'')',
      'public_protocol_idempotency_claim_ck=regexp_like(claim_token_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_expiry_ck=(expires_at>claimed_at)|public_protocol_idempotency_key_ck=regexp_like(key_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_lifecycle_ck=(((status=''claimed'')and(response_statusisnull)and(responseisnull)and(completed_atisnull))or((status=''completed'')and(response_statusbetween200and499)and(responseisnotnull)and(completed_atisnotnull)))|public_protocol_idempotency_lock_ck=(lock_version>=1)|public_protocol_idempotency_partition_ck=regexp_like(partition_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_payload_ck=regexp_like(payload_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_status_ck=(statusin(''claimed'',''completed''))'
    )
    AND audit_check_clauses IN (
      'public_protocol_audit_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|public_protocol_audit_outcome_ck=outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'')|public_protocol_audit_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''',
      'public_protocol_audit_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|public_protocol_audit_outcome_ck=(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed''))|public_protocol_audit_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')'
    )
    AND response_check IN ('json_valid(response)', 'native-json')
    AND facts_check IN ('json_valid(facts)', 'native-json')
    AND rate_primary = '0:id'
    AND rate_key = '0:protocol_id,0:partition_hash'
    AND rate_expiry = '1:window_expires_at'
    AND claim_primary = '0:id'
    AND claim_key = '0:protocol_id,0:partition_hash,0:key_hash'
    AND claim_expiry = '1:expires_at'
    AND claim_token = '0:claim_token_hash'
    AND audit_primary = '0:id'
    AND audit_protocol = '1:protocol_id,1:created_at,1:id'
    AND audit_retention = '1:created_at,1:id'
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    UPPER(rate_engine) = 'INNODB'
    AND UPPER(claim_engine) = 'INNODB'
    AND UPPER(audit_engine) = 'INNODB'
    AND rate_column_count = 9 AND claim_column_count = 16 AND claim_received_column_count = 0 AND audit_column_count = 6
    AND rate_column_contract = 9 AND claim_column_contract = 16 AND audit_column_contract = 6
    AND rate_check_count = 5 AND claim_check_count = 10 AND audit_check_count = 3
    AND rate_total_check_count = 5 AND claim_total_check_count = 10 + (response_check = 'json_valid(response)') AND audit_total_check_count = 3 + (facts_check = 'json_valid(facts)')
    AND rate_check_clauses IN (
      'public_protocol_rate_limit_count_ck=request_count>=0|public_protocol_rate_limit_lock_ck=lock_version>=1|public_protocol_rate_limit_partition_ck=partition_hashregexp''^[0-9a-f]{64}$''|public_protocol_rate_limit_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|public_protocol_rate_limit_window_ck=window_expires_at>window_started_at',
      'public_protocol_rate_limit_count_ck=(request_count>=0)|public_protocol_rate_limit_lock_ck=(lock_version>=1)|public_protocol_rate_limit_partition_ck=regexp_like(partition_hash,''^[0-9a-f]{64}$'')|public_protocol_rate_limit_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|public_protocol_rate_limit_window_ck=(window_expires_at>window_started_at)'
    )
    AND claim_check_clauses IN (
      'public_protocol_idempotency_claim_ck=claim_token_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_expiry_ck=expires_at>claimed_at|public_protocol_idempotency_key_ck=key_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_lifecycle_ck=status=''claimed''andresponse_statusisnullandresponseisnullandcompleted_atisnullorstatus=''completed''andresponse_statusbetween200and499andresponseisnotnullandcompleted_atisnotnull|public_protocol_idempotency_lock_ck=lock_version>=1|public_protocol_idempotency_partition_ck=partition_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_payload_ck=payload_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_status_ck=statusin(''claimed'',''completed'')',
      'public_protocol_idempotency_claim_ck=regexp_like(claim_token_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_expiry_ck=(expires_at>claimed_at)|public_protocol_idempotency_key_ck=regexp_like(key_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_lifecycle_ck=(((status=''claimed'')and(response_statusisnull)and(responseisnull)and(completed_atisnull))or((status=''completed'')and(response_statusbetween200and499)and(responseisnotnull)and(completed_atisnotnull)))|public_protocol_idempotency_lock_ck=(lock_version>=1)|public_protocol_idempotency_partition_ck=regexp_like(partition_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_payload_ck=regexp_like(payload_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_status_ck=(statusin(''claimed'',''completed''))'
    )
    AND audit_check_clauses IN (
      'public_protocol_audit_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|public_protocol_audit_outcome_ck=outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'')|public_protocol_audit_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''',
      'public_protocol_audit_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|public_protocol_audit_outcome_ck=(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed''))|public_protocol_audit_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')'
    )
    AND response_check IN ('json_valid(response)', 'native-json')
    AND facts_check IN ('json_valid(facts)', 'native-json')
    AND rate_primary = '0:id'
    AND rate_key = '0:protocol_id,0:partition_hash'
    AND rate_expiry = '1:window_expires_at'
    AND claim_primary = '0:id'
    AND claim_key = '0:protocol_id,0:partition_hash,0:key_hash'
    AND claim_expiry = '1:expires_at'
    AND claim_token = '0:claim_token_hash'
    AND audit_primary = '0:id'
    AND audit_protocol = '1:protocol_id,1:created_at,1:id'
    AND audit_retention = '1:created_at,1:id'
  THEN 'ready' ELSE 'The public protocol infrastructure tables, exact columns, primary keys, or delivery indexes are incomplete.' END AS message
FROM (
  SELECT
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits') AS rate_engine,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_engine,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits') AS rate_column_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_column_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND column_name = 'received_at') AS claim_received_column_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_column_count,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'protocol_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'partition_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name IN ('window_started_at', 'window_expires_at') AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'request_count' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '0')
      OR (column_name = 'lock_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '1')
      OR (column_name IN ('created_at', 'updated_at') AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits') AS rate_column_contract,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'protocol_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name IN ('partition_hash', 'key_hash', 'payload_hash', 'claim_token_hash') AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'correlation_id' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'status' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = 'claimed')
      OR (column_name = 'response_status' AND data_type = 'int' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'response' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL' AND (
        data_type = 'json'
        OR (data_type = 'longtext' AND EXISTS (
          SELECT 1
          FROM information_schema.table_constraints AS response_tc
          JOIN information_schema.check_constraints AS response_cc
            ON response_cc.constraint_schema = response_tc.constraint_schema
            AND response_cc.constraint_name = response_tc.constraint_name
          WHERE response_tc.constraint_schema = DATABASE()
            AND response_tc.table_name = 'public_protocol_idempotency_claims'
            AND response_tc.constraint_type = 'CHECK'
            AND REPLACE(REPLACE(LOWER(response_cc.check_clause), '`', ''), ' ', '') = 'json_valid(response)'
        ))
      ))
      OR (column_name = 'claimed_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name IN ('completed_at') AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'expires_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'lock_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '1')
      OR (column_name IN ('created_at', 'updated_at') AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_column_contract,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name IN ('protocol_id', 'correlation_id') AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin')
      OR (column_name = 'outcome' AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'facts' AND is_nullable = 'NO' AND column_default IS NULL AND (
        data_type = 'json'
        OR (data_type = 'longtext' AND EXISTS (
          SELECT 1
          FROM information_schema.table_constraints AS facts_tc
          JOIN information_schema.check_constraints AS facts_cc
            ON facts_cc.constraint_schema = facts_tc.constraint_schema
            AND facts_cc.constraint_name = facts_tc.constraint_name
          WHERE facts_tc.constraint_schema = DATABASE()
            AND facts_tc.table_name = 'public_protocol_audit_events'
            AND facts_tc.constraint_type = 'CHECK'
            AND REPLACE(REPLACE(LOWER(facts_cc.check_clause), '`', ''), ' ', '') = 'json_valid(facts)'
        ))
      ))
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_column_contract,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'public_protocol_rate_limits'
        AND constraint_type = 'CHECK'
        AND constraint_name IN (
          'public_protocol_rate_limit_protocol_ck',
          'public_protocol_rate_limit_partition_ck',
          'public_protocol_rate_limit_window_ck',
          'public_protocol_rate_limit_count_ck',
          'public_protocol_rate_limit_lock_ck'
        )) AS rate_check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'public_protocol_idempotency_claims'
        AND constraint_type = 'CHECK'
        AND constraint_name IN (
          'public_protocol_idempotency_protocol_ck',
          'public_protocol_idempotency_correlation_ck',
          'public_protocol_idempotency_partition_ck',
          'public_protocol_idempotency_key_ck',
          'public_protocol_idempotency_payload_ck',
          'public_protocol_idempotency_claim_ck',
          'public_protocol_idempotency_status_ck',
          'public_protocol_idempotency_lifecycle_ck',
          'public_protocol_idempotency_expiry_ck',
          'public_protocol_idempotency_lock_ck'
        )) AS claim_check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints
      WHERE constraint_schema = DATABASE()
        AND table_name = 'public_protocol_audit_events'
        AND constraint_type = 'CHECK'
        AND constraint_name IN (
          'public_protocol_audit_protocol_ck',
          'public_protocol_audit_correlation_ck',
          'public_protocol_audit_outcome_ck'
        )) AS audit_check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND constraint_type = 'CHECK') AS rate_total_check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_type = 'CHECK') AS claim_total_check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND constraint_type = 'CHECK') AS audit_total_check_count,
    (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '')) ORDER BY BINARY constraint_name SEPARATOR '|')
      FROM information_schema.check_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name IN ('public_protocol_rate_limit_count_ck', 'public_protocol_rate_limit_lock_ck', 'public_protocol_rate_limit_partition_ck', 'public_protocol_rate_limit_protocol_ck', 'public_protocol_rate_limit_window_ck')) AS rate_check_clauses,
    (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '')) ORDER BY BINARY constraint_name SEPARATOR '|')
      FROM information_schema.check_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name IN ('public_protocol_idempotency_claim_ck', 'public_protocol_idempotency_correlation_ck', 'public_protocol_idempotency_expiry_ck', 'public_protocol_idempotency_key_ck', 'public_protocol_idempotency_lifecycle_ck', 'public_protocol_idempotency_lock_ck', 'public_protocol_idempotency_partition_ck', 'public_protocol_idempotency_payload_ck', 'public_protocol_idempotency_protocol_ck', 'public_protocol_idempotency_status_ck')) AS claim_check_clauses,
    (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '')) ORDER BY BINARY constraint_name SEPARATOR '|')
      FROM information_schema.check_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name IN ('public_protocol_audit_correlation_ck', 'public_protocol_audit_outcome_ck', 'public_protocol_audit_protocol_ck')) AS audit_check_clauses,
    (SELECT CASE
      WHEN response_column.data_type = 'json' THEN 'native-json'
      WHEN response_column.data_type = 'longtext' AND EXISTS (
        SELECT 1
        FROM information_schema.table_constraints AS response_tc
        JOIN information_schema.check_constraints AS response_cc
          ON response_cc.constraint_schema = response_tc.constraint_schema
          AND response_cc.constraint_name = response_tc.constraint_name
        WHERE response_tc.constraint_schema = DATABASE()
          AND response_tc.table_name = 'public_protocol_idempotency_claims'
          AND response_tc.constraint_type = 'CHECK'
          AND REPLACE(REPLACE(LOWER(response_cc.check_clause), '`', ''), ' ', '') = 'json_valid(response)'
      ) THEN 'json_valid(response)'
      ELSE NULL
    END
    FROM information_schema.columns AS response_column
    WHERE response_column.table_schema = DATABASE()
      AND response_column.table_name = 'public_protocol_idempotency_claims'
      AND response_column.column_name = 'response') AS response_check,
    (SELECT CASE
      WHEN facts_column.data_type = 'json' THEN 'native-json'
      WHEN facts_column.data_type = 'longtext' AND EXISTS (
        SELECT 1
        FROM information_schema.table_constraints AS facts_tc
        JOIN information_schema.check_constraints AS facts_cc
          ON facts_cc.constraint_schema = facts_tc.constraint_schema
          AND facts_cc.constraint_name = facts_tc.constraint_name
        WHERE facts_tc.constraint_schema = DATABASE()
          AND facts_tc.table_name = 'public_protocol_audit_events'
          AND facts_tc.constraint_type = 'CHECK'
          AND REPLACE(REPLACE(LOWER(facts_cc.check_clause), '`', ''), ' ', '') = 'json_valid(facts)'
      ) THEN 'json_valid(facts)'
      ELSE NULL
    END
    FROM information_schema.columns AS facts_column
    WHERE facts_column.table_schema = DATABASE()
      AND facts_column.table_name = 'public_protocol_audit_events'
      AND facts_column.column_name = 'facts') AS facts_check,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND index_name = 'PRIMARY') AS rate_primary,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND index_name = 'public_protocol_rate_limit_key_unique') AS rate_key,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND index_name = 'public_protocol_rate_limit_expiry_idx') AS rate_expiry,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'PRIMARY') AS claim_primary,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_key_unique') AS claim_key,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_expiry_idx') AS claim_expiry,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_claim_token_unique') AS claim_token,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND index_name = 'PRIMARY') AS audit_primary,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND index_name = 'public_protocol_audit_protocol_idx') AS audit_protocol,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND index_name = 'public_protocol_audit_retention_idx') AS audit_retention
) AS public_protocol_contract;
