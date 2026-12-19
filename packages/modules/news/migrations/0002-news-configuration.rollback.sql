-- The legacy columns stay for one release, so the values copy back before the
-- table is dropped. When they are absent (a later train, or a site history
-- that never had them) the News row is the only copy: refuse and keep the
-- table if any row differs from the defaults, rather than lose a site's
-- settings. The temporary CHECK raises after the conditional DDL was skipped.
SET @news_legacy_columns := NULL;
SET @news_custom_rows := NULL;

SET @news_legacy_columns := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);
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

SET @news_restore := IF(
  @news_legacy_columns = 2,
  'UPDATE site_configuration AS site JOIN news_configuration AS news ON news.id = site.id SET site.news_enabled = news.enabled, site.news_slug = news.slug',
  'DO 0'
);
PREPARE news_restore_statement FROM @news_restore;
EXECUTE news_restore_statement;
DEALLOCATE PREPARE news_restore_statement;

SET @news_drop := IF(
  @news_legacy_columns = 2 OR @news_custom_rows = 0,
  'DROP TABLE news_configuration',
  'DO 0'
);
PREPARE news_drop_statement FROM @news_drop;
EXECUTE news_drop_statement;
DEALLOCATE PREPARE news_drop_statement;

DROP TEMPORARY TABLE IF EXISTS news_0002_rollback_guard;
CREATE TEMPORARY TABLE news_0002_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT news_0002_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO news_0002_rollback_guard (violation)
  VALUES (IF(@news_legacy_columns = 2 OR @news_custom_rows = 0, 0, 1));
DROP TEMPORARY TABLE news_0002_rollback_guard;
