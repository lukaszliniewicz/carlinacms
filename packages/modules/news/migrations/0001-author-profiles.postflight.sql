SELECT
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'news_authors',
            'news_author_localizations'
          )) = 2
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name IN (
            'attribution_mode',
            'author_profile_id'
          )) = 2
      AND
      (SELECT COUNT(*) FROM content_entries
        WHERE attribution_mode NOT IN ('none', 'byline', 'profile')) = 0
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name IN (
            'news_authors',
            'news_author_localizations'
          )) = 2
      AND
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'content_entries'
          AND column_name IN (
            'attribution_mode',
            'author_profile_id'
          )) = 2
      AND
      (SELECT COUNT(*) FROM content_entries
        WHERE attribution_mode NOT IN ('none', 'byline', 'profile')) = 0
    THEN 'ready'
    ELSE 'The News author-profile tables, columns, or migrated attribution values are incomplete.'
  END AS message;
