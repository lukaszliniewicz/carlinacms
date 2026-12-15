SELECT
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'documentation_configuration',
            'documentation_entries'
          )) = 2
      AND
      (SELECT COUNT(*) FROM documentation_configuration
        WHERE id = 'documentation'
          AND lock_version >= 1) = 1
      AND
      (SELECT COUNT(*) FROM documentation_entries
        WHERE page_group_id = parent_page_group_id) = 0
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
          )) = 2
      AND
      (SELECT COUNT(*) FROM documentation_configuration
        WHERE id = 'documentation'
          AND lock_version >= 1) = 1
      AND
      (SELECT COUNT(*) FROM documentation_entries
        WHERE page_group_id = parent_page_group_id) = 0
    THEN 'ready'
    ELSE 'The Documentation tables, singleton configuration, or hierarchy invariants are incomplete.'
  END AS message;
