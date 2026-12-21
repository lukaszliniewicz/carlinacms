SELECT
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'site_configuration') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'site_configuration'
          AND column_name IN ('news_enabled', 'news_slug')) = 0
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'site_configuration') <> 1
    THEN 'site_configuration is missing; verify the database before recording this migration.'
    WHEN
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'site_configuration'
          AND column_name IN ('news_enabled', 'news_slug')) = 0
    THEN 'ready'
    ELSE 'The legacy News columns remain on site_configuration.'
  END AS message;
