SELECT
  CASE
    WHEN COUNT(*) = 1
      AND MAX(is_nullable) = 'YES'
    THEN 1
    ELSE 0
  END AS ok,
  CASE
    WHEN COUNT(*) = 1
      AND MAX(is_nullable) = 'YES'
    THEN 'ready'
    ELSE 'The pages.structured_content column is missing or is not nullable.'
  END AS message
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'pages'
  AND column_name = 'structured_content';
