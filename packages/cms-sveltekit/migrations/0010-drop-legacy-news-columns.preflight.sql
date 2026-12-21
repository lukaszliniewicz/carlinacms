-- The columns are dropped only where News holds every site's settings. Values
-- are not compared: 0.13.0 stopped writing the columns, so they may differ
-- from the row that readers use and the row is the newer copy.
--
-- A site without the News module keeps no settings in these columns and has
-- no table to check. A site with the News table but a site_configuration row
-- that has no News row refused a re-sync, so it is refused here too, before
-- anything is dropped, and told which module migration gives it a row.
SET @legacy_column_count := NULL;
SET @news_table_count := NULL;
SET @site_without_news := NULL;

SET @legacy_column_count := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);
SET @news_table_count := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
);

SET @site_without_news_check := IF(
  @legacy_column_count = 2 AND @news_table_count = 1,
  'SELECT COUNT(*) INTO @site_without_news FROM site_configuration AS site WHERE NOT EXISTS (SELECT 1 FROM news_configuration AS news WHERE news.id = site.id)',
  'DO 0'
);
PREPARE site_without_news_statement FROM @site_without_news_check;
EXECUTE site_without_news_statement;
DEALLOCATE PREPARE site_without_news_statement;
-- Nothing to check without the News table is success; a probe that did not
-- run stays NULL and fails the preflight below.
SET @site_without_news := CASE
  WHEN @legacy_column_count = 2 AND @news_table_count = 1
    THEN @site_without_news
  WHEN @legacy_column_count = 2 AND @news_table_count = 0 THEN 0
  ELSE NULL
END;

SELECT
  CASE
    WHEN @legacy_column_count = 2 AND @site_without_news = 0 THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN @legacy_column_count IS NULL OR @news_table_count IS NULL
      THEN 'The migration could not read the table state; verify the database before dropping the legacy News columns.'
    WHEN @legacy_column_count <> 2
      THEN 'The legacy News columns are not both present; verify migration history before adopting this migration.'
    WHEN @site_without_news <> 0
      THEN 'A site_configuration row has no news_configuration row. Apply the News module migration @carlinacms/module-news:0003 first.'
    ELSE 'ready'
  END AS message;
