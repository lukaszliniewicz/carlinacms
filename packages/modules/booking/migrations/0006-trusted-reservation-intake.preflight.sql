/* Fresh 0006 preflight: exact v5 namespace is present and no intake objects exist. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_reservation_intakes', 'booking_reservation_guest_snapshots', 'booking_reservation_special_wishes', 'booking_reservation_legal_receipt_snapshots')) = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND column_name IN ('intake_id', 'intake_snapshot_hash')) = 0
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_resources', 'booking_availability_blocks', 'booking_pricing_plans', 'booking_pricing_rules', 'booking_quotes', 'booking_command_receipts', 'booking_holds', 'booking_reservations', 'booking_reservation_policies')) = 9,
  1, 0
) AS ok,
IF((SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes') = 0, 'ready', 'Booking 0006 trusted intake schema already exists.') AS message;
