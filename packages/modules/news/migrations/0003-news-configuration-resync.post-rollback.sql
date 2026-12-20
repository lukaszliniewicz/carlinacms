SELECT
  CASE WHEN table_exists = 1 AND primary_parts = 1 THEN 1 ELSE 0 END AS ok,
  CASE WHEN table_exists = 1 AND primary_parts = 1 THEN 'ready'
    ELSE 'The news_configuration table or its primary key is missing after rollback.'
  END AS message
FROM (
  SELECT
    (
      SELECT COUNT(*) FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name = 'news_configuration'
    ) AS table_exists,
    (
      SELECT COUNT(*) FROM information_schema.statistics
       WHERE table_schema = DATABASE()
         AND table_name = 'news_configuration'
         AND index_name = 'PRIMARY'
    ) AS primary_parts
) AS rollback_shape;
