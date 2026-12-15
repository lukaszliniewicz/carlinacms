SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0
    THEN 'ready'
    ELSE 'The pages.structured_content column still exists.'
  END AS message
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'pages'
  AND column_name = 'structured_content';
