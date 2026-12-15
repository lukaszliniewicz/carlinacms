SET SESSION group_concat_max_len = 1048576;

WITH claim_contract AS (
  SELECT
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS table_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS column_count,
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
          SELECT 1 FROM information_schema.table_constraints AS response_tc
          JOIN information_schema.check_constraints AS response_cc
            ON response_cc.constraint_schema = response_tc.constraint_schema
            AND response_cc.constraint_name = response_tc.constraint_name
          WHERE response_tc.constraint_schema = DATABASE()
            AND response_tc.table_name = 'public_protocol_idempotency_claims'
            AND response_tc.constraint_type = 'CHECK'
            AND REPLACE(REPLACE(LOWER(response_cc.check_clause), '`', ''), ' ', '') = 'json_valid(response)'
        ))
      ))
      OR (column_name = 'received_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'claimed_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'completed_at' AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'expires_at' AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'lock_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '1')
      OR (column_name IN ('created_at', 'updated_at') AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS column_contract,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS index_count,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'PRIMARY') AS primary_key,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_key_unique') AS idempotency_key,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_expiry_idx') AS expiry_key,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name = 'public_protocol_idempotency_claim_token_unique') AS claim_token_key,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_type = 'CHECK' AND constraint_name IN ('public_protocol_idempotency_protocol_ck', 'public_protocol_idempotency_correlation_ck', 'public_protocol_idempotency_partition_ck', 'public_protocol_idempotency_key_ck', 'public_protocol_idempotency_payload_ck', 'public_protocol_idempotency_claim_ck', 'public_protocol_idempotency_status_ck', 'public_protocol_idempotency_lifecycle_ck', 'public_protocol_idempotency_expiry_ck', 'public_protocol_idempotency_received_claimed_ck', 'public_protocol_idempotency_lock_ck')) AS check_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_type = 'CHECK') AS total_check_count,
    (SELECT CASE
      WHEN response_column.data_type = 'json' THEN 'native-json'
      WHEN response_column.data_type = 'longtext' AND EXISTS (
        SELECT 1 FROM information_schema.table_constraints AS response_tc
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
    (SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '')) ORDER BY BINARY constraint_name SEPARATOR '|') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name IN ('public_protocol_idempotency_protocol_ck', 'public_protocol_idempotency_correlation_ck', 'public_protocol_idempotency_partition_ck', 'public_protocol_idempotency_key_ck', 'public_protocol_idempotency_payload_ck', 'public_protocol_idempotency_claim_ck', 'public_protocol_idempotency_status_ck', 'public_protocol_idempotency_lifecycle_ck', 'public_protocol_idempotency_expiry_ck', 'public_protocol_idempotency_received_claimed_ck', 'public_protocol_idempotency_lock_ck')) AS check_clauses
)
SELECT
  CASE WHEN UPPER(table_engine) = 'INNODB'
    AND column_count = 17 AND column_contract = 17
    AND index_count = 4
    AND primary_key = '0:id'
    AND idempotency_key = '0:protocol_id,0:partition_hash,0:key_hash'
    AND expiry_key = '1:expires_at'
    AND claim_token_key = '0:claim_token_hash'
    AND check_count = 11
    AND total_check_count = 11 + (response_check = 'json_valid(response)')
    AND response_check IN ('json_valid(response)', 'native-json')
    AND check_clauses IN (
      'public_protocol_idempotency_claim_ck=claim_token_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_correlation_ck=correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_expiry_ck=expires_at>claimed_at|public_protocol_idempotency_key_ck=key_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_lifecycle_ck=status=''claimed''andresponse_statusisnullandresponseisnullandcompleted_atisnullorstatus=''completed''andresponse_statusbetween200and499andresponseisnotnullandcompleted_atisnotnull|public_protocol_idempotency_lock_ck=lock_version>=1|public_protocol_idempotency_partition_ck=partition_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_payload_ck=payload_hashregexp''^[0-9a-f]{64}$''|public_protocol_idempotency_protocol_ck=protocol_idregexp''^[a-za-z][a-za-z0-9._:-]{0,119}$''|public_protocol_idempotency_received_claimed_ck=received_at<=claimed_at|public_protocol_idempotency_status_ck=statusin(''claimed'',''completed'')',
      'public_protocol_idempotency_claim_ck=regexp_like(claim_token_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_correlation_ck=regexp_like(correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_expiry_ck=(expires_at>claimed_at)|public_protocol_idempotency_key_ck=regexp_like(key_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_lifecycle_ck=(((status=''claimed'')and(response_statusisnull)and(responseisnull)and(completed_atisnull))or((status=''completed'')and(response_statusbetween200and499)and(responseisnotnull)and(completed_atisnotnull)))|public_protocol_idempotency_lock_ck=(lock_version>=1)|public_protocol_idempotency_partition_ck=regexp_like(partition_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_payload_ck=regexp_like(payload_hash,''^[0-9a-f]{64}$'')|public_protocol_idempotency_protocol_ck=regexp_like(protocol_id,''^[a-za-z][a-za-z0-9._:-]{0,119}$'')|public_protocol_idempotency_received_claimed_ck=(received_at<=claimed_at)|public_protocol_idempotency_status_ck=(statusin(''claimed'',''completed''))'
    ) THEN 1 ELSE 0 END AS ok,
  CASE WHEN UPPER(table_engine) = 'INNODB'
    AND column_count = 17 AND column_contract = 17
    AND index_count = 4
    AND primary_key = '0:id'
    AND idempotency_key = '0:protocol_id,0:partition_hash,0:key_hash'
    AND expiry_key = '1:expires_at'
    AND claim_token_key = '0:claim_token_hash'
    AND check_count = 11
    AND total_check_count = 11 + (response_check = 'json_valid(response)')
    AND response_check IN ('json_valid(response)', 'native-json')
    AND check_clauses IS NOT NULL
  THEN 'ready' ELSE 'The public-protocol first-received column, chronology check, or delivery indexes are incomplete.' END AS message
FROM claim_contract;
