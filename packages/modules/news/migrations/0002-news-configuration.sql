CREATE TABLE news_configuration (
  id VARCHAR(32) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  slug VARCHAR(180) NOT NULL DEFAULT 'news',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT news_configuration_pk PRIMARY KEY (id)
) ENGINE=InnoDB;

SET @news_legacy_columns := NULL;
SET @news_legacy_columns := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name IN ('news_enabled', 'news_slug')
);
SET @news_copy := IF(
  @news_legacy_columns = 2,
  'INSERT INTO news_configuration (id, enabled, slug) SELECT id, news_enabled, news_slug FROM site_configuration',
  'DO 0'
);
PREPARE news_copy_statement FROM @news_copy;
EXECUTE news_copy_statement;
DEALLOCATE PREPARE news_copy_statement;
