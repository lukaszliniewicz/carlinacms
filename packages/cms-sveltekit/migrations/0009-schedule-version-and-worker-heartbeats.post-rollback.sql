SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'The schedule version columns or worker heartbeat table remain after rollback.'
  END AS message
FROM (
  SELECT 1
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'page_publication_schedules'
    AND column_name IN ('version', 'review_acknowledged')
  UNION ALL
  SELECT 1
  FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND table_name = 'worker_heartbeats'
) AS remaining;
