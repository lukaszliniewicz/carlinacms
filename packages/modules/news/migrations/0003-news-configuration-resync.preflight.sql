-- 0003 copies site_configuration's News columns into news_configuration, so
-- the News table must already exist (@carlinacms/module-news:0002) and the
-- columns it joins and compares must share a collation: a mismatch fails the
-- copy or the postflight with ER_CANT_AGGREGATE_2COLLATIONS in the middle of
-- a deployment. A site that holds only one legacy column has no pair to
-- copy, so refuse it here as well, before anything runs.
SET @news_table_exists := NULL;
SET @news_site_enabled_exists := NULL;
SET @news_site_slug_exists := NULL;
SET @news_site_id_collation := NULL;
SET @news_site_slug_collation := NULL;
SET @news_id_collation := NULL;
SET @news_slug_collation := NULL;

SET @news_table_exists := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
);
SET @news_site_enabled_exists := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name = 'news_enabled'
);
SET @news_site_slug_exists := (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name = 'news_slug'
);
SET @news_site_id_collation := (
  SELECT collation_name FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name = 'id'
);
SET @news_site_slug_collation := (
  SELECT collation_name FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
     AND column_name = 'news_slug'
);
SET @news_id_collation := (
  SELECT collation_name FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
     AND column_name = 'id'
);
SET @news_slug_collation := (
  SELECT collation_name FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
     AND column_name = 'slug'
);

SELECT
  CASE
    WHEN
      @news_table_exists = 1
      AND @news_site_enabled_exists = @news_site_slug_exists
      AND (
        @news_site_enabled_exists = 0
        OR (
          @news_site_id_collation = @news_id_collation
          AND @news_site_slug_collation = @news_slug_collation
        )
      )
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN @news_table_exists IS NULL OR @news_table_exists <> 1
      THEN 'The news_configuration table is missing; apply @carlinacms/module-news:0002 before @carlinacms/module-news:0003.'
    WHEN @news_site_enabled_exists IS NULL OR @news_site_slug_exists IS NULL
      THEN 'The migration could not read the legacy News columns; verify the database before re-syncing News configuration.'
    WHEN @news_site_enabled_exists <> @news_site_slug_exists
      THEN CONCAT(
        'site_configuration holds only the legacy column ',
        CASE
          WHEN @news_site_enabled_exists = 1 THEN 'news_enabled'
          ELSE 'news_slug'
        END,
        '; restore the missing column or remove this one before re-syncing News configuration.'
      )
    WHEN
      @news_site_enabled_exists = 1
      AND (
        @news_site_id_collation IS NULL
        OR @news_id_collation IS NULL
        OR @news_site_id_collation <> @news_id_collation
      )
      THEN CONCAT(
        'site_configuration.id uses ', COALESCE(@news_site_id_collation, 'no collation'),
        ' but news_configuration.id uses ', COALESCE(@news_id_collation, 'no collation'),
        '; align them (for example ALTER TABLE site_configuration CONVERT TO CHARACTER SET ',
        COALESCE(SUBSTRING_INDEX(@news_id_collation, '_', 1), 'the News table charset'),
        ' COLLATE ', COALESCE(@news_id_collation, 'the News table collation'),
        ') before re-syncing News configuration.'
      )
    WHEN
      @news_site_enabled_exists = 1
      AND (
        @news_site_slug_collation IS NULL
        OR @news_slug_collation IS NULL
        OR @news_site_slug_collation <> @news_slug_collation
      )
      THEN CONCAT(
        'site_configuration.news_slug uses ', COALESCE(@news_site_slug_collation, 'no collation'),
        ' but news_configuration.slug uses ', COALESCE(@news_slug_collation, 'no collation'),
        '; align them (for example ALTER TABLE site_configuration CONVERT TO CHARACTER SET ',
        COALESCE(SUBSTRING_INDEX(@news_slug_collation, '_', 1), 'the News table charset'),
        ' COLLATE ', COALESCE(@news_slug_collation, 'the News table collation'),
        ') before re-syncing News configuration.'
      )
    ELSE 'ready'
  END AS message;
