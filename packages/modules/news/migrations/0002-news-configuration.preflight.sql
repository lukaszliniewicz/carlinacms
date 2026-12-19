-- The new table inherits the database default collation, while the copy, the
-- postflight and the rollback compare its columns with
-- site_configuration.id and site_configuration.news_slug. A site whose table
-- uses another collation (after a restored dump, for example) would fail
-- every comparison with ER_CANT_AGGREGATE_2COLLATIONS and leave a stuck
-- deploy, so refuse here, before anything is created, and name both
-- collations and the remedy.
--
-- The legacy News columns are the source of truth in this release, so a site
-- that holds only one of them (a half-finished manual edit, or a column
-- dropped by hand) has no pair to copy: refuse it here too, before anything
-- is created.
SET @news_table_exists := NULL;
SET @news_site_table_exists := NULL;
SET @news_database_collation := NULL;
SET @news_database_charset := NULL;
SET @news_site_id_collation := NULL;
SET @news_site_slug_collation := NULL;
SET @news_site_enabled_exists := NULL;
SET @news_site_slug_exists := NULL;

SET @news_table_exists := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
);
SET @news_site_table_exists := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'site_configuration'
);
SET @news_database_collation := (
  SELECT default_collation_name FROM information_schema.schemata
   WHERE schema_name = DATABASE()
);
SET @news_database_charset := (
  SUBSTRING_INDEX(@news_database_collation, '_', 1)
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

SELECT
  CASE
    WHEN
      @news_table_exists = 0
      AND (
        @news_site_table_exists = 0
        OR (
          @news_site_enabled_exists = @news_site_slug_exists
          AND @news_site_id_collation = @news_database_collation
          AND (
            @news_site_slug_collation IS NULL
            OR @news_site_slug_collation = @news_database_collation
          )
        )
      )
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN @news_table_exists <> 0
      THEN 'The news_configuration table already exists; verify migration history before adopting it.'
    WHEN
      @news_table_exists IS NULL
      OR @news_site_table_exists IS NULL
      OR @news_database_collation IS NULL
      OR @news_site_enabled_exists IS NULL
      OR @news_site_slug_exists IS NULL
      THEN 'The migration could not read the table and collation state; verify the database before migrating News configuration.'
    WHEN
      @news_site_table_exists <> 0
      AND @news_site_enabled_exists <> @news_site_slug_exists
      THEN CONCAT(
        'site_configuration holds only the legacy column ',
        CASE
          WHEN @news_site_enabled_exists = 1 THEN 'news_enabled'
          ELSE 'news_slug'
        END,
        '; restore the missing column or remove this one before migrating News configuration, because this release reads both as the source of truth.'
      )
    WHEN
      @news_site_table_exists <> 0
      AND @news_site_id_collation IS NULL
      THEN CONCAT(
        'site_configuration.id has no collation, so it cannot be compared with the database default ',
        COALESCE(@news_database_collation, 'unknown'),
        '; verify the table before migrating News configuration.'
      )
    WHEN
      @news_site_table_exists <> 0
      AND @news_site_id_collation <> @news_database_collation
      THEN CONCAT(
        'site_configuration.id uses ', @news_site_id_collation,
        ' but the database default is ', COALESCE(@news_database_collation, 'unknown'),
        '; align them (for example ALTER TABLE site_configuration CONVERT TO CHARACTER SET ',
        COALESCE(@news_database_charset, 'the table charset'),
        ' COLLATE ', COALESCE(@news_database_collation, 'the default collation'),
        ', or ALTER DATABASE ', DATABASE(),
        ' CHARACTER SET ', COALESCE(@news_database_charset, 'the database charset'),
        ' COLLATE ', COALESCE(@news_database_collation, 'the default collation'),
        ') before migrating News configuration.'
      )
    WHEN
      @news_site_table_exists <> 0
      AND @news_site_slug_collation IS NOT NULL
      AND @news_site_slug_collation <> @news_database_collation
      THEN CONCAT(
        'site_configuration.news_slug uses ', @news_site_slug_collation,
        ' but the database default is ', COALESCE(@news_database_collation, 'unknown'),
        '; align them (for example ALTER TABLE site_configuration CONVERT TO CHARACTER SET ',
        COALESCE(@news_database_charset, 'the table charset'),
        ' COLLATE ', COALESCE(@news_database_collation, 'the default collation'),
        ', or ALTER DATABASE ', DATABASE(),
        ' CHARACTER SET ', COALESCE(@news_database_charset, 'the database charset'),
        ' COLLATE ', COALESCE(@news_database_collation, 'the default collation'),
        ') before migrating News configuration.'
      )
    ELSE 'ready'
  END AS message;
