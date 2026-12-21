-- The News module keeps its enabled flag and address in news_configuration
-- since @carlinacms/module-news:0002, and 0.13.0 stopped writing the legacy
-- columns, so nothing needs them.
ALTER TABLE site_configuration
  DROP COLUMN news_enabled,
  DROP COLUMN news_slug;
