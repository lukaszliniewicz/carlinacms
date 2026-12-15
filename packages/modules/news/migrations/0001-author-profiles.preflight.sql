SELECT
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name = 'author_name') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'news_authors',
            'news_author_localizations'
          )) = 0
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name IN (
            'attribution_mode',
            'author_profile_id'
          )) = 0
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name = 'author_name') = 1
      AND
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'news_authors',
            'news_author_localizations'
          )) = 0
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name IN (
            'attribution_mode',
            'author_profile_id'
          )) = 0
    THEN 'ready'
    ELSE 'The News schema is not at version 1 or the author-profile migration has already been adopted.'
  END AS message;
