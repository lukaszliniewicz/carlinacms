/* Fresh v4 preflight: v3 is present and the hold/reservation namespace is unused. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_holds', 'booking_reservations')) = 0
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_resources', 'booking_availability_blocks', 'booking_pricing_plans', 'booking_pricing_rules', 'booking_quotes', 'booking_command_receipts')) = 6
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND index_name = 'booking_quotes_resource_id_hash_dates_unique') = 0,
  1, 0
) AS ok,
IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_holds', 'booking_reservations')) = 0,
  'ready', 'Booking 0004 hold/reservation schema already exists.'
) AS message;
