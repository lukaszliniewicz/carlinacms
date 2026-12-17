SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'Collection tables already exist; verify migration history before adopting them.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('collection_records', 'collection_publications');
