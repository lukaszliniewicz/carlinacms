/* Payments 0001 is install-only: fail closed unless no owned table exists. */
SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok, CASE WHEN COUNT(*) = 0 THEN 'ready' ELSE 'Payments 0001 requires an empty payments_ namespace.' END AS message
FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'payments_';
