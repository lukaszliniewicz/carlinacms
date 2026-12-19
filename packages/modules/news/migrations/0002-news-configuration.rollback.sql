-- The legacy columns are the source of truth while any release that ships with
-- them is serving, and every such release writes them, so the News row is never
-- newer than they are: with both columns present the rollback only drops the
-- table and leaves the site's settings in site_configuration, with no copy
-- back that could overwrite a newer value written by the previous release.
--
-- When the columns are absent (a later train, or a site history that never had
-- them), or only one of them remains (a state the preflight refuses to
-- create), the News row is the only copy: inspect a locked snapshot and refuse,
-- keeping the table and its rows, if any row differs from the defaults.
--
-- The lock is taken for both branches because MySQL refuses LOCK TABLES in the
-- prepared-statement protocol (ER_UNSUPPORTED_PS) that the conditional DDL
-- below needs, so a lock confined to one runtime branch is impossible on both
-- engines. With both legacy columns present it costs one uncontended lock
-- around a DROP that decides nothing from data. The columns-absent branch is
-- the one that must not race a writer between the probe and the DROP.
--
-- DDL commits implicitly, so the temporary CHECK raises after the conditional
-- DDL and leaves the table and its rows untouched when it refuses.
SET @news_legacy_columns := NULL;
SET @news_custom_rows := NULL;

SET @news_legacy_columns := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);

-- The table exists while its own rollback runs: the postflight proved that
-- before the migration was recorded. Serialize the probe with the DROP.
LOCK TABLES news_configuration WRITE;

SET @news_custom_check := IF(
  @news_legacy_columns = 2,
  'DO 0',
  'SELECT COUNT(*) INTO @news_custom_rows FROM news_configuration WHERE enabled <> 1 OR slug <> ''news'''
);
PREPARE news_custom_check_statement FROM @news_custom_check;
EXECUTE news_custom_check_statement;
DEALLOCATE PREPARE news_custom_check_statement;
-- With the columns present nothing needs the probe; a probe that did not run
-- stays NULL and fails the guard below.
SET @news_custom_rows := CASE
  WHEN @news_legacy_columns = 2 THEN 0
  WHEN @news_legacy_columns = 0 THEN @news_custom_rows
  ELSE NULL
END;

SET @news_drop := IF(
  @news_legacy_columns = 2 OR @news_custom_rows = 0,
  'DROP TABLE news_configuration',
  'DO 0'
);
PREPARE news_drop_statement FROM @news_drop;
EXECUTE news_drop_statement;
DEALLOCATE PREPARE news_drop_statement;

UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS news_0002_rollback_guard;
CREATE TEMPORARY TABLE news_0002_rollback_guard (
  violation TINYINT NOT NULL PRIMARY KEY,
  CONSTRAINT news_0002_rollback_would_lose_news_settings CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO news_0002_rollback_guard (violation)
  VALUES (IF(@news_legacy_columns = 2 OR @news_custom_rows = 0, 0, 1));
DROP TEMPORARY TABLE news_0002_rollback_guard;
