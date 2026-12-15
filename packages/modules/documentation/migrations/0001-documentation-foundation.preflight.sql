SELECT
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'page_groups') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'documentation_configuration',
            'documentation_entries'
          )) = 0
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'page_groups') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'documentation_configuration',
            'documentation_entries'
          )) = 0
    THEN 'ready'
    ELSE 'The core page-group table is missing or Documentation schema objects already exist.'
  END AS message;
