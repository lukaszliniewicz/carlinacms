/* Additive and deliberately conservative: a partial booking namespace is never adopted implicitly. */
SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready' ELSE 'Booking 0001 requires a clean booking_* namespace; partial or prior objects are rejected without mutation.' END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE() AND table_name LIKE 'booking\\_%' ESCAPE '\\';
