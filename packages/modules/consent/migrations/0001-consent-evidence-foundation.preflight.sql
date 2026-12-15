/*
 * Consent:0001 is an additive foundation. Any consent_* object is treated as
 * possible prior or partial ownership; the migration refuses to guess and
 * performs no mutation when even one such object exists.
 */
SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
       ELSE 'Consent 0001 requires a clean consent_* namespace; partial, near-miss, or retired objects are rejected without mutation.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name LIKE 'consent\\_%' ESCAPE '\\';
