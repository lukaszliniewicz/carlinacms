/* ALTCHA 0001 is install-only: no integration-owned table may already exist. */
SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'ALTCHA 0001 requires an empty altcha_ namespace.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND LEFT(table_name, 7) = 'altcha_';
