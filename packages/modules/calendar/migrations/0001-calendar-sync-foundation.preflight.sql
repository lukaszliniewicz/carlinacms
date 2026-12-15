/* Calendar 0001 is install-only: no owned table may already exist. */
SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'Calendar 0001 requires an empty calendar_ namespace.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND LEFT(table_name, 9) = 'calendar_';
