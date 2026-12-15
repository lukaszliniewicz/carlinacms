/* Exact v5 restoration oracle for 0006 rollback. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_reservation_intakes', 'booking_reservation_guest_snapshots', 'booking_reservation_special_wishes', 'booking_reservation_legal_receipt_snapshots')) = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND column_name IN ('intake_id', 'intake_snapshot_hash')) = 0
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_reservations_intake_evidence_fk') = 0,
  1, 0
) AS ok,
IF((SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes') = 0, 'ready', 'Booking 0006 rollback left trusted intake objects.') AS message;
