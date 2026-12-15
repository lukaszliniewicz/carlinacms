SELECT
  CASE WHEN
    UPPER(inbox_engine) = 'INNODB' AND UPPER(outbox_engine) = 'INNODB'
    AND inbox_column_count = 17 AND outbox_column_count = 24
    AND inbox_column_contract = 17 AND outbox_column_contract = 24
    AND inbox_primary = '0:id' AND outbox_primary = '0:id'
    AND inbox_dedupe = '0:source,0:external_event_id'
    AND inbox_status_retention = '1:status,1:retention_expires_at'
    AND inbox_retention = '1:retention_expires_at,1:payload_redacted_at'
    AND inbox_health = '1:status,1:accepted_at'
    AND outbox_dedupe = '0:owner,0:deduplication_key'
    AND outbox_claim = '1:status,1:available_at,1:created_at,1:id'
    AND outbox_recovery = '1:status,1:lease_expires_at,1:attempts'
    AND outbox_retention = '1:retention_expires_at,1:payload_redacted_at'
    AND outbox_health = '1:status,1:created_at'
    AND outbox_inbox = '1:inbox_receipt_id'
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    UPPER(inbox_engine) = 'INNODB' AND UPPER(outbox_engine) = 'INNODB'
    AND inbox_column_count = 17 AND outbox_column_count = 24
    AND inbox_column_contract = 17 AND outbox_column_contract = 24
    AND inbox_primary = '0:id' AND outbox_primary = '0:id'
    AND inbox_dedupe = '0:source,0:external_event_id'
    AND inbox_status_retention = '1:status,1:retention_expires_at'
    AND inbox_retention = '1:retention_expires_at,1:payload_redacted_at'
    AND inbox_health = '1:status,1:accepted_at'
    AND outbox_dedupe = '0:owner,0:deduplication_key'
    AND outbox_claim = '1:status,1:available_at,1:created_at,1:id'
    AND outbox_recovery = '1:status,1:lease_expires_at,1:attempts'
    AND outbox_retention = '1:retention_expires_at,1:payload_redacted_at'
    AND outbox_health = '1:status,1:created_at'
    AND outbox_inbox = '1:inbox_receipt_id'
  THEN 'ready' ELSE 'The durable integration tables, exact column definitions, primary keys, or delivery indexes are incomplete.' END AS message
FROM (
  SELECT
    (
      SELECT engine
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts'
    ) AS inbox_engine,
    (
      SELECT engine
      FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs'
    ) AS outbox_engine,
    (
      SELECT COUNT(*)
      FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts'
    ) AS inbox_column_count,
    (
      SELECT COUNT(*)
      FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs'
    ) AS outbox_column_count,
    (
      SELECT SUM(
        (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'source' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'external_event_id' AND column_type = 'varchar(191)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'event_type' AND column_type = 'varchar(160)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'payload' AND is_nullable = 'YES'
          AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
          AND (
            data_type = 'json'
            OR (
              data_type = 'longtext'
              AND EXISTS (
                SELECT 1
                FROM information_schema.table_constraints AS payload_tc
                JOIN information_schema.check_constraints AS payload_cc
                  ON payload_cc.constraint_schema = payload_tc.constraint_schema
                  AND payload_cc.constraint_name = payload_tc.constraint_name
                WHERE payload_tc.constraint_schema = DATABASE()
                  AND payload_tc.table_name = 'durable_inbox_receipts'
                  AND payload_tc.constraint_type = 'CHECK'
                  AND REPLACE(REPLACE(LOWER(payload_cc.check_clause), '`', ''), ' ', '') = 'json_valid(payload)'
              )
            )
          ))
        OR (column_name = 'payload_classification' AND column_type = 'varchar(48)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'payload_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'status' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = 'accepted')
        OR (column_name = 'accepted_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
        OR (column_name IN ('processed_at', 'rejected_at', 'payload_redacted_at') AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'retention_expires_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'last_error_code' AND column_type = 'varchar(80)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'last_error_diagnostic' AND column_type = 'varchar(500)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
        OR (column_name = 'updated_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      )
      FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts'
    ) AS inbox_column_contract,
    (
      SELECT SUM(
        (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'owner' AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'topic' AND column_type = 'varchar(160)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'payload' AND is_nullable = 'YES'
          AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
          AND (
            data_type = 'json'
            OR (
              data_type = 'longtext'
              AND EXISTS (
                SELECT 1
                FROM information_schema.table_constraints AS payload_tc
                JOIN information_schema.check_constraints AS payload_cc
                  ON payload_cc.constraint_schema = payload_tc.constraint_schema
                  AND payload_cc.constraint_name = payload_tc.constraint_name
                WHERE payload_tc.constraint_schema = DATABASE()
                  AND payload_tc.table_name = 'durable_outbox_jobs'
                  AND payload_tc.constraint_type = 'CHECK'
                  AND REPLACE(REPLACE(LOWER(payload_cc.check_clause), '`', ''), ' ', '') = 'json_valid(payload)'
              )
            )
          ))
        OR (column_name = 'payload_classification' AND column_type = 'varchar(48)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'payload_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'deduplication_key' AND column_type = 'varchar(191)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'status' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = 'queued')
        OR (column_name IN ('attempts', 'max_attempts') AND data_type = 'int' AND is_nullable = 'NO' AND ((column_name = 'attempts' AND column_default = '0') OR (column_name = 'max_attempts' AND column_default = '8')))
        OR (column_name = 'available_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
        OR (column_name = 'retention_expires_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name IN ('payload_redacted_at', 'lease_expires_at', 'completed_at', 'dead_lettered_at') AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'lease_owner' AND column_type = 'varchar(120)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'lease_token' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'last_error_code' AND column_type = 'varchar(80)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'last_error_diagnostic' AND column_type = 'varchar(500)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'correlation_id' AND column_type = 'varchar(120)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'inbox_receipt_id' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
        OR (column_name = 'updated_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      )
      FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs'
    ) AS outbox_column_contract,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts' AND index_name = 'PRIMARY') AS inbox_primary,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'PRIMARY') AS outbox_primary,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts' AND index_name = 'durable_inbox_source_event_unique') AS inbox_dedupe,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts' AND index_name = 'durable_inbox_status_retention_idx') AS inbox_status_retention,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts' AND index_name = 'durable_inbox_retention_idx') AS inbox_retention,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_inbox_receipts' AND index_name = 'durable_inbox_health_idx') AS inbox_health,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_owner_dedupe_unique') AS outbox_dedupe,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_claim_idx') AS outbox_claim,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_recovery_idx') AS outbox_recovery,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_retention_idx') AS outbox_retention,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_health_idx') AS outbox_health,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'durable_outbox_jobs' AND index_name = 'durable_outbox_inbox_idx') AS outbox_inbox
) AS durable_integration_contract;
