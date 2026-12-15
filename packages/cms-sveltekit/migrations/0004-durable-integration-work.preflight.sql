SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'Durable integration tables already exist; verify migration history before adopting them.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('durable_inbox_receipts', 'durable_outbox_jobs');
