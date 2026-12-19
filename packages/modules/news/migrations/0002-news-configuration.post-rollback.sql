SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'The news_configuration table remains after rollback.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name = 'news_configuration';
