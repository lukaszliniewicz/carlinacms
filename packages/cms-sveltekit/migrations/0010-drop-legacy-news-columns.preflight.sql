-- The columns are dropped only when nothing in them is still unrecorded.
--
-- A row without a news_configuration row is normal: a database built from
-- scratch runs the News migrations before the seed creates the site row, and
-- a missing row reads as the defaults (enabled, /news). Such a row is a
-- problem only when it holds non-default values that never reached the News
-- row. The defaults are the ones the columns were created with.
--
-- Values are not compared with the News row: 0.13.0 stopped writing the
-- columns, so they may differ from the row that readers use and the row is
-- the newer copy.
--
-- A site without the News module keeps no settings in these columns and has
-- no table to check.
SET @legacy_column_count := NULL;
SET @news_table_count := NULL;
SET @unrecorded_news_rows := NULL;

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

SET @unrecorded_news_rows_check := IF(
  @legacy_column_count = 2 AND @news_table_count = 1,
  'SELECT COUNT(*) INTO @unrecorded_news_rows FROM site_configuration AS site WHERE NOT EXISTS (SELECT 1 FROM news_configuration AS news WHERE news.id = site.id) AND NOT (site.news_enabled = 1 AND site.news_slug = ''news'')',
  'DO 0'
);
PREPARE unrecorded_news_rows_statement FROM @unrecorded_news_rows_check;
EXECUTE unrecorded_news_rows_statement;
DEALLOCATE PREPARE unrecorded_news_rows_statement;
-- Nothing to check without the News table is success; a probe that did not
-- run stays NULL and fails the preflight below.
SET @unrecorded_news_rows := CASE
  WHEN @legacy_column_count = 2 AND @news_table_count = 1
    THEN @unrecorded_news_rows
  WHEN @legacy_column_count = 2 AND @news_table_count = 0 THEN 0
  ELSE NULL
END;

SELECT
  CASE
    WHEN @legacy_column_count = 2 AND @unrecorded_news_rows = 0 THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN @legacy_column_count IS NULL OR @news_table_count IS NULL
      THEN 'The migration could not read the table state; verify the database before dropping the legacy News columns.'
    WHEN @legacy_column_count <> 2
      THEN 'The legacy News columns are not both present; verify migration history before adopting this migration.'
    WHEN @unrecorded_news_rows <> 0
      THEN 'A site_configuration row holds News settings that never reached news_configuration. Apply the News module migration @carlinacms/module-news:0003 if it is pending; otherwise copy the row''s news_enabled and news_slug into news_configuration, as the upgrade guide shows, then retry. Saving the News settings in the admin without entering those values stores the defaults it shows.'
    ELSE 'ready'
  END AS message;
