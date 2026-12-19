SET @news_legacy_columns := NULL;
SET @news_unmatched := NULL;
SET @news_column_count := NULL;
SET @news_primary_key := NULL;
SET @news_primary_parts := NULL;

SET @news_legacy_columns := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);
SET @news_check := IF(
  @news_legacy_columns = 2,
  'SELECT COUNT(*) INTO @news_unmatched FROM site_configuration AS site WHERE NOT EXISTS (SELECT 1 FROM news_configuration AS news WHERE news.id = site.id AND news.enabled = site.news_enabled AND news.slug = site.news_slug)',
  'DO 0'
);
PREPARE news_check_statement FROM @news_check;
EXECUTE news_check_statement;
DEALLOCATE PREPARE news_check_statement;
-- Nothing to compare is success; a probe that did not run stays NULL and fails.
SET @news_unmatched := CASE
  WHEN @news_legacy_columns = 2 THEN @news_unmatched
  WHEN @news_legacy_columns = 0 THEN 0
  ELSE NULL
END;

SET @news_column_count := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
     AND column_name IN ('id', 'enabled', 'slug', 'created_at', 'updated_at')
);
SET @news_primary_key := (
  SELECT COUNT(*) FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
     AND index_name = 'PRIMARY'
     AND non_unique = 0
     AND seq_in_index = 1
     AND column_name = 'id'
);
SET @news_primary_parts := (
  SELECT COUNT(*) FROM information_schema.statistics
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
     AND index_name = 'PRIMARY'
);

SELECT
  CASE
    WHEN
      @news_column_count = 5
      AND @news_unmatched = 0
      AND @news_primary_key = 1
      AND @news_primary_parts = 1
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN
      @news_column_count = 5
      AND @news_unmatched = 0
      AND @news_primary_key = 1
      AND @news_primary_parts = 1
    THEN 'ready'
    ELSE 'The news_configuration table is missing, its primary key is not the single id column, or a site_configuration row has no matching News settings.'
  END AS message;
