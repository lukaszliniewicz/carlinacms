SELECT
  CASE
    WHEN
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
          AND table_name IN (
            'documentation_configuration',
            'documentation_entries'
          )) = 0
    THEN 'ready'
    ELSE 'One or more Documentation schema objects still exist.'
  END AS message;
