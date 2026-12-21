SELECT
  CASE WHEN restored.column_count = 2 AND restored.contract_count = 2
    THEN 1 ELSE 0 END AS ok,
  CASE WHEN restored.column_count = 2 AND restored.contract_count = 2
    THEN 'ready'
    ELSE 'The legacy News columns are missing or do not have their original type, nullability and default on site_configuration.'
  END AS message
FROM (
  SELECT
    COUNT(*) AS column_count,
    SUM(
      (column_name = 'news_enabled'
        AND column_type = 'tinyint(1)'
        AND is_nullable = 'NO'
        AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) IN ('1', 'true'))
      OR (column_name = 'news_slug'
        AND column_type = 'varchar(180)'
        AND is_nullable = 'NO'
        AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) = 'news')
    ) AS contract_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'site_configuration'
    AND column_name IN ('news_enabled', 'news_slug')
) AS restored;
