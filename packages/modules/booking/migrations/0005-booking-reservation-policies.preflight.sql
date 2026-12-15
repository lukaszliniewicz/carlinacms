/* Fresh 0005 preflight: the exact v4 namespace is present and 0005 objects are absent. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND column_name IN ('reservation_policy_id', 'reservation_policy_version', 'reservation_policy_hash')) = 0
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND constraint_name = 'booking_quotes_snapshot_version_ck' AND constraint_type = 'CHECK') = 1
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_resources', 'booking_availability_blocks', 'booking_pricing_plans', 'booking_pricing_rules', 'booking_quotes', 'booking_command_receipts', 'booking_holds', 'booking_reservations')) = 8,
  1, 0
) AS ok,
IF((SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 0, 'ready', 'Booking 0005 reservation policy schema already exists.') AS message;
