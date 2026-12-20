-- The previous release kept site_configuration.news_enabled and news_slug as
-- the source of truth and wrote the News row alongside them on every save it
-- served. A write that reached the columns alone, from a seed, a script or a
-- direct edit, left the row behind; this release reads the row, so copy the
-- columns over it once.
--
-- Safe to run twice: the second run writes the same values and leaves the
-- timestamps alone. A site without a News row gets one, and a site without
-- the legacy columns (a later train) has nothing to copy.
SET @news_legacy_columns := NULL;
SET @news_legacy_columns := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);
-- updated_at is assigned before enabled and slug: ON DUPLICATE KEY UPDATE
-- evaluates left to right, so the comparison still sees the stored values.
-- Every column is qualified because both tables have an updated_at, and the
-- source columns are named directly rather than through VALUES(), which MySQL
-- deprecates.
SET @news_resync := IF(
  @news_legacy_columns = 2,
  'INSERT INTO news_configuration (id, enabled, slug) SELECT id, news_enabled, news_slug FROM site_configuration ON DUPLICATE KEY UPDATE news_configuration.updated_at = IF(news_configuration.enabled <> site_configuration.news_enabled OR news_configuration.slug <> site_configuration.news_slug, CURRENT_TIMESTAMP, news_configuration.updated_at), news_configuration.enabled = site_configuration.news_enabled, news_configuration.slug = site_configuration.news_slug',
  'DO 0'
);
PREPARE news_resync_statement FROM @news_resync;
EXECUTE news_resync_statement;
DEALLOCATE PREPARE news_resync_statement;
