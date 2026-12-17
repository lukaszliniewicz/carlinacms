SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'Schedule version columns or the worker heartbeat table already exist; verify migration history before adopting them.'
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
) AS existing;
