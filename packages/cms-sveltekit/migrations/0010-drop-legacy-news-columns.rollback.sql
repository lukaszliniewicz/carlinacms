ALTER TABLE site_configuration
  ADD COLUMN news_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER primary_locale,
  ADD COLUMN news_slug VARCHAR(180) NOT NULL DEFAULT 'news' AFTER news_enabled;

-- News is the source of truth while the columns are gone, so copy the row
-- back. A site without the News table, or without a row for a site, keeps the
-- column defaults.
SET @news_table_count := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
);
SET @news_restore := IF(
  @news_table_count = 1,
  'UPDATE site_configuration AS site JOIN news_configuration AS news ON news.id = site.id SET site.news_enabled = news.enabled, site.news_slug = news.slug',
  'DO 0'
);
PREPARE news_restore_statement FROM @news_restore;
EXECUTE news_restore_statement;
DEALLOCATE PREPARE news_restore_statement;
