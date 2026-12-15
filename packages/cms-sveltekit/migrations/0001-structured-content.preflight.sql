SELECT
  CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'pages'
    ) THEN 0
    WHEN EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'pages'
        AND column_name = 'structured_content'
    ) THEN 0
    ELSE 1
  END AS ok,
  CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name = 'pages'
    ) THEN 'The pages table is missing.'
    WHEN EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'pages'
        AND column_name = 'structured_content'
    ) THEN 'The structured_content column already exists; use an adoption plan after verifying site history.'
    ELSE 'ready'
  END AS message;
