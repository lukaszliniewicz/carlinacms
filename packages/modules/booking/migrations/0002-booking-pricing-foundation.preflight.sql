/* A pricing foundation can only extend the exact prior Booking namespace. */
WITH current_namespace AS (
  SELECT table_name
  FROM information_schema.tables
  WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
), expected_prior AS (
  SELECT 'booking_resources' AS table_name
  UNION ALL SELECT 'booking_availability_blocks'
  UNION ALL SELECT 'booking_command_receipts'
)
SELECT CASE WHEN (SELECT COUNT(*) FROM current_namespace) = 3
  AND (SELECT COUNT(*) FROM current_namespace WHERE table_name IN (SELECT table_name FROM expected_prior)) = 3
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN (SELECT COUNT(*) FROM current_namespace) = 3
    AND (SELECT COUNT(*) FROM current_namespace WHERE table_name IN (SELECT table_name FROM expected_prior)) = 3
    THEN 'ready'
    ELSE 'Booking 0002 requires the complete Booking 0001 namespace and no pre-existing pricing tables.' END AS message;
