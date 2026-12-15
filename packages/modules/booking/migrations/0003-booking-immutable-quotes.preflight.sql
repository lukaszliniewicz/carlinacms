/* Fresh v3 preflight: v2 is present and the quote namespace is unused. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_quotes') = 0
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_resources', 'booking_availability_blocks', 'booking_pricing_plans', 'booking_pricing_rules', 'booking_command_receipts')) = 5
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_pricing_plans' AND index_name = 'booking_pricing_plans_resource_id_unique') = 0,
  1, 0
) AS ok,
IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_quotes') = 0,
  'ready', 'Booking 0003 quote schema already exists.'
) AS message;
