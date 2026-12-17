SELECT
  CASE WHEN schedule_column_count = 2
    AND schedule_column_contract = 2
    AND UPPER(heartbeats_engine) = 'INNODB'
    AND heartbeats_column_count = 4
    AND heartbeats_column_contract = 4
    AND heartbeats_column_order = 'queue,worker_id,runtime,seen_at'
    AND heartbeats_index_count = 1
    AND heartbeats_primary = '0:queue'
    AND prefix_parts = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN schedule_column_count = 2
    AND schedule_column_contract = 2
    AND UPPER(heartbeats_engine) = 'INNODB'
    AND heartbeats_column_count = 4
    AND heartbeats_column_contract = 4
    AND heartbeats_column_order = 'queue,worker_id,runtime,seen_at'
    AND heartbeats_index_count = 1
    AND heartbeats_primary = '0:queue'
    AND prefix_parts = 0
  THEN 'ready' ELSE 'The schedule version columns or the worker heartbeat table are incomplete or have unexpected columns, defaults, or keys.' END AS message
FROM (
  SELECT
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'page_publication_schedules' AND column_name IN ('version', 'review_acknowledged')) AS schedule_column_count,
    (SELECT SUM(
      (column_name = 'version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '0')
      OR (column_name = 'review_acknowledged' AND column_type = 'tinyint(1)' AND is_nullable = 'NO'
        AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) IN ('1', 'true'))
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'page_publication_schedules') AS schedule_column_contract,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats') AS heartbeats_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats') AS heartbeats_column_count,
    (SELECT SUM(
      (column_name = 'queue' AND column_type = 'varchar(40)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'worker_id' AND column_type = 'varchar(80)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'runtime' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'seen_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
    ) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats') AS heartbeats_column_contract,
    (SELECT GROUP_CONCAT(column_name ORDER BY ordinal_position SEPARATOR ',') FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats') AS heartbeats_column_order,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats') AS heartbeats_index_count,
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats' AND index_name = 'PRIMARY') AS heartbeats_primary,
    (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'worker_heartbeats' AND sub_part IS NOT NULL) AS prefix_parts
) AS schedule_shape;
